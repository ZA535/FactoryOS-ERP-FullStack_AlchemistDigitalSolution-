import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { one, pool, query } from '../db';
import { buildOverview, liveCounters, type Group } from '../lib/analytics';
import { ah, forbidden } from '../lib/errors';
import { buildReportPdf } from '../lib/pdf';
import type { AuthUser } from '../lib/roles';
import { addDays, assertRange, audit, factoryToday, toCsv, zDate, zId } from '../lib/util';
import { currentUser, requireRole } from '../middleware/auth';

export const reportsRouter = Router();

const rangeQuery = z.object({
  from: zDate.optional(),
  to: zDate.optional(),
  department_id: zId.optional(),
  group: z.enum(['day', 'week', 'month']).default('day'),
});

/** Department heads are pinned to their own department; others may pick one or see all. */
function resolveDepartment(me: AuthUser, requested?: string): string | null {
  if (me.role === 'dept_head') {
    if (requested && requested !== me.department_id) throw forbidden('You can only view reports for your own department');
    if (!me.department_id) throw forbidden('You are not assigned to a department');
    return me.department_id;
  }
  return requested ?? null;
}

function resolveRange(q: { from?: string; to?: string }, defaultDays = 14) {
  const to = q.to ?? factoryToday();
  const from = q.from ?? addDays(to, -(defaultDays - 1));
  assertRange(from, to, 366);
  return { from, to };
}

reportsRouter.get(
  '/overview',
  requireRole('admin', 'plant_manager', 'dept_head'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = rangeQuery.parse(req.query);
    const { from, to } = resolveRange(q);
    const departmentId = resolveDepartment(me, q.department_id);
    res.json(await buildOverview({ from, to, departmentId, group: q.group as Group }));
  }),
);

/** "Today's Factory Overview": today's production plus live counters. */
reportsRouter.get(
  '/today',
  requireRole('admin', 'plant_manager', 'dept_head'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = z.object({ department_id: zId.optional() }).parse(req.query);
    const departmentId = resolveDepartment(me, q.department_id);
    const today = factoryToday();
    const [overview, live, trend] = await Promise.all([
      buildOverview({ from: today, to: today, departmentId, group: 'day' }),
      liveCounters(departmentId, today),
      buildOverview({ from: addDays(today, -13), to: today, departmentId, group: 'day' }),
    ]);
    res.json({ date: today, ...overview, live, trend: trend.series });
  }),
);

/** Worker's own summary: hours and output today / this week, QC results. */
reportsRouter.get(
  '/my-summary',
  requireRole('worker'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const today = factoryToday();
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    const weekStart = addDays(today, -dow);
    const row = await one(
      `select
         coalesce(sum(l.hours_worked) filter (where l.work_date = $2), 0)::float as hours_today,
         coalesce(sum(l.hours_worked) filter (where l.work_date >= $3), 0)::float as hours_week,
         coalesce(sum(l.hours_worked) filter (where l.work_date >= $3 and l.approval_status = 'approved'), 0)::float as approved_hours_week,
         coalesce(sum(l.units_submitted) filter (where l.work_date = $2 and l.approval_status in ('pending','approved')), 0)::int as units_today,
         coalesce(sum(l.units_submitted) filter (where l.work_date >= $3 and l.approval_status in ('pending','approved')), 0)::int as units_week,
         count(*) filter (where l.approval_status = 'pending')::int as awaiting_review,
         count(*) filter (where l.approval_status = 'rejected')::int as needs_correction,
         (select count(*) from production_tasks t where t.worker_id = $1 and t.work_date = $2 and t.status <> 'cancelled')::int as tasks_today,
         (select coalesce(sum(t.target_qty), 0) from production_tasks t where t.worker_id = $1 and t.work_date = $2 and t.status <> 'cancelled')::int as target_today,
         (select coalesce(sum(qi.passed_qty), 0) from qc_inspections qi join work_and_output_logs x on x.id = qi.log_id
           where x.worker_id = $1 and qi.qc_status = 'passed' and x.work_date >= $2::date - 29)::int as qc_passed_30d,
         (select coalesce(sum(qi.defect_qty), 0) from qc_inspections qi join work_and_output_logs x on x.id = qi.log_id
           where x.worker_id = $1 and qi.qc_status <> 'rework' and x.work_date >= $2::date - 29)::int as qc_defects_30d
       from work_and_output_logs l where l.worker_id = $1`,
      [me.id, today, weekStart],
    );
    const daily = await query(
      `select to_char(g, 'YYYY-MM-DD') as date,
              coalesce((select sum(hours_worked) from work_and_output_logs where worker_id = $1 and work_date = g::date), 0)::float as hours,
              coalesce((select sum(units_submitted) from work_and_output_logs where worker_id = $1 and work_date = g::date
                         and approval_status in ('pending','approved')), 0)::int as units
         from generate_series($2::date::timestamp - interval '13 days', $2::date::timestamp, interval '1 day') g
        order by g`,
      [me.id, today],
    );
    res.json({ date: today, week_start: weekStart, ...row, daily });
  }),
);

