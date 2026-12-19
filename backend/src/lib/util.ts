import type { Request } from 'express';
import { z } from 'zod';
import { config } from '../config';
import type { Db } from '../db';
import { conflict } from './errors';

// ---------------------------------------------------------------- time

const dateFmt = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Calendar date (YYYY-MM-DD) of an instant in the factory's time zone. */
export function dateInFactory(d: Date): string {
  return dateFmt().format(d);
}

/** "Today" in the factory's time zone. */
export function factoryToday(): string {
  return dateInFactory(new Date());
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Hours between two instants minus a break, rounded to 2 decimals. */
export function computeHours(clockIn: Date, clockOut: Date, breakMinutes: number): number {
  const minutes = (clockOut.getTime() - clockIn.getTime()) / 60_000 - breakMinutes;
  return Math.round((minutes / 60) * 100) / 100;
}

// ---------------------------------------------------------------- validation

export const zId = z.uuid({ error: 'Must be a valid id' });

export const zDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD format')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), 'Not a real calendar date');

export const zDateTime = z.iso.datetime({ offset: true, error: 'Use an ISO 8601 date-time' });

/** Optional free text: trims, turns '' into null. */
export const zNote = (max = 1000) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

export const zQueryBool = z.enum(['true', 'false']).transform((v) => v === 'true');

export const zLimit = z.coerce.number().int().min(1).max(500).default(100);

/** Optional from/to date range for list endpoints. */
export const zRange = {
  from: zDate.optional(),
  to: zDate.optional(),
};

export function assertRange(from?: string, to?: string, maxDays = 366) {
  if (from && to) {
    if (from > to) throw conflict('"from" date must be on or before "to" date');
    if (daysBetween(from, to) > maxDays) throw conflict(`Date range cannot exceed ${maxDays} days`);
  }
}

// ---------------------------------------------------------------- state machines

export const ORDER_TRANSITIONS: Record<string, string[]> = {
  pending: ['in_progress', 'on_hold', 'cancelled'],
  in_progress: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['in_progress', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const ISSUE_TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'resolved'],
  in_progress: ['open', 'resolved'],
  resolved: ['open'],
};

export const MATERIAL_REQUEST_TRANSITIONS: Record<string, string[]> = {
  pending: ['approved', 'issued', 'rejected'],
  approved: ['issued', 'rejected'],
  issued: [],
  rejected: [],
};

export function assertTransition(map: Record<string, string[]>, from: string, to: string, entity: string) {
  if (from === to) throw conflict(`${entity} is already "${to}"`);
  if (!map[from]?.includes(to)) {
    const allowed = map[from]?.length ? map[from].join(', ') : 'none (final state)';
    throw conflict(`Invalid ${entity} status change: "${from}" → "${to}". Allowed next: ${allowed}`);
  }
}

// ---------------------------------------------------------------- audit

export async function audit(
  db: Db,
  req: Request,
  action: string,
  targetTable: string,
  targetId: string | null,
  details: Record<string, unknown> = {},
) {
  await db.query(
    `insert into audit_logs (actor_user_id, action, target_table, target_id, details, ip_address)
     values ($1, $2, $3, $4, $5, $6)`,
    [req.user?.id ?? null, action, targetTable, targetId, JSON.stringify(details), req.ip ?? null],
  );
}

/** Keys whose values differ between two objects (for audit "changes"). */
export function diff(before: Record<string, any>, after: Record<string, any>) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (after[key] !== undefined && JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes[key] = { from: before[key], to: after[key] };
    }
  }
  return changes;
}

// ---------------------------------------------------------------- csv

export function toCsv(rows: Record<string, unknown>[], columns: { key: string; label: string }[]): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // neutralise spreadsheet formula injection
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => esc(row[c.key])).join(','));
  return lines.join('\r\n') + '\r\n';
}
