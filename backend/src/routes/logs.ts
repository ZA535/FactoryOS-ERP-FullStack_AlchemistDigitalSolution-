import { Router } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { one, query, Where, withTx } from '../db';
import { ah, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import type { AuthUser } from '../lib/roles';
import {
  assertRange,
  audit,
  computeHours,
  dateInFactory,
  diff,
  factoryToday,
  zDate,
  zDateTime,
  zId,
  zLimit,
  zNote,
} from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';

export const logsRouter = Router();

const MAX_SHIFT_HOURS = 16;
const CLOCK_SKEW_MS = 2 * 60 * 1000;

export const LOG_SELECT = `
  select l.id, l.worker_id, w.full_name as worker_name, w.line_name, w.shift_name, w.employee_code,
         l.order_id, o.batch_code, p.sku_code, p.name as product_name, p.unit_name,
         o.department_id, d.name as department_name, l.task_id, t.target_qty,
         l.work_date, l.clock_in, l.clock_out, l.break_minutes, l.hours_worked, l.units_submitted, l.notes,
         l.approval_status, l.submitted_at, l.reviewed_by, r.full_name as reviewed_by_name, l.reviewed_at,
         l.rejection_reason, l.qc_status, l.created_at, l.updated_at
    from work_and_output_logs l
    join users w on w.id = l.worker_id
    join production_orders o on o.id = l.order_id
    join products_skus p on p.id = o.product_id
    join departments d on d.id = o.department_id
    left join production_tasks t on t.id = l.task_id
    left join users r on r.id = l.reviewed_by`;

export function applyLogScope(w: Where, me: AuthUser) {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
      return;
    case 'dept_head':
      w.add('o.department_id = ?', me.department_id);
      return;
    case 'supervisor':
      w.add('(w.supervisor_id = ? or o.assigned_to = ?)', me.id, me.id);
      return;
    case 'worker':
      w.add('l.worker_id = ?', me.id);
      return;
    case 'qc_inspector':
    case 'hr':
      w.add(`l.approval_status = 'approved'`);
      return;
    default:
      throw forbidden('Your role does not have access to work logs');
  }
}

const listQuery = z.object({
  work_date: zDate.optional(),
  from: zDate.optional(),
  to: zDate.optional(),
  approval_status: z.enum(['draft', 'pending', 'approved', 'rejected']).optional(),
  qc_status: z.enum(['passed', 'rework', 'rejected', 'none']).optional(),
  worker_id: zId.optional(),
  order_id: zId.optional(),
  department_id: zId.optional(),
  batch_code: z.string().trim().max(60).optional(),
  search: z.string().trim().max(100).optional(),
  limit: zLimit,
});

logsRouter.get(
  '/',
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = listQuery.parse(req.query);
    assertRange(q.from, q.to);
    const w = new Where();
    applyLogScope(w, me);
    w.maybe('l.work_date = ?', q.work_date)
      .maybe('l.work_date >= ?', q.from)
      .maybe('l.work_date <= ?', q.to)
      .maybe('l.approval_status = ?', q.approval_status)
      .maybe('l.worker_id = ?', q.worker_id)
      .maybe('l.order_id = ?', q.order_id)
      .maybe('o.department_id = ?', q.department_id)
      .maybe('o.batch_code ilike ?', q.batch_code ? `%${q.batch_code}%` : undefined)
      .maybe('w.full_name ilike ?', q.search ? `%${q.search}%` : undefined);
    if (q.qc_status === 'none') w.add('l.qc_status is null');
    else w.maybe('l.qc_status = ?', q.qc_status);
    const rows = await query(
      `${LOG_SELECT} ${w.sql}
       order by case l.approval_status when 'pending' then 0 when 'draft' then 1 when 'rejected' then 2 else 3 end,
                l.work_date desc, l.clock_in desc
       limit ${w.param(q.limit)}`,
      w.params,
    );
    res.json({ items: rows });
  }),
);

// ------------------------------------------------------------------ worker actions

async function lockOwnLog(db: PoolClient, id: string, me: AuthUser) {
  const log = await one<any>('select * from work_and_output_logs where id = $1 for update', [id], db);
  if (!log) throw notFound('Work log');
  if (log.worker_id !== me.id) throw forbidden('You can only change your own work logs');
  return log;
}

