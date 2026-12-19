import { Router } from 'express';
import { z } from 'zod';
import { one, query, withTx } from '../db';
import { ah, badRequest, conflict, notFound } from '../lib/errors';
import { audit, diff, zId, zNote, zQueryBool } from '../lib/util';
import { requireRole } from '../middleware/auth';

/**
 * Factory master data: departments, production lines, products/SKUs.
 * Everyone signed in can read it (dropdowns, labels); only Admin can change it.
 */
export const orgRouter = Router();

// ------------------------------------------------------------------ departments

const DEPT_SELECT = `
  select d.id, d.name, d.description, d.head_user_id, h.full_name as head_name, d.created_at, d.updated_at,
         (select count(*) from production_lines l where l.department_id = d.id and l.is_active)::int as line_count,
         (select count(*) from users u where u.department_id = d.id and u.is_active)::int as user_count,
         (select count(*) from users u where u.department_id = d.id and u.is_active and u.role = 'worker')::int as worker_count
    from departments d
    left join users h on h.id = d.head_user_id`;

orgRouter.get(
  '/departments',
  ah(async (_req, res) => {
    res.json({ items: await query(`${DEPT_SELECT} order by d.name`) });
  }),
);

const deptSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: zNote(500),
  })
  .strict();

orgRouter.post(
  '/departments',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = deptSchema.parse(req.body);
    const dept = await withTx(async (db) => {
      const row = await one<{ id: string }>(
        'insert into departments (name, description) values ($1, $2) returning id',
        [body.name, body.description],
        db,
      );
      await audit(db, req, 'department.create', 'departments', row!.id, body);
      return one(`${DEPT_SELECT} where d.id = $1`, [row!.id], db);
    });
    res.status(201).json({ department: dept });
  }),
);

const deptPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: zNote(500).optional(),
    head_user_id: zId.nullable().optional(),
  })
  .strict();

orgRouter.patch(
  '/departments/:id',
  requireRole('admin'),
  ah(async (req, res) => {
    const id = zId.parse(req.params.id);
    const body = deptPatchSchema.parse(req.body);
    const dept = await withTx(async (db) => {
      const before = await one<any>('select * from departments where id = $1 for update', [id], db);
      if (!before) throw notFound('Department');
      if (body.head_user_id) {
        const head = await one<{ role: string; is_active: boolean; department_id: string | null }>(
          'select role, is_active, department_id from users where id = $1',
          [body.head_user_id],
          db,
        );
        if (!head || !head.is_active || head.role !== 'dept_head') {
          throw badRequest('Department head must be an active user with the Department Head role');
        }
        if (head.department_id !== id) {
          // move the head into this department and free their previous department
          const team = await one<{ n: number }>(
            `select count(*)::int as n from users where supervisor_id = $1 and is_active`,
            [body.head_user_id],
            db,
          );
          if (team && team.n > 0) throw conflict('This department head still has supervisors reporting to them in another department');
          await db.query('update departments set head_user_id = null where head_user_id = $1', [body.head_user_id]);
          await db.query('update users set department_id = $1 where id = $2', [id, body.head_user_id]);
        }
      }
      const next = { ...before, ...body };
      await db.query('update departments set name = $1, description = $2, head_user_id = $3 where id = $4', [
        next.name,
        next.description,
        next.head_user_id,
        id,
      ]);
      await audit(db, req, 'department.update', 'departments', id, { changes: diff(before, next) });
      return one(`${DEPT_SELECT} where d.id = $1`, [id], db);
    });
    res.json({ department: dept });
  }),
);

// ------------------------------------------------------------------ production lines

const LINE_SELECT = `
  select l.id, l.name, l.department_id, d.name as department_name, l.is_active, l.created_at,
         (select string_agg(u.full_name, ', ' order by u.full_name) from users u
           where u.line_name = l.name and u.role = 'supervisor' and u.is_active) as supervisors,
         (select count(*) from users u where u.line_name = l.name and u.role = 'worker' and u.is_active)::int as worker_count
    from production_lines l
    join departments d on d.id = l.department_id`;

orgRouter.get(
  '/lines',
  ah(async (req, res) => {
    const q = z.object({ department_id: zId.optional() }).parse(req.query);
    const rows = q.department_id
      ? await query(`${LINE_SELECT} where l.department_id = $1 order by l.name`, [q.department_id])
      : await query(`${LINE_SELECT} order by d.name, l.name`);
    res.json({ items: rows });
  }),
);

const lineSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    department_id: zId,
  })
  .strict();

