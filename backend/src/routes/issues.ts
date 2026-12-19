import { Router } from 'express';
import { z } from 'zod';
import { one, query, Where, withTx } from '../db';
import { ah, badRequest, forbidden, notFound } from '../lib/errors';
import type { AuthUser } from '../lib/roles';
import { ISSUE_TRANSITIONS, assertTransition, audit, diff, zId, zLimit, zNote } from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';

/** Line issues / escalations: machine downtime, material shortage, quality, safety. */
export const issuesRouter = Router();

const ISSUE_TYPES = ['machine_downtime', 'material_shortage', 'quality', 'safety', 'other'] as const;
const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

const ISSUE_SELECT = `
  select li.id, li.department_id, d.name as department_name, li.line_name, li.raised_by, rb.full_name as raised_by_name,
         li.issue_type, li.severity, li.title, li.description, li.status, li.assigned_to, a.full_name as assigned_to_name,
         li.resolved_by, rs.full_name as resolved_by_name, li.resolution_notes, li.resolved_at, li.created_at, li.updated_at
    from line_issues li
    join departments d on d.id = li.department_id
    join users rb on rb.id = li.raised_by
    left join users a on a.id = li.assigned_to
    left join users rs on rs.id = li.resolved_by`;

function applyIssueScope(w: Where, me: AuthUser) {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
      return;
    case 'dept_head':
      w.add('li.department_id = ?', me.department_id);
      return;
    case 'supervisor':
      w.add('(li.raised_by = ? or li.line_name = ?)', me.id, me.line_name);
      return;
    case 'maintenance':
      w.add(`(li.issue_type = 'machine_downtime' or li.assigned_to = ?)`, me.id);
      return;
    case 'inventory_manager':
      w.add(`li.issue_type = 'material_shortage'`);
      return;
    default:
      throw forbidden('Your role does not have access to line issues');
  }
}

function canHandleIssue(me: AuthUser, issue: { department_id: string; issue_type: string; assigned_to: string | null }) {
  switch (me.role) {
    case 'admin':
    case 'plant_manager':
      return true;
    case 'dept_head':
      return !!me.department_id && issue.department_id === me.department_id;
    case 'maintenance':
      return issue.issue_type === 'machine_downtime' || issue.assigned_to === me.id;
    default:
      return false;
  }
}

issuesRouter.get(
  '/',
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = z
      .object({
        status: z.enum(['open', 'in_progress', 'resolved']).optional(),
        open: z.enum(['true']).optional(),
        issue_type: z.enum(ISSUE_TYPES).optional(),
        severity: z.enum(SEVERITIES).optional(),
        department_id: zId.optional(),
        limit: zLimit,
      })
      .parse(req.query);
    const w = new Where();
    applyIssueScope(w, me);
    w.maybe('li.status = ?', q.status)
      .maybe('li.issue_type = ?', q.issue_type)
      .maybe('li.severity = ?', q.severity)
      .maybe('li.department_id = ?', q.department_id);
    if (q.open) w.add(`li.status <> 'resolved'`);
    const rows = await query(
      `${ISSUE_SELECT} ${w.sql}
       order by case li.status when 'open' then 0 when 'in_progress' then 1 else 2 end,
                case li.severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end,
                li.created_at desc
       limit ${w.param(q.limit)}`,
      w.params,
    );
    res.json({ items: rows });
  }),
);

const createSchema = z
  .object({
    issue_type: z.enum(ISSUE_TYPES),
    severity: z.enum(SEVERITIES).default('medium'),
    title: z.string().trim().min(3, 'Give the issue a short title').max(140),
    description: zNote(2000),
    line_name: z.string().trim().max(60).nullish().transform((v) => v || null),
    department_id: zId.optional(),
  })
  .strict();

