import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { one, query, Where, withTx } from '../db';
import { ah, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import type { AuthUser } from '../lib/roles';
import { assertRange, audit, zDate, zId, zLimit, zNote } from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';
import { LOG_SELECT } from './logs';

export const qcRouter = Router();

export const DEFECT_REASONS = [
  'Packaging tear',
  'Size mismatch',
  'Surface damage',
  'Surface scratch',
  'Weld porosity',
  'Paint run',
  'Burr on edge',
  'Loose fastener',
  'Wrong labelling',
  'Other',
];

const INSPECTION_SELECT = `
  select qi.id, qi.log_id, qi.batch_code, qi.inspector_id, ins.full_name as inspector_name,
         qi.passed_qty, qi.defect_qty, qi.defect_reason, qi.qc_status, qi.notes, qi.inspected_at,
         l.units_submitted, l.work_date, l.worker_id, w.full_name as worker_name, w.line_name,
         o.id as order_id, o.department_id, d.name as department_name, p.sku_code, p.name as product_name, p.unit_name
    from qc_inspections qi
    join users ins on ins.id = qi.inspector_id
    join work_and_output_logs l on l.id = qi.log_id
    join users w on w.id = l.worker_id
    join production_orders o on o.id = l.order_id
    join departments d on d.id = o.department_id
    join products_skus p on p.id = o.product_id`;

function applyInspectionScope(w: Where, me: AuthUser) {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
    case 'qc_inspector':
    case 'inventory_manager':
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
    default:
      throw forbidden('Your role does not have access to QC inspections');
  }
}

qcRouter.get('/defect-reasons', (_req, res) => {
  res.json({ items: DEFECT_REASONS });
});

/** Supervisor-approved output waiting for inspection (including batches held for rework). */
qcRouter.get(
  '/queue',
  requireRole('qc_inspector', 'admin', 'plant_manager'),
  ah(async (req, res) => {
    const q = z
      .object({ batch_code: z.string().trim().max(60).optional(), department_id: zId.optional(), limit: zLimit })
      .parse(req.query);
    const w = new Where();
    w.add(`l.approval_status = 'approved'`).add(`(l.qc_status is null or l.qc_status = 'rework')`);
    w.maybe('o.batch_code ilike ?', q.batch_code ? `%${q.batch_code}%` : undefined).maybe('o.department_id = ?', q.department_id);
    const rows = await query(
      `select x.*, last.notes as last_qc_notes, last.inspected_at as last_inspected_at
         from (${LOG_SELECT} ${w.sql}) x
         left join lateral (select qi.notes, qi.inspected_at from qc_inspections qi
                             where qi.log_id = x.id order by qi.inspected_at desc limit 1) last on true
        order by x.qc_status nulls first, x.reviewed_at
        limit ${w.param(q.limit)}`,
      w.params,
    );
    res.json({ items: rows });
  }),
);

const listQuery = z.object({
  from: zDate.optional(),
  to: zDate.optional(),
  qc_status: z.enum(['passed', 'rework', 'rejected']).optional(),
  batch_code: z.string().trim().max(60).optional(),
  inspector_id: zId.optional(),
  department_id: zId.optional(),
  log_id: zId.optional(),
  limit: zLimit,
});

qcRouter.get(
  '/inspections',
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = listQuery.parse(req.query);
    assertRange(q.from, q.to);
    const w = new Where();
    applyInspectionScope(w, me);
    w.maybe(`(qi.inspected_at at time zone '${config.timezone}')::date >= ?`, q.from)
      .maybe(`(qi.inspected_at at time zone '${config.timezone}')::date <= ?`, q.to)
      .maybe('qi.qc_status = ?', q.qc_status)
      .maybe('qi.batch_code ilike ?', q.batch_code ? `%${q.batch_code}%` : undefined)
      .maybe('qi.inspector_id = ?', q.inspector_id)
      .maybe('o.department_id = ?', q.department_id)
      .maybe('qi.log_id = ?', q.log_id);
    const rows = await query(`${INSPECTION_SELECT} ${w.sql} order by qi.inspected_at desc limit ${w.param(q.limit)}`, w.params);
    res.json({ items: rows });
  }),
);

const inspectSchema = z
  .object({
    log_id: zId,
    passed_qty: z.number().int('Must be a whole number').min(0, 'Passed units cannot be negative'),
    defect_qty: z.number().int('Must be a whole number').min(0, 'Defective units cannot be negative'),
    defect_reason: z.string().trim().max(200).optional(),
    qc_status: z.enum(['passed', 'rework', 'rejected']),
    notes: zNote(),
  })
  .strict()
  .refine((b) => b.defect_qty === 0 || (b.defect_reason?.length ?? 0) >= 3, {
    message: 'A defect reason is required when defective units are recorded',
    path: ['defect_reason'],
  })
  .refine((b) => b.qc_status !== 'rejected' || b.passed_qty === 0, {
    message: 'A rejected batch cannot have passed units',
    path: ['passed_qty'],
  })
  .refine((b) => b.qc_status !== 'passed' || b.passed_qty > 0, {
    message: 'A passed batch must have at least one passed unit',
    path: ['passed_qty'],
  });

