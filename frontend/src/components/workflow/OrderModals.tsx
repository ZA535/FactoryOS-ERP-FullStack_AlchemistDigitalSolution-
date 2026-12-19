import { useState, type FormEvent } from 'react';
import { api, type ApiError } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { dateLabel, hours, num, todayInFactory } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import { useOrg } from '../../lib/useOrg';
import type { InventoryItem, Order, User } from '../../lib/types';
import { OrderStatus, TaskStatus } from '../status';
import { DataState, Empty, Field, Meter, Modal } from '../ui';

/** Create (or edit) a production order. Admin / department head. */
export function OrderFormModal({ order, onClose, onDone }: { order?: Order; onClose: () => void; onDone: () => void }) {
  const me = useMe();
  const org = useOrg();
  const [productId, setProductId] = useState(order?.product_id ?? '');
  const [departmentId, setDepartmentId] = useState(order?.department_id ?? me.department_id ?? '');
  const [assignedTo, setAssignedTo] = useState(order?.assigned_to ?? '');
  const [target, setTarget] = useState(order ? String(order.target_qty) : '');
  const [due, setDue] = useState(order?.due_date ?? todayInFactory());
  const [batch, setBatch] = useState('');
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const supervisors = useApi<{ items: User[] }>(departmentId ? '/api/users' : null, { role: 'supervisor', department_id: departmentId, is_active: 'true' });
  const product = org.products.find((p) => p.id === productId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const onError = (err: ApiError) => setErrors(err.fieldErrors);
    const res = order
      ? await run(
          () =>
            api(`/api/orders/${order.id}`, {
              method: 'PATCH',
              body: { target_qty: Number(target), due_date: due, assigned_to: assignedTo || null, notes: notes || null },
            }),
          `Order ${order.batch_code} updated`,
          onError,
        )
      : await run(
          () =>
            api<{ order: Order }>('/api/orders', {
              method: 'POST',
              body: {
                product_id: productId,
                department_id: departmentId,
                assigned_to: assignedTo || null,
                target_qty: Number(target),
                due_date: due,
                notes: notes || null,
                ...(batch.trim() ? { batch_code: batch.trim() } : {}),
              },
            }),
          (r) => `Production order ${r.order.batch_code} created`,
          onError,
        );
    if (res) onDone();
  }

  const t = Number(target);
  return (
    <Modal title={order ? `Edit ${order.batch_code}` : 'New production order'} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="Product / SKU" className="full" error={errors.product_id}>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} disabled={!!order} required>
              <option value="">Choose a product</option>
              {org.products
                .filter((p) => p.is_active)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku_code}: {p.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Department" error={errors.department_id}>
            <select
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setAssignedTo('');
              }}
              disabled={!!order || me.role === 'dept_head'}
              required
            >
              <option value="">Choose a department</option>
              {org.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Line supervisor" help="Can be assigned later" error={errors.assigned_to}>
            <select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} disabled={!departmentId}>
              <option value="">Not assigned yet</option>
              {supervisors.data?.items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.line_name ?? 'no line'})
                </option>
              ))}
            </select>
          </Field>
          <Field
            label={`Target quantity${product ? ` (${product.unit_name})` : ''}`}
            help={product ? `Default daily target for this SKU: ${num(product.default_daily_target)}` : undefined}
            error={errors.target_qty}
          >
            <input type="number" min={1} step={1} value={target} onChange={(e) => setTarget(e.target.value)} required aria-invalid={target !== '' && (t < 1 || !Number.isInteger(t))} />
          </Field>
          <Field label="Due date" error={errors.due_date}>
            <input type="date" value={due} min={todayInFactory()} onChange={(e) => setDue(e.target.value)} required />
          </Field>
          {!order && (
            <Field label="Batch code" help="Leave empty to generate one" error={errors.batch_code}>
              <input value={batch} onChange={(e) => setBatch(e.target.value.toUpperCase())} placeholder="e.g. BRK-200-261222" maxLength={40} />
            </Field>
          )}
          <Field label="Notes" className="full" help="Optional">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !productId || !departmentId || !(t >= 1) || !due}>
            {order ? 'Save changes' : 'Create order'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Supervisor (or dept head) assigns part of an order to a worker. */
export function AssignTaskModal({ order, workerId, onClose, onDone }: { order?: Order; workerId?: string; onClose: () => void; onDone: () => void }) {
  const me = useMe();
  const [orderId, setOrderId] = useState(order?.id ?? '');
  const [worker, setWorker] = useState(workerId ?? '');
  const [target, setTarget] = useState('');
  const [date, setDate] = useState(todayInFactory());
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const orders = useApi<{ items: Order[] }>(order ? null : '/api/orders', { active: 'true' });
  const selected = order ?? orders.data?.items.find((o) => o.id === orderId);
  const workers = useApi<{ items: User[] }>('/api/users', {
    role: 'worker',
    is_active: 'true',
    ...(me.role !== 'supervisor' && selected ? { department_id: selected.department_id } : {}),
  });
  const remaining = selected ? Math.max(0, selected.target_qty - selected.assigned_qty) : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const w = workers.data?.items.find((x) => x.id === worker);
    const res = await run(
      () => api('/api/tasks', { method: 'POST', body: { order_id: orderId, worker_id: worker, target_qty: Number(target), work_date: date, notes: notes || null } }),
      `Task assigned to ${w?.full_name ?? 'worker'}`,
      (err: ApiError) => setErrors(err.fieldErrors),
    );
    if (res) onDone();
  }

  return (
    <Modal title="Assign a task" sub="The worker sees it on their shift screen for that date" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="Production order" className="full" error={errors.order_id}>
            <select value={orderId} onChange={(e) => setOrderId(e.target.value)} disabled={!!order} required>
              {order ? (
                <option value={order.id}>{order.batch_code}</option>
              ) : (
                <>
                  <option value="">Choose a batch</option>
                  {orders.data?.items
                    .filter((o) => ['pending', 'in_progress'].includes(o.status))
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.batch_code}: {o.product_name} (due {dateLabel(o.due_date)})
                      </option>
                    ))}
                </>
              )}
            </select>
          </Field>
          {selected && (
            <div className="full ticket-note grey" style={{ margin: 0 }}>
              Order target {num(selected.target_qty)} {selected.unit_name}, already assigned {num(selected.assigned_qty)}, {num(remaining)} left to assign. Due{' '}
              {dateLabel(selected.due_date)}.
            </div>
          )}
          <Field label="Worker" error={errors.worker_id}>
            <select value={worker} onChange={(e) => setWorker(e.target.value)} required>
              <option value="">Choose a worker</option>
              {workers.data?.items.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.full_name} ({w.line_name ?? 'no line'}, {w.shift_name})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Work date" error={errors.work_date}>
            <input type="date" value={date} min={todayInFactory()} max={selected?.due_date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label={`Unit target${selected ? ` (${selected.unit_name})` : ''}`} error={errors.target_qty}>
            <input type="number" min={1} step={1} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={remaining ? String(remaining) : undefined} required />
          </Field>
          <Field label="Instructions" help="Optional" error={errors.notes}>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !orderId || !worker || !(Number(target) >= 1)}>
            Assign task
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Supervisor / dept head asks stores for raw material for a batch. */
export function MaterialRequestModal({ order, onClose, onDone }: { order?: Order; onClose: () => void; onDone: () => void }) {
  const [orderId, setOrderId] = useState(order?.id ?? '');
  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const orders = useApi<{ items: Order[] }>(order ? null : '/api/orders', { active: 'true' });
  const items = useApi<{ items: InventoryItem[] }>('/api/inventory/items', { type: 'raw_material' });
  const item = items.data?.items.find((i) => i.id === itemId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () => api('/api/inventory/requests', { method: 'POST', body: { order_id: orderId, item_id: itemId, quantity: Number(qty), notes: notes || null } }),
      'Material request sent to stores',
      (err: ApiError) => setErrors(err.fieldErrors),
    );
    if (res) onDone();
  }

  return (
    <Modal title="Request raw material" sub="Stores will approve and issue it to your line" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="For batch" className="full" error={errors.order_id}>
            <select value={orderId} onChange={(e) => setOrderId(e.target.value)} disabled={!!order} required>
              {order ? (
                <option value={order.id}>{order.batch_code}</option>
              ) : (
                <>
                  <option value="">Choose a batch</option>
                  {orders.data?.items.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.batch_code}: {o.product_name}
                    </option>
                  ))}
                </>
              )}
            </select>
          </Field>
          <Field label="Material" error={errors.item_id}>
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} required>
              <option value="">Choose material</option>
              {items.data?.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({num(i.current_qty)} {i.unit} in stock)
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Quantity${item ? ` (${item.unit})` : ''}`} error={errors.quantity} help={item?.is_low ? 'Stock is below reorder level' : undefined}>
            <input type="number" min={0.001} step="any" value={qty} onChange={(e) => setQty(e.target.value)} required />
          </Field>
          <Field label="Notes" className="full" help="Optional">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !orderId || !itemId || !(Number(qty) > 0)}>
            Send request
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Order with its tasks. */
export function OrderDetailModal({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const state = useApi<{ order: Order; tasks: any[] }>(`/api/orders/${orderId}`);
  return (
    <Modal title={state.data?.order.batch_code ?? 'Production order'} sub={state.data ? `${state.data.order.sku_code}: ${state.data.order.product_name}` : undefined} onClose={onClose} wide>
      <DataState state={state}>
        {({ order, tasks }) => (
          <div className="stack">
            <div className="row">
              <OrderStatus s={order.status} />
              <span className="muted small">
                {order.department_name}, supervisor {order.assigned_to_name ?? 'not assigned'}, due {dateLabel(order.due_date)}
              </span>
            </div>
            <div className="ticket-body" style={{ padding: 0 }}>
              <div>
                <div className="k">Target</div>
                <div className="v">{num(order.target_qty)}</div>
              </div>
              <div>
                <div className="k">Produced</div>
                <div className="v">{num(order.units_submitted)}</div>
              </div>
              <div>
                <div className="k">QC passed</div>
                <div className="v">{num(order.qc_passed)}</div>
              </div>
            </div>
            <Meter value={order.qc_passed} max={order.target_qty} label="QC-passed against target" />
            {order.notes && <div className="ticket-note grey" style={{ margin: 0 }}>{order.notes}</div>}
            <h3>Tasks</h3>
            {tasks.length === 0 ? (
              <Empty title="No tasks assigned yet" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Worker</th>
                      <th>Date</th>
                      <th className="num">Target</th>
                      <th className="num">Units</th>
                      <th className="num">Hours</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((t) => (
                      <tr key={t.id}>
                        <td>{t.worker_name}</td>
                        <td>{dateLabel(t.work_date)}</td>
                        <td className="num">{num(t.target_qty)}</td>
                        <td className="num">{num(t.units_submitted)}</td>
                        <td className="num">{hours(t.hours_worked)}</td>
                        <td>
                          <TaskStatus t={{ status: t.status, clock_in: null, clock_out: null, approval_status: t.approval_status }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </DataState>
    </Modal>
  );
}
