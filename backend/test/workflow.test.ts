/**
 * End-to-end API tests: RBAC (403s), validation (400/409) and the full 7-step production lifecycle.
 *
 * DESTRUCTIVE: re-creates the demo data in TEST_DATABASE_URL. Point it at a throwaway database:
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/factoryos_test npm test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';

const TEST_DB = process.env.TEST_DATABASE_URL;
if (!TEST_DB) {
  console.error('Set TEST_DATABASE_URL to a throwaway Postgres database to run the tests (it will be wiped).');
  process.exit(1);
}
process.env.DATABASE_URL = TEST_DB;
process.env.DATABASE_SSL = process.env.TEST_DATABASE_SSL ?? 'false';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.NODE_ENV = 'test';
process.env.FACTORY_TIMEZONE = 'Asia/Karachi';

// ids from supabase/seed.sql
const ID = {
  fabrication: 'd1000000-0000-4000-8000-000000000001',
  assembly: 'd1000000-0000-4000-8000-000000000002',
  supF1: 'a0000000-0000-4000-8000-000000000005',
  worker1: 'a0000000-0000-4000-8000-000000000011',
  worker2: 'a0000000-0000-4000-8000-000000000012',
  worker4: 'a0000000-0000-4000-8000-000000000014',
  pnl450: 'b0000000-0000-4000-8000-000000000002',
  aluminium: 'c0000000-0000-4000-8000-000000000002',
  pnlFG: 'c1000000-0000-4000-8000-000000000002',
  brkFG: 'c1000000-0000-4000-8000-000000000001',
};

let base = '';
let server: import('node:http').Server;
let pool: import('pg').Pool;
const tokens: Record<string, string> = {};

async function api(who: string | null, method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* csv / pdf */
  }
  return { status: res.status, body: json };
}

const EMAILS: Record<string, string> = {
  ceo: 'ceo@factoryos.demo',
  plant: 'plant.manager@factoryos.demo',
  headF: 'head.fabrication@factoryos.demo',
  headA: 'head.assembly@factoryos.demo',
  supF1: 'supervisor.f1@factoryos.demo',
  supA1: 'supervisor.a1@factoryos.demo',
  qc: 'qc@factoryos.demo',
  inv: 'inventory@factoryos.demo',
  hr: 'hr@factoryos.demo',
  mnt: 'maintenance@factoryos.demo',
  worker1: 'worker1@factoryos.demo',
  worker2: 'worker2@factoryos.demo',
  worker4: 'worker4@factoryos.demo',
};

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

before(async () => {
  const pg = await import('pg');
  const setup = new pg.default.Client({ connectionString: TEST_DB });
  await setup.connect();
  const dir = resolve(__dirname, '../../supabase');
  await setup.query(readFileSync(resolve(dir, 'schema.sql'), 'utf8'));
  await setup.query(readFileSync(resolve(dir, 'seed.sql'), 'utf8'));
  await setup.end();

  const { createApp } = await import('../src/app');
  pool = (await import('../src/db')).pool;
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  for (const [who, email] of Object.entries(EMAILS)) {
    const r = await api(null, 'POST', '/api/auth/login', { email, password: 'Factory@123' });
    assert.equal(r.status, 200, `login ${who}`);
    tokens[who] = r.body.token;
  }
});

after(async () => {
  server?.close();
  await pool?.end();
});

// ------------------------------------------------------------------ basics

