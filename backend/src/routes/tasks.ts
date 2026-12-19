import { Router } from 'express';
import { z } from 'zod';
import { one, query, Where, withTx } from '../db';
import { ah, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import type { AuthUser } from '../lib/roles';
import { addDays, assertRange, audit, diff, factoryToday, zDate, zId, zLimit, zNote } from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';

export const tasksRouter = Router();

const TASK_STATUSES = [
  'assigned', 'in_progress', 'submitted', 'approved', 'rejected', 'qc_passed', 'qc_rework', 'qc_rejected', 'cancelled',
] as const;

export const TASK_SELECT = `
  select t.id, t.order_id, o.batch_code, o.status as order_status, o.due_date, p.sku_code, p.name as product_name,
         p.unit_name, o.department_id, d.name as department_name, t.worker_id, w.full_name as worker_name,
         w.line_name, w.shift_name, t.assigned_by, ab.full_name as assigned_by_name, t.work_date, t.target_qty,
         t.status, t.notes, t.created_at, t.updated_at,
         l.id as log_id, l.clock_in, l.clock_out, l.break_minutes, l.hours_worked, l.units_submitted,
         l.approval_status, l.rejection_reason, l.qc_status, l.notes as log_notes
    from production_tasks t
    join production_orders o on o.id = t.order_id
    join products_skus p on p.id = o.product_id
    join departments d on d.id = o.department_id
    join users w on w.id = t.worker_id
    left join users ab on ab.id = t.assigned_by
    left join work_and_output_logs l on l.task_id = t.id`;

function applyTaskScope(w: Where, me: AuthUser) {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
      return;
    case 'dept_head':
      w.add('o.department_id = ?', me.department_id);
      return;
    case 'supervisor':
      w.add('(o.assigned_to = ? or w.supervisor_id = ?)', me.id, me.id);
      return;
    case 'worker':
      w.add('t.worker_id = ?', me.id);
      return;
    default:
      throw forbidden('Your role does not have access to production tasks');
  }
}

const listQuery = z.object({
  work_date: zDate.optional(),
  from: zDate.optional(),
  to: zDate.optional(),
  status: z.enum(TASK_STATUSES).optional(),
  worker_id: zId.optional(),
  order_id: zId.optional(),
  limit: zLimit,
});

tasksRouter.get(
  '/',
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = listQuery.parse(req.query);
    assertRange(q.from, q.to);
    const w = new Where();
    applyTaskScope(w, me);
    w.maybe('t.work_date = ?', q.work_date)
      .maybe('t.work_date >= ?', q.from)
      .maybe('t.work_date <= ?', q.to)
      .maybe('t.status = ?', q.status)
      .maybe('t.worker_id = ?', q.worker_id)
      .maybe('t.order_id = ?', q.order_id);
    const rows = await query(
      `${TASK_SELECT} ${w.sql} order by t.work_date desc, w.full_name limit ${w.param(q.limit)}`,
      w.params,
    );
    res.json({ items: rows });
  }),
);

/** Supervisor/dept-head/admin may manage tasks for this order + worker. */
function assertTaskAuthority(
  me: AuthUser,
  order: { assigned_to: string | null; department_id: string },
  worker: { supervisor_id: string | null; department_id: string | null },
) {
  if (me.role === 'admin') return;
  if (me.role === 'dept_head') {
    if (!me.department_id || order.department_id !== me.department_id || worker.department_id !== me.department_id) {
      throw forbidden('You can only assign work within your own department');
    }
    return;
  }
  if (me.role === 'supervisor') {
    if (order.assigned_to !== me.id) throw forbidden('This production order is not assigned to you');
    if (worker.supervisor_id !== me.id) throw forbidden('You can only assign tasks to workers on your own line');
    return;
  }
  throw forbidden();
}

const createSchema = z
  .object({
    order_id: zId,
    worker_id: zId,
    target_qty: z.number().int().min(1, 'Target must be at least 1 unit').max(100_000),
    work_date: zDate.optional(),
    notes: zNote(),
  })
  .strict();