async function lockOwnTask(db: PoolClient, taskId: string, me: AuthUser) {
  const task = await one<any>('select * from production_tasks where id = $1 for update', [taskId], db);
  if (!task) throw notFound('Task');
  if (task.worker_id !== me.id) throw forbidden('This task is not assigned to you');
  if (task.status === 'cancelled') throw conflict('This task has been cancelled by your supervisor');
  const order = await one<any>('select status, batch_code from production_orders where id = $1', [task.order_id], db);
  if (!['pending', 'in_progress'].includes(order.status)) {
    throw conflict(`Batch ${order.batch_code} is ${order.status.replace('_', ' ')}; work cannot be logged against it`);
  }
  return { task, order };
}

function validateShift(clockIn: Date, clockOut: Date, breakMinutes: number) {
  if (clockOut.getTime() > Date.now() + CLOCK_SKEW_MS) throw badRequest('Clock-out time cannot be in the future');
  if (clockOut <= clockIn) throw badRequest('Clock-out must be after clock-in');
  const hours = computeHours(clockIn, clockOut, breakMinutes);
  if (hours <= 0) throw badRequest('Break time is longer than the time on shift; hours worked cannot be zero or negative');
  if (hours > MAX_SHIFT_HOURS) throw badRequest(`A shift cannot exceed ${MAX_SHIFT_HOURS} working hours. Ask your supervisor to correct it.`);
  return hours;
}

logsRouter.post(
  '/clock-in',
  requireRole('worker'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const { task_id } = z.object({ task_id: zId }).strict().parse(req.body);
    const log = await withTx(async (db) => {
      const { task, order } = await lockOwnTask(db, task_id, me);
      if (task.status !== 'assigned') throw conflict('You have already clocked in for this task');
      const today = factoryToday();
      if (task.work_date !== today) throw conflict(`This task is scheduled for ${task.work_date}, not today (${today})`);
      const open = await one<{ batch_code: string }>(
        `select o.batch_code from work_and_output_logs l join production_orders o on o.id = l.order_id
          where l.worker_id = $1 and l.clock_out is null`,
        [me.id],
        db,
      );
      if (open) throw conflict(`You are still clocked in on batch ${open.batch_code}. Clock out of it first.`);

      const row = await one<{ id: string }>(
        `insert into work_and_output_logs (worker_id, order_id, task_id, work_date, clock_in)
         values ($1, $2, $3, $4, now()) returning id`,
        [me.id, task.order_id, task.id, today],
        db,
      );
      await db.query(`update production_tasks set status = 'in_progress' where id = $1`, [task.id]);
      await audit(db, req, 'log.clock_in', 'work_and_output_logs', row!.id, { batch_code: order.batch_code });
      return one(`${LOG_SELECT} where l.id = $1`, [row!.id], db);
    });
    res.status(201).json({ log });
  }),
);

const clockOutSchema = z
  .object({
    break_minutes: z.number().int().min(0, 'Break cannot be negative').max(240, 'Break cannot exceed 240 minutes').default(0),
    clock_out: zDateTime.optional(),
  })
  .strict();

logsRouter.post(
  '/:id/clock-out',
  requireRole('worker'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = clockOutSchema.parse(req.body ?? {});
    const log = await withTx(async (db) => {
      const log = await lockOwnLog(db, id, me);
      if (log.clock_out) throw conflict('You have already clocked out of this shift');
      if (log.approval_status !== 'draft') throw conflict('This log has already been submitted');
      const clockOut = body.clock_out ? new Date(body.clock_out) : new Date();
      const hours = validateShift(new Date(log.clock_in), clockOut, body.break_minutes);
      await db.query(
        'update work_and_output_logs set clock_out = $1, break_minutes = $2, hours_worked = $3 where id = $4',
        [clockOut.toISOString(), body.break_minutes, hours, id],
      );
      await audit(db, req, 'log.clock_out', 'work_and_output_logs', id, { hours_worked: hours, break_minutes: body.break_minutes });
      return one(`${LOG_SELECT} where l.id = $1`, [id], db);
    });
    res.json({ log });
  }),
);

const submitSchema = z
  .object({
    units_submitted: z.number().int('Units must be a whole number').min(0, 'Units cannot be negative').max(100_000),
    notes: zNote(),
  })
  .strict();

