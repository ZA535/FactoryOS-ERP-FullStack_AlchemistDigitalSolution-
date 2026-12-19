import { Check, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { dateLabel, hours, num, timeLabel } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import type { WorkLog } from '../../lib/types';
import { DataState, Empty, Field, Modal, Panel } from '../ui';

export function RejectModal({ log, onClose, onDone }: { log: WorkLog; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () => api(`/api/logs/${log.id}/review`, { method: 'POST', body: { decision: 'reject', rejection_reason: reason.trim() } }),
      `Log sent back to ${log.worker_name} for correction`,
    );
    if (res) onDone();
  }
  return (
    <Modal title={`Reject ${log.worker_name}'s log`} sub={`${log.batch_code}, ${num(log.units_submitted)} ${log.unit_name}, ${hours(log.hours_worked)}`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label="What needs to be corrected?" help="The worker sees this reason and resubmits a corrected log">
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} placeholder="e.g. Count is 6 units higher than the rack tally" />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn danger" disabled={busy || reason.trim().length < 3}>
            Reject log
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Pending hours + output logs waiting for the supervisor (or dept head / admin). */
export function ReviewQueue({ onChange, compact }: { onChange?: () => void; compact?: boolean }) {
  const state = useApi<{ items: WorkLog[] }>('/api/logs', { approval_status: 'pending', limit: 200 }, { pollMs: 30_000 });
  const { busy, run } = useAction();
  const [rejecting, setRejecting] = useState<WorkLog | null>(null);

  async function approve(l: WorkLog) {
    const res = await run(() => api(`/api/logs/${l.id}/review`, { method: 'POST', body: { decision: 'approve' } }), `Approved ${l.worker_name}'s log; it is now in the QC queue`);
    if (res) {
      state.reload();
      onChange?.();
    }
  }

  const count = state.data?.items.length;
  return (
    <Panel title="Waiting for your review" hint={count !== undefined ? `${count} log${count === 1 ? '' : 's'}` : undefined} flush>
      <DataState
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={<Empty title="All caught up">No hours or output are waiting for review.</Empty>}
      >
        {(d) => (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Worker</th>
                  <th>Batch</th>
                  {!compact && <th>Date</th>}
                  <th>Shift</th>
                  <th className="num">Hours</th>
                  <th className="num">Units / target</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((l) => {
                  const over = l.target_qty && l.units_submitted > l.target_qty * 1.15;
                  return (
                    <tr key={l.id}>
                      <td>
                        <span className="strong">{l.worker_name}</span>
                        <span className="sub">{l.line_name}</span>
                      </td>
                      <td>
                        {l.batch_code}
                        {l.notes && <span className="sub" title={l.notes}>Note: {l.notes.length > 50 ? `${l.notes.slice(0, 50)}…` : l.notes}</span>}
                      </td>
                      {!compact && <td className="nowrap">{dateLabel(l.work_date)}</td>}
                      <td className="nowrap">
                        {timeLabel(l.clock_in)} to {timeLabel(l.clock_out)}
                        <span className="sub">{l.break_minutes} min break</span>
                      </td>
                      <td className="num">{hours(l.hours_worked)}</td>
                      <td className="num">
                        <span className="strong">{num(l.units_submitted)}</span> / {num(l.target_qty)}
                        {over && <span className="sub" style={{ color: 'var(--andon-amber)' }}>Over 115% of target, check count</span>}
                      </td>
                      <td className="actions">
                        <button className="btn good sm" disabled={busy} onClick={() => approve(l)}>
                          <Check aria-hidden="true" /> Approve
                        </button>
                        <button className="btn danger sm" disabled={busy} onClick={() => setRejecting(l)}>
                          <X aria-hidden="true" /> Reject
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DataState>
      {rejecting && (
        <RejectModal
          log={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            setRejecting(null);
            state.reload();
            onChange?.();
          }}
        />
      )}
    </Panel>
  );
}
