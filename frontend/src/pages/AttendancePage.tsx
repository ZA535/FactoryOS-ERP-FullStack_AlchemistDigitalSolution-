import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { DataState, Empty, Field, Kpi, Kpis, Panel } from '../components/ui';
import { download } from '../lib/api';
import { addDays, num, SHIFT_LABEL, todayInFactory } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { useOrg } from '../lib/useOrg';

interface AttendanceRow {
  worker_id: string;
  full_name: string;
  employee_code: string | null;
  department_name: string | null;
  line_name: string | null;
  shift_name: string;
  is_active: boolean;
  days_present: number;
  approved_hours: number;
  regular_hours: number;
  overtime_hours: number;
  overtime_days: number;
  pending_hours: number;
}

/** HR / payroll: supervisor-approved hours only, with overtime. Read-only. */
export default function AttendancePage() {
  const org = useOrg();
  const [from, setFrom] = useState(addDays(todayInFactory(), -13));
  const [to, setTo] = useState(todayInFactory());
  const [dept, setDept] = useState('');
  const query = { from, to, department_id: dept || undefined };
  const state = useApi<{ items: AttendanceRow[]; totals: { approved_hours: number; overtime_hours: number; pending_hours: number; worker_days: number }; overtime_after_hours: number }>(
    '/api/hr/attendance',
    query,
  );
  const { busy, run } = useAction();
  const t = state.data?.totals;

  return (
    <>
      <Panel>
        <div className="filters">
          <Field label="From">
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="Department">
            <select value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">All departments</option>
              {org.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <button
            className="btn primary"
            style={{ marginLeft: 'auto' }}
            disabled={busy}
            onClick={() => run(() => download('/api/hr/attendance/export', query, 'attendance.csv'), (n) => `Downloaded ${n}`)}
          >
            <FileSpreadsheet aria-hidden="true" /> Export attendance CSV
          </button>
        </div>
      </Panel>

      <Kpis>
        <Kpi label="Approved hours" value={t ? num(t.approved_hours) : '—'} unit="h" foot="Payable, approved by supervisors" lamp="green" />
        <Kpi label="Overtime hours" value={t ? num(t.overtime_hours) : '—'} unit="h" foot={state.data ? `Beyond ${state.data.overtime_after_hours} h in a day` : ''} />
        <Kpi label="Awaiting approval" value={t ? num(t.pending_hours) : '—'} unit="h" foot="Not payable until approved" lamp={t?.pending_hours ? 'amber' : 'green'} />
        <Kpi label="Worker-days present" value={t ? num(t.worker_days) : '—'} />
      </Kpis>

      <Panel title="Attendance and overtime by worker" flush>
        <DataState state={state} isEmpty={(d) => !d.items.length} empty={<Empty title="No workers in this selection" />}>
          {(d) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Worker</th>
                    <th>Department / line</th>
                    <th>Shift</th>
                    <th className="num">Days present</th>
                    <th className="num">Regular h</th>
                    <th className="num">Overtime h</th>
                    <th className="num">Approved h</th>
                    <th className="num">Pending h</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((r) => (
                    <tr key={r.worker_id}>
                      <td>
                        <span className="strong">{r.full_name}</span>
                        <span className="sub">
                          {r.employee_code}
                          {!r.is_active && ', deactivated'}
                        </span>
                      </td>
                      <td>
                        {r.department_name ?? '—'}
                        <span className="sub">{r.line_name}</span>
                      </td>
                      <td>{SHIFT_LABEL[r.shift_name]?.replace(' shift', '')}</td>
                      <td className="num">{r.days_present}</td>
                      <td className="num">{num(r.regular_hours)}</td>
                      <td className="num">
                        {num(r.overtime_hours)}
                        {r.overtime_days > 0 && <span className="sub">{r.overtime_days} day{r.overtime_days === 1 ? '' : 's'}</span>}
                      </td>
                      <td className="num strong">{num(r.approved_hours)}</td>
                      <td className="num">{r.pending_hours ? num(r.pending_hours) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DataState>
      </Panel>
    </>
  );
}