test('health endpoint reports database up', async () => {
  const r = await api(null, 'GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.database, 'up');
});

test('authentication: bad password 401, missing token 401, garbage token 401', async () => {
  assert.equal((await api(null, 'POST', '/api/auth/login', { email: 'ceo@factoryos.demo', password: 'nope' })).status, 401);
  assert.equal((await api(null, 'GET', '/api/orders')).status, 401);
  tokens.bogus = 'not-a-jwt';
  assert.equal((await api('bogus', 'GET', '/api/orders')).status, 401);
});

// ------------------------------------------------------------------ RBAC

test('RBAC: roles outside their permission get 403 Forbidden from the API', async () => {
  const cases: [string, string, string, unknown?][] = [
    ['worker1', 'GET', '/api/users'],
    ['worker1', 'GET', '/api/audit-logs'],
    ['worker1', 'GET', '/api/reports/overview'],
    ['worker1', 'POST', '/api/orders', { product_id: ID.pnl450, department_id: ID.fabrication, target_qty: 10, due_date: today() }],
    ['worker1', 'GET', '/api/inventory/items'],
    ['supF1', 'GET', '/api/reports/overview'],
    ['supF1', 'POST', '/api/users', {}],
    ['qc', 'POST', '/api/inventory/movements', {}],
    ['qc', 'GET', '/api/hr/attendance'],
    ['inv', 'POST', '/api/qc/inspections', {}],
    ['inv', 'GET', '/api/tasks'],
    ['plant', 'POST', '/api/users', {}],
    ['plant', 'GET', '/api/audit-logs'],
    ['hr', 'POST', '/api/inventory/movements', {}],
    ['hr', 'GET', '/api/orders'],
    ['mnt', 'GET', '/api/logs'],
    ['headF', 'GET', `/api/reports/overview?department_id=${ID.assembly}`],
    ['headF', 'GET', '/api/audit-logs'],
  ];
  for (const [who, method, path, body] of cases) {
    const r = await api(who, method, path, body);
    assert.equal(r.status, 403, `${who} ${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
  }
});

test('RBAC scoping: supervisors, dept heads and workers cannot act outside their line/department', async () => {
  // Line A1 worker5 log pending review (seed) – Line F1 supervisor may not review it
  const pendingA1 = await api('supA1', 'GET', '/api/logs?approval_status=pending');
  const a1Log = pendingA1.body.items[0];
  assert.ok(a1Log, 'seed has a pending A1 log');
  assert.equal((await api('supF1', 'POST', `/api/logs/${a1Log.id}/review`, { decision: 'approve' })).status, 403);

  // Fabrication head cannot see / edit an Assembly order
  const a1Orders = await api('headA', 'GET', '/api/orders?active=true');
  const a1Order = a1Orders.body.items[0];
  assert.equal((await api('headF', 'PATCH', `/api/orders/${a1Order.id}`, { notes: 'x' })).status, 403);
  assert.equal((await api('headF', 'GET', `/api/orders/${a1Order.id}`)).status, 403);

  // worker1 cannot clock into worker4's task
  const w4Tasks = await api('worker4', 'GET', `/api/tasks?work_date=${today()}`);
  assert.equal((await api('worker1', 'POST', '/api/logs/clock-in', { task_id: w4Tasks.body.items[0].id })).status, 403);

  // supervisor list only shows their own workers
  const team = await api('supF1', 'GET', '/api/users');
  assert.ok(team.body.items.length === 3 && team.body.items.every((u: any) => u.supervisor_id === ID.supF1));

  // dept head cannot change a user's role
  assert.equal((await api('headF', 'PATCH', `/api/users/${ID.worker1}`, { role: 'supervisor' })).status, 403);
  // ...but can change their shift
  assert.equal((await api('headF', 'PATCH', `/api/users/${ID.worker1}`, { shift_name: 'evening' })).status, 200);
  // ...and not for another department's worker
  assert.equal((await api('headF', 'PATCH', `/api/users/${ID.worker4}`, { shift_name: 'evening' })).status, 403);
});

test('validation: unknown fields, negative hours and negative quantities are rejected', async () => {
  // worker1's seeded task for today (not started)
  const tasks = await api('worker1', 'GET', `/api/tasks?work_date=${today()}`);
  const seeded = tasks.body.items.find((t: any) => t.status === 'assigned');
  assert.ok(seeded);

  const clockIn = await api('worker1', 'POST', '/api/logs/clock-in', { task_id: seeded.id });
  assert.equal(clockIn.status, 201);
  // clocking in twice / into the same task again
  assert.equal((await api('worker1', 'POST', '/api/logs/clock-in', { task_id: seeded.id })).status, 409);
  // break longer than time on shift → negative hours → 400
  const neg = await api('worker1', 'POST', `/api/logs/${clockIn.body.log.id}/clock-out`, { break_minutes: 30 });
  assert.equal(neg.status, 400);
  assert.match(neg.body.error, /negative/i);
  assert.equal((await api('worker1', 'POST', `/api/logs/${clockIn.body.log.id}/clock-out`, { break_minutes: -5 })).status, 400);
  // submitting before clocking out → invalid status jump
  assert.equal((await api('worker1', 'POST', `/api/logs/${clockIn.body.log.id}/submit`, { units_submitted: 10 })).status, 409);
  // mass assignment attempt
  const mass = await api('worker1', 'POST', `/api/logs/${clockIn.body.log.id}/submit`, { units_submitted: 10, approval_status: 'approved' });
  assert.equal(mass.status, 400);
  assert.equal((await api('worker1', 'POST', `/api/logs/${clockIn.body.log.id}/submit`, { units_submitted: -3 })).status, 400);

  assert.equal((await api('inv', 'POST', '/api/inventory/movements', { item_id: ID.aluminium, movement_type: 'in', quantity: -10, reason: 'supplier_receipt' })).status, 400);
  assert.equal((await api('headF', 'POST', '/api/orders', { product_id: ID.pnl450, department_id: ID.fabrication, target_qty: -5, due_date: today() })).status, 400);
  assert.equal((await api('headF', 'POST', '/api/orders', { product_id: ID.pnl450, department_id: ID.fabrication, target_qty: 5, due_date: '2020-01-01' })).status, 400);
  // dispatching more finished goods than in stock
  const over = await api('inv', 'POST', '/api/inventory/movements', { item_id: ID.brkFG, movement_type: 'out', quantity: 999999, reason: 'dispatch' });
  assert.equal(over.status, 409);
});

// ------------------------------------------------------------------ the full lifecycle

test('end-to-end production lifecycle (order → task → materials → log → review → QC → stock → overview)', async () => {
  const fgBefore = (await api('inv', 'GET', '/api/inventory/items?type=finished_good')).body.items.find((i: any) => i.id === ID.pnlFG).current_qty;
  const aluBefore = (await api('inv', 'GET', '/api/inventory/items?type=raw_material')).body.items.find((i: any) => i.id === ID.aluminium).current_qty;
  const overviewBefore = (await api('plant', 'GET', '/api/reports/today')).body;

  // 1. Dept head creates a production order
  const created = await api('headF', 'POST', '/api/orders', {
    product_id: ID.pnl450,
    department_id: ID.fabrication,
    assigned_to: ID.supF1,
    target_qty: 90,
    due_date: today(),
    notes: 'E2E test batch',
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const order = created.body.order;
  assert.equal(order.status, 'pending');

  // 2a. Supervisor assigns a task → order moves to in_progress
  const task = await api('supF1', 'POST', '/api/tasks', { order_id: order.id, worker_id: ID.worker2, target_qty: 90 });
  assert.equal(task.status, 201, JSON.stringify(task.body));
  assert.equal((await api('supF1', 'GET', `/api/orders/${order.id}`)).body.order.status, 'in_progress');
  // duplicate assignment for the same worker/day
  assert.equal((await api('supF1', 'POST', '/api/tasks', { order_id: order.id, worker_id: ID.worker2, target_qty: 5 })).status, 409);

  // 2b. Supervisor requests raw material, Inventory issues it
  const mr = await api('supF1', 'POST', '/api/inventory/requests', { order_id: order.id, item_id: ID.aluminium, quantity: 126, notes: 'E2E' });
  assert.equal(mr.status, 201);
  assert.equal((await api('supF1', 'POST', `/api/inventory/requests/${mr.body.request.id}/decision`, { decision: 'issue' })).status, 403);
  const issued = await api('inv', 'POST', `/api/inventory/requests/${mr.body.request.id}/decision`, { decision: 'issue' });
  assert.equal(issued.status, 200);
  assert.equal(issued.body.request.status, 'issued');
  // cannot issue twice
  assert.equal((await api('inv', 'POST', `/api/inventory/requests/${mr.body.request.id}/decision`, { decision: 'issue' })).status, 409);
  const aluAfter = (await api('inv', 'GET', '/api/inventory/items?type=raw_material')).body.items.find((i: any) => i.id === ID.aluminium).current_qty;
  assert.equal(aluAfter, aluBefore - 126);

  // 3. Worker logs the shift, units and marks it done
  const now = Date.now();
  const dayStart = new Date(`${today()}T00:01:00+05:00`).getTime();
  const clockIn = new Date(Math.max(dayStart, now - 9 * 3600_000));
  const clockOut = new Date(now);
  const breakMin = clockOut.getTime() - clockIn.getTime() > 2 * 3600_000 ? 30 : 0;
  const log = await api('worker2', 'POST', '/api/logs', {
    task_id: task.body.task.id,
    clock_in: clockIn.toISOString(),
    clock_out: clockOut.toISOString(),
    break_minutes: breakMin,
    units_submitted: 100,
    notes: 'E2E shift',
  });
  assert.equal(log.status, 201, JSON.stringify(log.body));
  assert.equal(log.body.log.approval_status, 'pending');
  assert.ok(log.body.log.hours_worked > 0);
  const logId = log.body.log.id;

  // QC cannot inspect output the supervisor has not approved
  assert.equal((await api('qc', 'POST', '/api/qc/inspections', { log_id: logId, passed_qty: 100, defect_qty: 0, qc_status: 'passed' })).status, 409);

  // 4. Supervisor rejects (reason mandatory), worker corrects and resubmits, supervisor approves
  assert.equal((await api('supF1', 'POST', `/api/logs/${logId}/review`, { decision: 'reject' })).status, 400);
  const rejected = await api('supF1', 'POST', `/api/logs/${logId}/review`, { decision: 'reject', rejection_reason: 'Count is 2 units too high, recount the rack' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.log.approval_status, 'rejected');
  // reviewing again is an invalid status jump
  assert.equal((await api('supF1', 'POST', `/api/logs/${logId}/review`, { decision: 'approve' })).status, 409);
  const myTask = (await api('worker2', 'GET', `/api/tasks?order_id=${order.id}`)).body.items[0];
  assert.equal(myTask.status, 'rejected');
  assert.match(myTask.rejection_reason, /recount/);

  assert.equal((await api('worker2', 'PATCH', `/api/logs/${logId}`, { units_submitted: 98 })).status, 200);
  const resubmitted = await api('worker2', 'POST', `/api/logs/${logId}/submit`, { units_submitted: 98 });
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.body.log.approval_status, 'pending');
  assert.equal((await api('worker2', 'POST', `/api/logs/${logId}/submit`, { units_submitted: 98 })).status, 409);

  const approved = await api('supF1', 'POST', `/api/logs/${logId}/review`, { decision: 'approve' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.log.approval_status, 'approved');
  // worker can no longer edit an approved log
  assert.equal((await api('worker2', 'PATCH', `/api/logs/${logId}`, { units_submitted: 120 })).status, 409);

  // 5. QC inspects: totals must add up; defects need a reason
  const queue = await api('qc', 'GET', '/api/qc/queue');
  assert.ok(queue.body.items.some((l: any) => l.id === logId));
  assert.equal((await api('qc', 'POST', '/api/qc/inspections', { log_id: logId, passed_qty: 90, defect_qty: 4, defect_reason: 'Surface damage', qc_status: 'passed' })).status, 400);
  assert.equal((await api('qc', 'POST', '/api/qc/inspections', { log_id: logId, passed_qty: 94, defect_qty: 4, qc_status: 'passed' })).status, 400);
  assert.equal((await api('qc', 'POST', '/api/qc/inspections', { log_id: logId, passed_qty: 94, defect_qty: 4, defect_reason: 'Surface damage', qc_status: 'rejected' })).status, 400);
  const inspected = await api('qc', 'POST', '/api/qc/inspections', {
    log_id: logId,
    passed_qty: 94,
    defect_qty: 4,
    defect_reason: 'Surface damage',
    qc_status: 'passed',
  });
  assert.equal(inspected.status, 201, JSON.stringify(inspected.body));
  assert.equal(inspected.body.stock_received, 94);
  assert.equal(inspected.body.order_completed, true, 'QC-passed 94 ≥ target 90 completes the order');
  assert.equal((await api('qc', 'POST', '/api/qc/inspections', { log_id: logId, passed_qty: 94, defect_qty: 4, defect_reason: 'Surface damage', qc_status: 'passed' })).status, 409);

  // 6. Only QC-passed units entered finished-goods stock, automatically
  const fgAfter = (await api('inv', 'GET', '/api/inventory/items?type=finished_good')).body.items.find((i: any) => i.id === ID.pnlFG).current_qty;
  assert.equal(fgAfter, fgBefore + 94);
  const receipts = await api('inv', 'GET', `/api/inventory/movements?reason=qc_receipt&reference_batch=${order.batch_code}`);
  assert.equal(receipts.body.items.length, 1);
  assert.equal(receipts.body.items[0].quantity, 94);
  assert.equal((await api('worker2', 'GET', `/api/tasks?order_id=${order.id}`)).body.items[0].status, 'qc_passed');

  // completed orders are locked
  assert.equal((await api('headF', 'PATCH', `/api/orders/${order.id}`, { status: 'pending' })).status, 409);
  assert.equal((await api('headF', 'PATCH', `/api/orders/${order.id}`, { target_qty: 500 })).status, 409);

  // 7. Plant Manager & CEO see the updated live totals
  const overviewAfter = (await api('plant', 'GET', '/api/reports/today')).body;
  assert.equal(overviewAfter.totals.qc_passed, overviewBefore.totals.qc_passed + 94);
  assert.equal(overviewAfter.totals.qc_defects, overviewBefore.totals.qc_defects + 4);
  assert.equal(overviewAfter.totals.target_units, overviewBefore.totals.target_units + 90);
  const ceoView = (await api('ceo', 'GET', '/api/reports/today')).body;
  assert.equal(ceoView.totals.qc_passed, overviewAfter.totals.qc_passed);

  // ...and the audit log shows who did what
  const auditLog = await api('ceo', 'GET', '/api/audit-logs?limit=200');
  const actions = new Set(auditLog.body.items.map((a: any) => a.action));
  for (const a of ['order.create', 'task.assign', 'material.request', 'material.issue', 'log.manual_entry', 'log.reject', 'log.resubmit', 'log.approve', 'qc.passed', 'inventory.qc_receipt', 'order.completed']) {
    assert.ok(actions.has(a), `audit has ${a}`);
  }
});

// ------------------------------------------------------------------ other roles

test('HR sees only approved hours and can export attendance CSV', async () => {
  const logs = await api('hr', 'GET', '/api/logs?limit=500');
  assert.ok(logs.body.items.length > 0);
  assert.ok(logs.body.items.every((l: any) => l.approval_status === 'approved'));
  const att = await api('hr', 'GET', '/api/hr/attendance');
  assert.equal(att.status, 200);
  assert.ok(att.body.totals.approved_hours > 0);
  const csv = await api('hr', 'GET', '/api/hr/attendance/export');
  assert.equal(csv.status, 200);
  assert.match(csv.body, /Overtime hours/);
});

test('line issue escalation: supervisor flags, maintenance resolves with notes', async () => {
  const raised = await api('supF1', 'POST', '/api/issues', { issue_type: 'machine_downtime', severity: 'critical', title: 'Laser cutter E-stop fault' });
  assert.equal(raised.status, 201);
  assert.equal(raised.body.issue.line_name, 'Line F1');
  assert.equal((await api('worker1', 'POST', '/api/issues', { issue_type: 'other', title: 'x' })).status, 403);
  const id = raised.body.issue.id;
  assert.equal((await api('mnt', 'PATCH', `/api/issues/${id}`, { status: 'resolved' })).status, 400);
  assert.equal((await api('mnt', 'PATCH', `/api/issues/${id}`, { assigned_to: null })).status, 403);
  const fixed = await api('mnt', 'PATCH', `/api/issues/${id}`, { status: 'resolved', resolution_notes: 'Replaced faulty E-stop relay' });
  assert.equal(fixed.status, 200);
  assert.equal(fixed.body.issue.status, 'resolved');
  assert.equal((await api('mnt', 'PATCH', `/api/issues/${id}`, { status: 'open' })).status, 403);
});

test('admin user management: create, deactivate (login blocked), audit trail', async () => {
  const created = await api('ceo', 'POST', '/api/users', {
    full_name: 'Test Operator',
    email: 'test.operator@factoryos.demo',
    password: 'Operator123',
    role: 'worker',
    department_id: ID.fabrication,
    line_name: 'Line F1',
    supervisor_id: ID.supF1,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.user.password_hash, undefined);
  // supervisor from another department is rejected
  assert.equal(
    (await api('ceo', 'POST', '/api/users', { full_name: 'Bad', email: 'bad@factoryos.demo', password: 'Operator123', role: 'worker', department_id: ID.assembly, supervisor_id: ID.supF1 })).status,
    400,
  );
  const login = await api(null, 'POST', '/api/auth/login', { email: 'test.operator@factoryos.demo', password: 'Operator123' });
  assert.equal(login.status, 200);
  tokens.tmp = login.body.token;

  assert.equal((await api('ceo', 'PATCH', `/api/users/${created.body.user.id}`, { is_active: false })).status, 200);
  assert.equal((await api(null, 'POST', '/api/auth/login', { email: 'test.operator@factoryos.demo', password: 'Operator123' })).status, 401);
  // existing token stops working immediately
  assert.equal((await api('tmp', 'GET', '/api/auth/me')).status, 401);
  // supervisor with active workers cannot be deactivated
  assert.equal((await api('ceo', 'PATCH', `/api/users/${ID.supF1}`, { is_active: false })).status, 409);

  const trail = await api('ceo', 'GET', '/api/audit-logs?action=user.');
  assert.ok(trail.body.items.some((a: any) => a.action === 'user.deactivate'));
});

test('reports: department head is pinned to own department; exports work', async () => {
  const ov = await api('headA', 'GET', '/api/reports/overview?group=week');
  assert.equal(ov.status, 200);
  assert.deepEqual(ov.body.by_department.map((d: any) => d.department_id), [ID.assembly]);
  const csv = await api('plant', 'GET', '/api/reports/export?format=csv&group=week');
  assert.equal(csv.status, 200);
  assert.match(csv.body, /ALL DEPARTMENTS/);
  const res = await fetch(`${base}/api/reports/export?format=pdf`, { headers: { Authorization: `Bearer ${tokens.plant}` } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
});
