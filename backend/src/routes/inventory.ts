import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { one, query, Where, withTx } from '../db';
import { ah, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import type { AuthUser } from '../lib/roles';
import {
  MATERIAL_REQUEST_TRANSITIONS,
  assertRange,
  assertTransition,
  audit,
  diff,
  zDate,
  zId,
  zLimit,
  zNote,
  zQueryBool,
} from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';

export const inventoryRouter = Router();

const zQty = z
  .number()
  .positive('Quantity must be greater than zero')
  .max(1_000_000_000)
  .refine((n) => Math.round(n * 1000) === n * 1000, 'At most 3 decimal places');

const ITEM_SELECT = `
  select i.id, i.name, i.type, i.product_id, p.sku_code, p.name as product_name, i.current_qty, i.reorder_level,
         i.unit, (i.current_qty <= i.reorder_level) as is_low, i.created_at, i.updated_at,
         coalesce((select sum(mr.quantity) from material_requests mr
                    where mr.item_id = i.id and mr.status in ('pending','approved')), 0) as requested_qty
    from inventory_items i
    left join products_skus p on p.id = i.product_id`;

// ------------------------------------------------------------------ items

inventoryRouter.get(
  '/items',
  requireRole('inventory_manager', 'admin', 'plant_manager', 'dept_head', 'supervisor'),
  ah(async (req, res) => {
    const q = z
      .object({
        type: z.enum(['raw_material', 'finished_good']).optional(),
        low_stock: zQueryBool.optional(),
        search: z.string().trim().max(100).optional(),
      })
      .parse(req.query);
    const w = new Where();
    w.maybe('i.type = ?', q.type).maybe('i.name ilike ?', q.search ? `%${q.search}%` : undefined);
    if (q.low_stock) w.add('i.current_qty <= i.reorder_level');
    const rows = await query(`${ITEM_SELECT} ${w.sql} order by i.type desc, (i.current_qty <= i.reorder_level) desc, i.name`, w.params);
    res.json({ items: rows });
  }),
);

const itemSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    type: z.literal('raw_material', { error: 'Finished goods are created automatically with each product SKU' }),
    unit: z.string().trim().min(1).max(20),
    reorder_level: z.number().min(0, 'Reorder level cannot be negative').max(1_000_000_000),
    opening_qty: z.number().min(0, 'Opening quantity cannot be negative').max(1_000_000_000).default(0),
  })
  .strict();

inventoryRouter.post(
  '/items',
  requireRole('inventory_manager', 'admin'),
  ah(async (req, res) => {
    const body = itemSchema.parse(req.body);
    const item = await withTx(async (db) => {
      const row = await one<{ id: string }>(
        `insert into inventory_items (name, type, unit, reorder_level, current_qty) values ($1,$2,$3,$4,$5) returning id`,
        [body.name, body.type, body.unit, body.reorder_level, body.opening_qty],
        db,
      );
      if (body.opening_qty > 0) {
        await db.query(
          `insert into stock_movements (item_id, movement_type, quantity, reason, notes, recorded_by)
           values ($1, 'in', $2, 'adjustment', 'Opening balance', $3)`,
          [row!.id, body.opening_qty, req.user!.id],
        );
      }
      await audit(db, req, 'inventory.item_create', 'inventory_items', row!.id, body);
      return one(`${ITEM_SELECT} where i.id = $1`, [row!.id], db);
    });
    res.status(201).json({ item });
  }),
);

const itemPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    unit: z.string().trim().min(1).max(20).optional(),
    reorder_level: z.number().min(0, 'Reorder level cannot be negative').max(1_000_000_000).optional(),
  })
  .strict();

inventoryRouter.patch(
  '/items/:id',
  requireRole('inventory_manager', 'admin'),
  ah(async (req, res) => {
    const id = zId.parse(req.params.id);
    const body = itemPatchSchema.parse(req.body);
    const item = await withTx(async (db) => {
      const before = await one<any>('select * from inventory_items where id = $1 for update', [id], db);
      if (!before) throw notFound('Inventory item');
      const next = { ...before, ...body };
      await db.query('update inventory_items set name = $1, unit = $2, reorder_level = $3 where id = $4', [
        next.name,
        next.unit,
        next.reorder_level,
        id,
      ]);
      await audit(db, req, 'inventory.item_update', 'inventory_items', id, { changes: diff(before, next) });
      return one(`${ITEM_SELECT} where i.id = $1`, [id], db);
    });
    res.json({ item });
  }),
);

// ------------------------------------------------------------------ stock movements (ledger)

const MOVEMENT_SELECT = `
  select m.id, m.item_id, i.name as item_name, i.type as item_type, i.unit, m.movement_type, m.quantity, m.reason,
         m.reference_batch, m.material_request_id, m.qc_inspection_id, m.notes, m.recorded_by,
         u.full_name as recorded_by_name, m.created_at
    from stock_movements m
    join inventory_items i on i.id = m.item_id
    join users u on u.id = m.recorded_by`;

