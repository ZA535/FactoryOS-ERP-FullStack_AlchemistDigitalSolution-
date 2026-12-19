import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { type Db, one, query, Where, withTx } from '../db';
import { ah, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import type { AuthUser } from '../lib/roles';
import {
  ORDER_TRANSITIONS,
  assertRange,
  assertTransition,
  audit,
  diff,
  factoryToday,
  zDate,
  zId,
  zLimit,
  zNote,
} from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';

export const ordersRouter = Router();

const ORDER_STATUSES = ['pending', 'in_progress', 'on_hold', 'completed', 'cancelled'] as const;

export const ORDER_SELECT = `
  select o.id, o.batch_code, o.product_id, p.sku_code, p.name as product_name, p.unit_name,
         o.department_id, d.name as department_name, o.assigned_to, s.full_name as assigned_to_name,
         s.line_name as line_name, o.assigned_by, b.full_name as assigned_by_name, o.target_qty, o.due_date,
         o.status, o.notes, o.completed_at, o.created_at, o.updated_at,
         coalesce(pr.units_submitted, 0)::int as units_submitted,
         coalesce(pr.units_approved, 0)::int  as units_approved,
         coalesce(q.passed, 0)::int           as qc_passed,
         coalesce(q.defects, 0)::int          as qc_defects,
         coalesce(tk.task_count, 0)::int      as task_count,
         coalesce(tk.assigned_qty, 0)::int    as assigned_qty
    from production_orders o
    join products_skus p on p.id = o.product_id
    join departments d on d.id = o.department_id
    left join users s on s.id = o.assigned_to
    left join users b on b.id = o.assigned_by
    left join lateral (
      select sum(l.units_submitted) filter (where l.approval_status in ('pending','approved')) as units_submitted,
             sum(l.units_submitted) filter (where l.approval_status = 'approved') as units_approved
        from work_and_output_logs l where l.order_id = o.id) pr on true
    left join lateral (
      select sum(qi.passed_qty) as passed, sum(qi.defect_qty) as defects
        from qc_inspections qi join work_and_output_logs l on l.id = qi.log_id
       where l.order_id = o.id and qi.qc_status <> 'rework') q on true
    left join lateral (
      select count(*) as task_count, sum(t.target_qty) as assigned_qty
        from production_tasks t where t.order_id = o.id and t.status <> 'cancelled') tk on true`;

export function applyOrderScope(w: Where, me: AuthUser, alias = 'o') {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
    case 'qc_inspector':
    case 'inventory_manager':
      return;
    case 'dept_head':
      w.add(`${alias}.department_id = ?`, me.department_id);
      return;
    case 'supervisor':
      w.add(`${alias}.assigned_to = ?`, me.id);
      return;
    case 'worker':
      w.add(`exists (select 1 from production_tasks t2 where t2.order_id = ${alias}.id and t2.worker_id = ?)`, me.id);
      return;
    default:
      throw forbidden('Your role does not have access to production orders');
  }
}

/** Can this user manage (edit) the given order? */
export function canManageOrder(me: AuthUser, order: { department_id: string; assigned_to: string | null }) {
  if (me.role === 'admin') return true;
  if (me.role === 'dept_head') return !!me.department_id && order.department_id === me.department_id;
  return false;
}

async function assertSupervisorFor(db: Db, supervisorId: string, departmentId: string) {
  const sup = await one<{ role: string; is_active: boolean; department_id: string | null }>(
    'select role, is_active, department_id from users where id = $1',
    [supervisorId],
    db,
  );
  if (!sup || !sup.is_active || sup.role !== 'supervisor') throw badRequest('Orders can only be assigned to an active line supervisor');
  if (sup.department_id !== departmentId) throw badRequest('The supervisor belongs to a different department');
}

const listQuery = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  department_id: zId.optional(),
  product_id: zId.optional(),
  assigned_to: zId.optional(),
  batch_code: z.string().trim().max(60).optional(),
  from: zDate.optional(),
  to: zDate.optional(),
  active: z.enum(['true']).optional(),
  limit: zLimit,
});

ordersRouter.get(
  '/',
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = listQuery.parse(req.query);
    assertRange(q.from, q.to);
    const w = new Where();
    applyOrderScope(w, me);
    w.maybe('o.status = ?', q.status)
      .maybe('o.department_id = ?', q.department_id)
      .maybe('o.product_id = ?', q.product_id)
      .maybe('o.assigned_to = ?', q.assigned_to)
      .maybe('o.batch_code ilike ?', q.batch_code ? `%${q.batch_code}%` : undefined)
      .maybe('o.due_date >= ?', q.from)
      .maybe('o.due_date <= ?', q.to);
    if (q.active) w.add(`o.status in ('pending','in_progress','on_hold')`);
    const rows = await query(
      `${ORDER_SELECT} ${w.sql}
       order by case o.status when 'in_progress' then 0 when 'pending' then 1 when 'on_hold' then 2 else 3 end,
                o.due_date desc, o.created_at desc
       limit ${w.param(q.limit)}`,
      w.params,
    );
    res.json({ items: rows });
  }),
);