/** Supervisor / department head: the team's status for one day. */
reportsRouter.get(
  '/team',
  requireRole('supervisor', 'dept_head', 'admin', 'plant_manager'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = z.object({ date: zDate.optional() }).parse(req.query);
    const date = q.date ?? factoryToday();
    const params: unknown[] = [date];
    let scope = '';
    if (me.role === 'supervisor') {
      params.push(me.id);
      scope = 'and w.supervisor_id = $2';
    } else if (me.role === 'dept_head') {
      params.push(me.department_id);
      scope = 'and w.department_id = $2';
    }
    const rows = await query(
      `select w.id as worker_id, w.full_name, w.employee_code, w.line_name, w.shift_name, d.name as department_name,
              coalesce(sum(t.target_qty) filter (where t.status <> 'cancelled'), 0)::int as target,
              count(t.id) filter (where t.status <> 'cancelled')::int as tasks,
              coalesce(sum(l.units_submitted) filter (where l.approval_status in ('pending','approved')), 0)::int as units,
              coalesce(sum(l.hours_worked), 0)::float as hours,
              coalesce(bool_or(l.clock_in is not null and l.clock_out is null), false) as clocked_in,
              coalesce(bool_or(l.id is not null), false) as present,
              count(l.id) filter (where l.approval_status = 'pending')::int as pending_reviews,
              count(l.id) filter (where l.approval_status = 'rejected')::int as rejected
         from users w
         left join departments d on d.id = w.department_id
         left join production_tasks t on t.worker_id = w.id and t.work_date = $1
         left join work_and_output_logs l on l.task_id = t.id
        where w.role = 'worker' and w.is_active ${scope}
        group by w.id, d.name
        order by w.line_name nulls last, w.full_name`,
      params,
    );
    res.json({ date, items: rows });
  }),
);

