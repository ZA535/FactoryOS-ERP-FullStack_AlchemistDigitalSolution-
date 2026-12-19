import { PackagePlus } from 'lucide-react';
import { useState } from 'react';
import { DataState, Field, Panel } from '../components/ui';
import { RequestsTable } from '../components/widgets';
import { MaterialRequestModal } from '../components/workflow/OrderModals';
import { useAuth } from '../lib/auth';
import { useApi } from '../lib/hooks';
import type { MaterialRequest } from '../lib/types';

export default function MaterialsPage() {
  const { hasRole } = useAuth();
  const [status, setStatus] = useState('open');
  const [creating, setCreating] = useState(false);
  const state = useApi<{ items: MaterialRequest[] }>('/api/inventory/requests', {
    ...(status === 'open' ? { open: 'true' } : status ? { status } : {}),
    limit: 300,
  });

  return (
    <>
      <Panel
        title="Raw material requests"
        hint={hasRole('inventory_manager', 'admin') ? 'Approve, issue or reject requests from the lines' : 'Request material for your batches'}
        flush
        actions={
          <>
            <Field label="Show">
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="open">Open (pending or approved)</option>
                <option value="">All</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved, not issued</option>
                <option value="issued">Issued</option>
                <option value="rejected">Rejected</option>
              </select>
            </Field>
            {hasRole('supervisor', 'dept_head', 'admin') && (
              <button className="btn primary" style={{ alignSelf: 'flex-end' }} onClick={() => setCreating(true)}>
                <PackagePlus aria-hidden="true" /> Request material
              </button>
            )}
          </>
        }
      >
        <DataState state={state}>{(d) => <RequestsTable requests={d.items} onChange={state.reload} />}</DataState>
      </Panel>
      {creating && <MaterialRequestModal onClose={() => setCreating(false)} onDone={() => (setCreating(false), state.reload())} />}
    </>
  );
}
