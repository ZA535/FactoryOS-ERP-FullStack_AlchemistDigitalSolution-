import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { StockFlowChart } from '../../components/charts';
import { DataState, Kpi, Kpis, lampForQueue, Panel } from '../../components/ui';
import { RequestsTable } from '../../components/widgets';
import { MovementModal, type MovementKind } from '../../components/workflow/InventoryModals';
import { ItemsTable, MovementsTable } from '../InventoryPage';
import { num } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import type { InventoryItem, MaterialRequest, Movement } from '../../lib/types';

interface InventoryReport {
  summary: {
    raw_items: number;
    low_stock: number;
    finished_goods_units: number;
    pending_requests: number;
    approved_requests: number;
    received_from_qc_today: number;
    dispatched_today: number;
    issues_today: number;
  };
  flow: { date: string; received_from_qc: number; dispatched: number }[];
}

export default function InventoryDashboard() {
  const report = useApi<InventoryReport>('/api/reports/inventory', undefined, { pollMs: 60_000 });
  const items = useApi<{ items: InventoryItem[] }>('/api/inventory/items');
  const requests = useApi<{ items: MaterialRequest[] }>('/api/inventory/requests', { open: 'true' });
  const movements = useApi<{ items: Movement[] }>('/api/inventory/movements', { limit: 10 });
  const [movement, setMovement] = useState<MovementKind | null>(null);
  const reload = () => {
    report.reload();
    items.reload();
    requests.reload();
    movements.reload();
  };
  const s = report.data?.summary;
  const raw = items.data?.items.filter((i) => i.type === 'raw_material') ?? [];
  const fg = items.data?.items.filter((i) => i.type === 'finished_good') ?? [];

  return (
    <>
      <Kpis>
        <Kpi label="Below reorder level" value={s ? num(s.low_stock) : '—'} foot={s ? `of ${s.raw_items} raw materials` : ''} lamp={s ? (s.low_stock ? 'red' : 'green') : 'off'} />
        <Kpi label="Requests to action" value={s ? num(s.pending_requests + s.approved_requests) : '—'} foot={s ? `${s.pending_requests} new, ${s.approved_requests} approved` : ''} lamp={s ? lampForQueue(s.pending_requests + s.approved_requests, 1, 5) : 'off'} />
        <Kpi label="Finished goods" value={s ? num(s.finished_goods_units) : '—'} foot="Units in stock, all SKUs" />
        <Kpi label="Received from QC today" value={s ? num(s.received_from_qc_today) : '—'} foot="Added automatically" lamp="blue" />
        <Kpi label="Dispatched today" value={s ? num(s.dispatched_today) : '—'} foot={s ? `${s.issues_today} issues to lines` : ''} />
      </Kpis>

      <Panel title="Raw material requests from lines" flush hint="Approve, issue or reject">
        <DataState state={requests}>{(d) => <RequestsTable requests={d.items} onChange={reload} />}</DataState>
      </Panel>

      <div className="cols-2">
        <Panel
          title="Raw materials"
          flush
          actions={
            <button className="btn primary sm" onClick={() => setMovement('supplier_receipt')}>
              <ArrowDownToLine aria-hidden="true" /> Receive supplies
            </button>
          }
        >
          <DataState state={items}>{() => <ItemsTable items={raw} />}</DataState>
        </Panel>
        <Panel
          title="Finished goods"
          flush
          hint="QC-passed stock only"
          actions={
            <button className="btn sm" onClick={() => setMovement('dispatch')}>
              <ArrowUpFromLine aria-hidden="true" /> Dispatch
            </button>
          }
        >
          <DataState state={items}>{() => <ItemsTable items={fg} />}</DataState>
        </Panel>
      </div>

      <div className="cols-2">
        <Panel title="Finished goods flow" hint="Last 14 days">
          <DataState state={report}>{(d) => <StockFlowChart flow={d.flow} />}</DataState>
        </Panel>
        <Panel title="Latest stock movements" flush actions={<Link className="btn sm" to="/inventory">Full ledger</Link>}>
          <DataState state={movements}>{(d) => <MovementsTable items={d.items} compact />}</DataState>
        </Panel>
      </div>

      {movement && <MovementModal kind={movement} items={items.data?.items ?? []} onClose={() => setMovement(null)} onDone={() => (setMovement(null), reload())} />}
    </>
  );
}
