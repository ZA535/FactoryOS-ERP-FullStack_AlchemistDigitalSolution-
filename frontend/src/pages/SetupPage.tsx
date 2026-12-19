import { Pencil, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DataState, Field, Modal, Panel, Pill } from '../components/ui';
import { api, type ApiError } from '../lib/api';
import { num } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { invalidateOrg } from '../lib/useOrg';
import type { Department, Line, Product, User } from '../lib/types';

function DepartmentModal({ dept, onClose, onDone }: { dept?: Department; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(dept?.name ?? '');
  const [description, setDescription] = useState(dept?.description ?? '');
  const [head, setHead] = useState(dept?.head_user_id ?? '');
  const heads = useApi<{ items: User[] }>(dept ? '/api/users' : null, { role: 'dept_head', is_active: 'true' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const onError = (err: ApiError) => setErrors(err.fieldErrors);
    const res = dept
      ? await run(() => api(`/api/org/departments/${dept.id}`, { method: 'PATCH', body: { name, description: description || null, head_user_id: head || null } }), 'Department updated', onError)
      : await run(() => api('/api/org/departments', { method: 'POST', body: { name, description: description || null } }), `${name} department created`, onError);
    if (res) onDone();
  }
  return (
    <Modal title={dept ? `Edit ${dept.name}` : 'New department'} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label="Name" error={errors.name}>
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />
        </Field>
        <Field label="Description" help="Optional">
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
        </Field>
        {dept && (
          <Field label="Department head" help="Only users with the Department Head role are listed; they move to this department">
            <select value={head} onChange={(e) => setHead(e.target.value)}>
              <option value="">No head</option>
              {heads.data?.items.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.full_name} ({h.department_name ?? 'unassigned'})
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || name.trim().length < 2}>
            {dept ? 'Save' : 'Create department'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LineModal({ line, departments, onClose, onDone }: { line?: Line; departments: Department[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(line?.name ?? '');
  const [deptId, setDeptId] = useState(line?.department_id ?? '');
  const [active, setActive] = useState(line?.is_active ?? true);
  const { busy, run } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = line
      ? await run(() => api(`/api/org/lines/${line.id}`, { method: 'PATCH', body: { name, department_id: deptId, is_active: active } }), 'Line updated')
      : await run(() => api('/api/org/lines', { method: 'POST', body: { name, department_id: deptId } }), `${name} created`);
    if (res) onDone();
  }
  return (
    <Modal title={line ? `Edit ${line.name}` : 'New production line'} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label="Line name">
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} placeholder="e.g. Line F3" />
        </Field>
        <Field label="Department">
          <select value={deptId} onChange={(e) => setDeptId(e.target.value)} required>
            <option value="">Choose</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        {line && (
          <label className="row">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Line is running
          </label>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || name.trim().length < 2 || !deptId}>
            {line ? 'Save' : 'Create line'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ProductModal({ product, onClose, onDone }: { product?: Product; onClose: () => void; onDone: () => void }) {
  const [sku, setSku] = useState(product?.sku_code ?? '');
  const [name, setName] = useState(product?.name ?? '');
  const [unit, setUnit] = useState(product?.unit_name ?? 'pcs');
  const [target, setTarget] = useState(product ? String(product.default_daily_target) : '');
  const [active, setActive] = useState(product?.is_active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const onError = (err: ApiError) => setErrors(err.fieldErrors);
    const res = product
      ? await run(
          () => api(`/api/org/products/${product.id}`, { method: 'PATCH', body: { name, unit_name: unit, default_daily_target: Number(target), is_active: active } }),
          'Product updated',
          onError,
        )
      : await run(
          () => api('/api/org/products', { method: 'POST', body: { sku_code: sku, name, unit_name: unit, default_daily_target: Number(target) } }),
          `${sku} added with its finished-goods stock item`,
          onError,
        );
    if (res) onDone();
  }
  return (
    <Modal title={product ? `Edit ${product.sku_code}` : 'New product / SKU'} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="SKU code" help={product ? 'SKU codes cannot change (batch codes use them)' : 'Letters, digits and dashes'} error={errors.sku_code}>
            <input value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} disabled={!!product} required maxLength={32} />
          </Field>
          <Field label="Unit" error={errors.unit_name}>
            <input value={unit} onChange={(e) => setUnit(e.target.value)} required maxLength={20} />
          </Field>
          <Field label="Product name" className="full" error={errors.name}>
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
          </Field>
          <Field label="Default daily target" error={errors.default_daily_target}>
            <input type="number" min={0} step={1} value={target} onChange={(e) => setTarget(e.target.value)} required />
          </Field>
          {product && (
            <label className="row" style={{ alignSelf: 'end', paddingBottom: 8 }}>
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> In production
            </label>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !sku || name.trim().length < 2 || target === '' || Number(target) < 0}>
            {product ? 'Save' : 'Add product'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function SetupPage() {
  const depts = useApi<{ items: Department[] }>('/api/org/departments');
  const lines = useApi<{ items: Line[] }>('/api/org/lines');
  const products = useApi<{ items: Product[] }>('/api/org/products');
  const [modal, setModal] = useState<{ kind: 'dept'; item?: Department } | { kind: 'line'; item?: Line } | { kind: 'product'; item?: Product } | null>(null);
  const done = () => {
    setModal(null);
    invalidateOrg();
    depts.reload();
    lines.reload();
    products.reload();
  };

  return (
    <>
      <div className="cols-2">
        <Panel
          title="Departments"
          flush
          actions={
            <button className="btn sm" onClick={() => setModal({ kind: 'dept' })}>
              <Plus aria-hidden="true" /> Department
            </button>
          }
        >
          <DataState state={depts}>
            {(d) => (
              <table className="table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Head</th>
                    <th className="num">Lines</th>
                    <th className="num">People</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <span className="strong">{x.name}</span>
                        <span className="sub">{x.description}</span>
                      </td>
                      <td>{x.head_name ?? <Pill tone="amber">No head</Pill>}</td>
                      <td className="num">{x.line_count}</td>
                      <td className="num">{x.user_count}</td>
                      <td className="actions">
                        <button className="btn sm" onClick={() => setModal({ kind: 'dept', item: x })} aria-label={`Edit ${x.name}`}>
                          <Pencil aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </DataState>
        </Panel>
        <Panel
          title="Production lines"
          flush
          actions={
            <button className="btn sm" onClick={() => setModal({ kind: 'line' })}>
              <Plus aria-hidden="true" /> Line
            </button>
          }
        >
          <DataState state={lines}>
            {(d) => (
              <table className="table">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Supervisor</th>
                    <th className="num">Workers</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <span className="strong">{l.name}</span>
                        <span className="sub">{l.department_name}</span>
                      </td>
                      <td>{l.supervisors ?? '—'}</td>
                      <td className="num">{l.worker_count}</td>
                      <td>{l.is_active ? <Pill tone="green">Running</Pill> : <Pill tone="grey">Stopped</Pill>}</td>
                      <td className="actions">
                        <button className="btn sm" onClick={() => setModal({ kind: 'line', item: l })} aria-label={`Edit ${l.name}`}>
                          <Pencil aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </DataState>
        </Panel>
      </div>
      <Panel
        title="Products and SKU targets"
        hint="Each SKU has its own finished-goods stock item"
        flush
        actions={
          <button className="btn primary sm" onClick={() => setModal({ kind: 'product' })}>
            <Plus aria-hidden="true" /> Product
          </button>
        }
      >
        <DataState state={products}>
          {(d) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Product</th>
                    <th>Unit</th>
                    <th className="num">Daily target</th>
                    <th className="num">Finished goods in stock</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((p) => (
                    <tr key={p.id}>
                      <td className="strong">{p.sku_code}</td>
                      <td>{p.name}</td>
                      <td>{p.unit_name}</td>
                      <td className="num">{num(p.default_daily_target)}</td>
                      <td className="num">{num(p.finished_good_qty)}</td>
                      <td>{p.is_active ? <Pill tone="green">In production</Pill> : <Pill tone="grey">Inactive</Pill>}</td>
                      <td className="actions">
                        <button className="btn sm" onClick={() => setModal({ kind: 'product', item: p })} aria-label={`Edit ${p.sku_code}`}>
                          <Pencil aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DataState>
      </Panel>
      {modal?.kind === 'dept' && <DepartmentModal dept={modal.item} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'line' && <LineModal line={modal.item} departments={depts.data?.items ?? []} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'product' && <ProductModal product={modal.item} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}
