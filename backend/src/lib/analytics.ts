import { config } from '../config';
import { query } from '../db';

export type Group = 'day' | 'week' | 'month';

export interface OverviewOptions {
  from: string;
  to: string;
  departmentId: string | null;
  group: Group;
}

const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/**
 * Production analytics for a date range (by work date), optionally limited to one department.
 * Output = units submitted by workers (excluding rejected and draft logs).
 * QC figures use final inspections only (passed / rejected), not interim rework holds.
 */
export async function buildOverview({ from, to, departmentId, group }: OverviewOptions) {
  const p = [from, to, departmentId];

  const [totals] = await query<any>(
    `with t as (
       select coalesce(sum(t.target_qty), 0)::int as target_units
         from production_tasks t join production_orders o on o.id = t.order_id
        where t.work_date between $1 and $2 and t.status <> 'cancelled'
          and ($3::uuid is null or o.department_id = $3)
     ), l as (
       select coalesce(sum(l.units_submitted) filter (where l.approval_status in ('pending','approved')), 0)::int as units_produced,
              coalesce(sum(l.units_submitted) filter (where l.approval_status = 'approved'), 0)::int as units_approved,
              coalesce(sum(l.hours_worked), 0)::float as hours_logged,
              coalesce(sum(l.hours_worked) filter (where l.approval_status = 'approved'), 0)::float as hours_approved,
              count(distinct l.worker_id)::int as workers_present,
              count(distinct (l.worker_id, l.work_date))::int as worker_days,
              count(*) filter (where l.approval_status = 'pending')::int as pending_reviews,
              count(*) filter (where l.approval_status = 'rejected')::int as rejected_logs
         from work_and_output_logs l join production_orders o on o.id = l.order_id
        where l.work_date between $1 and $2 and ($3::uuid is null or o.department_id = $3)
     ), q as (
       select coalesce(sum(qi.passed_qty) filter (where qi.qc_status <> 'rework'), 0)::int as qc_passed,
              coalesce(sum(qi.defect_qty) filter (where qi.qc_status <> 'rework'), 0)::int as qc_defects,
              count(*) filter (where qi.qc_status = 'rework')::int as rework_holds
         from qc_inspections qi
         join work_and_output_logs l on l.id = qi.log_id
         join production_orders o on o.id = l.order_id
        where l.work_date between $1 and $2 and ($3::uuid is null or o.department_id = $3)
     ), w as (
       select count(*)::int as active_workers from users
        where role = 'worker' and is_active and ($3::uuid is null or department_id = $3)
     )
     select * from t, l, q, w`,
    p,
  );
  totals.efficiency_pct = pct(totals.units_produced, totals.target_units);
  totals.qc_pass_rate = pct(totals.qc_passed, totals.qc_passed + totals.qc_defects);
  totals.scrap_rate = pct(totals.qc_defects, totals.qc_passed + totals.qc_defects);
  totals.hours_logged = Math.round(totals.hours_logged * 100) / 100;
  totals.hours_approved = Math.round(totals.hours_approved * 100) / 100;

  const series = await query<any>(
    `with periods as (
       select distinct date_trunc($4, g)::date as period
         from generate_series($1::date::timestamp, $2::date::timestamp, interval '1 day') g
     ), tt as (
       select date_trunc($4, t.work_date::timestamp)::date as period, sum(t.target_qty)::int as target
         from production_tasks t join production_orders o on o.id = t.order_id
        where t.work_date between $1 and $2 and t.status <> 'cancelled' and ($3::uuid is null or o.department_id = $3)
        group by 1
     ), ll as (
       select date_trunc($4, l.work_date::timestamp)::date as period,
              coalesce(sum(l.units_submitted) filter (where l.approval_status in ('pending','approved')), 0)::int as actual,
              coalesce(sum(l.hours_worked), 0)::float as hours,
              count(distinct l.worker_id)::int as workers
         from work_and_output_logs l join production_orders o on o.id = l.order_id
        where l.work_date between $1 and $2 and ($3::uuid is null or o.department_id = $3)
        group by 1
     ), qq as (
       select date_trunc($4, l.work_date::timestamp)::date as period,
              coalesce(sum(qi.passed_qty), 0)::int as passed, coalesce(sum(qi.defect_qty), 0)::int as defects
         from qc_inspections qi
         join work_and_output_logs l on l.id = qi.log_id
         join production_orders o on o.id = l.order_id
        where qi.qc_status <> 'rework' and l.work_date between $1 and $2 and ($3::uuid is null or o.department_id = $3)
        group by 1
     )
     select to_char(pr.period, 'YYYY-MM-DD') as period,
            coalesce(tt.target, 0) as target, coalesce(ll.actual, 0) as actual,
            coalesce(qq.passed, 0) as passed, coalesce(qq.defects, 0) as defects,
            round(coalesce(ll.hours, 0)::numeric, 2)::float as hours, coalesce(ll.workers, 0) as workers
       from periods pr
       left join tt on tt.period = pr.period
       left join ll on ll.period = pr.period
       left join qq on qq.period = pr.period
      order by pr.period`,
    [...p, group],
  );
  for (const s of series) {
    s.efficiency_pct = pct(s.actual, s.target);
    s.pass_rate = pct(s.passed, s.passed + s.defects);
  }

  const byDepartment = await query<any>(
    `select d.id as department_id, d.name as department_name,
            coalesce(tt.target, 0) as target, coalesce(ll.actual, 0) as actual, coalesce(ll.approved, 0) as approved,
            coalesce(qq.passed, 0) as passed, coalesce(qq.defects, 0) as defects,
            round(coalesce(ll.hours, 0)::numeric, 2)::float as hours,
            coalesce(ll.workers_present, 0) as workers_present,
            (select count(*) from users u where u.department_id = d.id and u.role = 'worker' and u.is_active)::int as active_workers,
            (select count(*) from line_issues li where li.department_id = d.id and li.status <> 'resolved')::int as open_issues
       from departments d
       left join (select o.department_id, sum(t.target_qty)::int as target
                    from production_tasks t join production_orders o on o.id = t.order_id
                   where t.work_date between $1 and $2 and t.status <> 'cancelled' group by 1) tt on tt.department_id = d.id
       left join (select o.department_id,
                         sum(l.units_submitted) filter (where l.approval_status in ('pending','approved'))::int as actual,
                         sum(l.units_submitted) filter (where l.approval_status = 'approved')::int as approved,
                         sum(l.hours_worked)::float as hours, count(distinct l.worker_id)::int as workers_present
                    from work_and_output_logs l join production_orders o on o.id = l.order_id
                   where l.work_date between $1 and $2 group by 1) ll on ll.department_id = d.id
       left join (select o.department_id, sum(qi.passed_qty)::int as passed, sum(qi.defect_qty)::int as defects
                    from qc_inspections qi join work_and_output_logs l on l.id = qi.log_id
                    join production_orders o on o.id = l.order_id
                   where qi.qc_status <> 'rework' and l.work_date between $1 and $2 group by 1) qq on qq.department_id = d.id
      where ($3::uuid is null or d.id = $3)
      order by d.name`,
    p,
  );
  for (const d of byDepartment) {
    d.efficiency_pct = pct(d.actual, d.target);
    d.pass_rate = pct(d.passed, d.passed + d.defects);
  }

  const byLine = await query<any>(
    `select coalesce(w.line_name, 'Unassigned') as line_name, d.name as department_name,
            sum(t.target_qty)::int as target,
            coalesce(sum(l.units_submitted) filter (where l.approval_status in ('pending','approved')), 0)::int as actual,
            coalesce(sum(fi.passed_qty), 0)::int as passed, coalesce(sum(fi.defect_qty), 0)::int as defects,
            count(distinct t.worker_id)::int as workers,
            (select string_agg(s.full_name, ', ') from users s
              where s.line_name = w.line_name and s.role = 'supervisor' and s.is_active) as supervisor
       from production_tasks t
       join production_orders o on o.id = t.order_id
       join departments d on d.id = o.department_id
       join users w on w.id = t.worker_id
       left join work_and_output_logs l on l.task_id = t.id
       left join lateral (select qi.passed_qty, qi.defect_qty from qc_inspections qi
                           where qi.log_id = l.id and qi.qc_status <> 'rework'
                           order by qi.inspected_at desc limit 1) fi on true
      where t.work_date between $1 and $2 and t.status <> 'cancelled' and ($3::uuid is null or o.department_id = $3)
      group by w.line_name, d.name
      order by d.name, 1`,
    p,
  );
  for (const l of byLine) {
    l.efficiency_pct = pct(l.actual, l.target);
    l.pass_rate = pct(l.passed, l.passed + l.defects);
  }

  const defectReasons = await query<any>(
    `select coalesce(qi.defect_reason, 'Unspecified') as reason, sum(qi.defect_qty)::int as qty
       from qc_inspections qi
       join work_and_output_logs l on l.id = qi.log_id
       join production_orders o on o.id = l.order_id
      where qi.qc_status <> 'rework' and qi.defect_qty > 0
        and l.work_date between $1 and $2 and ($3::uuid is null or o.department_id = $3)
      group by 1 order by 2 desc`,
    p,
  );

  const shortages = await query<any>(
    `select i.id, i.name, i.current_qty, i.reorder_level, i.unit,
            coalesce((select sum(mr.quantity) from material_requests mr
                       where mr.item_id = i.id and mr.status in ('pending','approved')), 0) as requested_qty
       from inventory_items i
      where i.type = 'raw_material' and i.current_qty <= i.reorder_level
      order by i.current_qty / nullif(i.reorder_level, 0) nulls last`,
  );

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date());
  const ordersAtRisk = await query<any>(
    `select o.id, o.batch_code, p.sku_code, p.name as product_name, d.name as department_name, o.status, o.due_date,
            o.target_qty, coalesce(q.passed, 0)::int as qc_passed, coalesce(pr.produced, 0)::int as produced
       from production_orders o
       join products_skus p on p.id = o.product_id
       join departments d on d.id = o.department_id
       left join lateral (select sum(qi.passed_qty) as passed from qc_inspections qi
                           join work_and_output_logs l on l.id = qi.log_id
                          where l.order_id = o.id and qi.qc_status = 'passed') q on true
       left join lateral (select sum(l.units_submitted) filter (where l.approval_status in ('pending','approved')) as produced
                            from work_and_output_logs l where l.order_id = o.id) pr on true
      where o.status in ('pending','in_progress','on_hold')
        and o.due_date <= ($2::date + 1)
        and ($1::uuid is null or o.department_id = $1)
        and coalesce(q.passed, 0) < o.target_qty
      order by o.due_date, o.batch_code`,
    [departmentId, today],
  );

  const openIssues = await query<any>(
    `select li.id, li.title, li.issue_type, li.severity, li.status, li.line_name, d.name as department_name, li.created_at
       from line_issues li join departments d on d.id = li.department_id
      where li.status <> 'resolved' and ($1::uuid is null or li.department_id = $1)
      order by case li.severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, li.created_at`,
    [departmentId],
  );

  // ---- bottlenecks: plain-language list of what is slowing the factory down
  const bottlenecks: { kind: string; severity: 'high' | 'medium'; title: string; detail: string }[] = [];
  for (const l of byLine) {
    if (l.target > 0 && l.efficiency_pct !== null && l.efficiency_pct < 90) {
      bottlenecks.push({
        kind: 'line',
        severity: l.efficiency_pct < 75 ? 'high' : 'medium',
        title: `${l.line_name} (${l.department_name}) at ${l.efficiency_pct}% of target`,
        detail: `${l.actual.toLocaleString()} of ${l.target.toLocaleString()} units produced`,
      });
    }
    if (l.pass_rate !== null && l.pass_rate < 95 && l.passed + l.defects > 0) {
      bottlenecks.push({
        kind: 'quality',
        severity: l.pass_rate < 90 ? 'high' : 'medium',
        title: `${l.line_name} QC pass rate ${l.pass_rate}%`,
        detail: `${l.defects.toLocaleString()} defective units in this period`,
      });
    }
  }
  for (const o of ordersAtRisk) {
    const overdue = o.due_date < today;
    bottlenecks.push({
      kind: 'order',
      severity: overdue ? 'high' : 'medium',
      title: `${o.batch_code} ${overdue ? 'overdue' : 'due ' + (o.due_date === today ? 'today' : 'tomorrow')}`,
      detail: `${o.qc_passed}/${o.target_qty} QC-passed (${pct(o.qc_passed, o.target_qty) ?? 0}%), ${o.department_name}`,
    });
  }
  for (const i of openIssues) {
    if (i.severity === 'high' || i.severity === 'critical') {
      bottlenecks.push({
        kind: 'issue',
        severity: 'high',
        title: i.title,
        detail: `${i.issue_type.replace('_', ' ')} on ${i.line_name ?? i.department_name} (${i.status.replace('_', ' ')})`,
      });
    }
  }
  for (const s of shortages) {
    bottlenecks.push({
      kind: 'material',
      severity: s.current_qty <= s.reorder_level / 2 ? 'high' : 'medium',
      title: `${s.name} below reorder level`,
      detail: `${s.current_qty} ${s.unit} in stock, reorder at ${s.reorder_level} ${s.unit}`,
    });
  }
  bottlenecks.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));

  return {
    range: { from, to, group, department_id: departmentId },
    totals,
    series,
    by_department: byDepartment,
    by_line: byLine,
    defect_reasons: defectReasons,
    shortages,
    orders_at_risk: ordersAtRisk,
    open_issues: openIssues,
    bottlenecks,
  };
}

