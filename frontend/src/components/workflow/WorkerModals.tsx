import { useMemo, useState, type FormEvent } from 'react';
import { api, type ApiError } from '../../lib/api';
import { factoryInputToIso, hours, isoToFactoryInput, num, timeLabel } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import type { Task } from '../../lib/types';
import { Field, Modal } from '../ui';

function previewHours(inIso: string | null, outIso: string | null, breakMin: number) {
  if (!inIso || !outIso) return null;
  return Math.round(((new Date(outIso).getTime() - new Date(inIso).getTime()) / 60000 - breakMin) / 60 * 100) / 100;
}

function HoursPreview({ value }: { value: number | null }) {
  if (value === null || Number.isNaN(value)) return null;
  const bad = value <= 0 || value > 16;
  return (
    <div className={`ticket-note ${bad ? 'red' : 'grey'}`} style={{ margin: '4px 0 0' }}>
      Hours worked: <strong>{hours(value)}</strong>
      {value <= 0 && ' (break is longer than the time on shift)'}
      {value > 16 && ' (more than 16 hours, ask your supervisor)'}
    </div>
  );
}

export function ClockOutModal({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone: () => void }) {
  const [breakMin, setBreakMin] = useState('30');
  const [custom, setCustom] = useState(false);
  const [outAt, setOutAt] = useState(isoToFactoryInput(new Date()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const outIso = custom ? factoryInputToIso(outAt) : new Date().toISOString();
  const b = Number(breakMin);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () => api(`/api/logs/${task.log_id}/clock-out`, { method: 'POST', body: { break_minutes: b, ...(custom ? { clock_out: outIso } : {}) } }),
      'Clocked out. Now submit your output.',
      (err: ApiError) => setErrors(err.fieldErrors),
    );
    if (res) onDone();
  }

  return (
    <Modal title="Clock out" sub={`${task.batch_code}, on shift since ${timeLabel(task.clock_in)}`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label="Break taken (minutes)" help="Lunch and tea breaks are not paid hours" error={errors.break_minutes}>
          <input type="number" inputMode="numeric" min={0} max={240} step={5} value={breakMin} onChange={(e) => setBreakMin(e.target.value)} required />
        </Field>
        <label className="row small">
          <input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} />
          I forgot to clock out on time, set the time I actually left
        </label>
        {custom && (
          <Field label="Clock-out time" error={errors.clock_out}>
            <input type="datetime-local" value={outAt} onChange={(e) => setOutAt(e.target.value)} required />
          </Field>
        )}
        <HoursPreview value={previewHours(task.clock_in, outIso, b)} />
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || breakMin === '' || b < 0}>
            Clock out
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function SubmitOutputModal({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone: () => void }) {
  const [units, setUnits] = useState(task.units_submitted ? String(task.units_submitted) : '');
  const [notes, setNotes] = useState(task.log_notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const u = Number(units);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () => api(`/api/logs/${task.log_id}/submit`, { method: 'POST', body: { units_submitted: u, notes: notes || null } }),
      'Output submitted for supervisor review',
      (err: ApiError) => setErrors(err.fieldErrors),
    );
    if (res) onDone();
  }

  return (
    <Modal title="Submit output and mark done" sub={`${task.batch_code}, ${task.product_name}`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="ticket-note grey" style={{ margin: 0 }}>
          Target for this task: <strong>{num(task.target_qty)} {task.unit_name}</strong>. Hours on this log: <strong>{hours(task.hours_worked)}</strong>
        </div>
        <Field label={`Units completed (${task.unit_name})`} error={errors.units_submitted}>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={units}
            onChange={(e) => setUnits(e.target.value)}
            aria-invalid={units !== '' && (u < 0 || !Number.isInteger(u))}
            required
          />
        </Field>
        <Field label="Notes for your supervisor" help="Optional: stoppages, die changes, anything that affected output" error={errors.notes}>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || units === '' || u < 0 || !Number.isInteger(u)}>
            Submit output
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Enter a whole shift at once, or correct a rejected / unsubmitted log and resubmit it. */
export function ShiftLogModal({ task, mode, onClose, onDone }: { task: Task; mode: 'manual' | 'correct'; onClose: () => void; onDone: () => void }) {
  const defaults = useMemo(() => {
    if (mode === 'correct' && task.clock_in) {
      return {
        in: isoToFactoryInput(task.clock_in),
        out: task.clock_out ? isoToFactoryInput(task.clock_out) : isoToFactoryInput(new Date()),
        brk: String(task.break_minutes ?? 30),
        units: String(task.units_submitted ?? ''),
        notes: task.log_notes ?? '',
      };
    }
    return { in: `${task.work_date}T08:00`, out: `${task.work_date}T16:30`, brk: '30', units: '', notes: '' };
  }, [task, mode]);
  const [clockIn, setClockIn] = useState(defaults.in);
  const [clockOut, setClockOut] = useState(defaults.out);
  const [breakMin, setBreakMin] = useState(defaults.brk);
  const [units, setUnits] = useState(defaults.units);
  const [notes, setNotes] = useState(defaults.notes);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();

  const inIso = clockIn ? factoryInputToIso(clockIn) : null;
  const outIso = clockOut ? factoryInputToIso(clockOut) : null;
  const h = previewHours(inIso, outIso, Number(breakMin));
  const u = Number(units);
  const valid = inIso && outIso && h !== null && h > 0 && h <= 16 && units !== '' && u >= 0 && Number.isInteger(u);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const onError = (err: ApiError) => setErrors(err.fieldErrors);
    if (mode === 'manual') {
      const res = await run(
        () =>
          api('/api/logs', {
            method: 'POST',
            body: { task_id: task.id, clock_in: inIso, clock_out: outIso, break_minutes: Number(breakMin), units_submitted: u, notes: notes || null },
          }),
        'Shift log submitted for supervisor review',
        onError,
      );
      if (res) onDone();
      return;
    }
    const corrected = await run(
      () =>
        api(`/api/logs/${task.log_id}`, {
          method: 'PATCH',
          body: { clock_in: inIso, clock_out: outIso, break_minutes: Number(breakMin), units_submitted: u, notes: notes || null },
        }),
      undefined,
      onError,
    );
    if (!corrected) return;
    const res = await run(
      () => api(`/api/logs/${task.log_id}/submit`, { method: 'POST', body: { units_submitted: u } }),
      'Corrected log resubmitted for review',
      onError,
    );
    if (res) onDone();
  }

  return (
    <Modal
      title={mode === 'manual' ? 'Enter shift log' : 'Correct and resubmit'}
      sub={`${task.batch_code}, ${task.product_name}, target ${num(task.target_qty)} ${task.unit_name}`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="stack">
        {mode === 'correct' && task.rejection_reason && (
          <div className="ticket-note red" style={{ margin: 0 }}>
            <strong>Supervisor's reason:</strong> {task.rejection_reason}
          </div>
        )}
        <div className="form-grid">
          <Field label="Clock in" error={errors.clock_in}>
            <input type="datetime-local" value={clockIn} onChange={(e) => setClockIn(e.target.value)} required />
          </Field>
          <Field label="Clock out" error={errors.clock_out}>
            <input type="datetime-local" value={clockOut} onChange={(e) => setClockOut(e.target.value)} required />
          </Field>
          <Field label="Break (minutes)" error={errors.break_minutes}>
            <input type="number" min={0} max={240} step={5} value={breakMin} onChange={(e) => setBreakMin(e.target.value)} required />
          </Field>
          <Field label={`Units completed (${task.unit_name})`} error={errors.units_submitted}>
            <input type="number" min={0} step={1} value={units} onChange={(e) => setUnits(e.target.value)} required />
          </Field>
          <Field label="Notes" className="full" help="Optional" error={errors.notes}>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
        </div>
        <HoursPreview value={h} />
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !valid}>
            {mode === 'manual' ? 'Submit shift log' : 'Resubmit for review'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
