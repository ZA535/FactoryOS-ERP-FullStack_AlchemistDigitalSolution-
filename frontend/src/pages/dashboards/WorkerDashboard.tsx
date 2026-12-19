import { ClipboardList, Pencil, Play, Send, Square } from 'lucide-react';
import { useState } from 'react';
import { MyOutputChart } from '../../components/charts';
import { TaskStatus } from '../../components/status';
import { DataState, Empty, Kpi, Kpis, lampFor, Panel, Skeleton } from '../../components/ui';
import { ClockOutModal, ShiftLogModal, SubmitOutputModal } from '../../components/workflow/WorkerModals';
import { api } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { dateLabel, elapsed, hours, num, SHIFT_LABEL, timeLabel, todayInFactory } from '../../lib/format';
import { useAction, useApi, useTick } from '../../lib/hooks';
import type { Task } from '../../lib/types';

interface MySummary {
  hours_today: number;
  hours_week: number;
  approved_hours_week: number;
  units_today: number;
  units_week: number;
  awaiting_review: number;
  needs_correction: number;
  tasks_today: number;
  target_today: number;
  qc_passed_30d: number;
  qc_defects_30d: number;
  daily: { date: string; hours: number; units: number }[];
}

type ModalState = { kind: 'clockout' | 'submit' | 'manual' | 'correct'; task: Task } | null;

function JobTicket({ t, today, onAction, busy, onClockIn }: { t: Task; today: string; busy: boolean; onAction: (m: ModalState) => void; onClockIn: (t: Task) => void }) {
  const onShift = t.status === 'in_progress' && !t.clock_out;
  const notSubmitted = t.status === 'in_progress' && !!t.clock_out;
  const isToday = t.work_date === today;
  return (
    <article className={`ticket${t.status === 'rejected' ? ' hazard' : ''}`} aria-label={`Task ${t.batch_code}`}>
      <div className="ticket-head">
        <div>
          <div className="ticket-batch">{t.batch_code}</div>
          <div className="ticket-product">
            {t.product_name} <span className="muted">({t.sku_code})</span>
          </div>
        </div>
        <TaskStatus t={t} />
      </div>
      <div className="ticket-body">
        <div>
          <div className="k">Target</div>
          <div className="v">
            {num(t.target_qty)} <span className="small muted">{t.unit_name}</span>
          </div>
        </div>
        <div>
          <div className="k">Completed</div>
          <div className="v">{t.units_submitted !== null && t.approval_status !== 'draft' ? num(t.units_submitted) : '—'}</div>
        </div>
        <div>
          <div className="k">{onShift ? 'On shift' : 'Hours'}</div>
          <div className="v">{onShift && t.clock_in ? elapsed(t.clock_in) : t.hours_worked ? hours(t.hours_worked) : '—'}</div>
        </div>
      </div>
      {!isToday && <div className="ticket-note grey">Work date {dateLabel(t.work_date)}</div>}
      {t.clock_in && (
        <div className="ticket-note grey">
          Clocked in {timeLabel(t.clock_in)}
          {t.clock_out ? `, out ${timeLabel(t.clock_out)}, ${t.break_minutes} min break` : ''}
        </div>
      )}
      {t.notes && <div className="ticket-note grey">Instructions: {t.notes}</div>}
      {t.status === 'rejected' && t.rejection_reason && (
        <div className="ticket-note red">
          <strong>Supervisor's reason:</strong> {t.rejection_reason}
        </div>
      )}
      <div className="ticket-actions">
        {t.status === 'assigned' && isToday && (
          <>
            <button className="btn primary lg" disabled={busy} onClick={() => onClockIn(t)}>
              <Play aria-hidden="true" /> Clock in
            </button>
            <button className="btn lg" onClick={() => onAction({ kind: 'manual', task: t })}>
              <ClipboardList aria-hidden="true" /> Enter shift log
            </button>
          </>
        )}
        {t.status === 'assigned' && !isToday && t.work_date < today && (
          <button className="btn lg" onClick={() => onAction({ kind: 'manual', task: t })}>
            <ClipboardList aria-hidden="true" /> Enter shift log
          </button>
        )}
        {onShift && (
          <button className="btn dark lg" onClick={() => onAction({ kind: 'clockout', task: t })}>
            <Square aria-hidden="true" /> Clock out
          </button>
        )}
        {notSubmitted && (
          <>
            <button className="btn primary lg" onClick={() => onAction({ kind: 'submit', task: t })}>
              <Send aria-hidden="true" /> Submit output
            </button>
            <button className="btn lg" onClick={() => onAction({ kind: 'correct', task: t })}>
              <Pencil aria-hidden="true" /> Fix times
            </button>
          </>
        )}
        {t.status === 'rejected' && (
          <button className="btn primary lg" onClick={() => onAction({ kind: 'correct', task: t })}>
            <Pencil aria-hidden="true" /> Correct and resubmit
          </button>
        )}
      </div>
    </article>
  );
}

