import { Download, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CompareChart, DefectTrendChart, TargetActualChart } from '../../components/charts';
import { DataState, Empty, ErrorBox, Kpi, Kpis, lampFor, lampForQueue, Panel, Skeleton } from '../../components/ui';
import { Bottlenecks, IssuesList, OrdersTable, ShortageList } from '../../components/widgets';
import { OrderFormModal } from '../../components/workflow/OrderModals';
import { ReviewQueue } from '../../components/workflow/ReviewQueue';
import { download } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { dateLabel, hours, num, pct, shortDate } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import type { Issue, Order, TodayOverview } from '../../lib/types';

/**
 * "Today's Factory Overview" for the Plant Manager and CEO (all departments),
 * and the department-scoped version for Department Heads.
 */
export default function ManagerDashboard() {
  const me = useMe();
  const isDeptHead = me.role === 'dept_head';
  const today = useApi<TodayOverview>('/api/reports/today', undefined, { pollMs: 60_000 });
  const orders = useApi<{ items: Order[] }>(isDeptHead ? '/api/orders' : null, { active: 'true' });
  const issues = useApi<{ items: Issue[] }>(isDeptHead ? '/api/issues' : null, { open: 'true' });
  const [creating, setCreating] = useState(false);
  const { busy, run } = useAction();

  if (today.loading && !today.data) return <Skeleton rows={6} height={40} />;
  if (today.error && !today.data) return <ErrorBox error={today.error} onRetry={today.reload} />;
  const d = today.data!;
  const t = d.totals;
  const live = d.live;
  const trendTotals = d.trend.reduce((a, s) => ({ p: a.p + s.passed, d: a.d + s.defects }), { p: 0, d: 0 });
  const trendPass = trendTotals.p + trendTotals.d ? Math.round((trendTotals.p / (trendTotals.p + trendTotals.d)) * 1000) / 10 : null;

  const exportPdf = () => run(() => download('/api/reports/export', { format: 'pdf', group: 'day' }, 'factoryos-report.pdf'), (n) => `Downloaded ${n}`);
  const reloadAll = () => {
    today.reload();
    orders.reload();
    issues.reload();
  };

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <p className="muted" style={{ margin: 0 }}>
          {isDeptHead ? `${me.department_name} department` : 'All departments'}, {dateLabel(d.date, true)}. Updates every minute.
        </p>
        <div className="row">
          {isDeptHead && (
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> New production order
            </button>
          )}
          <button className="btn" onClick={exportPdf} disabled={busy}>
            <Download aria-hidden="true" /> 14-day report (PDF)
          </button>
        </div>
      </div>

      <Kpis>
        <Kpi label="Units produced today" value={num(t.units_produced)} foot={`Target ${num(t.target_units)}`} lamp={lampFor(t.efficiency_pct, 95, 80)} />
        <Kpi label="Efficiency" value={t.efficiency_pct ?? '—'} unit={t.efficiency_pct !== null ? '%' : undefined} foot="Produced against target" lamp={lampFor(t.efficiency_pct, 95, 80)} />
        <Kpi label="QC passed today" value={num(t.qc_passed)} foot={`${num(t.qc_defects)} defects / scrap`} lamp={lampFor(t.qc_pass_rate, 97, 93)} />
        <Kpi label="QC pass rate, 14 days" value={trendPass ?? '—'} unit={trendPass !== null ? '%' : undefined} foot={`${num(trendTotals.d)} defective units`} lamp={lampFor(trendPass, 97, 93)} />
        <Kpi label="Attendance" value={`${live.present_today}/${live.active_workers}`} foot={`${live.clocked_in_now} clocked in now, ${hours(t.hours_logged)} logged`} lamp={live.active_workers ? lampFor((live.present_today / live.active_workers) * 100, 90, 70) : 'off'} />
      </Kpis>

      <Kpis>
        <Kpi label="Logs to review" value={num(live.pending_reviews)} foot="Waiting for supervisors" lamp={lampForQueue(live.pending_reviews, 1, 6)} />
        <Kpi label="QC queue" value={num(live.qc_queue)} foot="Approved, not yet inspected" lamp={lampForQueue(live.qc_queue, 1, 8)} />
        <Kpi label="Open orders" value={num(live.open_orders)} foot={`${d.orders_at_risk.length} due within a day`} lamp={d.orders_at_risk.length ? 'amber' : 'green'} />
        <Kpi label="Open line issues" value={num(live.open_issues)} foot="Downtime, shortages, quality" lamp={d.open_issues.some((i) => i.severity === 'high' || i.severity === 'critical') ? 'red' : live.open_issues ? 'amber' : 'green'} />
        <Kpi label="Material shortages" value={num(live.low_stock_items)} foot={`${live.open_material_requests} open material requests`} lamp={live.low_stock_items ? 'red' : 'green'} />
      </Kpis>

      <div className="cols-2-1">
        <Panel title="Target vs actual output" hint="Last 14 days" actions={<Link className="btn sm" to="/reports">Reports</Link>}>
          <TargetActualChart series={d.trend} />
        </Panel>
        <Panel title="Bottlenecks" hint="What is slowing output today" flush>
          <Bottlenecks items={d.bottlenecks} />
        </Panel>
      </div>

      {!isDeptHead && (
        <div className="cols-2">
          <Panel title="Departments today" hint="Produced against target">
            <CompareChart rows={d.by_department.map((x) => ({ name: x.department_name, target: x.target, actual: x.actual, efficiency_pct: x.efficiency_pct }))} />
          </Panel>
          <Panel title="Defect rate trend" hint="Last 14 days, by production date">
            <DefectTrendChart points={d.trend.map((s) => ({ label: shortDate(s.period), passed: s.passed, defects: s.defects }))} />
          </Panel>
        </div>
      )}

      <Panel title={isDeptHead ? 'Lines today' : 'Department performance today'} flush>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{isDeptHead ? 'Line' : 'Department'}</th>
                {isDeptHead && <th>Supervisor</th>}
                <th className="num">Target</th>
                <th className="num">Produced</th>
                <th className="num">Efficiency</th>
                <th className="num">QC passed</th>
                <th className="num">Defects</th>
                <th className="num">Pass rate</th>
                <th className="num">{isDeptHead ? 'Workers' : 'Present'}</th>
              </tr>
            </thead>
            <tbody>
              {isDeptHead
                ? d.by_line.map((l) => (
                    <tr key={l.line_name}>
                      <td className="strong">{l.line_name}</td>
                      <td>{l.supervisor ?? '—'}</td>
                      <td className="num">{num(l.target)}</td>
                      <td className="num">{num(l.actual)}</td>
                      <td className="num">{pct(l.efficiency_pct)}</td>
                      <td className="num">{num(l.passed)}</td>
                      <td className="num">{num(l.defects)}</td>
                      <td className="num">{pct(l.pass_rate)}</td>
                      <td className="num">{l.workers}</td>
                    </tr>
                  ))
                : d.by_department.map((x) => (
                    <tr key={x.department_id}>
                      <td className="strong">{x.department_name}</td>
                      <td className="num">{num(x.target)}</td>
                      <td className="num">{num(x.actual)}</td>
                      <td className="num">{pct(x.efficiency_pct)}</td>
                      <td className="num">{num(x.passed)}</td>
                      <td className="num">{num(x.defects)}</td>
                      <td className="num">{pct(x.pass_rate)}</td>
                      <td className="num">
                        {x.workers_present}/{x.active_workers}
                      </td>
                    </tr>
                  ))}
              {(isDeptHead ? d.by_line : d.by_department).length === 0 && (
                <tr>
                  <td colSpan={9} className="muted">
                    No production assigned today.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {isDeptHead ? (
        <>
          <ReviewQueue onChange={reloadAll} />
          <div className="cols-2">
            <Panel title="Escalations" flush actions={<Link className="btn sm" to="/issues">All issues</Link>}>
              <DataState state={issues}>{(x) => <IssuesList issues={x.items} onChange={reloadAll} />}</DataState>
            </Panel>
            <Panel title="Material shortages" flush>
              <ShortageList items={d.shortages} />
            </Panel>
          </div>
          <Panel title="Active production orders" flush actions={<Link className="btn sm" to="/orders">All orders</Link>}>
            <DataState state={orders}>{(x) => <OrdersTable orders={x.items} onChange={reloadAll} compact />}</DataState>
          </Panel>
        </>
      ) : (
        <div className="cols-2">
          <Panel title="Orders due within a day" flush>
            {d.orders_at_risk.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Batch</th>
                      <th>Department</th>
                      <th>Due</th>
                      <th className="num">QC passed / target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.orders_at_risk.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <span className="strong">{o.batch_code}</span>
                          <span className="sub">{o.product_name}</span>
                        </td>
                        <td>{o.department_name}</td>
                        <td>{dateLabel(o.due_date)}</td>
                        <td className="num">
                          {num(o.qc_passed)} / {num(o.target_qty)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No orders at risk">Every order due today or tomorrow has reached its QC-passed target.</Empty>
            )}
          </Panel>
          <Panel title="Raw material shortages" flush>
            <ShortageList items={d.shortages} />
          </Panel>
        </div>
      )}

      {creating && <OrderFormModal onClose={() => setCreating(false)} onDone={() => (setCreating(false), reloadAll())} />}
    </>
  );
}