tasksRouter.post(
  '/',
  requireRole('supervisor', 'dept_head', 'admin'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const body = createSchema.parse(req.body);
    const today = factoryToday();
    const workDate = body.work_date ?? today;
    if (workDate < today) throw badRequest('Tasks cannot be scheduled in the past');
    if (workDate > addDays(today, 30)) throw badRequest('Tasks can be scheduled at most 30 days ahead');

    const task = await withTx(async (db) => {
      const order = await one<any>('select * from production_orders where id = $1 for update', [body.order_id], db);
      if (!order) throw notFound('Production order');
      const worker = await one<any>(
        'select id, role, is_active, supervisor_id, department_id from users where id = $1',
        [body.worker_id],
        db,
      );
      if (!worker) throw notFound('Worker');
      assertTaskAuthority(me, order, worker);
      if (!['pending', 'in_progress'].includes(order.status)) {
        throw conflict(`Cannot assign work on an order that is ${order.status}`);
      }
      if (worker.role !== 'worker' || !worker.is_active) throw badRequest('Tasks can only be assigned to active workers');
      if (worker.department_id !== order.department_id) throw badRequest('Worker and order must be in the same department');
      if (workDate > order.due_date) throw badRequest(`Work date is after the order's due date (${order.due_date})`);

      const existing = await one(
        'select 1 from production_tasks where order_id = $1 and worker_id = $2 and work_date = $3',
        [body.order_id, body.worker_id, workDate],
        db,
      );
      if (existing) throw conflict('This worker already has a task for this batch on that date');

      const row = await one<{ id: string }>(
        `insert into production_tasks (order_id, worker_id, assigned_by, work_date, target_qty, notes)
         values ($1,$2,$3,$4,$5,$6) returning id`,
        [body.order_id, body.worker_id, me.id, workDate, body.target_qty, body.notes],
        db,
      );
      if (order.status === 'pending') {
        await db.query(`update production_orders set status = 'in_progress' where id = $1`, [order.id]);
        await audit(db, req, 'order.in_progress', 'production_orders', order.id, { batch_code: order.batch_code, reason: 'first task assigned' });
      }
      await audit(db, req, 'task.assign', 'production_tasks', row!.id, {
        batch_code: order.batch_code,
        worker_id: body.worker_id,
        target_qty: body.target_qty,
        work_date: workDate,
      });
      return one(`${TASK_SELECT} where t.id = $1`, [row!.id], db);
    });
    res.status(201).json({ task });
  }),
);

const patchSchema = z
  .object({
    target_qty: z.number().int().min(1).max(100_000).optional(),
    notes: zNote().optional(),
    status: z.literal('cancelled').optional(),
  })
  .strict();

tasksRouter.patch(
  '/:id',
  requireRole('supervisor', 'dept_head', 'admin'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = patchSchema.parse(req.body);
    const task = await withTx(async (db) => {
      const before = await one<any>('select * from production_tasks where id = $1 for update', [id], db);
      if (!before) throw notFound('Task');
      const order = await one<any>('select * from production_orders where id = $1', [before.order_id], db);
      const worker = await one<any>('select supervisor_id, department_id from users where id = $1', [before.worker_id], db);
      assertTaskAuthority(me, order, worker);
      if (before.status !== 'assigned') {
        throw conflict(`Only tasks that have not started can be changed (this one is "${before.status}")`);
      }
      const next = { ...before, ...body };
      await db.query('update production_tasks set target_qty = $1, notes = $2, status = $3 where id = $4', [
        next.target_qty,
        next.notes,
        next.status,
        id,
      ]);
      await audit(db, req, body.status === 'cancelled' ? 'task.cancel' : 'task.update', 'production_tasks', id, {
        batch_code: order.batch_code,
        changes: diff(before, next),
      });
      return one(`${TASK_SELECT} where t.id = $1`, [id], db);
    });
    res.json({ task });
  }),
);
