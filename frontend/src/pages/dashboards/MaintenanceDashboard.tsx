import { DataState, Kpi, Kpis, Panel, Tabs } from '../../components/ui';
import { IssuesList } from '../../components/widgets';
import { useApi } from '../../lib/hooks';
import type { Issue } from '../../lib/types';
import { useState } from 'react';

export default function MaintenanceDashboard() {
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const open = useApi<{ items: Issue[] }>('/api/issues', { open: 'true' }, { pollMs: 60_000 });
  const resolved = useApi<{ items: Issue[] }>('/api/issues', { status: 'resolved', limit: 50 });
  const items = open.data?.items ?? [];
  const reload = () => {
    open.reload();
    resolved.reload();
  };

  return (
    <>
      <Kpis>
        <Kpi label="Open downtime tickets" value={items.filter((i) => i.status === 'open').length} lamp={items.some((i) => i.status === 'open') ? 'red' : 'green'} />
        <Kpi label="Being fixed" value={items.filter((i) => i.status === 'in_progress').length} lamp="amber" />
        <Kpi label="Critical or high" value={items.filter((i) => i.severity === 'critical' || i.severity === 'high').length} foot="Line stopped or output reduced" />
        <Kpi label="Resolved" value={resolved.data?.items.length ?? '—'} foot="Most recent 50" />
      </Kpis>
      <Panel flush>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'open', label: 'Open tickets', count: items.length },
            { value: 'resolved', label: 'Resolved' },
          ]}
        />
        <DataState state={tab === 'open' ? open : resolved}>{(d) => <IssuesList issues={d.items} onChange={reload} />}</DataState>
      </Panel>
    </>
  );
}