ordersRouter.get(
  '/:id',
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const order = await one(`${ORDER_SELECT} where o.id = $1`, [id]);
    if (!order) throw notFound('Production order');
    const w = new Where();
    w.add('o.id = ?', id);
    applyOrderScope(w, me);
    const visible = await one(`select 1 from production_orders o ${w.sql}`, w.params);
    if (!visible) throw forbidden('This production order is outside your scope');

    const tasks = await query(
      `select t.id, t.worker_id, u.full_name as worker_name, t.work_date, t.target_qty, t.status,
              l.units_submitted, l.hours_worked, l.approval_status, l.qc_status
         from production_tasks t
         join users u on u.id = t.worker_id
         left join work_and_output_logs l on l.task_id = t.id
        where t.order_id = $1 ${me.role === 'worker' ? 'and t.worker_id = $2' : ''}
        order by t.work_date desc, u.full_name`,
      me.role === 'worker' ? [id, me.id] : [id],
    );
    res.json({ order, tasks });
  }),
);

const createSchema = z
  .object({
    product_id: zId,
    department_id: zId,
    assigned_to: zId.nullish().transform((v) => v ?? null),
    batch_code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/, 'Batch code: 3–40 characters, letters, digits and dashes')
      .optional(),
    target_qty: z.number().int().min(1, 'Target must be at least 1 unit').max(1_000_000),
    due_date: zDate,
    notes: zNote(),
  })
  .strict();

ordersRouter.post(
  '/',
  requireRole('admin', 'dept_head'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const body = createSchema.parse(req.body);
    if (me.role === 'dept_head' && body.department_id !== me.department_id) {
      throw forbidden('Department heads can only create orders for their own department');
    }
    if (body.due_date < factoryToday()) throw badRequest('Due date cannot be in the past');

    const order = await withTx(async (db) => {
      const product = await one<{ sku_code: string; is_active: boolean }>(
        'select sku_code, is_active from products_skus where id = $1',
        [body.product_id],
        db,
      );
      if (!product || !product.is_active) throw badRequest('Product does not exist or is inactive');
      const dept = await one('select id from departments where id = $1', [body.department_id], db);
      if (!dept) throw badRequest('Department does not exist');
      if (body.assigned_to) await assertSupervisorFor(db, body.assigned_to, body.department_id);

      let batch = body.batch_code;
      if (!batch) {
        const stamp = body.due_date.slice(2).replace(/-/g, '');
        batch = `${product.sku_code}-${stamp}-${randomBytes(2).toString('hex').toUpperCase()}`;
      }
      const row = await one<{ id: string }>(
        `insert into production_orders (product_id, department_id, assigned_to, assigned_by, batch_code, target_qty, due_date, notes)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [body.product_id, body.department_id, body.assigned_to, me.id, batch, body.target_qty, body.due_date, body.notes],
        db,
      );
      await audit(db, req, 'order.create', 'production_orders', row!.id, { ...body, batch_code: batch });
      return one(`${ORDER_SELECT} where o.id = $1`, [row!.id], db);
    });
    res.status(201).json({ order });
  }),
);

const patchSchema = z
  .object({
    target_qty: z.number().int().min(1).max(1_000_000).optional(),
    due_date: zDate.optional(),
    assigned_to: zId.nullable().optional(),
    status: z.enum(ORDER_STATUSES).optional(),
    notes: zNote().optional(),
  })
  .strict();

ordersRouter.patch(
  '/:id',
  requireRole('admin', 'dept_head'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = patchSchema.parse(req.body);

    const order = await withTx(async (db) => {
      const before = await one<any>('select * from production_orders where id = $1 for update', [id], db);
      if (!before) throw notFound('Production order');
      if (!canManageOrder(me, before)) throw forbidden('You can only manage orders in your own department');

      const locked = ['completed', 'cancelled'].includes(before.status);
      const changingMoreThanNotes = Object.keys(body).some((k) => k !== 'notes');
      if (locked && changingMoreThanNotes) throw conflict(`This order is ${before.status} and can no longer be changed`);

      if (body.status) assertTransition(ORDER_TRANSITIONS, before.status, body.status, 'order');
      if (body.due_date && body.due_date !== before.due_date && body.due_date < factoryToday()) {
        throw badRequest('Due date cannot be in the past');
      }
      if (body.assigned_to) await assertSupervisorFor(db, body.assigned_to, before.department_id);

      const next = { ...before, ...body };
      await db.query(
        `update production_orders
            set target_qty = $1, due_date = $2, assigned_to = $3, status = $4, notes = $5,
                completed_at = case when $4 = 'completed' then coalesce(completed_at, now()) else null end
          where id = $6`,
        [next.target_qty, next.due_date, next.assigned_to, next.status, next.notes, id],
      );
      if (body.status === 'cancelled') {
        await db.query(`update production_tasks set status = 'cancelled' where order_id = $1 and status = 'assigned'`, [id]);
      }
      await audit(db, req, body.status ? `order.${body.status}` : 'order.update', 'production_orders', id, {
        batch_code: before.batch_code,
        changes: diff(before, next),
      });
      return one(`${ORDER_SELECT} where o.id = $1`, [id], db);
    });
    res.json({ order });
  }),
);
