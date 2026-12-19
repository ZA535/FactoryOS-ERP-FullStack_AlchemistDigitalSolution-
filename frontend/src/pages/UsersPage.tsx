import { Pencil, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DataState, Empty, Field, Modal, Panel, Pill } from '../components/ui';
import { api, type ApiError } from '../lib/api';
import { useMe } from '../lib/auth';
import { relative, ROLE_LABEL, ROLE_LEVEL, SHIFT_LABEL } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { useOrg } from '../lib/useOrg';
import type { Role, User } from '../lib/types';

const ROLES: Role[] = ['worker', 'supervisor', 'qc_inspector', 'inventory_manager', 'dept_head', 'plant_manager', 'admin', 'hr', 'maintenance'];
const NEEDS_DEPT: Role[] = ['worker', 'supervisor', 'dept_head'];

function UserModal({ user, onClose, onDone }: { user?: User; onClose: () => void; onDone: () => void }) {
  const me = useMe();
  const org = useOrg();
  const [form, setForm] = useState({
    full_name: user?.full_name ?? '',
    email: user?.email ?? '',
    password: '',
    role: (user?.role ?? 'worker') as Role,
    department_id: user?.department_id ?? '',
    line_name: user?.line_name ?? '',
    supervisor_id: user?.supervisor_id ?? '',
    shift_name: user?.shift_name ?? 'morning',
    employee_code: user?.employee_code ?? '',
    is_active: user?.is_active ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const reportsToRole = form.role === 'worker' ? 'supervisor' : form.role === 'supervisor' ? 'dept_head' : null;
  const managers = useApi<{ items: User[] }>(reportsToRole && form.department_id ? '/api/users' : null, {
    role: reportsToRole ?? undefined,
    department_id: form.department_id,
    is_active: 'true',
  });
  const lines = org.lines.filter((l) => l.department_id === form.department_id && l.is_active);
  const self = user?.id === me.id;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = {
      full_name: form.full_name,
      email: form.email,
      role: form.role,
      department_id: form.department_id || null,
      line_name: ['worker', 'supervisor'].includes(form.role) ? form.line_name || null : null,
      supervisor_id: reportsToRole ? form.supervisor_id || null : null,
      shift_name: form.shift_name,
      employee_code: form.employee_code || null,
    };
    if (form.password) body.password = form.password;
    if (user) {
      if (!self) body.is_active = form.is_active;
      else delete body.role;
    }
    const res = user
      ? await run(() => api(`/api/users/${user.id}`, { method: 'PATCH', body }), `${form.full_name} updated`, (err: ApiError) => setErrors(err.fieldErrors))
      : await run(() => api('/api/users', { method: 'POST', body }), `${form.full_name} can now sign in`, (err: ApiError) => setErrors(err.fieldErrors));
    if (res) onDone();
  }

  return (
    <Modal title={user ? `Edit ${user.full_name}` : 'Add a user'} sub={user ? 'Role, department and reporting line changes are recorded in the audit log' : undefined} onClose={onClose} wide>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="Full name" error={errors.full_name}>
            <input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} required minLength={2} />
          </Field>
          <Field label="Email" error={errors.email}>
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} required />
          </Field>
          <Field label="Role" error={errors.role} help={self ? 'You cannot change your own role' : ROLE_LEVEL[form.role]}>
            <select value={form.role} disabled={self} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role, supervisor_id: '' }))}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department" error={errors.department_id} help={NEEDS_DEPT.includes(form.role) ? 'Required for this role' : 'Optional'}>
            <select value={form.department_id} onChange={(e) => setForm((f) => ({ ...f, department_id: e.target.value, line_name: '', supervisor_id: '' }))}>
              <option value="">None (factory-wide)</option>
              {org.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          {['worker', 'supervisor'].includes(form.role) && (
            <Field label="Production line" error={errors.line_name}>
              <select value={form.line_name} onChange={(e) => set('line_name', e.target.value)} disabled={!form.department_id}>
                <option value="">No line</option>
                {lines.map((l) => (
                  <option key={l.id} value={l.name}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {reportsToRole && (
            <Field label={form.role === 'worker' ? 'Line supervisor' : 'Department head'} error={errors.supervisor_id}>
              <select value={form.supervisor_id} onChange={(e) => set('supervisor_id', e.target.value)} disabled={!form.department_id}>
                <option value="">Nobody yet</option>
                {managers.data?.items.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                    {m.line_name ? ` (${m.line_name})` : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Shift">
            <select value={form.shift_name} onChange={(e) => set('shift_name', e.target.value as User['shift_name'])}>
              {Object.entries(SHIFT_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Employee code" help="Optional" error={errors.employee_code}>
            <input value={form.employee_code} onChange={(e) => set('employee_code', e.target.value)} maxLength={30} />
          </Field>
          <Field label={user ? 'New password' : 'Password'} help={user ? 'Leave empty to keep the current password' : 'At least 8 characters with a letter and a number'} error={errors.password}>
            <input type="password" autoComplete="new-password" value={form.password} onChange={(e) => set('password', e.target.value)} required={!user} minLength={8} />
          </Field>
          {user && !self && (
            <label className="row" style={{ alignSelf: 'end', paddingBottom: 8 }}>
              <input type="checkbox" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} />
              Account active (can sign in)
            </label>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || form.full_name.trim().length < 2 || !form.email || (!user && form.password.length < 8)}>
            {user ? 'Save changes' : 'Add user'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function UsersPage() {
  const org = useOrg();
  const [role, setRole] = useState('');
  const [dept, setDept] = useState('');
  const [active, setActive] = useState('true');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const state = useApi<{ items: User[] }>('/api/users', { role: role || undefined, department_id: dept || undefined, is_active: active || undefined, search: search || undefined, limit: 500 });

  return (
    <>
      <Panel
        title="Users and roles"
        hint={state.data ? `${state.data.items.length} shown` : undefined}
        flush
        actions={
          <button className="btn primary" onClick={() => setEditing('new')}>
            <UserPlus aria-hidden="true" /> Add user
          </button>
        }
      >
        <div className="panel-body" style={{ borderBottom: '1px solid var(--rule)' }}>
          <div className="filters">
            <Field label="Search" className="grow">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or employee code" />
            </Field>
            <Field label="Role">
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">All roles</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Department">
              <select value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">All</option>
                {org.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status">
              <select value={active} onChange={(e) => setActive(e.target.value)}>
                <option value="true">Active</option>
                <option value="false">Deactivated</option>
                <option value="">All</option>
              </select>
            </Field>
          </div>
        </div>
        <DataState state={state} isEmpty={(d) => !d.items.length} empty={<Empty title="No users match these filters" />}>
          {(d) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Department / line</th>
                    <th>Reports to</th>
                    <th>Shift</th>
                    <th>Last sign-in</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <span className="strong">{u.full_name}</span>
                        <span className="sub">
                          {u.email}
                          {u.employee_code ? `, ${u.employee_code}` : ''}
                        </span>
                      </td>
                      <td>
                        {ROLE_LABEL[u.role]}
                        <span className="sub">{ROLE_LEVEL[u.role]}</span>
                      </td>
                      <td>
                        {u.department_name ?? <span className="muted">Factory-wide</span>}
                        {u.line_name && <span className="sub">{u.line_name}</span>}
                      </td>
                      <td>{u.supervisor_name ?? '—'}</td>
                      <td>{SHIFT_LABEL[u.shift_name]?.replace(' shift', '')}</td>
                      <td>{u.is_active ? (u.last_login_at ? relative(u.last_login_at) : 'Never') : <Pill tone="grey">Deactivated</Pill>}</td>
                      <td className="actions">
                        <button className="btn sm" onClick={() => setEditing(u)} aria-label={`Edit ${u.full_name}`}>
                          <Pencil aria-hidden="true" /> Edit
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
      {editing && <UserModal user={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onDone={() => (setEditing(null), state.reload())} />}
    </>
  );
}
