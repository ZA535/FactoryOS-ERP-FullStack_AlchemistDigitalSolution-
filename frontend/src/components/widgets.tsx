import { CircleAlert, Eye, PackagePlus, Pencil, Plus, RotateCcw, Wrench } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useMe } from '../lib/auth';
import { dateLabel, hours, num, relative, SHIFT_LABEL } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { Issue, MaterialRequest, Order, Overview, TeamMember } from '../lib/types';
import { ISSUE_TYPE_LABEL, IssueStatus, OrderStatus, RequestStatus, Severity } from './status';
import { Empty, Meter, Pill } from './ui';
import { AssignTechModal, ResolveIssueModal } from './workflow/IssueModals';
import { RejectRequestModal } from './workflow/InventoryModals';
import { AssignTaskModal, MaterialRequestModal, OrderDetailModal, OrderFormModal } from './workflow/OrderModals';

// ---------------------------------------------------------------- orders

export function OrdersTable({ orders, onChange, compact }: { orders: Order[]; onChange: () => void; compact?: boolean }) {
  const me = useMe();
  const [detail, setDetail] = useState<string | null>(null);
  const [editing, setEditing] = useState<Order | null>(null);
  const [assigning, setAssigning] = useState<Order | null>(null);
  const [requesting, setRequesting] = useState<Order | null>(null);
  const { busy, run } = useAction();
  const canManage = me.role === 'admin' || me.role === 'dept_head';
  const isSupervisor = me.role === 'supervisor';
  const active = (o: Order) => ['pending', 'in_progress', 'on_hold'].includes(o.status);

  async function setStatus(o: Order, status: string, label: string) {
    const res = await run(() => api(`/api/orders/${o.id}`, { method: 'PATCH', body: { status } }), `${o.batch_code} ${label}`);
    if (res) onChange();
  }

  if (!orders.length) return <Empty title="No production orders match">Orders appear here once a department head or admin creates them.</Empty>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Batch</th>
            {!compact && <th>Department</th>}
            <th>Supervisor</th>
            <th>Due</th>
            <th className="num">Target</th>
            <th>Produced</th>
            {!compact && <th className="num">QC passed</th>}
            <th>Status</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>
                <button className="btn ghost sm" style={{ padding: 0, minHeight: 0, fontWeight: 600 }} onClick={() => setDetail(o.id)}>
                  {o.batch_code}
                </button>
                <span className="sub">{o.product_name}</span>
              </td>
              {!compact && <td>{o.department_name}</td>}
              <td>
                {o.assigned_to_name ?? <Pill tone="amber">Not assigned</Pill>}
                {o.line_name && <span className="sub">{o.line_name}</span>}
              </td>
              <td className="nowrap">{dateLabel(o.due_date)}</td>
              <td className="num">
                {num(o.target_qty)}
                <span className="sub">{o.unit_name}</span>
              </td>
              <td>
                <Meter value={o.units_submitted} max={o.target_qty} label={`${num(o.units_submitted)} of ${num(o.target_qty)} produced`} />
                <span className="sub">{num(o.units_submitted)} produced</span>
              </td>
              {!compact && (
                <td className="num">
                  {num(o.qc_passed)}
                  {o.qc_defects > 0 && <span className="sub">{num(o.qc_defects)} defects</span>}
                </td>
              )}
              <td>
                <OrderStatus s={o.status} />
              </td>
              <td className="actions">
                {isSupervisor && ['pending', 'in_progress'].includes(o.status) && (
                  <>
                    <button className="btn sm" onClick={() => setAssigning(o)}>
                      <Plus aria-hidden="true" /> Task
                    </button>
                    <button className="btn sm" onClick={() => setRequesting(o)}>
                      <PackagePlus aria-hidden="true" /> Material
                    </button>
                  </>
                )}
                {canManage && active(o) && (
                  <>
                    <button className="btn sm" onClick={() => setEditing(o)} aria-label={`Edit ${o.batch_code}`}>
                      <Pencil aria-hidden="true" />
                    </button>
                    {o.status === 'on_hold' ? (
                      <button className="btn sm" disabled={busy} onClick={() => setStatus(o, 'in_progress', 'resumed')}>
                        Resume
                      </button>
                    ) : (
                      <button className="btn sm" disabled={busy} onClick={() => setStatus(o, 'on_hold', 'put on hold')}>
                        Hold
                      </button>
                    )}
                    {o.status === 'in_progress' && (
                      <button className="btn sm" disabled={busy} onClick={() => setStatus(o, 'completed', 'closed as completed')}>
                        Close
                      </button>
                    )}
                    <button
                      className="btn danger sm"
                      disabled={busy}
                      onClick={() => window.confirm(`Cancel ${o.batch_code}? Unstarted tasks will be cancelled too.`) && setStatus(o, 'cancelled', 'cancelled')}
                    >
                      Cancel
                    </button>
                  </>
                )}
                {!isSupervisor && !canManage && (
                  <button className="btn sm" onClick={() => setDetail(o.id)}>
                    <Eye aria-hidden="true" /> View
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {detail && <OrderDetailModal orderId={detail} onClose={() => setDetail(null)} />}
      {editing && <OrderFormModal order={editing} onClose={() => setEditing(null)} onDone={() => (setEditing(null), onChange())} />}
      {assigning && <AssignTaskModal order={assigning} onClose={() => setAssigning(null)} onDone={() => (setAssigning(null), onChange())} />}
      {requesting && <MaterialRequestModal order={requesting} onClose={() => setRequesting(null)} onDone={() => (setRequesting(null), onChange())} />}
    </div>
  );
}

// ---------------------------------------------------------------- issues

export function IssuesList({ issues, onChange }: { issues: Issue[]; onChange: () => void }) {
  const me = useMe();
  const [resolving, setResolving] = useState<Issue | null>(null);
  const [assigning, setAssigning] = useState<Issue | null>(null);
  const { busy, run } = useAction();
  const manager = ['dept_head', 'plant_manager', 'admin'].includes(me.role);
  const canWork = (i: Issue) => manager || (me.role === 'maintenance' && (i.issue_type === 'machine_downtime' || i.assigned_to === me.id));

  async function patch(i: Issue, body: object, msg: string) {
    const res = await run(() => api(`/api/issues/${i.id}`, { method: 'PATCH', body }), msg);
    if (res) onChange();
  }

  if (!issues.length) return <Empty title="No line issues">Nothing is blocking production right now.</Empty>;
  return (
    <ul className="list">
      {issues.map((i) => {
        const blocking = i.status !== 'resolved' && i.issue_type === 'machine_downtime' && (i.severity === 'high' || i.severity === 'critical');
        return (
          <li key={i.id} className={blocking ? 'hazard' : undefined} style={{ flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="row" style={{ gap: 8 }}>
                <span className="title">{i.title}</span>
                <Severity s={i.severity} />
                <IssueStatus s={i.status} />
              </div>
              <div className="detail">
                {ISSUE_TYPE_LABEL[i.issue_type]} on {i.line_name ?? i.department_name}. Raised by {i.raised_by_name} {relative(i.created_at)}
                {i.assigned_to_name ? `. Assigned to ${i.assigned_to_name}` : ''}.
              </div>
              {i.description && <div className="detail" style={{ marginTop: 4, color: 'var(--ink-2)' }}>{i.description}</div>}
              {i.status === 'resolved' && i.resolution_notes && (
                <div className="detail" style={{ marginTop: 4 }}>
                  Resolved by {i.resolved_by_name}: {i.resolution_notes}
                </div>
              )}
            </div>
            {canWork(i) && (
              <div className="row" style={{ gap: 6 }}>
                {manager && i.status !== 'resolved' && (
                  <button className="btn sm" onClick={() => setAssigning(i)}>
                    <Wrench aria-hidden="true" /> {i.assigned_to ? 'Reassign' : 'Assign'}
                  </button>
                )}
                {i.status === 'open' && (
                  <button className="btn sm" disabled={busy} onClick={() => patch(i, { status: 'in_progress' }, 'Marked as being fixed')}>
                    Start fix
                  </button>
                )}
                {i.status !== 'resolved' && (
                  <button className="btn good sm" onClick={() => setResolving(i)}>
                    Resolve
                  </button>
                )}
                {i.status === 'resolved' && manager && (
                  <button className="btn sm" disabled={busy} onClick={() => patch(i, { status: 'open' }, 'Issue reopened')}>
                    <RotateCcw aria-hidden="true" /> Reopen
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
      {resolving && <ResolveIssueModal issue={resolving} onClose={() => setResolving(null)} onDone={() => (setResolving(null), onChange())} />}
      {assigning && <AssignTechModal issue={assigning} onClose={() => setAssigning(null)} onDone={() => (setAssigning(null), onChange())} />}
    </ul>
  );
}

// ---------------------------------------------------------------- material requests

export function RequestsTable({ requests, onChange }: { requests: MaterialRequest[]; onChange: () => void }) {
  const me = useMe();
  const [rejecting, setRejecting] = useState<MaterialRequest | null>(null);
  const { busy, run } = useAction();
  const stores = me.role === 'inventory_manager' || me.role === 'admin';

  async function decide(r: MaterialRequest, decision: 'approve' | 'issue') {
    const res = await run(
      () => api(`/api/inventory/requests/${r.id}/decision`, { method: 'POST', body: { decision } }),
      decision === 'issue' ? `Issued ${num(r.quantity)} ${r.unit} of ${r.item_name} to ${r.batch_code}` : 'Request approved',
    );
    if (res) onChange();
  }

  if (!requests.length) return <Empty title="No material requests">Requests from line supervisors appear here.</Empty>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Material</th>
            <th className="num">Quantity</th>
            <th>Batch</th>
            <th>Requested by</th>
            <th>Status</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {requests.map((r) => {
            const short = r.item_stock < r.quantity;
            return (
              <tr key={r.id}>
                <td>
                  <span className="strong">{r.item_name}</span>
                  {['pending', 'approved'].includes(r.status) && (
                    <span className="sub" style={short ? { color: 'var(--andon-red)' } : undefined}>
                      {num(r.item_stock)} {r.unit} in stock{short ? ', not enough to issue' : ''}
                    </span>
                  )}
                </td>
                <td className="num">
                  {num(r.quantity)} {r.unit}
                </td>
                <td>
                  {r.batch_code}
                  <span className="sub">{r.department_name}</span>
                </td>
                <td>
                  {r.requested_by_name}
                  <span className="sub">{relative(r.created_at)}</span>
                </td>
                <td>
                  <RequestStatus s={r.status} />
                  {r.decision_reason && <span className="sub">{r.decision_reason}</span>}
                </td>
                <td className="actions">
                  {stores && r.status === 'pending' && (
                    <button className="btn sm" disabled={busy} onClick={() => decide(r, 'approve')}>
                      Approve
                    </button>
                  )}
                  {stores && ['pending', 'approved'].includes(r.status) && (
                    <>
                      <button className="btn good sm" disabled={busy || short} onClick={() => decide(r, 'issue')} title={short ? 'Not enough stock' : undefined}>
                        Issue
                      </button>
                      <button className="btn danger sm" disabled={busy} onClick={() => setRejecting(r)}>
                        Reject
                      </button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rejecting && <RejectRequestModal request={rejecting} onClose={() => setRejecting(null)} onDone={() => (setRejecting(null), onChange())} />}
    </div>
  );
}

// ---------------------------------------------------------------- team

export function TeamTable({ team, onAssign }: { team: TeamMember[]; onAssign?: (workerId: string) => void }) {
  if (!team.length) return <Empty title="No workers on this team yet" />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Worker</th>
            <th>Shift</th>
            <th>Today</th>
            <th className="num">Hours</th>
            <th>Units / target</th>
            {onAssign && (
              <th>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {team.map((w) => (
            <tr key={w.worker_id}>
              <td>
                <span className="strong">{w.full_name}</span>
                <span className="sub">
                  {w.line_name ?? 'No line'}
                  {w.employee_code ? `, ${w.employee_code}` : ''}
                </span>
              </td>
              <td>{SHIFT_LABEL[w.shift_name]?.replace(' shift', '')}</td>
              <td>
                {w.clocked_in ? (
                  <Pill tone="blue">On shift</Pill>
                ) : w.pending_reviews ? (
                  <Pill tone="amber">Waiting for review</Pill>
                ) : w.rejected ? (
                  <Pill tone="red">Correcting log</Pill>
                ) : w.present ? (
                  <Pill tone="green">Logged</Pill>
                ) : w.tasks ? (
                  <Pill tone="grey">Not clocked in</Pill>
                ) : (
                  <Pill tone="grey">No task</Pill>
                )}
              </td>
              <td className="num">{w.hours ? hours(w.hours) : '—'}</td>
              <td>
                {w.target ? (
                  <>
                    <Meter value={w.units} max={w.target} label={`${w.units} of ${w.target}`} />
                    <span className="sub">
                      {num(w.units)} / {num(w.target)}
                    </span>
                  </>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
              {onAssign && (
                <td className="actions">
                  <button className="btn sm" onClick={() => onAssign(w.worker_id)}>
                    <Plus aria-hidden="true" /> Assign
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- bottlenecks

export function Bottlenecks({ items }: { items: Overview['bottlenecks'] }) {
  if (!items.length) return <Empty title="No bottlenecks detected">Every line is on target and nothing is blocked.</Empty>;
  return (
    <ul className="list">
      {items.slice(0, 8).map((b, idx) => (
        <li key={idx}>
          <span className={`lamp ${b.severity === 'high' ? 'red' : 'amber'}`} aria-hidden="true" />
          <div>
            <div className="title">{b.title}</div>
            <div className="detail">{b.detail}</div>
          </div>
          <span className="sr-only">{b.severity} severity</span>
        </li>
      ))}
    </ul>
  );
}

export function ShortageList({ items }: { items: Overview['shortages'] }) {
  if (!items.length) return <Empty title="All raw materials above reorder level" />;
  return (
    <ul className="list">
      {items.map((s) => (
        <li key={s.id}>
          <CircleAlert aria-hidden="true" style={{ width: 18, color: 'var(--andon-red)', flex: 'none', marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            <div className="title">{s.name}</div>
            <div className="detail">
              {num(s.current_qty)} {s.unit} in stock, reorder at {num(s.reorder_level)} {s.unit}
              {s.requested_qty > 0 ? `. ${num(s.requested_qty)} ${s.unit} requested by lines` : ''}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
