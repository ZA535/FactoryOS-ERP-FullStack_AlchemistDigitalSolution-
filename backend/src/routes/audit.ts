import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { one, query, Where } from '../db';
import { ah } from '../lib/errors';
import { assertRange, zDate, zId } from '../lib/util';
import { requireRole } from '../middleware/auth';

/** Full audit trail: Admin / CEO only. */
export const auditRouter = Router();

auditRouter.use(requireRole('admin'));

auditRouter.get(
  '/',
  ah(async (req, res) => {
    const q = z
      .object({
        actor_id: zId.optional(),
        action: z.string().trim().max(60).optional(),
        target_table: z.string().trim().max(60).optional(),
        search: z.string().trim().max(100).optional(),
        from: zDate.optional(),
        to: zDate.optional(),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);
    assertRange(q.from, q.to);
    const w = new Where();
    w.maybe('a.actor_user_id = ?', q.actor_id)
      .maybe('a.action ilike ?', q.action ? `${q.action}%` : undefined)
      .maybe('a.target_table = ?', q.target_table)
      .maybe(`(a.created_at at time zone '${config.timezone}')::date >= ?`, q.from)
      .maybe(`(a.created_at at time zone '${config.timezone}')::date <= ?`, q.to);
    if (q.search) w.add('(a.details::text ilike ? or u.full_name ilike ? or a.target_id ilike ?)', `%${q.search}%`, `%${q.search}%`, `%${q.search}%`);

    const from = `from audit_logs a left join users u on u.id = a.actor_user_id ${w.sql}`;
    const total = await one<{ n: number }>(`select count(*)::int as n ${from}`, w.params);
    const params = [...w.params];
    const items = await query(
      `select a.id, a.actor_user_id, u.full_name as actor_name, u.role as actor_role, a.action, a.target_table,
              a.target_id, a.details, a.ip_address, a.created_at
         ${from}
        order by a.created_at desc, a.id desc
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, q.limit, (q.page - 1) * q.limit],
    );
    res.json({ items, total: total?.n ?? 0, page: q.page, limit: q.limit });
  }),
);

auditRouter.get(
  '/facets',
  ah(async (_req, res) => {
    const [actions, tables] = await Promise.all([
      query<{ action: string }>('select distinct action from audit_logs order by action'),
      query<{ target_table: string }>('select distinct target_table from audit_logs order by target_table'),
    ]);
    res.json({ actions: actions.map((a) => a.action), tables: tables.map((t) => t.target_table) });
  }),
);
