import { useState } from 'react';
import { LogStatus } from '../components/status';
import { DataState, Empty, Field, Panel } from '../components/ui';
import { ReviewQueue } from '../components/workflow/ReviewQueue';
import { addDays, dateLabel, hours, num, timeLabel, todayInFactory } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { WorkLog } from '../lib/types';

export default function ReviewsPage() {
  const [from, setFrom] = useState(addDays(todayInFactory(), -6));
  const [to, setTo] = useState(todayInFactory());
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [batch, setBatch] = useState('');
  const history = useApi<{ items: WorkLog[] }>('/api/logs', {
    from,
    to,
    approval_status: status || undefined,
    search: search || undefined,
    batch_code: batch || undefined,
    limit: 300,
  });

  return (
    <>
      <ReviewQueue onChange={history.reload} />
      <Panel
        title="Work log history"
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
                <option value="draft">On shift / not submitted</option>
                <option value="pending">Pending review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </Field>
            <Field label="Worker">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name" />
            </Field>
            <Field label="Batch">
              <input value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="Batch code" />
            </Field>
          </div>
        }
      >
        <DataState state={history} isEmpty={(d) => !d.items.length} empty={<Empty title="No work logs match these filters" />}>
          {(d) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Worker</th>
                    <th>Batch</th>
                    <th>Shift</th>
                    <th className="num">Hours</th>
                    <th className="num">Units</th>
                    <th>Status</th>
                    <th>Reviewed by</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((l) => (
                    <tr key={l.id}>
                      <td className="nowrap">{dateLabel(l.work_date)}</td>
                      <td>
                        <span className="strong">{l.worker_name}</span>
                        <span className="sub">{l.line_name}</span>
                      </td>
                      <td>
                        {l.batch_code}
                        <span className="sub">{l.product_name}</span>
                      </td>
                      <td className="nowrap">
                        {timeLabel(l.clock_in)} to {timeLabel(l.clock_out)}
                      </td>
                      <td className="num">{hours(l.hours_worked)}</td>
                      <td className="num">
                        {num(l.units_submitted)}
                        {l.target_qty ? <span className="sub">of {num(l.target_qty)}</span> : null}
                      </td>
                      <td>
                        <LogStatus l={l} />
                        {l.rejection_reason && <span className="sub">{l.rejection_reason}</span>}
                      </td>
                      <td>{l.reviewed_by_name ?? '—'}</td>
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