logsRouter.post(
  '/:id/submit',
  requireRole('worker'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = submitSchema.parse(req.body);
    const log = await withTx(async (db) => {
      const log = await lockOwnLog(db, id, me);
      if (!['draft', 'rejected'].includes(log.approval_status)) {
        throw conflict(`This log is already ${log.approval_status === 'pending' ? 'waiting for supervisor review' : log.approval_status}`);
      }
      if (!log.clock_out) throw conflict('Clock out before submitting your output');
      const resubmit = log.approval_status === 'rejected';
      await db.query(
        `update work_and_output_logs
            set units_submitted = $1, notes = coalesce($2, notes), approval_status = 'pending', submitted_at = now(),
                reviewed_by = null, reviewed_at = null, rejection_reason = null
          where id = $3`,
        [body.units_submitted, body.notes, id],
      );
      if (log.task_id) await db.query(`update production_tasks set status = 'submitted' where id = $1`, [log.task_id]);
      await audit(db, req, resubmit ? 'log.resubmit' : 'log.submit', 'work_and_output_logs', id, {
        units_submitted: body.units_submitted,
        hours_worked: log.hours_worked,
        ...(resubmit ? { previous_rejection_reason: log.rejection_reason } : {}),
      });
      return one(`${LOG_SELECT} where l.id = $1`, [id], db);
    });
    res.json({ log });
  }),
);

const manualSchema = z
  .object({
    task_id: zId,
    clock_in: zDateTime,
    clock_out: zDateTime,
    break_minutes: z.number().int().min(0, 'Break cannot be negative').max(240),
    units_submitted: z.number().int().min(0, 'Units cannot be negative').max(100_000),
    notes: zNote(),
    submit: z.boolean().default(true),
  })
  .strict();

/** Submit a whole shift log at once (instead of live clock in / clock out). */
logsRouter.post(
  '/',
  requireRole('worker'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const body = manualSchema.parse(req.body);
    const log = await withTx(async (db) => {
      const { task, order } = await lockOwnTask(db, body.task_id, me);
      if (task.status !== 'assigned') throw conflict('A work log already exists for this task');
      if (task.work_date > factoryToday()) throw badRequest('You cannot log a shift for a future date');
      const clockIn = new Date(body.clock_in);
      const clockOut = new Date(body.clock_out);
      if (dateInFactory(clockIn) !== task.work_date) throw badRequest(`Clock-in must be on the task's work date (${task.work_date})`);
      const hours = validateShift(clockIn, clockOut, body.break_minutes);

      const row = await one<{ id: string }>(
        `insert into work_and_output_logs
           (worker_id, order_id, task_id, work_date, clock_in, clock_out, break_minutes, hours_worked,
            units_submitted, notes, approval_status, submitted_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $11 = 'pending' then now() end)
         returning id`,
        [me.id, task.order_id, task.id, task.work_date, clockIn.toISOString(), clockOut.toISOString(), body.break_minutes,
         hours, body.units_submitted, body.notes, body.submit ? 'pending' : 'draft'],
        db,
      );
      await db.query('update production_tasks set status = $1 where id = $2', [body.submit ? 'submitted' : 'in_progress', task.id]);
      await audit(db, req, 'log.manual_entry', 'work_and_output_logs', row!.id, {
        batch_code: order.batch_code,
        hours_worked: hours,
        units_submitted: body.units_submitted,
        submitted: body.submit,
      });
      return one(`${LOG_SELECT} where l.id = $1`, [row!.id], db);
    });
    res.status(201).json({ log });
  }),
);

const correctionSchema = z
  .object({
    clock_in: zDateTime.optional(),
    clock_out: zDateTime.optional(),
    break_minutes: z.number().int().min(0, 'Break cannot be negative').max(240).optional(),
    units_submitted: z.number().int().min(0, 'Units cannot be negative').max(100_000).optional(),
    notes: zNote().optional(),
  })
  .strict();

