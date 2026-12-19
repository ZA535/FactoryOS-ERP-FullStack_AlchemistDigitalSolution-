import { FileSpreadsheet, FileText } from 'lucide-react';
import { useState } from 'react';
import { CompareChart, DefectReasonsChart, DefectTrendChart, TargetActualChart } from '../components/charts';
import { DataState, Field, Kpi, Kpis, lampFor, Panel, Segmented } from '../components/ui';
import { Bottlenecks, ShortageList } from '../components/widgets';
import { download } from '../lib/api';
import { useMe } from '../lib/auth';
import { addDays, dateLabel, hours, num, pct, shortDate, todayInFactory } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { useOrg } from '../lib/useOrg';
import type { Overview } from '../lib/types';

type Group = 'day' | 'week' | 'month';
type Preset = '7' | '14' | '30' | '90' | 'custom';

export default function ReportsPage() {
  const me = useMe();
  const org = useOrg();
  const today = todayInFactory();
  const [preset, setPreset] = useState<Preset>('14');
  const [from, setFrom] = useState(addDays(today, -13));
  const [to, setTo] = useState(today);
  const [group, setGroup] = useState<Group>('day');
  const [dept, setDept] = useState('');
  const { busy, run } = useAction();

  const choosePreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      setTo(today);
      setFrom(addDays(today, -(Number(p) - 1)));
      if (p === '90') setGroup('week');
    }
  };

  const query = { from, to, group, department_id: dept || undefined };
  const state = useApi<Overview>('/api/reports/overview', query);
  const exportAs = (format: 'csv' | 'pdf') =>
    run(() => download('/api/reports/export', { ...query, format }, `factoryos-report.${format}`), (n) => `Downloaded ${n}`);

  return (
    <>
      <Panel>
        <div className="filters">
          <Field label="Period">
            <Segmented<Preset>
              label="Period"
              value={preset}
              onChange={choosePreset}
              options={[
                { value: '7', label: '7 days' },
                { value: '14', label: '14 days' },
                { value: '30', label: '30 days' },
                { value: '90', label: '90 days' },
                { value: 'custom', label: 'Custom' },
              ]}
            />
          </Field>
          {preset === 'custom' && (
            <>
              <Field label="From">
                <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="To">
                <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </>
          )}
          <Field label="Group by">
            <Segmented<Group>
              label="Group by"
              value={group}
              onChange={setGroup}
              options={[
                { value: 'day', label: 'Daily' },
                { value: 'week', label: 'Weekly' },
                { value: 'month', label: 'Monthly' },
              ]}
            />
          </Field>
          {me.role !== 'dept_head' && (
            <Field label="Department">
              <select value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">All departments</option>
                {org.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="row" style={{ marginLeft: 'auto' }}>
            <button className="btn" onClick={() => exportAs('csv')} disabled={busy}>
              <FileSpreadsheet aria-hidden="true" /> Export CSV
            </button>
            <button className="btn dark" onClick={() => exportAs('pdf')} disabled={busy}>
              <FileText aria-hidden="true" /> Export PDF
            </button>
          </div>
        </div>
      </Panel>

      <DataState state={state} rows={8}>
        {(d) => {
          const t = d.totals;
          return (
            <>
              <p className="muted" style={{ margin: 0 }}>
                {dateLabel(d.range.from, true)} to {dateLabel(d.range.to, true)}, {me.role === 'dept_head' ? me.department_name : dept ? org.departments.find((x) => x.id === dept)?.name : 'all departments'}.
              </p>
              <Kpis>
                <Kpi label="Target units" value={num(t.target_units)} />
                <Kpi label="Units produced" value={num(t.units_produced)} foot={`${num(t.units_approved)} approved`} lamp={lampFor(t.efficiency_pct, 95, 80)} />
                <Kpi label="Efficiency" value={t.efficiency_pct ?? '—'} unit={t.efficiency_pct !== null ? '%' : undefined} lamp={lampFor(t.efficiency_pct, 95, 80)} />
                <Kpi label="Hours logged" value={num(t.hours_logged)} foot={`${hours(t.hours_approved)} approved`} />
                <Kpi label="QC pass rate" value={t.qc_pass_rate ?? '—'} unit={t.qc_pass_rate !== null ? '%' : undefined} foot={`${num(t.qc_passed)} passed`} lamp={lampFor(t.qc_pass_rate, 97, 93)} />
                <Kpi label="Scrap / defects" value={num(t.qc_defects)} foot={t.scrap_rate !== null ? `${t.scrap_rate}% of inspected` : undefined} />
                <Kpi label="Material shortages" value={num(d.shortages.length)} lamp={d.shortages.length ? 'red' : 'green'} />
              </Kpis>

              <Panel title="Target vs actual output" hint={`Grouped by ${group}`}>
                <TargetActualChart series={d.series} group={group} />
              </Panel>

              <div className="cols-2">
                <Panel title={me.role === 'dept_head' ? 'Lines compared' : 'Departments compared'}>
                  <CompareChart
                    rows={
                      me.role === 'dept_head'
                        ? d.by_line.map((l) => ({ name: l.line_name, target: l.target, actual: l.actual, efficiency_pct: l.efficiency_pct }))
                        : d.by_department.map((x) => ({ name: x.department_name, target: x.target, actual: x.actual, efficiency_pct: x.efficiency_pct }))
                    }
                  />
                </Panel>
                <Panel title="Defect rate trend" hint="Share of inspected units found defective">
                  <DefectTrendChart points={d.series.map((s) => ({ label: group === 'day' ? shortDate(s.period) : `${group === 'week' ? 'wk ' : ''}${shortDate(s.period)}`, passed: s.passed, defects: s.defects }))} />
                </Panel>
              </div>

              <Panel title="Department performance" flush>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Department</th>
                        <th className="num">Target</th>
                        <th className="num">Produced</th>
                        <th className="num">Efficiency</th>
                        <th className="num">QC passed</th>
                        <th className="num">Defects</th>
                        <th className="num">Pass rate</th>
                        <th className="num">Hours</th>
                        <th className="num">Open issues</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.by_department.map((x) => (
                        <tr key={x.department_id}>
                          <td className="strong">{x.department_name}</td>
                          <td className="num">{num(x.target)}</td>
                          <td className="num">{num(x.actual)}</td>
                          <td className="num">{pct(x.efficiency_pct)}</td>
                          <td className="num">{num(x.passed)}</td>
                          <td className="num">{num(x.defects)}</td>
                          <td className="num">{pct(x.pass_rate)}</td>
                          <td className="num">{num(x.hours)}</td>
                          <td className="num">{x.open_issues}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>

              <div className="cols-2">
                <Panel title="Lines" flush>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Line</th>
                          <th>Supervisor</th>
                          <th className="num">Produced / target</th>
                          <th className="num">Efficiency</th>
                          <th className="num">Pass rate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.by_line.map((l) => (
                          <tr key={`${l.department_name}-${l.line_name}`}>
                            <td>
                              <span className="strong">{l.line_name}</span>
                              <span className="sub">{l.department_name}</span>
                            </td>
                            <td>{l.supervisor ?? '—'}</td>
                            <td className="num">
                              {num(l.actual)} / {num(l.target)}
                            </td>
                            <td className="num">{pct(l.efficiency_pct)}</td>
                            <td className="num">{pct(l.pass_rate)}</td>
                          </tr>
                        ))}
                        {!d.by_line.length && (
                          <tr>
                            <td colSpan={5} className="muted">
                              No line output in this period.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Panel>
                <Panel title="Defects by reason">
                  <DefectReasonsChart reasons={d.defect_reasons} />
                </Panel>
              </div>

              <div className="cols-2">
                <Panel title="Bottlenecks" flush>
                  <Bottlenecks items={d.bottlenecks} />
                </Panel>
                <Panel title="Raw material shortages" flush>
                  <ShortageList items={d.shortages} />
                </Panel>
              </div>

              <Panel title={`Production by ${group}`} flush>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{group === 'day' ? 'Date' : group === 'week' ? 'Week of' : 'Month'}</th>
                        <th className="num">Target</th>
                        <th className="num">Produced</th>
                        <th className="num">Efficiency</th>
                        <th className="num">QC passed</th>
                        <th className="num">Defects</th>
                        <th className="num">Pass rate</th>
                        <th className="num">Hours</th>
                        <th className="num">Workers</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.series.map((s) => (
                        <tr key={s.period}>
                          <td className="nowrap">{group === 'month' ? new Date(`${s.period}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : dateLabel(s.period)}</td>
                          <td className="num">{num(s.target)}</td>
                          <td className="num">{num(s.actual)}</td>
                          <td className="num">{pct(s.efficiency_pct)}</td>
                          <td className="num">{num(s.passed)}</td>
                          <td className="num">{num(s.defects)}</td>
                          <td className="num">{pct(s.pass_rate)}</td>
                          <td className="num">{num(s.hours)}</td>
                          <td className="num">{s.workers}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          );
        }}
      </DataState>
    </>
  );
}
