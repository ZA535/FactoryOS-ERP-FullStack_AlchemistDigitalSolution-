import { Siren } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DataState, Kpi, Kpis, lampFor, lampForQueue, Panel } from '../../components/ui';
import { IssuesList, OrdersTable, RequestsTable, TeamTable } from '../../components/widgets';
import { IssueFormModal } from '../../components/workflow/IssueModals';
import { AssignTaskModal } from '../../components/workflow/OrderModals';
import { ReviewQueue } from '../../components/workflow/ReviewQueue';
import { useMe } from '../../lib/auth';
import { num } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import type { Issue, MaterialRequest, Order, TeamMember } from '../../lib/types';

export default function SupervisorDashboard() {
  const me = useMe();
  const team = useApi<{ items: TeamMember[] }>('/api/reports/team', undefined, { pollMs: 60_000 });
  const orders = useApi<{ items: Order[] }>('/api/orders', { active: 'true' });
  const issues = useApi<{ items: Issue[] }>('/api/issues', { open: 'true' });
  const requests = useApi<{ items: MaterialRequest[] }>('/api/inventory/requests', { open: 'true' });
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [flagging, setFlagging] = useState(false);

  const t = team.data?.items ?? [];
  const present = t.filter((w) => w.present).length;
  const clocked = t.filter((w) => w.clocked_in).length;
  const units = t.reduce((a, w) => a + w.units, 0);
  const target = t.reduce((a, w) => a + w.target, 0);
  const pending = t.reduce((a, w) => a + w.pending_reviews, 0);
  const eff = target ? Math.round((units / target) * 1000) / 10 : null;
  const reloadTeam = () => {
    team.reload();
    orders.reload();
  };

  return (
    <>
      <Kpis>
        <Kpi label="Team present" value={`${present}/${t.length}`} foot={`${clocked} clocked in now`} lamp={t.length ? lampFor((present / t.length) * 100, 90, 70) : 'off'} />
        <Kpi label="Units today" value={num(units)} foot={target ? `Target ${num(target)}` : 'No tasks assigned'} lamp={lampFor(eff, 95, 80)} />
        <Kpi label="Line efficiency" value={eff ?? '—'} unit={eff !== null ? '%' : undefined} foot="Produced against target" lamp={lampFor(eff, 95, 80)} />
        <Kpi label="Logs to review" value={num(pending)} foot="Hours and output" lamp={lampForQueue(pending, 1, 4)} />
        <Kpi label="Open line issues" value={num(issues.data?.items.length ?? 0)} foot={me.line_name ?? ''} lamp={issues.data?.items.some((i) => i.severity === 'high' || i.severity === 'critical') ? 'red' : issues.data?.items.length ? 'amber' : 'green'} />
      </Kpis>

      <ReviewQueue compact onChange={reloadTeam} />

      <div className="cols-2-1">
        <Panel title={`${me.line_name ?? 'My line'} today`} hint="Workers who report to you" flush actions={<Link className="btn sm" to="/team">Team & shifts</Link>}>
          <DataState state={team}>{(d) => <TeamTable team={d.items} onAssign={setAssignFor} />}</DataState>
        </Panel>
        <Panel
          title="Line issues"
          flush
          actions={
            <button className="btn primary sm" onClick={() => setFlagging(true)}>
              <Siren aria-hidden="true" /> Flag issue
            </button>
          }
        >
          <DataState state={issues}>{(d) => <IssuesList issues={d.items} onChange={issues.reload} />}</DataState>
        </Panel>
      </div>

      <Panel title="My production orders" hint="Batches assigned to you" flush actions={<Link className="btn sm" to="/orders">All orders</Link>}>
        <DataState state={orders}>{(d) => <OrdersTable orders={d.items} onChange={reloadTeam} compact />}</DataState>
      </Panel>

      <Panel title="My material requests" flush actions={<Link className="btn sm" to="/materials">History</Link>}>
        <DataState state={requests}>{(d) => <RequestsTable requests={d.items} onChange={requests.reload} />}</DataState>
      </Panel>

      {assignFor && <AssignTaskModal workerId={assignFor} onClose={() => setAssignFor(null)} onDone={() => (setAssignFor(null), reloadTeam())} />}
      {flagging && <IssueFormModal onClose={() => setFlagging(false)} onDone={() => (setFlagging(false), issues.reload())} />}
    </>
  );
}
