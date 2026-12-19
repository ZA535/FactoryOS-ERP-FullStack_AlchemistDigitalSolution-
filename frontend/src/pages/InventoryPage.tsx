import { ArrowDownToLine, ArrowUpFromLine, Pencil, Plus, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Pill, DataState, Empty, Field, Panel, Tabs } from '../components/ui';
import { ItemModal, MovementModal, type MovementKind } from '../components/workflow/InventoryModals';
import { useAuth } from '../lib/auth';
import { addDays, dateTimeLabel, humanize, num, todayInFactory } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { InventoryItem, Movement } from '../lib/types';

export function ItemsTable({ items, onEdit }: { items: InventoryItem[]; onEdit?: (i: InventoryItem) => void }) {
  if (!items.length) return <Empty title="No items" />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">In stock</th>
            <th className="num">Reorder at</th>
            <th className="num">Requested</th>
            <th>Status</th>
            {onEdit && (
              <th>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className={i.is_low && i.type === 'raw_material' ? 'row-low' : undefined}>
              <td>
                <span className="strong">{i.name}</span>
                {i.sku_code && <span className="sub">{i.sku_code}</span>}
              </td>
              <td className="num strong">
                {num(i.current_qty)} <span className="sub">{i.unit}</span>
              </td>
              <td className="num">{num(i.reorder_level)}</td>
              <td className="num">{i.requested_qty ? num(i.requested_qty) : '—'}</td>
              <td>{i.is_low ? <Pill tone={i.type === 'raw_material' ? 'red' : 'amber'}>{i.type === 'raw_material' ? 'Reorder now' : 'Low stock'}</Pill> : <Pill tone="green">OK</Pill>}</td>
              {onEdit && (
                <td className="actions">
                  <button className="btn sm" onClick={() => onEdit(i)} aria-label={`Edit ${i.name}`}>
                    <Pencil aria-hidden="true" />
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

const REASON_LABEL: Record<string, string> = {
  supplier_receipt: 'Supplier receipt',
  qc_receipt: 'Received from QC',
  issue_to_line: 'Issued to line',
  dispatch: 'Dispatch',
  adjustment: 'Adjustment',
};

export function MovementsTable({ items, compact }: { items: Movement[]; compact?: boolean }) {
  if (!items.length) return <Empty title="No stock movements match" />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Item</th>
            <th>Movement</th>
            <th className="num">Quantity</th>
            {!compact && <th>Reference</th>}
            {!compact && <th>Recorded by</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((m) => (
            <tr key={m.id}>
              <td className="nowrap">{dateTimeLabel(m.created_at)}</td>
              <td>
                {m.item_name}
                {compact && m.reference_batch && <span className="sub">{m.reference_batch}</span>}
              </td>
              <td>
                <Pill tone={m.movement_type === 'in' ? 'green' : 'blue'}>{REASON_LABEL[m.reason] ?? humanize(m.reason)}</Pill>
              </td>
              <td className="num strong">
                {m.movement_type === 'in' ? '+' : '−'}
                {num(m.quantity)} <span className="sub">{m.unit}</span>
              </td>
              {!compact && (
                <td>
                  {m.reference_batch ?? '—'}
                  {m.notes && <span className="sub">{m.notes}</span>}
                </td>
              )}
              {!compact && <td>{m.recorded_by_name}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function InventoryPage() {
  const { hasRole } = useAuth();
  const canEdit = hasRole('inventory_manager', 'admin');
  const [tab, setTab] = useState<'raw' | 'fg' | 'ledger'>('raw');
  const items = useApi<{ items: InventoryItem[] }>('/api/inventory/items');
  const [from, setFrom] = useState(addDays(todayInFactory(), -13));
  const [to, setTo] = useState(todayInFactory());
  const [reason, setReason] = useState('');
  const [ref, setRef] = useState('');
  const ledger = useApi<{ items: Movement[] }>(tab === 'ledger' ? '/api/inventory/movements' : null, {
    from,
    to,
    reason: reason || undefined,
    reference_batch: ref || undefined,
    limit: 500,
  });
  const [movement, setMovement] = useState<MovementKind | null>(null);
  const [editing, setEditing] = useState<InventoryItem | 'new' | null>(null);
  const all = items.data?.items ?? [];
  const reload = () => {
    items.reload();
    ledger.reload();
  };

  return (
    <>
      {canEdit && (
        <div className="row">
          <button className="btn primary" onClick={() => setMovement('supplier_receipt')}>
            <ArrowDownToLine aria-hidden="true" /> Receive supplies
          </button>
          <button className="btn" onClick={() => setMovement('dispatch')}>
            <ArrowUpFromLine aria-hidden="true" /> Dispatch finished goods
          </button>
          <button className="btn" onClick={() => setMovement('adjustment')}>
            <SlidersHorizontal aria-hidden="true" /> Adjust stock
          </button>
          <button className="btn" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" /> Add raw material
          </button>
        </div>
      )}
      <Panel flush>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'raw', label: 'Raw materials', count: all.filter((i) => i.type === 'raw_material').length },
            { value: 'fg', label: 'Finished goods', count: all.filter((i) => i.type === 'finished_good').length },
            { value: 'ledger', label: 'Stock ledger' },
          ]}
        />
        {tab === 'ledger' ? (
          <>
            <div className="panel-body" style={{ borderBottom: '1px solid var(--rule)' }}>
              <div className="filters">
                <Field label="From">
                  <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                </Field>
                <Field label="To">
                  <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
                </Field>
                <Field label="Movement">
                  <select value={reason} onChange={(e) => setReason(e.target.value)}>
                    <option value="">All</option>
                    {Object.entries(REASON_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Batch / reference" className="grow">
                  <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. BRK-200" />
                </Field>
              </div>
            </div>
            <DataState state={ledger}>{(d) => <MovementsTable items={d.items} />}</DataState>
          </>
        ) : (
          <DataState state={items}>
            {() => (
              <ItemsTable
                items={all.filter((i) => i.type === (tab === 'raw' ? 'raw_material' : 'finished_good'))}
                onEdit={canEdit ? setEditing : undefined}
              />
            )}
          </DataState>
        )}
      </Panel>
      {movement && <MovementModal kind={movement} items={all} onClose={() => setMovement(null)} onDone={() => (setMovement(null), reload())} />}
      {editing && (
        <ItemModal item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onDone={() => (setEditing(null), reload())} />
      )}
    </>
  );
}