qcRouter.post(
  '/inspections',
  requireRole('qc_inspector', 'admin'),
  ah(async (req, res) => {
    const body = inspectSchema.parse(req.body);
    const result = await withTx(async (db) => {
      const log = await one<any>(
        `select l.*, o.batch_code, o.product_id, o.target_qty, o.status as order_status, o.id as order_id
           from work_and_output_logs l join production_orders o on o.id = l.order_id
          where l.id = $1 for update of l`,
        [body.log_id],
        db,
      );
      if (!log) throw notFound('Work log');
      if (log.approval_status !== 'approved') {
        throw conflict('Only output approved by the line supervisor can be inspected');
      }
      if (log.qc_status === 'passed' || log.qc_status === 'rejected') {
        throw conflict(`This batch output was already inspected (${log.qc_status})`);
      }
      if (body.passed_qty + body.defect_qty !== log.units_submitted) {
        throw badRequest(
          `Passed (${body.passed_qty}) + defective (${body.defect_qty}) must equal the ${log.units_submitted} units submitted`,
        );
      }

      const insp = await one<{ id: string }>(
        `insert into qc_inspections (log_id, batch_code, inspector_id, passed_qty, defect_qty, defect_reason, qc_status, notes)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [log.id, log.batch_code, req.user!.id, body.passed_qty, body.defect_qty,
         body.defect_qty > 0 || body.qc_status !== 'passed' ? body.defect_reason ?? null : null, body.qc_status, body.notes],
        db,
      );
      await db.query('update work_and_output_logs set qc_status = $1 where id = $2', [body.qc_status, log.id]);
      if (log.task_id) await db.query('update production_tasks set status = $1 where id = $2', [`qc_${body.qc_status}`, log.task_id]);
      await audit(db, req, `qc.${body.qc_status}`, 'qc_inspections', insp!.id, {
        batch_code: log.batch_code,
        log_id: log.id,
        passed_qty: body.passed_qty,
        defect_qty: body.defect_qty,
        defect_reason: body.defect_reason ?? null,
      });

      let stockReceived = 0;
      let orderCompleted = false;
      if (body.qc_status === 'passed') {
        // Only QC-passed units enter finished-goods stock, automatically.
        let fg = await one<{ id: string }>(
          `select id from inventory_items where product_id = $1 and type = 'finished_good' for update`,
          [log.product_id],
          db,
        );
        if (!fg) {
          fg = await one<{ id: string }>(
            `insert into inventory_items (name, type, product_id, unit)
             select name || ' (FG)', 'finished_good', id, unit_name from products_skus where id = $1 returning id`,
            [log.product_id],
            db,
          );
        }
        await db.query('update inventory_items set current_qty = current_qty + $1 where id = $2', [body.passed_qty, fg!.id]);
        const mv = await one<{ id: string }>(
          `insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, qc_inspection_id, notes, recorded_by)
           values ($1, 'in', $2, 'qc_receipt', $3, $4, 'Auto-received from QC', $5) returning id`,
          [fg!.id, body.passed_qty, log.batch_code, insp!.id, req.user!.id],
          db,
        );
        await audit(db, req, 'inventory.qc_receipt', 'stock_movements', mv!.id, {
          batch_code: log.batch_code,
          quantity: body.passed_qty,
        });
        stockReceived = body.passed_qty;

        // Close the order once QC-passed output reaches its target.
        const total = await one<{ passed: number }>(
          `select coalesce(sum(qi.passed_qty), 0)::int as passed
             from qc_inspections qi join work_and_output_logs l on l.id = qi.log_id
            where l.order_id = $1 and qi.qc_status = 'passed'`,
          [log.order_id],
          db,
        );
        if (log.order_status === 'in_progress' && total!.passed >= log.target_qty) {
          await db.query(`update production_orders set status = 'completed', completed_at = now() where id = $1`, [log.order_id]);
          await audit(db, req, 'order.completed', 'production_orders', log.order_id, {
            batch_code: log.batch_code,
            reason: `QC-passed output (${total!.passed}) reached target (${log.target_qty})`,
          });
          orderCompleted = true;
        }
      }
      const inspection = await one(`${INSPECTION_SELECT} where qi.id = $1`, [insp!.id], db);
      return { inspection, stock_received: stockReceived, order_completed: orderCompleted };
    });
    res.status(201).json(result);
  }),
);
