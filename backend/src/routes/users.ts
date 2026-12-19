import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { type Db, one, query, Where, withTx } from '../db';
import { ah, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { ROLES, type AuthUser, type Role } from '../lib/roles';
import { audit, diff, zId, zLimit, zQueryBool } from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';

export const usersRouter = Router();

const USER_SELECT = `
  select u.id, u.full_name, u.email, u.role, u.department_id, d.name as department_name,
         u.line_name, u.supervisor_id, s.full_name as supervisor_name, u.shift_name,
         u.employee_code, u.is_active, u.last_login_at, u.created_at, u.updated_at
    from users u
    left join departments d on d.id = u.department_id
    left join users s on s.id = u.supervisor_id`;

const SHIFTS = ['morning', 'evening', 'night'] as const;
const DEPARTMENT_ROLES: Role[] = ['worker', 'supervisor', 'dept_head'];

const zPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(200)
  .regex(/[A-Za-z]/, 'Password must include a letter')
  .regex(/\d/, 'Password must include a number');

/** Restrict a user query to what the caller may see. */
function applyUserScope(w: Where, me: AuthUser) {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
    case 'hr':
      return;
    case 'dept_head':
      w.add('u.department_id = ?', me.department_id);
      return;
    case 'supervisor':
      w.add('u.supervisor_id = ?', me.id);
      return;
    default:
      throw forbidden();
  }
}

function canSeeUser(me: AuthUser, target: { id: string; department_id: string | null; supervisor_id: string | null }) {
  if (me.id === target.id) return true;
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
    case 'hr':
      return true;
    case 'dept_head':
      return !!me.department_id && target.department_id === me.department_id;
    case 'supervisor':
      return target.supervisor_id === me.id;
    default:
      return false;
  }
}

const listQuery = z.object({
  role: z.enum(ROLES).optional(),
  department_id: zId.optional(),
  line_name: z.string().max(60).optional(),
  shift_name: z.enum(SHIFTS).optional(),
  is_active: zQueryBool.optional(),
  search: z.string().trim().max(100).optional(),
  limit: zLimit,
});

usersRouter.get(
  '/',
  requireRole('admin', 'plant_manager', 'hr', 'dept_head', 'supervisor'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = listQuery.parse(req.query);
    const w = new Where();
    applyUserScope(w, me);
    w.maybe('u.role = ?', q.role)
      .maybe('u.department_id = ?', q.department_id)
      .maybe('u.line_name = ?', q.line_name)
      .maybe('u.shift_name = ?', q.shift_name)
      .maybe('u.is_active = ?', q.is_active);
    if (q.search) {
      const term = `%${q.search}%`;
      w.add('(u.full_name ilike ? or u.email ilike ? or u.employee_code ilike ?)', term, term, term);
    }
    const rows = await query(`${USER_SELECT} ${w.sql} order by u.is_active desc, u.full_name limit ${w.param(q.limit)}`, w.params);
    res.json({ items: rows });
  }),
);

/** Maintenance technicians that escalations can be assigned to. */
usersRouter.get(
  '/maintenance-techs',
  requireRole('admin', 'plant_manager', 'dept_head', 'supervisor', 'maintenance'),
  ah(async (_req, res) => {
    const rows = await query(`${USER_SELECT} where u.role = 'maintenance' and u.is_active order by u.full_name`);
    res.json({ items: rows });
  }),
);

usersRouter.get(
  '/:id',
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const user = await one(`${USER_SELECT} where u.id = $1`, [id]);
    if (!user) throw notFound('User');
    if (!canSeeUser(me, user)) throw forbidden('You can only view users within your own scope');
    res.json({ user });
  }),
);

// ------------------------------------------------------------------ create / update

interface Placement {
  role: Role;
  department_id: string | null;
  line_name: string | null;
  supervisor_id: string | null;
}

/** Make sure role / department / line / supervisor fit together. */
async function validatePlacement(db: Db, p: Placement, userId?: string) {
  if (DEPARTMENT_ROLES.includes(p.role) && !p.department_id) {
    throw badRequest('Workers, supervisors and department heads must belong to a department');
  }
  if (p.department_id) {
    const dept = await one('select id from departments where id = $1', [p.department_id], db);
    if (!dept) throw badRequest('Department does not exist');
  }
  if (p.line_name) {
    if (!['worker', 'supervisor'].includes(p.role)) throw badRequest('Only workers and supervisors are assigned to a production line');
    const line = await one<{ department_id: string; is_active: boolean }>(
      'select department_id, is_active from production_lines where name = $1',
      [p.line_name],
      db,
    );
    if (!line) throw badRequest(`Production line "${p.line_name}" does not exist`);
    if (line.department_id !== p.department_id) throw badRequest('The production line belongs to a different department');
  }
  if (p.supervisor_id) {
    if (p.supervisor_id === userId) throw badRequest('A user cannot supervise themselves');
    const sup = await one<{ role: Role; is_active: boolean; department_id: string | null }>(
      'select role, is_active, department_id from users where id = $1',
      [p.supervisor_id],
      db,
    );
    if (!sup || !sup.is_active) throw badRequest('Supervisor must be an active user');
    const expected: Role | null = p.role === 'worker' ? 'supervisor' : p.role === 'supervisor' ? 'dept_head' : null;
    if (!expected) throw badRequest(`A ${p.role} does not report to a line supervisor`);
    if (sup.role !== expected) throw badRequest(`A ${p.role} must report to a ${expected === 'supervisor' ? 'line supervisor' : 'department head'}`);
    if (sup.department_id !== p.department_id) throw badRequest('Supervisor must be in the same department');
  }
}