issuesRouter.post(
  '/',
  requireRole('supervisor', 'dept_head', 'admin'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const body = createSchema.parse(req.body);
    let departmentId = body.department_id;
    let lineName = body.line_name;
    if (me.role !== 'admin') {
      if (departmentId && departmentId !== me.department_id) throw forbidden('You can only raise issues for your own department');
      departmentId = me.department_id ?? undefined;
      if (me.role === 'supervisor') lineName = lineName ?? me.line_name;
    }
    if (!departmentId) throw badRequest('department_id is required');

    const issue = await withTx(async (db) => {
      if (lineName) {
        const line = await one<{ department_id: string }>('select department_id from production_lines where name = $1', [lineName], db);
        if (!line || line.department_id !== departmentId) throw badRequest('That production line is not in this department');
      }
      const row = await one<{ id: string }>(
        `insert into line_issues (department_id, line_name, raised_by, issue_type, severity, title, description)
         values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [departmentId, lineName, me.id, body.issue_type, body.severity, body.title, body.description],
        db,
      );
      await audit(db, req, 'issue.create', 'line_issues', row!.id, {
        title: body.title,
        issue_type: body.issue_type,
        severity: body.severity,
        line_name: lineName,
      });
      return one(`${ISSUE_SELECT} where li.id = $1`, [row!.id], db);
    });
    res.status(201).json({ issue });
  }),
);

const patchSchema = z
  .object({
    status: z.enum(['open', 'in_progress', 'resolved']).optional(),
    assigned_to: zId.nullable().optional(),
    severity: z.enum(SEVERITIES).optional(),
    resolution_notes: zNote(2000).optional(),
  })
  .strict();

issuesRouter.patch(
  '/:id',
  requireRole('dept_head', 'maintenance', 'plant_manager', 'admin'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const id = zId.parse(req.params.id);
    const body = patchSchema.parse(req.body);
    const issue = await withTx(async (db) => {
      const before = await one<any>('select * from line_issues where id = $1 for update', [id], db);
      if (!before) throw notFound('Issue');
      if (!canHandleIssue(me, before)) throw forbidden('This issue is outside your scope');

      if ((body.assigned_to !== undefined || body.severity !== undefined) && me.role === 'maintenance') {
        throw forbidden('Only department heads, the plant manager or admin can assign or re-prioritise issues');
      }
      if (body.assigned_to) {
        const tech = await one<{ role: string; is_active: boolean }>('select role, is_active from users where id = $1', [body.assigned_to], db);
        if (!tech || !tech.is_active || tech.role !== 'maintenance') throw badRequest('Issues can only be assigned to an active maintenance technician');
      }
      if (body.status) {
        assertTransition(ISSUE_TRANSITIONS, before.status, body.status, 'issue');
        if (before.status === 'resolved' && me.role === 'maintenance') throw forbidden('Only a manager can reopen a resolved issue');
      }
      const next = { ...before, ...body };
      if (next.status === 'resolved' && (next.resolution_notes?.length ?? 0) < 3) {
        throw badRequest('Describe how the issue was resolved (resolution notes are required)');
      }
      const resolving = body.status === 'resolved';
      const reopening = body.status === 'open' && before.status === 'resolved';
      await db.query(
        `update line_issues
            set status = $1, assigned_to = $2, severity = $3, resolution_notes = $4,
                resolved_by = case when $5 then $6::uuid when $7 then null else resolved_by end,
                resolved_at = case when $5 then now() when $7 then null else resolved_at end
          where id = $8`,
        [next.status, next.assigned_to, next.severity, next.resolution_notes, resolving, me.id, reopening, id],
      );
      const action = resolving ? 'issue.resolve' : reopening ? 'issue.reopen' : body.assigned_to !== undefined ? 'issue.assign' : 'issue.update';
      await audit(db, req, action, 'line_issues', id, { title: before.title, changes: diff(before, next) });
      return one(`${ISSUE_SELECT} where li.id = $1`, [id], db);
    });
    res.json({ issue });
  }),
);