orgRouter.post(
  '/lines',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = lineSchema.parse(req.body);
    const line = await withTx(async (db) => {
      const row = await one<{ id: string }>(
        'insert into production_lines (name, department_id) values ($1, $2) returning id',
        [body.name, body.department_id],
        db,
      );
      await audit(db, req, 'line.create', 'production_lines', row!.id, body);
      return one(`${LINE_SELECT} where l.id = $1`, [row!.id], db);
    });
    res.status(201).json({ line });
  }),
);

const linePatchSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    department_id: zId.optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

orgRouter.patch(
  '/lines/:id',
  requireRole('admin'),
  ah(async (req, res) => {
    const id = zId.parse(req.params.id);
    const body = linePatchSchema.parse(req.body);
    const line = await withTx(async (db) => {
      const before = await one<any>('select * from production_lines where id = $1 for update', [id], db);
      if (!before) throw notFound('Production line');
      if (body.department_id && body.department_id !== before.department_id) {
        const staffed = await one<{ n: number }>('select count(*)::int as n from users where line_name = $1', [before.name], db);
        if (staffed && staffed.n > 0) throw conflict('Move or reassign the people on this line before moving it to another department');
      }
      const next = { ...before, ...body };
      // users.line_name follows a rename via ON UPDATE CASCADE
      await db.query('update production_lines set name = $1, department_id = $2, is_active = $3 where id = $4', [
        next.name,
        next.department_id,
        next.is_active,
        id,
      ]);
      await audit(db, req, 'line.update', 'production_lines', id, { changes: diff(before, next) });
      return one(`${LINE_SELECT} where l.id = $1`, [id], db);
    });
    res.json({ line });
  }),
);

// ------------------------------------------------------------------ products / SKUs

const PRODUCT_SELECT = `
  select p.*, i.id as finished_good_item_id, coalesce(i.current_qty, 0) as finished_good_qty
    from products_skus p
    left join inventory_items i on i.product_id = p.id and i.type = 'finished_good'`;

orgRouter.get(
  '/products',
  ah(async (req, res) => {
    const q = z.object({ is_active: zQueryBool.optional() }).parse(req.query);
    const rows =
      q.is_active === undefined
        ? await query(`${PRODUCT_SELECT} order by p.sku_code`)
        : await query(`${PRODUCT_SELECT} where p.is_active = $1 order by p.sku_code`, [q.is_active]);
    res.json({ items: rows });
  }),
);

const productSchema = z
  .object({
    sku_code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-]{2,31}$/, 'SKU code: 3–32 characters, letters, digits and dashes'),
    name: z.string().trim().min(2).max(120),
    unit_name: z.string().trim().min(1).max(20).default('pcs'),
    default_daily_target: z.number().int().min(0).max(1_000_000),
  })
  .strict();

orgRouter.post(
  '/products',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = productSchema.parse(req.body);
    const product = await withTx(async (db) => {
      const row = await one<{ id: string }>(
        `insert into products_skus (sku_code, name, unit_name, default_daily_target) values ($1,$2,$3,$4) returning id`,
        [body.sku_code, body.name, body.unit_name, body.default_daily_target],
        db,
      );
      // every product gets a finished-goods stock item that QC-passed units flow into
      await db.query(
        `insert into inventory_items (name, type, product_id, unit, reorder_level) values ($1, 'finished_good', $2, $3, 0)`,
        [`${body.name} (FG)`, row!.id, body.unit_name],
      );
      await audit(db, req, 'product.create', 'products_skus', row!.id, body);
      return one(`${PRODUCT_SELECT} where p.id = $1`, [row!.id], db);
    });
    res.status(201).json({ product });
  }),
);

const productPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    unit_name: z.string().trim().min(1).max(20).optional(),
    default_daily_target: z.number().int().min(0).max(1_000_000).optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

orgRouter.patch(
  '/products/:id',
  requireRole('admin'),
  ah(async (req, res) => {
    const id = zId.parse(req.params.id);
    const body = productPatchSchema.parse(req.body);
    const product = await withTx(async (db) => {
      const before = await one<any>('select * from products_skus where id = $1 for update', [id], db);
      if (!before) throw notFound('Product');
      const next = { ...before, ...body };
      await db.query(
        'update products_skus set name=$1, unit_name=$2, default_daily_target=$3, is_active=$4 where id=$5',
        [next.name, next.unit_name, next.default_daily_target, next.is_active, id],
      );
      await audit(db, req, 'product.update', 'products_skus', id, { changes: diff(before, next) });
      return one(`${PRODUCT_SELECT} where p.id = $1`, [id], db);
    });
    res.json({ product });
  }),
);
