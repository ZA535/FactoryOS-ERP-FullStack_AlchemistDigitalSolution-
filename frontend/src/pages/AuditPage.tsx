import { Fragment, useState } from 'react';
import { DataState, Empty, Field, Panel } from '../components/ui';
import { dateTimeLabel, ROLE_LABEL } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { Role } from '../lib/types';

interface AuditEntry {
  id: number;
  actor_name: string | null;
  actor_role: Role | null;
  action: string;
  target_table: string;
  target_id: string | null;
  details: Record<string, any>;
  ip_address: string | null;
  created_at: string;
}

const VERB: Record<string, string> = {
  create: 'created',
  update: 'edited',
  approve: 'approved',
  reject: 'rejected',
  submit: 'submitted',
  resubmit: 'resubmitted',
  assign: 'assigned',
  issue: 'issued',
  request: 'requested',
  resolve: 'resolved',
  reopen: 'reopened',
  deactivate: 'deactivated',
  reactivate: 'reactivated',
  role_change: 'changed role of',
  transfer: 'transferred',
  login: 'signed in',
  clock_in: 'clocked in',
  clock_out: 'clocked out',
  passed: 'passed QC',
  rework: 'held for rework',
  rejected: 'rejected at QC',
  completed: 'completed',
  cancelled: 'cancelled',
  manual_entry: 'entered a shift log',
  correct: 'corrected',
  qc_receipt: 'received from QC',
  export: 'exported',
};

function summarize(e: AuditEntry) {
  const d = e.details ?? {};
  const bits = [d.batch_code, d.title, d.item, d.quantity !== undefined ? `qty ${d.quantity}` : null, d.units_submitted !== undefined ? `${d.units_submitted} units` : null, d.rejection_reason ? `reason: ${d.rejection_reason}` : null, d.format ? `${String(d.format).toUpperCase()} ${d.from} to ${d.to}` : null]
    .filter(Boolean)
    .join(', ');
  if (bits) return bits;
  if (d.changes && Object.keys(d.changes).length) return `changed ${Object.keys(d.changes).join(', ')}`;
  return '';
}

export default function AuditPage() {
  const [action, setAction] = useState('');
  const [table, setTable] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const facets = useApi<{ actions: string[]; tables: string[] }>('/api/audit-logs/facets');
  const state = useApi<{ items: AuditEntry[]; total: number; page: number; limit: number }>('/api/audit-logs', {
    action: action || undefined,
    target_table: table || undefined,
    search: search || undefined,
    from: from || undefined,
    to: to || undefined,
    page,
    limit: 50,
  });
  const reset = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };
  const pages = state.data ? Math.max(1, Math.ceil(state.data.total / state.data.limit)) : 1;

  return (
    <Panel title="Audit log" hint={state.data ? `${state.data.total.toLocaleString()} entries` : undefined} flush>
      <div className="panel-body" style={{ borderBottom: '1px solid var(--rule)' }}>
        <div className="filters">
          <Field label="Search" className="grow">
            <input value={search} onChange={(e) => reset(setSearch)(e.target.value)} placeholder="Person, batch code, detail" />
          </Field>
          <Field label="Action">
            <select value={action} onChange={(e) => reset(setAction)(e.target.value)}>
              <option value="">All actions</option>
              {facets.data?.actions.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </Field>
          <Field label="Record type">
            <select value={table} onChange={(e) => reset(setTable)(e.target.value)}>
              <option value="">All</option>
              {facets.data?.tables.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="From">
            <input type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} />
          </Field>
        </div>
      </div>
      <DataState state={state} isEmpty={(d) => !d.items.length} empty={<Empty title="No audit entries match" />}>
        {(d) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Who</th>
                    <th>What</th>
                    <th>Details</th>
                    <th>
                      <span className="sr-only">Raw data</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((e) => {
                    const verb = VERB[e.action.split('.').pop() ?? ''] ?? e.action;
                    return (
                      <Fragment key={e.id}>
                        <tr>
                          <td className="nowrap">{dateTimeLabel(e.created_at)}</td>
                          <td>
                            <span className="strong">{e.actor_name ?? 'System'}</span>
                            {e.actor_role && <span className="sub">{ROLE_LABEL[e.actor_role]}</span>}
                          </td>
                          <td>
                            {verb} {e.action !== 'auth.login' && <span className="muted">{e.target_table.replace(/_/g, ' ')}</span>}
                            <span className="sub">{e.action}</span>
                          </td>
                          <td style={{ maxWidth: 420 }}>{summarize(e) || <span className="muted">—</span>}</td>
                          <td className="actions">
                            <button className="btn ghost sm" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                              {open === e.id ? 'Hide' : 'Data'}
                            </button>
                          </td>
                        </tr>
                        {open === e.id && (
                          <tr>
                            <td colSpan={5} style={{ background: '#f7f8f7' }}>
                              <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                {JSON.stringify({ target_id: e.target_id, ip: e.ip_address, ...e.details }, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="row panel-body" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--rule)' }}>
              <span className="muted small">
                Page {page} of {pages}
              </span>
              <div className="row">
                <button className="btn sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Newer
                </button>
                <button className="btn sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                  Older
                </button>
              </div>
            </div>
          </>
        )}
      </DataState>
    </Panel>
  );
}
