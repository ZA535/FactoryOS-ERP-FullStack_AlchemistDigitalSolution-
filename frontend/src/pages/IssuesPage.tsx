import { Siren } from 'lucide-react';
import { useState } from 'react';
import { ISSUE_TYPE_LABEL } from '../components/status';
import { DataState, Field, Panel } from '../components/ui';
import { IssuesList } from '../components/widgets';
import { IssueFormModal } from '../components/workflow/IssueModals';
import { useAuth } from '../lib/auth';
import { useApi } from '../lib/hooks';
import type { Issue } from '../lib/types';

export default function IssuesPage() {
  const { hasRole } = useAuth();
  const [status, setStatus] = useState('open');
  const [type, setType] = useState('');
  const [severity, setSeverity] = useState('');
  const [creating, setCreating] = useState(false);
  const state = useApi<{ items: Issue[] }>(
    '/api/issues',
    { ...(status === 'open' ? { open: 'true' } : status ? { status } : {}), issue_type: type || undefined, severity: severity || undefined, limit: 300 },
    { pollMs: 60_000 },
  );

  return (
    <>
      <Panel
        title="Line issues and escalations"
        hint={hasRole('inventory_manager') ? 'Material shortages reported by the lines' : undefined}
        flush
        actions={
          hasRole('supervisor', 'dept_head', 'admin') && (
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Siren aria-hidden="true" /> Flag issue
            </button>
          )
        }
      >
        <div className="panel-body" style={{ borderBottom: '1px solid var(--rule)' }}>
          <div className="filters">
            <Field label="Status">
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="open">Open or being fixed</option>
                <option value="">All</option>
                <option value="resolved">Resolved</option>
              </select>
            </Field>
            <Field label="Type">
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All types</option>
                {Object.entries(ISSUE_TYPE_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Severity">
              <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
                <option value="">All</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </Field>
          </div>
        </div>
        <DataState state={state}>{(d) => <IssuesList issues={d.items} onChange={state.reload} />}</DataState>
      </Panel>
      {creating && <IssueFormModal onClose={() => setCreating(false)} onDone={() => (setCreating(false), state.reload())} />}
    </>
  );
}
