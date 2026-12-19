import { useState, type FormEvent } from 'react';
import { api, type ApiError } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { useAction, useApi } from '../../lib/hooks';
import { useOrg } from '../../lib/useOrg';
import type { Issue, User } from '../../lib/types';
import { ISSUE_TYPE_LABEL } from '../status';
import { Field, Modal } from '../ui';

export function IssueFormModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const me = useMe();
  const org = useOrg();
  const [type, setType] = useState<Issue['issue_type']>('machine_downtime');
  const [severity, setSeverity] = useState<Issue['severity']>('high');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState(me.department_id ?? '');
  const [line, setLine] = useState(me.line_name ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const lines = org.lines.filter((l) => l.department_id === departmentId && l.is_active);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () =>
        api('/api/issues', {
          method: 'POST',
          body: {
            issue_type: type,
            severity,
            title,
            description: description || null,
            line_name: line || null,
            ...(me.role === 'admin' ? { department_id: departmentId } : {}),
          },
        }),
      'Issue raised; managers and maintenance can see it now',
      (err: ApiError) => setErrors(err.fieldErrors),
    );
    if (res) onDone();
  }

  return (
    <Modal title="Flag a line issue" sub="Escalates to your department head and plant management" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <Field label="Type">
            <select value={type} onChange={(e) => setType(e.target.value as Issue['issue_type'])}>
              {Object.entries(ISSUE_TYPE_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Severity">
            <select value={severity} onChange={(e) => setSeverity(e.target.value as Issue['severity'])}>
              <option value="critical">Critical: line stopped</option>
              <option value="high">High: output reduced</option>
              <option value="medium">Medium: at risk</option>
              <option value="low">Low: minor</option>
            </select>
          </Field>
          {me.role === 'admin' && (
            <Field label="Department">
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} required>
                <option value="">Choose</option>
                {org.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Line" help={me.role === 'supervisor' ? 'Defaults to your line' : 'Optional'}>
            <select value={line} onChange={(e) => setLine(e.target.value)}>
              <option value="">Whole department</option>
              {lines.map((l) => (
                <option key={l.id} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Short title" className="full" error={errors.title}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Press brake #2 hydraulic leak" required minLength={3} maxLength={140} />
          </Field>
          <Field label="What is happening?" className="full" help="Optional: when it started, impact on output" error={errors.description}>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
          </Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || title.trim().length < 3 || (me.role === 'admin' && !departmentId)}>
            Raise issue
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ResolveIssueModal({ issue, onClose, onDone }: { issue: Issue; onClose: () => void; onDone: () => void }) {
  const [notes, setNotes] = useState(issue.resolution_notes ?? '');
  const { busy, run } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(() => api(`/api/issues/${issue.id}`, { method: 'PATCH', body: { status: 'resolved', resolution_notes: notes } }), 'Issue resolved');
    if (res) onDone();
  }
  return (
    <Modal title="Resolve issue" sub={issue.title} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label="How was it fixed?" help="Required. Shows in the issue history and audit log.">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} required minLength={3} maxLength={2000} />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn good" disabled={busy || notes.trim().length < 3}>
            Mark resolved
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AssignTechModal({ issue, onClose, onDone }: { issue: Issue; onClose: () => void; onDone: () => void }) {
  const techs = useApi<{ items: User[] }>('/api/users/maintenance-techs');
  const [tech, setTech] = useState(issue.assigned_to ?? '');
  const { busy, run } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await run(
      () =>
        api(`/api/issues/${issue.id}`, {
          method: 'PATCH',
          body: { assigned_to: tech || null, ...(issue.status === 'open' && tech ? { status: 'in_progress' } : {}) },
        }),
      tech ? 'Technician assigned' : 'Assignment cleared',
    );
    if (res) onDone();
  }
  return (
    <Modal title="Assign maintenance" sub={issue.title} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label="Technician">
          <select value={tech} onChange={(e) => setTech(e.target.value)}>
            <option value="">Unassigned</option>
            {techs.data?.items.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
