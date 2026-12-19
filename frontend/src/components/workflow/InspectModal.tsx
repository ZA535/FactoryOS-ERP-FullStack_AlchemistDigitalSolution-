import { useEffect, useState, type FormEvent } from 'react';
import { api, type ApiError } from '../../lib/api';
import { num } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import type { WorkLog } from '../../lib/types';
import { Field, Modal, Segmented } from '../ui';

const REASONS = ['Packaging tear', 'Size mismatch', 'Surface damage', 'Surface scratch', 'Weld porosity', 'Paint run', 'Burr on edge', 'Loose fastener', 'Wrong labelling'];

type Status = 'passed' | 'rework' | 'rejected';

export function InspectModal({ log, onClose, onDone }: { log: WorkLog; onClose: () => void; onDone: () => void }) {
  const total = log.units_submitted;
  const [status, setStatus] = useState<Status>('passed');
  const [passed, setPassed] = useState(String(total));
  const [reason, setReason] = useState('');
  const [otherReason, setOtherReason] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();

  useEffect(() => {
    if (status === 'rejected') setPassed('0');
  }, [status]);

  const p = Number(passed);
  const defects = Math.max(0, total - (Number.isFinite(p) ? p : 0));
  const defectReason = reason === 'Other' ? otherReason.trim() : reason;
  const problems: string[] = [];
  if (passed === '' || !Number.isInteger(p) || p < 0) problems.push('Passed units must be a whole number, 0 or more');
  if (p > total) problems.push(`Passed units cannot exceed the ${total} submitted`);
  if (status === 'passed' && p <= 0) problems.push('A passed batch needs at least one passed unit');
  if (status === 'rejected' && p !== 0) problems.push('A rejected batch has no passed units');
  if (defects > 0 && defectReason.length < 3) problems.push('Choose a defect reason');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () =>
        api<{ stock_received: number; order_completed: boolean }>('/api/qc/inspections', {
          method: 'POST',
          body: {
            log_id: log.id,
            passed_qty: p,
            defect_qty: defects,
            qc_status: status,
            ...(defectReason ? { defect_reason: defectReason } : {}),
            notes: notes || null,
          },
        }),
      (r) =>
        status === 'passed'
          ? `${num(r.stock_received)} ${log.unit_name} received into finished goods${r.order_completed ? `; batch ${log.batch_code} completed` : ''}`
          : status === 'rework'
            ? `${log.batch_code} held for rework`
            : `${log.batch_code} rejected`,
      (err: ApiError) => setErrors(err.fieldErrors),
    );
    if (res) onDone();
  }

  return (
    <Modal title={`Inspect ${log.batch_code}`} sub={`${log.product_name} by ${log.worker_name} (${log.line_name ?? log.department_name}), ${num(total)} ${log.unit_name} submitted`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        {log.qc_status === 'rework' && log.last_qc_notes && (
          <div className="ticket-note grey" style={{ margin: 0 }}>
            Previous inspection held this for rework: {log.last_qc_notes}
          </div>
        )}
        <Field label="Result">
          <Segmented<Status>
            label="Inspection result"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'passed', label: 'Passed' },
              { value: 'rework', label: 'Hold for rework' },
              { value: 'rejected', label: 'Rejected' },
            ]}
          />
        </Field>
        <div className="form-grid">
          <Field label={`Passed units (${log.unit_name})`} error={errors.passed_qty} help={status === 'passed' ? 'Only these units enter finished-goods stock' : undefined}>
            <input type="number" min={0} max={total} step={1} value={passed} onChange={(e) => setPassed(e.target.value)} disabled={status === 'rejected'} required />
          </Field>
          <Field label="Defective / rejected units" help="Submitted minus passed">
            <input type="number" value={defects} readOnly aria-readonly="true" />
          </Field>
          {defects > 0 && (
            <Field label="Defect reason" error={errors.defect_reason} className={reason === 'Other' ? '' : 'full'}>
              <select value={reason} onChange={(e) => setReason(e.target.value)} required>
                <option value="">Choose a reason</option>
                {REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
                <option>Other</option>
              </select>
            </Field>
          )}
          {defects > 0 && reason === 'Other' && (
            <Field label="Describe the defect">
              <input value={otherReason} onChange={(e) => setOtherReason(e.target.value)} maxLength={200} required />
            </Field>
          )}
          <Field label="Inspector notes" className="full" help="Optional">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
        </div>
        {problems.length > 0 && passed !== '' && (
          <ul className="small" style={{ color: 'var(--andon-red)', margin: 0, paddingLeft: 18 }}>
            {problems.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className={`btn ${status === 'passed' ? 'good' : status === 'rejected' ? 'danger' : 'primary'}`} disabled={busy || problems.length > 0}>
            {status === 'passed' ? 'Pass batch output' : status === 'rework' ? 'Hold for rework' : 'Reject batch output'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