inventoryRouter.get(
  '/movements',
  requireRole('inventory_manager', 'admin', 'plant_manager'),
  ah(async (req, res) => {
    const q = z
      .object({
        item_id: zId.optional(),
        item_type: z.enum(['raw_material', 'finished_good']).optional(),
        movement_type: z.enum(['in', 'out']).optional(),
        reason: z.enum(['supplier_receipt', 'qc_receipt', 'issue_to_line', 'dispatch', 'adjustment']).optional(),
        reference_batch: z.string().trim().max(60).optional(),
        from: zDate.optional(),
        to: zDate.optional(),
        limit: zLimit,
      })
      .parse(req.query);
    assertRange(q.from, q.to);
    const w = new Where();
    w.maybe('m.item_id = ?', q.item_id)
      .maybe('i.type = ?', q.item_type)
      .maybe('m.movement_type = ?', q.movement_type)
      .maybe('m.reason = ?', q.reason)
      .maybe('m.reference_batch ilike ?', q.reference_batch ? `%${q.reference_batch}%` : undefined)
      .maybe(`(m.created_at at time zone '${config.timezone}')::date >= ?`, q.from)
      .maybe(`(m.created_at at time zone '${config.timezone}')::date <= ?`, q.to);
    const rows = await query(`${MOVEMENT_SELECT} ${w.sql} order by m.created_at desc limit ${w.param(q.limit)}`, w.params);
    res.json({ items: rows });
  }),
);

const movementSchema = z
  .object({
    item_id: zId,
    movement_type: z.enum(['in', 'out']),
    quantity: zQty,
    reason: z.enum(['supplier_receipt', 'dispatch', 'adjustment'], {
      error: 'Reason must be supplier_receipt, dispatch or adjustment (issues and QC receipts are recorded automatically)',
    }),
    reference_batch: z.string().trim().max(60).nullish().transform((v) => v || null),
    notes: zNote(500),
  })
  .strict()
  .refine((b) => b.reason !== 'supplier_receipt' || b.movement_type === 'in', {
    message: 'A supplier receipt is always stock in',
    path: ['movement_type'],
  })
  .refine((b) => b.reason !== 'dispatch' || b.movement_type === 'out', {
    message: 'A dispatch is always stock out',
    path: ['movement_type'],
  })
  .refine((b) => b.reason !== 'adjustment' || (b.notes?.length ?? 0) >= 3, {
    message: 'Explain the reason for a stock adjustment in the notes',
    path: ['notes'],
  });