/** Correct a draft or rejected log before (re)submitting it. */
logsRouter.patch(
  '/:id',
  requireRole('worker'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = correctionSchema.parse(req.body);
    const log = await withTx(async (db) => {
      const before = await lockOwnLog(db, id, me);
      if (!['draft', 'rejected'].includes(before.approval_status)) {
        throw conflict('Only draft or rejected logs can be corrected');
      }
      const clockIn = body.clock_in ? new Date(body.clock_in) : new Date(before.clock_in);
      const clockOutRaw = body.clock_out ?? before.clock_out;
      const breakMinutes = body.break_minutes ?? before.break_minutes;
      if (dateInFactory(clockIn) !== before.work_date) throw badRequest(`Clock-in must be on the work date (${before.work_date})`);
      let hours: number | null = before.hours_worked;
      if (clockOutRaw) hours = validateShift(clockIn, new Date(clockOutRaw), breakMinutes);
      else if (body.break_minutes !== undefined) throw badRequest('Clock out before setting break time');

      const next = {
        clock_in: clockIn.toISOString(),
        clock_out: clockOutRaw ? new Date(clockOutRaw).toISOString() : null,
        break_minutes: breakMinutes,
        hours_worked: hours,
        units_submitted: body.units_submitted ?? before.units_submitted,
        notes: body.notes !== undefined ? body.notes : before.notes,
      };
      await db.query(
        `update work_and_output_logs set clock_in=$1, clock_out=$2, break_minutes=$3, hours_worked=$4, units_submitted=$5, notes=$6
          where id = $7`,
        [next.clock_in, next.clock_out, next.break_minutes, next.hours_worked, next.units_submitted, next.notes, id],
      );
      await audit(db, req, 'log.correct', 'work_and_output_logs', id, {
        changes: diff(
          { ...before, clock_in: new Date(before.clock_in).toISOString(), clock_out: before.clock_out && new Date(before.clock_out).toISOString() },
          next,
        ),
      });
      return one(`${LOG_SELECT} where l.id = $1`, [id], db);
    });
    res.json({ log });
  }),
);

// ------------------------------------------------------------------ supervisor review

const reviewSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    rejection_reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((b) => b.decision !== 'reject' || (b.rejection_reason?.length ?? 0) >= 3, {
    message: 'A rejection reason (at least 3 characters) is required so the worker knows what to correct',
    path: ['rejection_reason'],
  });

logsRouter.post(
  '/:id/review',
  requireRole('supervisor', 'dept_head', 'admin'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = reviewSchema.parse(req.body);
    const log = await withTx(async (db) => {
      const log = await one<any>(
        `select l.*, w.supervisor_id as worker_supervisor_id, o.department_id, o.assigned_to, o.batch_code
           from work_and_output_logs l
           join users w on w.id = l.worker_id
           join production_orders o on o.id = l.order_id
          where l.id = $1
          for update of l`,
        [id],
        db,
      );
      if (!log) throw notFound('Work log');
      if (me.role === 'supervisor' && log.worker_supervisor_id !== me.id && log.assigned_to !== me.id) {
        throw forbidden('You can only review logs from workers on your own line');
      }
      if (me.role === 'dept_head' && (!me.department_id || log.department_id !== me.department_id)) {
        throw forbidden('You can only review logs from your own department');
      }
      if (log.worker_id === me.id) throw forbidden('You cannot review your own work log');
      if (log.approval_status !== 'pending') {
        throw conflict(`Only logs waiting for review can be approved or rejected (this one is "${log.approval_status}")`);
      }

      const approve = body.decision === 'approve';
      await db.query(
        `update work_and_output_logs
            set approval_status = $1, reviewed_by = $2, reviewed_at = now(), rejection_reason = $3
          where id = $4`,
        [approve ? 'approved' : 'rejected', me.id, approve ? null : body.rejection_reason, id],
      );
      if (log.task_id) {
        await db.query('update production_tasks set status = $1 where id = $2', [approve ? 'approved' : 'rejected', log.task_id]);
      }
      await audit(db, req, approve ? 'log.approve' : 'log.reject', 'work_and_output_logs', id, {
        batch_code: log.batch_code,
        worker_id: log.worker_id,
        units_submitted: log.units_submitted,
        hours_worked: log.hours_worked,
        ...(approve ? {} : { rejection_reason: body.rejection_reason }),
      });
      return one(`${LOG_SELECT} where l.id = $1`, [id], db);
    });
    res.json({ log });
  }),
);
