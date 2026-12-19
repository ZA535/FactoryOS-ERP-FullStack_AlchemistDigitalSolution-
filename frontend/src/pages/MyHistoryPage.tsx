import { useState } from 'react';
import { LogStatus, QcPill } from '../components/status';
import { DataState, Empty, Field, Panel } from '../components/ui';
import { addDays, dateLabel, hours, num, timeLabel, todayInFactory } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { Inspection, WorkLog } from '../lib/types';

export default function MyHistoryPage() {
  const [from, setFrom] = useState(addDays(todayInFactory(), -29));
  const [to, setTo] = useState(todayInFactory());
  const [status, setStatus] = useState('');
  const logs = useApi<{ items: WorkLog[] }>('/api/logs', { from, to, approval_status: status || undefined, limit: 200 });
  const qc = useApi<{ items: Inspection[] }>('/api/qc/inspections', { from: addDays(from, -1), limit: 300 });
  const qcByLog = new Map<string, Inspection>();
  for (const i of qc.data?.items ?? []) if (!qcByLog.has(i.log_id) && i.qc_status !== 'rework') qcByLog.set(i.log_id, i);

  return (
    <Panel
      title="My work history"
      hint="Every shift you logged and what happened to it"
      flush
      actions={
        <div className="filters">
          <Field label="From">
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="pending">Pending review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </Field>
        </div>
      }
    >
      <DataState state={logs} isEmpty={(d) => !d.items.length} empty={<Empty title="No shifts logged in this period" />}>
        {(d) => (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Batch</th>
                  <th>Shift</th>
                  <th className="num">Hours</th>
                  <th className="num">Units / target</th>
                  <th>Status</th>
                  <th>QC result</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((l) => {
                  const insp = qcByLog.get(l.id);
                  return (
                    <tr key={l.id}>
                      <td className="nowrap">{dateLabel(l.work_date)}</td>
                      <td>
                        <span className="strong">{l.batch_code}</span>
                        <span className="sub">{l.product_name}</span>
                      </td>
                      <td className="nowrap">
                        {timeLabel(l.clock_in)} to {timeLabel(l.clock_out)}
                        <span className="sub">{l.break_minutes} min break</span>
                      </td>
                      <td className="num">{hours(l.hours_worked)}</td>
                      <td className="num">
                        {num(l.units_submitted)} / {num(l.target_qty)}
                      </td>
                      <td>
                        <LogStatus l={l} />
                        {l.rejection_reason && <span className="sub">{l.rejection_reason}</span>}
                        {l.reviewed_by_name && <span className="sub">by {l.reviewed_by_name}</span>}
                      </td>
                      <td>
                        {insp ? (
                          <>
                            <QcPill s={insp.qc_status} />
                            <span className="sub">
                              {num(insp.passed_qty)} passed, {num(insp.defect_qty)} defective
                              {insp.defect_reason ? ` (${insp.defect_reason})` : ''}
                            </span>
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DataState>
    </Panel>
  );
}