const createSchema = z
  .object({
    full_name: z.string().trim().min(2).max(120),
    email: z.email({ error: 'Enter a valid email address' }).max(200).transform((e) => e.toLowerCase()),
    password: zPassword,
    role: z.enum(ROLES),
    department_id: zId.nullish().transform((v) => v ?? null),
    line_name: z.string().trim().max(60).nullish().transform((v) => v || null),
    supervisor_id: zId.nullish().transform((v) => v ?? null),
    shift_name: z.enum(SHIFTS).default('morning'),
    employee_code: z.string().trim().max(30).nullish().transform((v) => v || null),
  })
  .strict();

usersRouter.post(
  '/',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = createSchema.parse(req.body);
    const created = await withTx(async (db) => {
      await validatePlacement(db, body);
      const hash = await bcrypt.hash(body.password, 10);
      const row = await one<{ id: string }>(
        `insert into users (full_name, email, password_hash, role, department_id, line_name, supervisor_id, shift_name, employee_code)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [body.full_name, body.email, hash, body.role, body.department_id, body.line_name, body.supervisor_id, body.shift_name, body.employee_code],
        db,
      );
      const { password: _omit, ...safe } = body;
      await audit(db, req, 'user.create', 'users', row!.id, safe);
      return one(`${USER_SELECT} where u.id = $1`, [row!.id], db);
    });
    res.status(201).json({ user: created });
  }),
);

const adminPatchSchema = z
  .object({
    full_name: z.string().trim().min(2).max(120).optional(),
    email: z.email().max(200).transform((e) => e.toLowerCase()).optional(),
    password: zPassword.optional(),
    role: z.enum(ROLES).optional(),
    department_id: zId.nullable().optional(),
    line_name: z.string().trim().max(60).nullable().optional().transform((v) => (v === '' ? null : v)),
    supervisor_id: zId.nullable().optional(),
    shift_name: z.enum(SHIFTS).optional(),
    employee_code: z.string().trim().max(30).nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

const DEPT_HEAD_FIELDS = new Set(['shift_name', 'line_name', 'supervisor_id']);

usersRouter.patch(
  '/:id',
  requireRole('admin', 'dept_head'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = adminPatchSchema.parse(req.body);

    if (me.role === 'dept_head') {
      const extra = Object.keys(body).filter((k) => !DEPT_HEAD_FIELDS.has(k));
      if (extra.length) throw forbidden(`Department heads can only change shift, line and supervisor (not: ${extra.join(', ')})`);
    }

    const updated = await withTx(async (db) => {
      const before = await one<any>('select * from users where id = $1 for update', [id], db);
      if (!before) throw notFound('User');

      if (me.role === 'dept_head') {
        if (!me.department_id || before.department_id !== me.department_id) {
          throw forbidden('You can only manage users in your own department');
        }
        if (!['worker', 'supervisor'].includes(before.role)) {
          throw forbidden('Department heads can only manage workers and supervisors');
        }
      }
      if (id === me.id && (body.role !== undefined || body.is_active === false)) {
        throw conflict('You cannot change your own role or deactivate your own account');
      }

      const next = { ...before, ...body };
      // Changing department without a new line/supervisor clears them.
      if (body.department_id !== undefined && body.department_id !== before.department_id) {
        if (body.line_name === undefined) next.line_name = null;
        if (body.supervisor_id === undefined) next.supervisor_id = null;
      }
      // A role change resets reporting line unless a new one is supplied.
      if (body.role !== undefined && body.role !== before.role) {
        if (body.supervisor_id === undefined) next.supervisor_id = null;
        if (!['worker', 'supervisor'].includes(body.role) && body.line_name === undefined) next.line_name = null;
      }
      await validatePlacement(db, next, id);

      // Integrity: a supervisor who still leads active workers cannot be demoted / deactivated.
      const losingSupervision =
        before.role === 'supervisor' && (next.role !== 'supervisor' || next.is_active === false);
      if (losingSupervision) {
        const team = await one<{ n: number }>(
          `select count(*)::int as n from users where supervisor_id = $1 and is_active`,
          [id],
          db,
        );
        if (team && team.n > 0) throw conflict(`Reassign this supervisor's ${team.n} active worker(s) before changing their role or deactivating them`);
      }

      const hash = body.password ? await bcrypt.hash(body.password, 10) : before.password_hash;
      await db.query(
        `update users set full_name=$1, email=$2, password_hash=$3, role=$4, department_id=$5, line_name=$6,
                supervisor_id=$7, shift_name=$8, employee_code=$9, is_active=$10
          where id = $11`,
        [next.full_name, next.email, hash, next.role, next.department_id, next.line_name, next.supervisor_id,
         next.shift_name, next.employee_code, next.is_active, id],
      );
      if (before.role === 'dept_head' && (next.role !== 'dept_head' || next.department_id !== before.department_id || !next.is_active)) {
        await db.query('update departments set head_user_id = null where head_user_id = $1', [id]);
      }

      const { password_hash: _a, ...beforeSafe } = before;
      const { password_hash: _b, password: _c, ...afterSafe } = next;
      const changes = diff(beforeSafe, afterSafe);
      if (body.password) changes.password = { from: '***', to: '***' };
      let action = 'user.update';
      if (body.is_active === false && before.is_active) action = 'user.deactivate';
      else if (body.is_active === true && !before.is_active) action = 'user.reactivate';
      else if (changes.role) action = 'user.role_change';
      else if (changes.department_id) action = 'user.transfer';
      await audit(db, req, action, 'users', id, { changes });
      return one(`${USER_SELECT} where u.id = $1`, [id], db);
    });
    res.json({ user: updated });
  }),
);