inventoryRouter.post(
  '/movements',
  requireRole('inventory_manager', 'admin'),
  ah(async (req, res) => {
    const body = movementSchema.parse(req.body);
    const movement = await withTx(async (db) => {
      const item = await one<any>('select * from inventory_items where id = $1 for update', [body.item_id], db);
      if (!item) throw notFound('Inventory item');
      if (body.reason === 'supplier_receipt' && item.type !== 'raw_material') {
        throw badRequest('Supplier receipts are for raw materials. Finished goods arrive from QC automatically.');
      }
      if (body.reason === 'dispatch' && item.type !== 'finished_good') {
        throw badRequest('Only finished goods can be dispatched. Raw materials are issued through material requests.');
      }
      const delta = body.movement_type === 'in' ? body.quantity : -body.quantity;
      if (item.current_qty + delta < 0) {
        throw conflict(`Insufficient stock: only ${item.current_qty} ${item.unit} of ${item.name} available`);
      }
      await db.query('update inventory_items set current_qty = current_qty + $1 where id = $2', [delta, item.id]);
      const row = await one<{ id: string }>(
        `insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, notes, recorded_by)
         values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [item.id, body.movement_type, body.quantity, body.reason, body.reference_batch, body.notes, req.user!.id],
        db,
      );
      await audit(db, req, `inventory.${body.reason}`, 'stock_movements', row!.id, {
        item: item.name,
        movement_type: body.movement_type,
        quantity: body.quantity,
        reference_batch: body.reference_batch,
        balance_after: Math.round((item.current_qty + delta) * 1000) / 1000,
      });
      return one(`${MOVEMENT_SELECT} where m.id = $1`, [row!.id], db);
    });
    res.status(201).json({ movement });
  }),
);

// ------------------------------------------------------------------ raw material requests

const REQUEST_SELECT = `
  select mr.id, mr.order_id, o.batch_code, o.department_id, d.name as department_name, mr.item_id,
         i.name as item_name, i.unit, i.current_qty as item_stock, mr.requested_by, u.full_name as requested_by_name,
         u.line_name, mr.quantity, mr.status, mr.notes, mr.reviewed_by, r.full_name as reviewed_by_name,
         mr.reviewed_at, mr.decision_reason, mr.created_at, mr.updated_at
    from material_requests mr
    join production_orders o on o.id = mr.order_id
    join departments d on d.id = o.department_id
    join inventory_items i on i.id = mr.item_id
    join users u on u.id = mr.requested_by
    left join users r on r.id = mr.reviewed_by`;

function applyRequestScope(w: Where, me: AuthUser) {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
    case 'inventory_manager':
      return;
    case 'dept_head':
      w.add('o.department_id = ?', me.department_id);
      return;
    case 'supervisor':
      w.add('(mr.requested_by = ? or o.assigned_to = ?)', me.id, me.id);
      return;
    default:
      throw forbidden('Your role does not have access to material requests');
  }
}

inventoryRouter.get(
  '/requests',
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = z
      .object({
        status: z.enum(['pending', 'approved', 'issued', 'rejected']).optional(),
        open: z.enum(['true']).optional(),
        order_id: zId.optional(),
        limit: zLimit,
      })
      .parse(req.query);
    const w = new Where();
    applyRequestScope(w, me);
    w.maybe('mr.status = ?', q.status).maybe('mr.order_id = ?', q.order_id);
    if (q.open) w.add(`mr.status in ('pending','approved')`);
    const rows = await query(
      `${REQUEST_SELECT} ${w.sql}
       order by case mr.status when 'pending' then 0 when 'approved' then 1 else 2 end, mr.created_at desc
       limit ${w.param(q.limit)}`,
      w.params,
    );
    res.json({ items: rows });
  }),
);

const requestSchema = z
  .object({
    order_id: zId,
    item_id: zId,
    quantity: zQty,
    notes: zNote(500),
  })
  .strict();

inventoryRouter.post(
  '/requests',
  requireRole('supervisor', 'dept_head', 'admin'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const body = requestSchema.parse(req.body);
    const request = await withTx(async (db) => {
      const order = await one<any>('select * from production_orders where id = $1', [body.order_id], db);
      if (!order) throw notFound('Production order');
      if (me.role === 'supervisor' && order.assigned_to !== me.id) throw forbidden('This production order is not assigned to you');
      if (me.role === 'dept_head' && order.department_id !== me.department_id) {
        throw forbidden('You can only request materials for your own department');
      }
      if (['completed', 'cancelled'].includes(order.status)) throw conflict(`Order ${order.batch_code} is ${order.status}`);
      const item = await one<any>('select type, name from inventory_items where id = $1', [body.item_id], db);
      if (!item) throw notFound('Inventory item');
      if (item.type !== 'raw_material') throw badRequest('Only raw materials can be requested for production');

      const row = await one<{ id: string }>(
        `insert into material_requests (order_id, item_id, requested_by, quantity, notes) values ($1,$2,$3,$4,$5) returning id`,
        [body.order_id, body.item_id, me.id, body.quantity, body.notes],
        db,
      );
      await audit(db, req, 'material.request', 'material_requests', row!.id, {
        batch_code: order.batch_code,
        item: item.name,
        quantity: body.quantity,
      });
      return one(`${REQUEST_SELECT} where mr.id = $1`, [row!.id], db);
    });
    res.status(201).json({ request });
  }),
);

const decisionSchema = z
  .object({
    decision: z.enum(['approve', 'issue', 'reject']),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((b) => b.decision !== 'reject' || (b.reason?.length ?? 0) >= 3, {
    message: 'A reason is required when rejecting a request',
    path: ['reason'],
  });

inventoryRouter.post(
  '/requests/:id/decision',
  requireRole('inventory_manager', 'admin'),
  ah(async (req, res) => {
    const id = zId.parse(req.params.id);
    const body = decisionSchema.parse(req.body);
    const target = { approve: 'approved', issue: 'issued', reject: 'rejected' }[body.decision];
    const request = await withTx(async (db) => {
      const mr = await one<any>(
        `select mr.*, o.batch_code from material_requests mr join production_orders o on o.id = mr.order_id
          where mr.id = $1 for update of mr`,
        [id],
        db,
      );
      if (!mr) throw notFound('Material request');
      assertTransition(MATERIAL_REQUEST_TRANSITIONS, mr.status, target, 'material request');

      if (target === 'issued') {
        const item = await one<any>('select * from inventory_items where id = $1 for update', [mr.item_id], db);
        if (item.current_qty < mr.quantity) {
          throw conflict(`Insufficient stock to issue: ${item.current_qty} ${item.unit} of ${item.name} available, ${mr.quantity} requested`);
        }
        await db.query('update inventory_items set current_qty = current_qty - $1 where id = $2', [mr.quantity, item.id]);
        await db.query(
          `insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, material_request_id, notes, recorded_by)
           values ($1, 'out', $2, 'issue_to_line', $3, $4, $5, $6)`,
          [item.id, mr.quantity, mr.batch_code, mr.id, body.reason ?? null, req.user!.id],
        );
      }
      await db.query(
        `update material_requests set status = $1, reviewed_by = $2, reviewed_at = now(), decision_reason = $3 where id = $4`,
        [target, req.user!.id, body.reason ?? null, id],
      );
      await audit(db, req, `material.${body.decision}`, 'material_requests', id, {
        batch_code: mr.batch_code,
        quantity: mr.quantity,
        ...(body.reason ? { reason: body.reason } : {}),
      });
      return one(`${REQUEST_SELECT} where mr.id = $1`, [id], db);
    });
    res.json({ request });
  }),
);
