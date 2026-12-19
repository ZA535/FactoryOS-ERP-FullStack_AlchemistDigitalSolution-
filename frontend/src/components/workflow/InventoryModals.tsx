import { useState, type FormEvent } from 'react';
import { api, type ApiError } from '../../lib/api';
import { num } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import type { InventoryItem, MaterialRequest } from '../../lib/types';
import { Field, Modal } from '../ui';

export type MovementKind = 'supplier_receipt' | 'dispatch' | 'adjustment';

const COPY: Record<MovementKind, { title: string; sub: string; button: string; done: string }> = {
  supplier_receipt: { title: 'Receive supplies', sub: 'Record raw material delivered by a supplier', button: 'Receive into stock', done: 'Supplies received into stock' },
  dispatch: { title: 'Dispatch finished goods', sub: 'Record a shipment leaving the warehouse', button: 'Record dispatch', done: 'Dispatch recorded' },
  adjustment: { title: 'Adjust stock', sub: 'Correct a count after a stock-take. A reason is required.', button: 'Save adjustment', done: 'Stock adjusted' },
};

export function MovementModal({ kind, items, item, onClose, onDone }: { kind: MovementKind; items: InventoryItem[]; item?: InventoryItem; onClose: () => void; onDone: () => void }) {
  const choices = items.filter((i) => (kind === 'supplier_receipt' ? i.type === 'raw_material' : kind === 'dispatch' ? i.type === 'finished_good' : true));
  const [itemId, setItemId] = useState(item?.id ?? '');
  const [direction, setDirection] = useState<'in' | 'out'>(kind === 'dispatch' ? 'out' : 'in');
  const [qty, setQty] = useState('');
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const selected = choices.find((i) => i.id === itemId);
  const q = Number(qty);
  const tooMuch = direction === 'out' && selected && q > selected.current_qty;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () =>
        api('/api/inventory/movements', {
          method: 'POST',
          body: { item_id: itemId, movement_type: direction, quantity: q, reason: kind, reference_batch: ref || null, notes: notes || null },
        }),
      COPY[kind].done,
      (err: ApiError) => setErrors(err.fieldErrors),
    );
    if (res) onDone();
  }

  return (
    <Modal title={COPY[kind].title} sub={COPY[kind].sub} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="Item" className="full" error={errors.item_id}>
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} required>
              <option value="">Choose an item</option>
              {choices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({num(i.current_qty)} {i.unit})
                </option>
              ))}
            </select>
          </Field>
          {kind === 'adjustment' && (
            <Field label="Direction">
              <select value={direction} onChange={(e) => setDirection(e.target.value as 'in' | 'out')}>
                <option value="in">Add to stock</option>
                <option value="out">Remove from stock</option>
              </select>
            </Field>
          )}
          <Field
            label={`Quantity${selected ? ` (${selected.unit})` : ''}`}
            error={errors.quantity ?? (tooMuch ? `Only ${num(selected!.current_qty)} ${selected!.unit} in stock` : undefined)}
          >
            <input type="number" min={0.001} step="any" value={qty} onChange={(e) => setQty(e.target.value)} aria-invalid={!!tooMuch} required />
          </Field>
          <Field label={kind === 'dispatch' ? 'Shipment / delivery note no.' : kind === 'supplier_receipt' ? 'GRN / delivery note no.' : 'Reference'} help="Optional">
            <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} />
          </Field>
          <Field label={kind === 'adjustment' ? 'Reason for adjustment' : kind === 'dispatch' ? 'Customer / destination' : 'Supplier / notes'} className="full" error={errors.notes}>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} required={kind === 'adjustment'} />
          </Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !itemId || !(q > 0) || !!tooMuch || (kind === 'adjustment' && notes.trim().length < 3)}>
            {COPY[kind].button}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ItemModal({ item, onClose, onDone }: { item?: InventoryItem; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState(item?.unit ?? 'kg');
  const [reorder, setReorder] = useState(item ? String(item.reorder_level) : '');
  const [opening, setOpening] = useState('0');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const onError = (err: ApiError) => setErrors(err.fieldErrors);
    const res = item
      ? await run(() => api(`/api/inventory/items/${item.id}`, { method: 'PATCH', body: { name, unit, reorder_level: Number(reorder) } }), 'Item updated', onError)
      : await run(
          () => api('/api/inventory/items', { method: 'POST', body: { name, unit, type: 'raw_material', reorder_level: Number(reorder), opening_qty: Number(opening) } }),
          'Raw material added',
          onError,
        );
    if (res) onDone();
  }

  return (
    <Modal title={item ? `Edit ${item.name}` : 'Add raw material'} sub={item ? 'Quantities change only through stock movements' : undefined} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="Name" className="full" error={errors.name}>
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
          </Field>
          <Field label="Unit" error={errors.unit}>
            <input value={unit} onChange={(e) => setUnit(e.target.value)} required maxLength={20} />
          </Field>
          <Field label="Reorder level" help="Low-stock alert at or below this" error={errors.reorder_level}>
            <input type="number" min={0} step="any" value={reorder} onChange={(e) => setReorder(e.target.value)} required />
          </Field>
          {!item && (
            <Field label="Opening quantity" error={errors.opening_qty}>
              <input type="number" min={0} step="any" value={opening} onChange={(e) => setOpening(e.target.value)} />
            </Field>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || name.trim().length < 2 || reorder === '' || Number(reorder) < 0}>
            {item ? 'Save changes' : 'Add material'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function RejectRequestModal({ request, onClose, onDone }: { request: MaterialRequest; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () => api(`/api/inventory/requests/${request.id}/decision`, { method: 'POST', body: { decision: 'reject', reason: reason.trim() } }),
      'Request rejected',
    );
    if (res) onDone();
  }
  return (
    <Modal title="Reject material request" sub={`${num(request.quantity)} ${request.unit} of ${request.item_name} for ${request.batch_code}`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label="Reason" help="The supervisor sees this">
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn danger" disabled={busy || reason.trim().length < 3}>
            Reject request
          </button>
        </div>
      </form>
    </Modal>
  );
}
