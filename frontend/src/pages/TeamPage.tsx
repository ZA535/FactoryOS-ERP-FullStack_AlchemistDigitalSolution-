import { useState } from 'react';
import { DataState, Field, Panel } from '../components/ui';
import { TeamTable } from '../components/widgets';
import { AssignTaskModal } from '../components/workflow/OrderModals';
import { api } from '../lib/api';
import { useMe } from '../lib/auth';
import { dateLabel, ROLE_LABEL, SHIFT_LABEL, todayInFactory } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { useOrg } from '../lib/useOrg';
import type { TeamMember, User } from '../lib/types';

/** Department heads manage shift, line and supervisor for their people. */
function ShiftManager({ onChange }: { onChange: () => void }) {
  const me = useMe();
  const org = useOrg();
  const people = useApi<{ items: User[] }>('/api/users', { is_active: 'true' });
  const supervisors = people.data?.items.filter((u) => u.role === 'supervisor') ?? [];
  const lines = org.lines.filter((l) => l.department_id === me.department_id && l.is_active);
  const { busy, run } = useAction();

  async function update(u: User, body: Partial<Pick<User, 'shift_name' | 'line_name' | 'supervisor_id'>>, msg: string) {
    const res = await run(() => api(`/api/users/${u.id}`, { method: 'PATCH', body }), msg);
    if (res) {
      people.reload();
      onChange();
    }
  }

  return (
    <Panel title="Shift and line assignments" hint={`${me.department_name} workers and supervisors`} flush>
      <DataState state={people}>
        {(d) => (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Shift</th>
                  <th>Line</th>
                  <th>Reports to</th>
                </tr>
              </thead>
              <tbody>
                {d.items
                  .filter((u) => u.role === 'worker' || u.role === 'supervisor')
                  .map((u) => (
                    <tr key={u.id}>
                      <td>
                        <span className="strong">{u.full_name}</span>
                        <span className="sub">{ROLE_LABEL[u.role]}</span>
                      </td>
                      <td>
                        <select
                          aria-label={`Shift for ${u.full_name}`}
                          value={u.shift_name}
                          disabled={busy}
                          onChange={(e) => update(u, { shift_name: e.target.value as User['shift_name'] }, `${u.full_name} moved to ${SHIFT_LABEL[e.target.value].toLowerCase()}`)}
                        >
                          {Object.entries(SHIFT_LABEL).map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select aria-label={`Line for ${u.full_name}`} value={u.line_name ?? ''} disabled={busy} onChange={(e) => update(u, { line_name: e.target.value || null }, `${u.full_name}'s line updated`)}>
                          <option value="">No line</option>
                          {lines.map((l) => (
                            <option key={l.id} value={l.name}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {u.role === 'worker' ? (
                          <select
                            aria-label={`Supervisor for ${u.full_name}`}
                            value={u.supervisor_id ?? ''}
                            disabled={busy}
                            onChange={(e) => update(u, { supervisor_id: e.target.value || null }, `${u.full_name}'s supervisor updated`)}
                          >
                            <option value="">No supervisor</option>
                            {supervisors.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.full_name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="muted">{u.supervisor_name ?? 'Department head'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </DataState>
    </Panel>
  );
}

export default function TeamPage() {
  const me = useMe();
  const [date, setDate] = useState(todayInFactory());
  const team = useApi<{ items: TeamMember[] }>('/api/reports/team', { date });
  const [assignFor, setAssignFor] = useState<string | null>(null);

  return (
    <>
      <Panel
        title={`Team on ${dateLabel(date)}`}
        hint={me.role === 'supervisor' ? 'Workers who report to you' : `All workers in ${me.department_name}`}
        flush
        actions={
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        }
      >
        <DataState state={team}>{(d) => <TeamTable team={d.items} onAssign={date >= todayInFactory() ? setAssignFor : undefined} />}</DataState>
      </Panel>
      {me.role === 'dept_head' && <ShiftManager onChange={team.reload} />}
      {assignFor && <AssignTaskModal workerId={assignFor} onClose={() => setAssignFor(null)} onDone={() => (setAssignFor(null), team.reload())} />}
    </>
  );
}