export default function WorkerDashboard() {
  const me = useMe();
  useTick(30_000);
  const today = todayInFactory();
  const summary = useApi<MySummary>('/api/reports/my-summary');
  const todays = useApi<{ items: Task[] }>('/api/tasks', { work_date: today });
  const open = useApi<{ items: Task[] }>('/api/tasks', { status: 'rejected' });
  const unfinished = useApi<{ items: Task[] }>('/api/tasks', { status: 'in_progress' });
  const [modal, setModal] = useState<ModalState>(null);
  const { busy, run } = useAction();

  const reloadAll = () => {
    summary.reload();
    todays.reload();
    open.reload();
    unfinished.reload();
  };

  const tasks = new Map<string, Task>();
  for (const t of [...(unfinished.data?.items ?? []), ...(open.data?.items ?? []), ...(todays.data?.items ?? [])]) tasks.set(t.id, t);
  const list = [...tasks.values()].filter((t) => t.status !== 'cancelled');
  const onShift = list.find((t) => t.status === 'in_progress' && !t.clock_out);

  async function clockIn(t: Task) {
    const res = await run(() => api('/api/logs/clock-in', { method: 'POST', body: { task_id: t.id } }), `Clocked in on ${t.batch_code}`);
    if (res) reloadAll();
  }

  const s = summary.data;
  const qcRate = s && s.qc_passed_30d + s.qc_defects_30d > 0 ? Math.round((s.qc_passed_30d / (s.qc_passed_30d + s.qc_defects_30d)) * 1000) / 10 : null;

  return (
    <>
      {onShift && onShift.clock_in && (
        <div className="clocked-banner" role="status">
          <span className="lamp green" aria-hidden="true" />
          <div>
            <div className="t">{elapsed(onShift.clock_in)}</div>
            <div className="small" style={{ color: '#c7d2d9' }}>
              On shift on {onShift.batch_code} since {timeLabel(onShift.clock_in)}
            </div>
          </div>
          <div style={{ marginLeft: 'auto' }}>
            <button className="btn primary lg" onClick={() => setModal({ kind: 'clockout', task: onShift })}>
              <Square aria-hidden="true" /> Clock out
            </button>
          </div>
        </div>
      )}

      {s ? (
        <Kpis>
          <Kpi label="Hours today" value={s.hours_today.toFixed(2)} unit="h" foot={`${s.hours_week.toFixed(2)} h this week`} />
          <Kpi
            label="Units today"
            value={num(s.units_today)}
            foot={s.target_today ? `Target ${num(s.target_today)}` : 'No target today'}
            lamp={s.target_today && s.units_today ? lampFor((s.units_today / s.target_today) * 100, 95, 80) : 'off'}
          />
          <Kpi label="Waiting for supervisor" value={num(s.awaiting_review)} foot="Logs pending review" lamp={s.awaiting_review ? 'amber' : 'green'} />
          <Kpi label="Needs correction" value={num(s.needs_correction)} foot="Rejected logs" lamp={s.needs_correction ? 'red' : 'green'} />
          <Kpi label="QC pass rate" value={qcRate ?? '—'} unit={qcRate !== null ? '%' : undefined} foot="Your output, last 30 days" lamp={lampFor(qcRate, 97, 93)} />
        </Kpis>
      ) : (
        <Skeleton rows={2} height={40} />
      )}

      <section aria-label="My tasks">
        <div className="row" style={{ marginBottom: 12 }}>
          <h2>My tasks</h2>
          <span className="muted small">
            {dateLabel(today)}, {SHIFT_LABEL[me.shift_name]}
            {me.supervisor_name ? `, supervisor ${me.supervisor_name}` : ''}
          </span>
        </div>
        {todays.loading && !todays.data ? (
          <Skeleton rows={3} height={60} />
        ) : list.length === 0 ? (
          <Panel>
            <Empty title="No task assigned for today">Your line supervisor assigns your daily production task. Check back after the shift briefing.</Empty>
          </Panel>
        ) : (
          <div className="tickets">
            {list
              .sort((a, b) => (a.status === 'rejected' ? -1 : 0) - (b.status === 'rejected' ? -1 : 0) || b.work_date.localeCompare(a.work_date))
              .map((t) => (
                <JobTicket key={t.id} t={t} today={today} busy={busy} onAction={setModal} onClockIn={clockIn} />
              ))}
          </div>
        )}
      </section>

      <div className="cols-2-1">
        <Panel title="My output, last 14 days">
          <DataState state={summary}>{(d) => <MyOutputChart daily={d.daily} />}</DataState>
        </Panel>
        <Panel title="My profile">
          <dl className="stack" style={{ margin: 0 }}>
            {[
              ['Employee code', me.employee_code ?? '—'],
              ['Department', me.department_name ?? '—'],
              ['Production line', me.line_name ?? '—'],
              ['Shift', SHIFT_LABEL[me.shift_name]],
              ['Supervisor', me.supervisor_name ?? '—'],
              ['Approved hours this week', s ? `${s.approved_hours_week.toFixed(2)} h` : '—'],
            ].map(([k, v]) => (
              <div key={k} className="row" style={{ justifyContent: 'space-between' }}>
                <dt className="muted">{k}</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>

      {modal?.kind === 'clockout' && <ClockOutModal task={modal.task} onClose={() => setModal(null)} onDone={() => (setModal(null), reloadAll())} />}
      {modal?.kind === 'submit' && <SubmitOutputModal task={modal.task} onClose={() => setModal(null)} onDone={() => (setModal(null), reloadAll())} />}
      {(modal?.kind === 'manual' || modal?.kind === 'correct') && (
        <ShiftLogModal task={modal.task} mode={modal.kind} onClose={() => setModal(null)} onDone={() => (setModal(null), reloadAll())} />
      )}
    </>
  );
}
