import { Ban, CircleCheck, CircleX, Clock, Hourglass, PackageCheck, Play, RotateCcw, Wrench } from 'lucide-react';
import type { Issue, MaterialRequest, Order, Task, WorkLog } from '../lib/types';
import { Pill } from './ui';

const i = (C: typeof Clock) => <C aria-hidden="true" />;

/** Where a worker's task stands, in words the operator understands. */
export function TaskStatus({ t }: { t: Pick<Task, 'status' | 'clock_in' | 'clock_out' | 'approval_status'> }) {
  switch (t.status) {
    case 'assigned':
      return <Pill tone="grey">Not started</Pill>;
    case 'in_progress':
      return t.clock_out ? (
        <Pill tone="amber" icon={i(Clock)}>Not submitted</Pill>
      ) : (
        <Pill tone="blue" icon={i(Play)}>On shift</Pill>
      );
    case 'submitted':
      return <Pill tone="amber" icon={i(Hourglass)}>Pending supervisor review</Pill>;
    case 'rejected':
      return <Pill tone="red" icon={i(CircleX)}>Rejected by supervisor</Pill>;
    case 'approved':
      return <Pill tone="blue" icon={i(Hourglass)}>Approved, awaiting QC</Pill>;
    case 'qc_passed':
      return <Pill tone="green" icon={i(CircleCheck)}>QC passed</Pill>;
    case 'qc_rework':
      return <Pill tone="amber" icon={i(RotateCcw)}>Held for rework</Pill>;
    case 'qc_rejected':
      return <Pill tone="red" icon={i(CircleX)}>QC rejected</Pill>;
    case 'cancelled':
      return <Pill tone="grey" icon={i(Ban)}>Cancelled</Pill>;
    default:
      return <Pill>{t.status}</Pill>;
  }
}

export function LogStatus({ l }: { l: Pick<WorkLog, 'approval_status' | 'qc_status' | 'clock_out'> }) {
  if (l.approval_status === 'approved') {
    if (l.qc_status === 'passed') return <Pill tone="green" icon={i(CircleCheck)}>QC passed</Pill>;
    if (l.qc_status === 'rework') return <Pill tone="amber" icon={i(RotateCcw)}>Held for rework</Pill>;
    if (l.qc_status === 'rejected') return <Pill tone="red" icon={i(CircleX)}>QC rejected</Pill>;
    return <Pill tone="blue" icon={i(Hourglass)}>Approved, awaiting QC</Pill>;
  }
  if (l.approval_status === 'pending') return <Pill tone="amber" icon={i(Hourglass)}>Pending review</Pill>;
  if (l.approval_status === 'rejected') return <Pill tone="red" icon={i(CircleX)}>Rejected</Pill>;
  return l.clock_out ? <Pill tone="amber">Not submitted</Pill> : <Pill tone="blue" icon={i(Play)}>On shift</Pill>;
}

export function QcPill({ s }: { s: string }) {
  if (s === 'passed') return <Pill tone="green" icon={i(CircleCheck)}>Passed</Pill>;
  if (s === 'rework') return <Pill tone="amber" icon={i(RotateCcw)}>Hold for rework</Pill>;
  return <Pill tone="red" icon={i(CircleX)}>Rejected</Pill>;
}

export function OrderStatus({ s }: { s: Order['status'] }) {
  const map: Record<Order['status'], [tone: 'green' | 'amber' | 'red' | 'blue' | 'grey', label: string]> = {
    pending: ['grey', 'Pending'],
    in_progress: ['blue', 'In progress'],
    on_hold: ['amber', 'On hold'],
    completed: ['green', 'Completed'],
    cancelled: ['grey', 'Cancelled'],
  };
  const [tone, label] = map[s];
  return <Pill tone={tone}>{label}</Pill>;
}

export function RequestStatus({ s }: { s: MaterialRequest['status'] }) {
  if (s === 'pending') return <Pill tone="amber" icon={i(Hourglass)}>Pending</Pill>;
  if (s === 'approved') return <Pill tone="blue">Approved, not issued</Pill>;
  if (s === 'issued') return <Pill tone="green" icon={i(PackageCheck)}>Issued</Pill>;
  return <Pill tone="red" icon={i(CircleX)}>Rejected</Pill>;
}

export function Severity({ s }: { s: Issue['severity'] }) {
  const tone = s === 'critical' || s === 'high' ? 'red' : s === 'medium' ? 'amber' : 'grey';
  return <Pill tone={tone}>{s[0].toUpperCase() + s.slice(1)}</Pill>;
}

export function IssueStatus({ s }: { s: Issue['status'] }) {
  if (s === 'open') return <Pill tone="red">Open</Pill>;
  if (s === 'in_progress') return <Pill tone="amber" icon={i(Wrench)}>Being fixed</Pill>;
  return <Pill tone="green" icon={i(CircleCheck)}>Resolved</Pill>;
}

export const ISSUE_TYPE_LABEL: Record<Issue['issue_type'], string> = {
  machine_downtime: 'Machine downtime',
  material_shortage: 'Material shortage',
  quality: 'Quality',
  safety: 'Safety',
  other: 'Other',
};
