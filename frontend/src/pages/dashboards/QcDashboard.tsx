import { Link } from 'react-router-dom';
import { DefectReasonsChart, DefectTrendChart } from '../../components/charts';
import { DataState, Kpi, Kpis, lampFor, lampForQueue, Panel } from '../../components/ui';
import { InspectionsTable, QcQueue } from '../QcPage';
import { num, shortDate } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import type { Inspection } from '../../lib/types';

export interface QualityReport {
  summary: {
    awaiting: number;
    on_rework_hold: number;
    inspected_today: number;
    passed_today: number;
    defects_today: number;
    passed: number;
    defects: number;
    rejected_batches: number;
    rework_holds: number;
    pass_rate: number | null;
    pass_rate_today: number | null;
  };
  trend: { date: string; passed: number; defects: number; defect_rate: number }[];
  reasons: { reason: string; qty: number }[];
  by_product: { sku_code: string; product_name: string; passed: number; defects: number }[];
}

export default function QcDashboard() {
  const quality = useApi<QualityReport>('/api/reports/quality', undefined, { pollMs: 60_000 });
  const recent = useApi<{ items: Inspection[] }>('/api/qc/inspections', { limit: 8 });
  const s = quality.data?.summary;
  const reload = () => {
    quality.reload();
    recent.reload();
  };

  return (
    <>
      <Kpis>
        <Kpi label="Awaiting inspection" value={s ? num(s.awaiting) : '—'} foot="Approved by supervisors" lamp={s ? lampForQueue(s.awaiting, 1, 6) : 'off'} />
        <Kpi label="Held for rework" value={s ? num(s.on_rework_hold) : '—'} foot="Need re-inspection" lamp={s ? (s.on_rework_hold ? 'amber' : 'green') : 'off'} />
        <Kpi label="Inspected today" value={s ? num(s.inspected_today) : '—'} foot={s ? `${num(s.passed_today)} passed, ${num(s.defects_today)} defective` : ''} />
        <Kpi label="Pass rate today" value={s?.pass_rate_today ?? '—'} unit={s?.pass_rate_today != null ? '%' : undefined} lamp={lampFor(s?.pass_rate_today, 97, 93)} />
        <Kpi label="Pass rate, 14 days" value={s?.pass_rate ?? '—'} unit={s?.pass_rate != null ? '%' : undefined} foot={s ? `${num(s.defects)} defective units` : ''} lamp={lampFor(s?.pass_rate, 97, 93)} />
      </Kpis>

      <QcQueue onChange={reload} />

      <div className="cols-2">
        <Panel title="Defect rate trend" hint="Share of inspected units found defective">
          <DataState state={quality}>{(d) => <DefectTrendChart points={d.trend.map((t) => ({ label: shortDate(t.date), passed: t.passed, defects: t.defects }))} />}</DataState>
        </Panel>
        <Panel title="Defects by reason" hint="Last 14 days">
          <DataState state={quality}>{(d) => <DefectReasonsChart reasons={d.reasons} />}</DataState>
        </Panel>
      </div>

      <Panel title="Recent inspections" flush actions={<Link className="btn sm" to="/qc">All inspections</Link>}>
        <DataState state={recent}>{(d) => <InspectionsTable items={d.items} />}</DataState>
      </Panel>
    </>
  );
}
