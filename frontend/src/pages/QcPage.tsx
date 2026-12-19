import { ListChecks } from 'lucide-react';
import { useState } from 'react';
import { LogStatus, QcPill } from '../components/status';
import { DataState, Empty, Field, Panel, Tabs } from '../components/ui';
import { InspectModal } from '../components/workflow/InspectModal';
import { useAuth } from '../lib/auth';
import { addDays, dateLabel, dateTimeLabel, num, relative, todayInFactory } from '../lib/format';
import { useApi } from '../lib/hooks';
import { useOrg } from '../lib/useOrg';
import type { Inspection, WorkLog } from '../lib/types';

/** Supervisor-approved output waiting for inspection. */
export function QcQueue({ onChange }: { onChange?: () => void }) {
  const { hasRole } = useAuth();
  const [batch, setBatch] = useState('');
  const state = useApi<{ items: WorkLog[] }>('/api/qc/queue', { batch_code: batch || undefined }, { pollMs: 30_000 });
  const [inspecting, setInspecting] = useState<WorkLog | null>(null);
  const canInspect = hasRole('qc_inspector', 'admin');
  return (
    <Panel
      title="Inspection queue"
      hint={state.data ? `${state.data.items.length} waiting` : undefined}
      flush
      actions={
        <input
          aria-label="Search batch code"
          placeholder="Search batch"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          style={{ width: 180, minHeight: 32, padding: '5px 9px' }}
        />
      }
    >
      <DataState state={state} isEmpty={(d) => !d.items.length} empty={<Empty title="Queue is clear" icon={<ListChecks aria-hidden="true" />}>Approved output appears here for inspection.</Empty>}>
        {(d) => (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Line / worker</th>
                  <th>Produced</th>
                  <th className="num">Units</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <span className="strong">{l.batch_code}</span>
                      <span className="sub">{l.product_name}</span>
                    </td>
                    <td>
                      {l.line_name ?? l.department_name}
                      <span className="sub">{l.worker_name}</span>
                    </td>
                    <td>
                      {dateLabel(l.work_date)}
                      <span className="sub">approved {l.reviewed_at ? relative(l.reviewed_at) : ''} by {l.reviewed_by_name}</span>
                    </td>
                    <td className="num strong">
                      {num(l.units_submitted)} <span className="sub">{l.unit_name}</span>
                    </td>
                    <td>
                      <LogStatus l={l} />
                    </td>
                    <td className="actions">
                      {canInspect && (
                        <button className="btn primary sm" onClick={() => setInspecting(l)}>
                          {l.qc_status === 'rework' ? 'Re-inspect' : 'Inspect'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataState>
      {inspecting && (
        <InspectModal
          log={inspecting}
          onClose={() => setInspecting(null)}
          onDone={() => {
            setInspecting(null);
            state.reload();
            onChange?.();
          }}
        />
      )}
    </Panel>
  );
}

export function InspectionsTable({ items }: { items: Inspection[] }) {
  if (!items.length) return <Empty title="No inspections match these filters" />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Inspected</th>
            <th>Batch</th>
            <th>Line / worker</th>
            <th className="num">Passed</th>
            <th className="num">Defective</th>
            <th>Defect reason</th>
            <th>Result</th>
            <th>Inspector</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <td className="nowrap">{dateTimeLabel(i.inspected_at)}</td>
              <td>
                <span className="strong">{i.batch_code}</span>
                <span className="sub">{i.product_name}</span>
              </td>
              <td>
                {i.line_name ?? i.department_name}
                <span className="sub">{i.worker_name}</span>
              </td>
              <td className="num">{num(i.passed_qty)}</td>
              <td className="num">{num(i.defect_qty)}</td>
              <td>
                {i.defect_reason ?? '—'}
                {i.notes && <span className="sub">{i.notes}</span>}
              </td>
              <td>
                <QcPill s={i.qc_status} />
              </td>
              <td>{i.inspector_name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function QcPage() {
  const org = useOrg();
  const [tab, setTab] = useState<'queue' | 'history'>('queue');
  const [from, setFrom] = useState(addDays(todayInFactory(), -13));
  const [to, setTo] = useState(todayInFactory());
  const [status, setStatus] = useState('');
  const [batch, setBatch] = useState('');
  const [dept, setDept] = useState('');
  const history = useApi<{ items: Inspection[] }>(tab === 'history' ? '/api/qc/inspections' : null, {
    from,
    to,
    qc_status: status || undefined,
    batch_code: batch || undefined,
    department_id: dept || undefined,
    limit: 300,
  });

  return (
    <>
      <div className="panel">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'queue', label: 'Inspection queue' },
            { value: 'history', label: 'Inspection history' },
          ]}
        />
      </div>
      {tab === 'queue' ? (
        <QcQueue />
      ) : (
        <Panel
          title="Inspection history"
          flush
          actions={
            <div className="filters">
              <Field label="From">
                <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="To">
                <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
              </Field>
              <Field label="Result">
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">All</option>
                  <option value="passed">Passed</option>
                  <option value="rework">Rework</option>
                  <option value="rejected">Rejected</option>
                </select>
              </Field>
              <Field label="Department">
                <select value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value="">All</option>
                  {org.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Batch">
                <input value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="Batch code" />
              </Field>
            </div>
          }
        >
          <DataState state={history}>{(d) => <InspectionsTable items={d.items} />}</DataState>
        </Panel>
      )}
    </>
  );
}