/** QC dashboard figures, by inspection date. */
reportsRouter.get(
  '/quality',
  requireRole('qc_inspector', 'admin', 'plant_manager', 'dept_head'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = rangeQuery.parse(req.query);
    const { from, to } = resolveRange(q);
    const departmentId = resolveDepartment(me, q.department_id);
    const today = factoryToday();
    const tz = config.timezone;
    const p = [from, to, departmentId, today];
    const [summary] = await query<any>(
      `select
         (select count(*) from work_and_output_logs l join production_orders o on o.id = l.order_id
           where l.approval_status = 'approved' and l.qc_status is null and ($3::uuid is null or o.department_id = $3))::int as awaiting,
         (select count(*) from work_and_output_logs l join production_orders o on o.id = l.order_id
           where l.approval_status = 'approved' and l.qc_status = 'rework' and ($3::uuid is null or o.department_id = $3))::int as on_rework_hold,
         count(*) filter (where (qi.inspected_at at time zone '${tz}')::date = $4)::int as inspected_today,
         coalesce(sum(qi.passed_qty) filter (where (qi.inspected_at at time zone '${tz}')::date = $4 and qi.qc_status <> 'rework'), 0)::int as passed_today,
         coalesce(sum(qi.defect_qty) filter (where (qi.inspected_at at time zone '${tz}')::date = $4 and qi.qc_status <> 'rework'), 0)::int as defects_today,
         coalesce(sum(qi.passed_qty) filter (where qi.qc_status <> 'rework'), 0)::int as passed,
         coalesce(sum(qi.defect_qty) filter (where qi.qc_status <> 'rework'), 0)::int as defects,
         count(*) filter (where qi.qc_status = 'rejected')::int as rejected_batches,
         count(*) filter (where qi.qc_status = 'rework')::int as rework_holds
       from qc_inspections qi
       join work_and_output_logs l on l.id = qi.log_id
       join production_orders o on o.id = l.order_id
      where (qi.inspected_at at time zone '${tz}')::date between $1 and $2
        and ($3::uuid is null or o.department_id = $3)`,
      p,
    );
    const rate = (a: number, b: number) => (a + b > 0 ? Math.round((a / (a + b)) * 1000) / 10 : null);
    summary.pass_rate = rate(summary.passed, summary.defects);
    summary.pass_rate_today = rate(summary.passed_today, summary.defects_today);

    const trend = await query<any>(
      `select to_char(g, 'YYYY-MM-DD') as date,
              coalesce(x.passed, 0)::int as passed, coalesce(x.defects, 0)::int as defects
         from generate_series($1::date::timestamp, $2::date::timestamp, interval '1 day') g
         left join (
           select (qi.inspected_at at time zone '${tz}')::date as d, sum(qi.passed_qty) as passed, sum(qi.defect_qty) as defects
             from qc_inspections qi join work_and_output_logs l on l.id = qi.log_id
             join production_orders o on o.id = l.order_id
            where qi.qc_status <> 'rework' and ($3::uuid is null or o.department_id = $3)
            group by 1) x on x.d = g::date
        order by g`,
      [from, to, departmentId],
    );
    for (const t of trend) t.defect_rate = t.passed + t.defects > 0 ? Math.round((t.defects / (t.passed + t.defects)) * 1000) / 10 : 0;

    const reasons = await query(
      `select coalesce(qi.defect_reason, 'Unspecified') as reason, sum(qi.defect_qty)::int as qty
         from qc_inspections qi join work_and_output_logs l on l.id = qi.log_id
         join production_orders o on o.id = l.order_id
        where qi.qc_status <> 'rework' and qi.defect_qty > 0
          and (qi.inspected_at at time zone '${tz}')::date between $1 and $2 and ($3::uuid is null or o.department_id = $3)
        group by 1 order by 2 desc`,
      [from, to, departmentId],
    );
    const byProduct = await query(
      `select p.sku_code, p.name as product_name, sum(qi.passed_qty)::int as passed, sum(qi.defect_qty)::int as defects
         from qc_inspections qi join work_and_output_logs l on l.id = qi.log_id
         join production_orders o on o.id = l.order_id join products_skus p on p.id = o.product_id
        where qi.qc_status <> 'rework'
          and (qi.inspected_at at time zone '${tz}')::date between $1 and $2 and ($3::uuid is null or o.department_id = $3)
        group by p.sku_code, p.name order by p.sku_code`,
      [from, to, departmentId],
    );
    res.json({ range: { from, to }, summary, trend, reasons, by_product: byProduct });
  }),
);

