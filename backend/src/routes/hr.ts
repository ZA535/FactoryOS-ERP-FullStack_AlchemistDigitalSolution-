import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db';
import { ah } from '../lib/errors';
import { addDays, assertRange, audit, factoryToday, toCsv, zDate, zId } from '../lib/util';
import { requireRole } from '../middleware/auth';

/** HR / Payroll: read-only access to supervisor-approved hours, overtime and attendance. */
export const hrRouter = Router();

/** Hours beyond this in one day count as overtime. */
export const OVERTIME_AFTER_HOURS = 8;

const rangeQuery = z.object({
  from: zDate.optional(),
  to: zDate.optional(),
  department_id: zId.optional(),
});

async function attendance(from: string, to: string, departmentId: string | null) {
  return query<any>(
    `with daily as (
       select l.worker_id, l.work_date, sum(l.hours_worked) as hours
         from work_and_output_logs l
        where l.approval_status = 'approved' and l.work_date between $1 and $2
        group by 1, 2
     ), pending as (
       select l.worker_id, sum(l.hours_worked) as hours
         from work_and_output_logs l
        where l.approval_status = 'pending' and l.work_date between $1 and $2
        group by 1
     )
     select w.id as worker_id, w.full_name, w.employee_code, d.name as department_name, w.line_name, w.shift_name, w.is_active,
            count(daily.work_date)::int as days_present,
            round(coalesce(sum(daily.hours), 0)::numeric, 2)::float as approved_hours,
            round(coalesce(sum(least(daily.hours, $4)), 0)::numeric, 2)::float as regular_hours,
            round(coalesce(sum(greatest(daily.hours - $4, 0)), 0)::numeric, 2)::float as overtime_hours,
            count(daily.work_date) filter (where daily.hours > $4)::int as overtime_days,
            round(coalesce(max(pending.hours), 0)::numeric, 2)::float as pending_hours
       from users w
       left join departments d on d.id = w.department_id
       left join daily on daily.worker_id = w.id
       left join pending on pending.worker_id = w.id
      where w.role = 'worker' and ($3::uuid is null or w.department_id = $3)
      group by w.id, d.name
     having bool_or(w.is_active) or count(daily.work_date) > 0
      order by d.name nulls last, w.full_name`,
    [from, to, departmentId, OVERTIME_AFTER_HOURS],
  );
}

function resolve(q: z.infer<typeof rangeQuery>) {
  const to = q.to ?? factoryToday();
  const from = q.from ?? addDays(to, -13);
  assertRange(from, to, 366);
  return { from, to, departmentId: q.department_id ?? null };
}

hrRouter.get(
  '/attendance',
  requireRole('hr', 'admin', 'plant_manager'),
  ah(async (req, res) => {
    const { from, to, departmentId } = resolve(rangeQuery.parse(req.query));
    const items = await attendance(from, to, departmentId);
    const totals = items.reduce(
      (acc, r) => ({
        approved_hours: acc.approved_hours + r.approved_hours,
        overtime_hours: acc.overtime_hours + r.overtime_hours,
        pending_hours: acc.pending_hours + r.pending_hours,
        worker_days: acc.worker_days + r.days_present,
      }),
      { approved_hours: 0, overtime_hours: 0, pending_hours: 0, worker_days: 0 },
    );
    for (const k of ['approved_hours', 'overtime_hours', 'pending_hours'] as const) totals[k] = Math.round(totals[k] * 100) / 100;
    res.json({ range: { from, to }, overtime_after_hours: OVERTIME_AFTER_HOURS, totals, items });
  }),
);

hrRouter.get(
  '/attendance/export',
  requireRole('hr', 'admin', 'plant_manager'),
  ah(async (req, res) => {
    const { from, to, departmentId } = resolve(rangeQuery.parse(req.query));
    const items = await attendance(from, to, departmentId);
    await audit(pool, req, 'report.attendance_export', 'reports', null, { from, to, department_id: departmentId });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="factoryos-attendance-${from}_to_${to}.csv"`);
    res.send(
      '\uFEFF' +
        toCsv(items, [
          { key: 'employee_code', label: 'Employee code' },
          { key: 'full_name', label: 'Worker' },
          { key: 'department_name', label: 'Department' },
          { key: 'line_name', label: 'Line' },
          { key: 'shift_name', label: 'Shift' },
          { key: 'days_present', label: 'Days present' },
          { key: 'approved_hours', label: 'Approved hours' },
          { key: 'regular_hours', label: 'Regular hours' },
          { key: 'overtime_hours', label: `Overtime hours (>${OVERTIME_AFTER_HOURS}h/day)` },
          { key: 'overtime_days', label: 'Overtime days' },
          { key: 'pending_hours', label: 'Hours awaiting approval (not payable yet)' },
        ]),
    );
  }),
);
