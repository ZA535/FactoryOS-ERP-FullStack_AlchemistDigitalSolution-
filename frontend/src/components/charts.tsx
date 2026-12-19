import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { num, pct, shortDate } from '../lib/format';
import type { SeriesPoint } from '../lib/types';
import { Empty } from './ui';

// Validated palette (see styles.css): series-1 blue, series-2 teal, series-3 orange. Target is a neutral reference line.
const C = {
  s1: '#2f6db5',
  s2: '#0f9d8a',
  s3: '#e0702e',
  ref: '#1c2b36',
  grid: '#e6e9e8',
  axis: '#5e6b73',
};
const axisProps = { stroke: C.axis, fontSize: 12, tickLine: false, axisLine: { stroke: '#cfd5d3' } } as const;

function periodLabel(p: string, group: string) {
  if (group === 'month') return new Date(`${p}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  if (group === 'week') return `wk ${shortDate(p)}`;
  return shortDate(p);
}

function Tip({ active, payload, label, rows }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="h">{label}</div>
      {rows(d).map(([k, v]: [string, string]) => (
        <div className="r" key={k}>
          <span className="muted">{k}</span>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}

function Legend({ items }: { items: { label: string; color?: string; line?: boolean }[] }) {
  return (
    <div className="legend" aria-hidden="true">
      {items.map((it) => (
        <span className="key" key={it.label}>
          <span className={`sw${it.line ? ' line' : ''}`} style={it.line ? undefined : { background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** Target vs actual output (+ QC passed) over time. One axis: all in units. */
export function TargetActualChart({ series, group = 'day', height = 280, showPassed = true }: { series: SeriesPoint[]; group?: string; height?: number; showPassed?: boolean }) {
  if (!series.length || series.every((s) => !s.target && !s.actual)) return <Empty title="No production in this period" />;
  const data = series.map((s) => ({ ...s, label: periodLabel(s.period, group) }));
  const summary = `Target ${num(series.reduce((a, s) => a + s.target, 0))} units, produced ${num(series.reduce((a, s) => a + s.actual, 0))} units.`;
  return (
    <figure style={{ margin: 0 }} aria-label={`Target versus actual output chart. ${summary}`}>
      <Legend
        items={[
          { label: 'Produced', color: C.s1 },
          ...(showPassed ? [{ label: 'QC passed', color: C.s2 }] : []),
          { label: 'Target', line: true },
        ]}
      />
      <div className="chart" style={{ height }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 12, right: 8, left: -8, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke={C.grid} />
            <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={12} />
            <YAxis {...axisProps} width={52} tickFormatter={(v) => num(v)} />
            <Tooltip
              cursor={{ fill: 'rgba(28,43,54,0.05)' }}
              content={
                <Tip
                  rows={(d: any) => [
                    ['Target', num(d.target)],
                    ['Produced', num(d.actual)],
                    ['Efficiency', pct(d.efficiency_pct)],
                    ['QC passed', num(d.passed)],
                    ['Defects', num(d.defects)],
                  ]}
                />
              }
            />
            <Bar dataKey="actual" name="Produced" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            {showPassed && <Bar dataKey="passed" name="QC passed" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />}
            <Line
              type="step"
              dataKey="target"
              name="Target"
              stroke={C.ref}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
              activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Defect rate (% of inspected units) over time. Defect counts are in the tooltip. */
export function DefectTrendChart({
  points,
  height = 240,
}: {
  points: { label: string; passed: number; defects: number }[];
  height?: number;
}) {
  const data = points.map((p) => ({
    ...p,
    rate: p.passed + p.defects > 0 ? Math.round((p.defects / (p.passed + p.defects)) * 1000) / 10 : null,
  }));
  if (!data.some((d) => d.rate !== null)) return <Empty title="No inspections in this period" />;
  const maxRate = Math.max(...data.map((d) => d.rate ?? 0));
  const top = maxRate <= 5 ? 5 : maxRate <= 10 ? 10 : Math.ceil(maxRate / 10) * 10;
  const ticks = Array.from({ length: 6 }, (_, i) => Math.round((top / 5) * i * 10) / 10);
  return (
    <figure style={{ margin: 0 }} aria-label="Defect rate trend chart">
      <div className="chart" style={{ height }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 12, right: 12, left: -8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={C.grid} />
            <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={12} />
            <YAxis {...axisProps} width={44} tickFormatter={(v) => `${v}%`} domain={[0, top]} ticks={ticks} />
            <Tooltip
              cursor={{ stroke: C.axis, strokeDasharray: '3 3' }}
              content={
                <Tip
                  rows={(d: any) => [
                    ['Defect rate', d.rate === null ? '—' : `${d.rate}%`],
                    ['Defective units', num(d.defects)],
                    ['Passed units', num(d.passed)],
                  ]}
                />
              }
            />
            <Line
              type="monotone"
              dataKey="rate"
              name="Defect rate"
              stroke={C.s3}
              strokeWidth={2}
              connectNulls
              dot={{ r: 4, fill: C.s3, stroke: '#fff', strokeWidth: 2 }}
              activeDot={{ r: 6, stroke: '#fff', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Defective units by reason (single series, sorted). */
export function DefectReasonsChart({ reasons, height }: { reasons: { reason: string; qty: number }[]; height?: number }) {
  if (!reasons.length) return <Empty title="No defects recorded" />;
  const data = reasons.slice(0, 8);
  return (
    <figure style={{ margin: 0 }} aria-label="Defects by reason chart">
      <div className="chart" style={{ height: height ?? Math.max(160, data.length * 34 + 30) }}>
        <ResponsiveContainer>
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 40, left: 8, bottom: 0 }} barCategoryGap="28%">
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="reason" {...axisProps} width={120} axisLine={false} />
            <Tooltip cursor={{ fill: 'rgba(28,43,54,0.05)' }} content={<Tip rows={(d: any) => [['Defective units', num(d.qty)]]} />} />
            <Bar
              dataKey="qty"
              fill={C.s3}
              radius={[0, 4, 4, 0]}
              maxBarSize={20}
              isAnimationActive={false}
              label={{ position: 'right', fill: '#3a4a55', fontSize: 12, formatter: (v: any) => num(v) }}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Department (or line) comparison: produced vs target, one axis in units. */
export function CompareChart({ rows, height = 240 }: { rows: { name: string; target: number; actual: number; efficiency_pct: number | null }[]; height?: number }) {
  if (!rows.some((r) => r.target || r.actual)) return <Empty title="No production in this period" />;
  return (
    <figure style={{ margin: 0 }} aria-label="Produced versus target by department">
      <Legend items={[{ label: 'Target', color: '#b9c1be' }, { label: 'Produced', color: C.s1 }]} />
      <div className="chart" style={{ height }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 12, right: 8, left: -8, bottom: 0 }} barGap={2} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke={C.grid} />
            <XAxis dataKey="name" {...axisProps} />
            <YAxis {...axisProps} width={52} tickFormatter={(v) => num(v)} />
            <Tooltip
              cursor={{ fill: 'rgba(28,43,54,0.05)' }}
              content={<Tip rows={(d: any) => [['Target', num(d.target)], ['Produced', num(d.actual)], ['Efficiency', pct(d.efficiency_pct)]]} />}
            />
            <Bar dataKey="target" name="Target" fill="#b9c1be" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
            <Bar dataKey="actual" name="Produced" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Worker's own last 14 days: units per day (single series). */
export function MyOutputChart({ daily }: { daily: { date: string; units: number; hours: number }[] }) {
  if (!daily.some((d) => d.units)) return <Empty title="No output logged in the last 14 days" />;
  const data = daily.map((d) => ({ ...d, label: shortDate(d.date) }));
  return (
    <div className="chart sm">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 12, right: 8, left: -8, bottom: 0 }} barCategoryGap="25%">
          <CartesianGrid vertical={false} stroke={C.grid} />
          <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={10} />
          <YAxis {...axisProps} width={44} />
          <Tooltip cursor={{ fill: 'rgba(28,43,54,0.05)' }} content={<Tip rows={(d: any) => [['Units', num(d.units)], ['Hours', `${d.hours.toFixed(2)} h`]]} />} />
          <Bar dataKey="units" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Finished goods in from QC vs dispatched (inventory dashboard). */
export function StockFlowChart({ flow }: { flow: { date: string; received_from_qc: number; dispatched: number }[] }) {
  const data = flow.map((f) => ({ ...f, label: shortDate(f.date) }));
  return (
    <figure style={{ margin: 0 }} aria-label="Finished goods received from QC versus dispatched">
      <Legend items={[{ label: 'Received from QC', color: C.s2 }, { label: 'Dispatched', color: C.s1 }]} />
      <div className="chart sm">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 12, right: 8, left: -8, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke={C.grid} />
            <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={10} />
            <YAxis {...axisProps} width={52} tickFormatter={(v) => num(v)} />
            <Tooltip cursor={{ fill: 'rgba(28,43,54,0.05)' }} content={<Tip rows={(d: any) => [['Received from QC', num(d.received_from_qc)], ['Dispatched', num(d.dispatched)]]} />} />
            <Bar dataKey="received_from_qc" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
            <Bar dataKey="dispatched" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