/** Inventory dashboard figures. */
reportsRouter.get(
  '/inventory',
  requireRole('inventory_manager', 'admin', 'plant_manager'),
  ah(async (_req, res) => {
    const today = factoryToday();
    const tz = config.timezone;
    const [summary] = await query<any>(
      `select
         (select count(*) from inventory_items where type = 'raw_material')::int as raw_items,
         (select count(*) from inventory_items where type = 'raw_material' and current_qty <= reorder_level)::int as low_stock,
         (select coalesce(sum(current_qty), 0) from inventory_items where type = 'finished_good')::float as finished_goods_units,
         (select count(*) from material_requests where status = 'pending')::int as pending_requests,
         (select count(*) from material_requests where status = 'approved')::int as approved_requests,
         coalesce((select sum(quantity) from stock_movements where reason = 'qc_receipt' and (created_at at time zone '${tz}')::date = $1), 0)::float as received_from_qc_today,
         coalesce((select sum(quantity) from stock_movements where reason = 'dispatch' and (created_at at time zone '${tz}')::date = $1), 0)::float as dispatched_today,
         (select count(*) from stock_movements where reason = 'issue_to_line' and (created_at at time zone '${tz}')::date = $1)::int as issues_today`,
      [today],
    );
    const flow = await query(
      `select to_char(g, 'YYYY-MM-DD') as date,
              coalesce(sum(m.quantity) filter (where m.reason = 'qc_receipt'), 0)::float as received_from_qc,
              coalesce(sum(m.quantity) filter (where m.reason = 'dispatch'), 0)::float as dispatched
         from generate_series($1::date::timestamp - interval '13 days', $1::date::timestamp, interval '1 day') g
         left join stock_movements m on (m.created_at at time zone '${tz}')::date = g::date
        group by g order by g`,
      [today],
    );
    res.json({ date: today, summary, flow });
  }),
);

// ------------------------------------------------------------------ export

const EXPORT_COLUMNS = [
  { key: 'period', label: 'Period' },
  { key: 'department_name', label: 'Department' },
  { key: 'target', label: 'Target units' },
  { key: 'actual', label: 'Units produced' },
  { key: 'efficiency_pct', label: 'Efficiency %' },
  { key: 'passed', label: 'QC passed' },
  { key: 'defects', label: 'Defects / scrap' },
  { key: 'pass_rate', label: 'QC pass rate %' },
  { key: 'hours', label: 'Hours logged' },
  { key: 'workers', label: 'Workers present' },
];

reportsRouter.get(
  '/export',
  requireRole('admin', 'plant_manager', 'dept_head'),
  ah(async (req, res) => {
    const me = currentUser(req);
    const q = rangeQuery.extend({ format: z.enum(['csv', 'pdf']).default('csv') }).parse(req.query);
    const { from, to } = resolveRange(q);
    const departmentId = resolveDepartment(me, q.department_id);
    const group = q.group as Group;
    const filename = `factoryos-production-${group}-${from}_to_${to}`;

    const scopeName = departmentId
      ? (await one<{ name: string }>('select name from departments where id = $1', [departmentId]))?.name ?? 'Department'
      : 'All departments';
    await audit(pool, req, 'report.export', 'reports', null, { format: q.format, from, to, group, scope: scopeName });

    if (q.format === 'pdf') {
      const data = await buildOverview({ from, to, departmentId, group });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
      const doc = buildReportPdf(data, {
        title: `${group === 'day' ? 'Daily' : group === 'week' ? 'Weekly' : 'Monthly'} Production Report`,
        scope: scopeName,
        generatedBy: me.full_name,
      });
      doc.pipe(res);
      return;
    }

    // CSV: one row per period per department, plus a factory total row per period.
    const departments = departmentId
      ? [{ id: departmentId, name: scopeName }]
      : await query<{ id: string; name: string }>('select id, name from departments order by name');
    const rows: Record<string, unknown>[] = [];
    const perDept = await Promise.all(
      departments.map((d) => buildOverview({ from, to, departmentId: d.id, group }).then((o) => ({ d, o }))),
    );
    const total = departmentId ? null : await buildOverview({ from, to, departmentId: null, group });
    const periods = perDept[0]?.o.series.map((s: any) => s.period) ?? [];
    periods.forEach((period: string, idx: number) => {
      for (const { d, o } of perDept) rows.push({ ...o.series[idx], department_name: d.name });
      if (total) rows.push({ ...total.series[idx], department_name: 'ALL DEPARTMENTS', period });
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
    res.send('\uFEFF' + toCsv(rows, EXPORT_COLUMNS));
  }),
);
