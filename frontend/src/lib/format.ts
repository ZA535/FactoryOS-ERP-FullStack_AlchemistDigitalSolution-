import type { Role } from './types';

export const FACTORY_TZ = import.meta.env.VITE_FACTORY_TIMEZONE ?? 'Asia/Karachi';

export const ROLE_LABEL: Record<Role, string> = {
  worker: 'Machine Operator',
  supervisor: 'Line Supervisor',
  qc_inspector: 'QC Inspector',
  inventory_manager: 'Inventory Manager',
  dept_head: 'Department Head',
  plant_manager: 'Plant Manager',
  admin: 'Admin / CEO',
  hr: 'HR / Payroll',
  maintenance: 'Maintenance',
};

export const ROLE_LEVEL: Record<Role, string> = {
  worker: 'Level 1',
  supervisor: 'Level 2',
  qc_inspector: 'Level 3',
  inventory_manager: 'Level 4',
  dept_head: 'Level 5',
  plant_manager: 'Level 6',
  admin: 'Level 7',
  hr: 'Optional role',
  maintenance: 'Optional role',
};

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const num = (v: number | null | undefined) => (v === null || v === undefined ? '—' : nf.format(Number(v)));
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${nf.format(v)}%`);
export const hours = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(2)} h`);

export function todayInFactory() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FACTORY_TZ }).format(new Date());
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → 'Fri 19 Dec' */
export function dateLabel(d: string | null | undefined, withYear = false) {
  if (!d) return '—';
  const dt = new Date(`${d.slice(0, 10)}T12:00:00Z`);
  return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
}

export function shortDate(d: string) {
  const dt = new Date(`${d.slice(0, 10)}T12:00:00Z`);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function timeLabel(ts: string | null | undefined) {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: FACTORY_TZ });
}

export function dateTimeLabel(ts: string | null | undefined) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: FACTORY_TZ,
  });
}

export function relative(ts: string) {
  const diff = (Date.now() - new Date(ts).getTime()) / 60000;
  if (diff < 1) return 'just now';
  if (diff < 60) return `${Math.round(diff)} min ago`;
  if (diff < 60 * 24) return `${Math.round(diff / 60)} h ago`;
  return `${Math.round(diff / 1440)} d ago`;
}

/** Elapsed hh:mm since an instant. */
export function elapsed(ts: string) {
  const m = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 60000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

function partsInFactory(d: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: FACTORY_TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour'), min: get('minute') };
}

/** A <input type="datetime-local"> value, read as factory-local time, → ISO instant. */
export function factoryInputToIso(v: string) {
  const asUtc = new Date(`${v}:00Z`);
  const p = partsInFactory(asUtc);
  const offset = Date.UTC(+p.y, +p.m - 1, +p.d, +p.h, +p.min) - asUtc.getTime();
  return new Date(asUtc.getTime() - offset).toISOString();
}

/** ISO instant → <input type="datetime-local"> value in factory-local time. */
export function isoToFactoryInput(ts: string | Date) {
  const p = partsInFactory(new Date(ts));
  return `${p.y}-${p.m}-${p.d}T${p.h}:${p.min}`;
}

export const SHIFT_LABEL: Record<string, string> = { morning: 'Morning shift', evening: 'Evening shift', night: 'Night shift' };

export const humanize = (s: string | null | undefined) => (s ? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—');
