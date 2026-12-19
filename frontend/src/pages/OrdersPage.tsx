import { Plus } from 'lucide-react';
import { useState } from 'react';
import { DataState, Field, Panel } from '../components/ui';
import { OrdersTable } from '../components/widgets';
import { OrderFormModal } from '../components/workflow/OrderModals';
import { useMe } from '../lib/auth';
import { useApi } from '../lib/hooks';
import { useOrg } from '../lib/useOrg';
import type { Order } from '../lib/types';

export default function OrdersPage() {
  const me = useMe();
  const org = useOrg();
  const [status, setStatus] = useState('active');
  const [dept, setDept] = useState('');
  const [batch, setBatch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [creating, setCreating] = useState(false);
  const state = useApi<{ items: Order[] }>('/api/orders', {
    ...(status === 'active' ? { active: 'true' } : status ? { status } : {}),
    department_id: dept || undefined,
    batch_code: batch || undefined,
    from: from || undefined,
    to: to || undefined,
    limit: 300,
  });
  const canCreate = me.role === 'admin' || me.role === 'dept_head';

  return (
    <>
      <Panel
        title="Production orders"
        hint={me.role === 'supervisor' ? 'Batches assigned to you' : me.role === 'dept_head' ? me.department_name ?? undefined : 'All departments'}
        flush
        actions={
          canCreate && (
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> New production order
            </button>
          )
        }
      >
        <div className="panel-body" style={{ borderBottom: '1px solid var(--rule)' }}>
          <div className="filters">
            <Field label="Status">
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Open (pending, in progress, on hold)</option>
                <option value="">All</option>
                <option value="pending">Pending</option>
                <option value="in_progress">In progress</option>
                <option value="on_hold">On hold</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </Field>
            {['admin', 'plant_manager'].includes(me.role) && (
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
            <Field label="Due from">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Due to">
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Batch code" className="grow">
              <input value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="e.g. BRK-200" />
            </Field>
          </div>
        </div>
        <DataState state={state}>{(d) => <OrdersTable orders={d.items} onChange={state.reload} />}</DataState>
      </Panel>
      {creating && <OrderFormModal onClose={() => setCreating(false)} onDone={() => (setCreating(false), state.reload())} />}
    </>
  );
}