/** Live counters for "Today's Factory Overview". */
export async function liveCounters(departmentId: string | null, today: string) {
  const [row] = await query<any>(
    `select
       (select count(*) from work_and_output_logs l join production_orders o on o.id = l.order_id
         where l.clock_out is null and ($1::uuid is null or o.department_id = $1))::int as clocked_in_now,
       (select count(distinct l.worker_id) from work_and_output_logs l join production_orders o on o.id = l.order_id
         where l.work_date = $2 and ($1::uuid is null or o.department_id = $1))::int as present_today,
       (select count(*) from users u where u.role = 'worker' and u.is_active
         and ($1::uuid is null or u.department_id = $1))::int as active_workers,
       (select count(*) from work_and_output_logs l join production_orders o on o.id = l.order_id
         where l.approval_status = 'pending' and ($1::uuid is null or o.department_id = $1))::int as pending_reviews,
       (select count(*) from work_and_output_logs l join production_orders o on o.id = l.order_id
         where l.approval_status = 'approved' and (l.qc_status is null or l.qc_status = 'rework')
           and ($1::uuid is null or o.department_id = $1))::int as qc_queue,
       (select count(*) from material_requests mr join production_orders o on o.id = mr.order_id
         where mr.status in ('pending','approved') and ($1::uuid is null or o.department_id = $1))::int as open_material_requests,
       (select count(*) from line_issues li
         where li.status <> 'resolved' and ($1::uuid is null or li.department_id = $1))::int as open_issues,
       (select count(*) from production_orders o
         where o.status in ('pending','in_progress','on_hold') and ($1::uuid is null or o.department_id = $1))::int as open_orders,
       (select count(*) from inventory_items i where i.type = 'raw_material' and i.current_qty <= i.reorder_level)::int as low_stock_items,
       (select coalesce(sum(i.current_qty), 0) from inventory_items i where i.type = 'finished_good')::float as finished_goods_units`,
    [departmentId, today],
  );
  return row;
}
