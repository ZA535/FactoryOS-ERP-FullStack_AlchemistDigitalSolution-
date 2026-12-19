# FactoryOS: Role-Based Factory ERP & Production Hierarchy

A full-stack factory operations system where every person sees and controls only what matches their job, from the machine operator on the floor up to Quality Control, Stores, Department Heads, the Plant Manager and the CEO.

**Stack:** React 19 + TypeScript (Vite) · Node.js + Express + TypeScript · PostgreSQL on Supabase · Zod validation · JWT auth · Recharts · PDFKit

![Today's factory overview](docs/screenshots/factory-overview.png)

| Live app | API | Health |
|---|---|---|
| _add your Vercel / Netlify URL_ | _add your Render URL_ | `<api-url>/health` |

---

## Contents

1. [Try it: demo accounts](#try-it-demo-accounts)
2. [Roles and what each one can do](#roles-and-what-each-one-can-do)
3. [The production lifecycle](#the-production-lifecycle)
4. [How RBAC is enforced](#how-rbac-is-enforced)
5. [Database schema](#database-schema)
6. [API reference](#api-reference)
7. [Run it locally](#run-it-locally)
8. [Deploy (Supabase + Render + Vercel/Netlify)](#deploy)
9. [Tests](#tests)
10. [Project structure](#project-structure)
11. [Design notes and decisions](#design-notes-and-decisions)

---

## Try it: demo accounts

Every account uses the password **`Factory@123`**. The sign-in page also lists them; click one to sign in.

| Level | Role | Name | Email | Scope |
|---|---|---|---|---|
| 7 | Admin / CEO | Imran Siddiqui | `ceo@factoryos.demo` | Everything |
| 6 | Plant Manager | Farah Naveed | `plant.manager@factoryos.demo` | All departments (read + reports) |
| 5 | Department Head | Kamran Akhtar | `head.fabrication@factoryos.demo` | Fabrication |
| 5 | Department Head | Sana Malik | `head.assembly@factoryos.demo` | Assembly |
| 4 | Inventory Manager | Hina Javed | `inventory@factoryos.demo` | Raw materials, finished goods |
| 3 | QC Inspector | Usman Tariq | `qc@factoryos.demo` | All approved output |
| 2 | Line Supervisor | Bilal Ahmed | `supervisor.f1@factoryos.demo` | Line F1 (3 workers) |
| 2 | Line Supervisor | Ayesha Khan | `supervisor.a1@factoryos.demo` | Line A1 (3 workers) |
| 1 | Worker | Ali Raza | `worker1@factoryos.demo` | Line F1, **task ready to start** |
| 1 | Worker | Hamza Iqbal | `worker2@factoryos.demo` | Line F1, log waiting for review |
| 1 | Worker | Zubair Hussain | `worker3@factoryos.demo` | Line F1, output waiting for QC |
| 1 | Worker | Fatima Noor | `worker4@factoryos.demo` | Line A1, **task ready to start** |
| 1 | Worker | Saad Qureshi | `worker5@factoryos.demo` | Line A1, log waiting for review |
| 1 | Worker | Rabia Anwar | `worker6@factoryos.demo` | Line A1, output waiting for QC |
| – | HR / Payroll (optional) | Nadia Rehman | `hr@factoryos.demo` | Approved hours, overtime |
| – | Maintenance (optional) | Asif Mehmood | `maintenance@factoryos.demo` | Downtime tickets |

The seed creates 4 departments, 6 production lines, 5 SKUs, 7 raw materials, **13 working days of history** (Sundays off) and a live "today" with work waiting at every stage, so every dashboard has data the moment you sign in.

**A 3-minute walkthrough:**

1. Sign in as **worker1**, enter a shift log (or Clock in, then Clock out and Submit output).
2. Sign in as **supervisor.f1**: the log is in *Waiting for your review*. Reject it with a reason, or approve it.
3. If rejected, **worker1** sees the reason on the job ticket and corrects and resubmits it.
4. Sign in as **qc**, inspect the approved output and record passed vs defective units.
5. Sign in as **inventory**: QC-passed units have already been received into finished goods.
6. Sign in as **plant.manager** or **ceo**: *Today's factory* shows the new totals. Export a PDF or CSV report.
7. As **ceo**, open *Audit log* to see who did each step and when.

---

## Roles and what each one can do

| | Worker | Supervisor | QC | Inventory | Dept Head | Plant Mgr | Admin/CEO | HR | Maint. |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| See own tasks, hours, output | ✔ | | | | | | | | |
| Clock in / out, submit shift log, mark done | ✔ | | | | | | | | |
| Correct and resubmit a rejected log | ✔ | | | | | | | | |
| Assign tasks to workers | | own line | | | dept | | ✔ | | |
| Approve / reject hours & output (reason required) | | own line | | | dept | | ✔ | | |
| Request raw materials | | own orders | | | dept | | ✔ | | |
| Flag line issues | | own line | | | dept | | ✔ | | |
| Inspect batches (passed / rework / rejected) | | | ✔ | | | | ✔ | | |
| Approve / issue / reject material requests | | | | ✔ | | | ✔ | | |
| Receive supplies, dispatch, adjust stock | | | | ✔ | | | ✔ | | |
| Create & manage production orders | | | | | dept | | ✔ | | |
| Manage shifts, lines, reporting lines | | | | | dept | | ✔ | | |
| Resolve escalations | | | | | dept | ✔ | ✔ | | downtime |
| Dashboards, reports, CSV/PDF export | | | | | dept | ✔ | ✔ | | |
| Attendance & overtime (read-only) + CSV | | | | | | ✔ | ✔ | ✔ | |
| Users: create, edit, promote, transfer, deactivate | | | | | | | ✔ | | |
| Departments, lines, products/SKU targets | | | | | | | ✔ | | |
| Full audit log | | | | | | | ✔ | | |

Every user lands on a dashboard built for their role: *My shift* (worker), *Line overview* (supervisor), *QC overview*, *Stores overview*, *Department overview*, *Today's factory* (plant manager, CEO), *Attendance & overtime* (HR), *Downtime tickets* (maintenance).

| | |
|---|---|
| ![Worker](docs/screenshots/worker.png) | ![Supervisor](docs/screenshots/supervisor.png) |
| ![QC](docs/screenshots/qc.png) | ![Inventory](docs/screenshots/inventory.png) |
| ![Department head](docs/screenshots/department.png) | ![Reports](docs/screenshots/reports.png) |

---

## The production lifecycle

```
Admin / Dept Head        Supervisor                  Worker                    Supervisor
 create order  ──────▶  assign tasks  ──────────▶  clock in / out  ───────▶  approve ─┐
 (SKU, target, due)     request materials ─┐       submit units, done        reject ──┼─▶ worker corrects & resubmits
                                            ▼                                          │
                                   Inventory issues stock                              ▼
                                                                         QC inspector: passed / rework / rejected
                                                                                       │ passed units only
                                                                                       ▼
                                                          Finished-goods stock (received automatically, ledger entry)
                                                                                       │
                                                                                       ▼
                                                     Plant Manager & CEO: "Today's factory" live totals, reports
```

State machines enforced by the API (invalid jumps return **409 Conflict**):

| Record | Allowed transitions |
|---|---|
| Work log | `draft` (clocked in) → `pending` → `approved` \| `rejected`; `rejected` → `pending` (after correction) |
| Task | `assigned` → `in_progress` → `submitted` → `approved` \| `rejected` → `qc_passed` \| `qc_rework` \| `qc_rejected` |
| QC | only for supervisor-approved logs; `rework` can be re-inspected; `passed` / `rejected` are final |
| Order | `pending` → `in_progress` \| `on_hold` \| `cancelled`; `in_progress` → `on_hold` \| `completed` \| `cancelled`; completed/cancelled are locked |
| Material request | `pending` → `approved` \| `issued` \| `rejected`; `approved` → `issued` \| `rejected` |
| Line issue | `open` ⇄ `in_progress` → `resolved` (notes required); managers can reopen |

Automatic transitions: the first task moves an order to `in_progress`; when QC-passed output reaches the order target, the order becomes `completed`.

---

## How RBAC is enforced

RBAC lives on the **server**; the UI only mirrors it.

1. **Authentication**: `POST /api/auth/login` checks a bcrypt hash and returns a signed JWT (HS256, 12 h). On **every** request the middleware reloads the user from the database, so a deactivation or role change takes effect immediately (the old token stops working).
2. **Role gate**: `requireRole(...)` returns **403 Forbidden** for any role not allowed on a route.
3. **Scope gate**: list endpoints add a role-specific `WHERE` clause (worker → own rows; supervisor → workers whose `supervisor_id` is them; dept head → their `department_id`; QC/HR → approved logs only). Single-record actions check ownership and return 403 (e.g. a Line F1 supervisor approving a Line A1 log, a Fabrication head editing an Assembly order).
4. **Validation**: every body and query is parsed with Zod `.strict()` schemas, so unknown fields (mass assignment like `approval_status: "approved"`) are rejected with **400**. Negative hours (break longer than the shift), negative quantities, shifts over 16 h, past due dates, mismatched QC totals and invalid status jumps are all rejected.
5. **Database rules**: CHECK constraints back up the important rules (quantities ≥ 0, `clock_out > clock_in`, a rejection needs a reason, a defect needs a reason, a rejected batch has 0 passed units).
6. **Supabase Data API locked**: Row Level Security is enabled on every table with no policies, so the public `anon` / `authenticated` keys cannot read or write anything. Only the backend (table owner) can.
7. **Audit**: every create / approve / reject / edit / issue / inspect / status change / export / sign-in writes to `audit_logs` in the same transaction as the change.

Other hardening: Helmet headers, CORS allow-list, login rate limiting, 100 kB body limit, no account enumeration on login, CSV formula-injection escaping, parameterised SQL everywhere.

---

## Database schema

[`supabase/schema.sql`](supabase/schema.sql) is idempotent (safe to re-run). All required tables are present with the requested columns, plus four supporting tables the workflow needs.

| Table | Purpose |
|---|---|
| `departments` | `id, name, description, head_user_id` |
| `production_lines` | lines per department (`users.line_name` references `production_lines.name`, `ON UPDATE CASCADE`) |
| `users` | `id, full_name, email, password_hash, role, department_id, line_name, supervisor_id, shift_name, employee_code, is_active, created_at` |
| `products_skus` | `id, sku_code, name, unit_name, default_daily_target` |
| `inventory_items` | `id, name, type (raw_material/finished_good), product_id, current_qty, reorder_level, unit` |
| `production_orders` | `id, product_id, department_id, assigned_to, assigned_by, batch_code, target_qty, due_date, status` |
| `production_tasks` | a worker's share of an order for a work date (unique per order/worker/day) |
| `work_and_output_logs` | `id, worker_id, order_id, task_id, work_date, clock_in, clock_out, break_minutes, hours_worked, units_submitted, approval_status, reviewed_by, rejection_reason, qc_status` |
| `qc_inspections` | `id, log_id, batch_code, inspector_id, passed_qty, defect_qty, defect_reason, qc_status, inspected_at` |
| `material_requests` | supervisor → stores requests with decision trail |
| `stock_movements` | `id, item_id, movement_type (in/out), quantity, reason, reference_batch, recorded_by, created_at` (full ledger) |
| `line_issues` | downtime / shortage / quality / safety escalations |
| `audit_logs` | `id, actor_user_id, action, target_table, target_id, details (jsonb), ip_address, created_at` |

Foreign keys, `created_at` / `updated_at` (trigger-maintained), and indexes on every foreign key and common filter (status, dates, batch codes) are included.

[`supabase/seed.sql`](supabase/seed.sql) **wipes FactoryOS data** and loads the demo factory. [`supabase/reset.sql`](supabase/reset.sql) drops every FactoryOS table.

---

## API reference

Base URL: `<api>/api`. Every route except `/health`, `/api/health` and `/api/auth/login` requires `Authorization: Bearer <token>`.

| Method & path | Roles | Notes |
|---|---|---|
| `GET /health` | public | DB connectivity, latency, uptime (503 if the DB is down) |
| `POST /auth/login` | public | `{ email, password }` → `{ token, user }` (rate limited) |
| `GET /auth/me` · `POST /auth/change-password` | any | |
| `GET /users` | admin, plant mgr, HR, dept head (dept), supervisor (own workers) | filters: `role, department_id, line_name, shift_name, is_active, search` |
| `POST /users` · `PATCH /users/:id` | admin; dept head may change `shift_name, line_name, supervisor_id` in own dept | create, promote, transfer, deactivate, reset password |
| `GET /org/departments` `/lines` `/products` | any | master data |
| `POST/PATCH /org/departments` `/lines` `/products` | admin | creating a product also creates its finished-goods item |
| `GET /orders` · `GET /orders/:id` | scoped | filters: `status, active, department_id, batch_code, from, to` |
| `POST /orders` · `PATCH /orders/:id` | admin, dept head (own dept) | status transitions validated |
| `GET /tasks` · `POST /tasks` · `PATCH /tasks/:id` | scoped; assign: supervisor, dept head, admin | |
| `GET /logs` | scoped | filters: `work_date, from, to, approval_status, qc_status, worker_id, batch_code, department_id, search` |
| `POST /logs/clock-in` · `POST /logs/:id/clock-out` · `POST /logs/:id/submit` | worker (own) | clock-out takes `break_minutes`, optional `clock_out` |
| `POST /logs` · `PATCH /logs/:id` | worker (own) | whole-shift entry; correct a draft or rejected log |
| `POST /logs/:id/review` | supervisor (own line), dept head, admin | `{ decision: approve \| reject, rejection_reason }` |
| `GET /qc/queue` · `GET /qc/inspections` · `POST /qc/inspections` | QC, admin (write) | passed + defective must equal units submitted |
| `GET/POST/PATCH /inventory/items` · `GET/POST /inventory/movements` | inventory, admin (write) | supplier receipt, dispatch, adjustment |
| `GET/POST /inventory/requests` · `POST /inventory/requests/:id/decision` | supervisor/dept head (request), inventory/admin (decide) | |
| `GET/POST/PATCH /issues` | scoped | maintenance sees downtime; inventory sees shortages |
| `GET /reports/today` | plant mgr, admin, dept head (own dept) | Today's factory overview + live counters + 14-day trend |
| `GET /reports/overview` | plant mgr, admin, dept head | `from, to, group=day\|week\|month, department_id` |
| `GET /reports/export?format=csv\|pdf` | plant mgr, admin, dept head | daily / weekly / monthly production report |
| `GET /reports/my-summary` · `/team` · `/quality` · `/inventory` | worker · supervisor/dept head · QC · inventory | role dashboards |
| `GET /hr/attendance` · `GET /hr/attendance/export` | HR, plant mgr, admin | approved hours only; overtime beyond 8 h/day |
| `GET /audit-logs` · `GET /audit-logs/facets` | admin | filters, search, pagination |

Error format: `{ "error": "message", "details": [{ "path": "field", "message": "…" }] }` with 400 (validation), 401 (not signed in), 403 (forbidden), 404, 409 (invalid state change / conflict), 500.

---

## Run it locally

Requirements: Node.js 20+ and a PostgreSQL database (a free Supabase project, or local Postgres 14+).

```bash
# 1. API
cd backend
cp .env.example .env          # set DATABASE_URL, DATABASE_SSL, JWT_SECRET
npm install
npm run db:setup              # applies supabase/schema.sql + supabase/seed.sql
npm run dev                   # http://localhost:4000  (check /health)

# 2. Web app (new terminal)
cd frontend
cp .env.example .env          # VITE_API_URL=http://localhost:4000
npm install
npm run dev                   # http://localhost:5173
```

`npm run db:schema` re-applies the schema only (safe). `npm run db:seed` **resets** all data to the demo state.

---

## Deploy

### 1. Supabase (database)
1. Create a project at [supabase.com](https://supabase.com).
2. **SQL Editor → New query**: paste and run [`supabase/schema.sql`](supabase/schema.sql), then [`supabase/seed.sql`](supabase/seed.sql).
   (Or run `npm run db:setup` from `backend/` with `DATABASE_URL` pointing at Supabase.)
   If `schema.sql` stops with *"already has tables with these names but a different structure"*, the project already holds tables with the same names from another app. Use a fresh Supabase project, or, only if you don't need those tables, run [`supabase/reset.sql`](supabase/reset.sql) first.
3. **Connect → Session pooler**: copy the connection string. Use the pooler (IPv4) URL; the direct connection is IPv6-only and Render's free tier cannot reach it.

### 2. Render (API)
1. Push this repository to GitHub.
2. Render → **New → Blueprint** → select the repo. [`render.yaml`](render.yaml) creates the `factoryos-api` web service and the `factoryos-web` static site.
3. Fill in `DATABASE_URL` (Supabase pooler URL), `CORS_ORIGIN` (the web app URL) and, on the static site, `VITE_API_URL` (the API URL). `JWT_SECRET` is generated for you.
4. Check `https://<your-api>.onrender.com/health` → `{"status":"ok","database":"up"}`.

*Railway / Fly.io work the same way: root `backend`, build `npm ci --include=dev && npm run build`, start `npm start`, same env vars.*

### 3. Vercel or Netlify (web app)
- **Vercel**: Import the repo → Root Directory `frontend` → Framework *Vite* → env `VITE_API_URL=https://<your-api>.onrender.com` → Deploy. [`frontend/vercel.json`](frontend/vercel.json) handles client-side routes.
- **Netlify**: Import the repo → Base directory `frontend` (uses [`frontend/netlify.toml`](frontend/netlify.toml)) → env `VITE_API_URL` → Deploy.

- **Render static site**: the Blueprint in [`render.yaml`](render.yaml) also creates `factoryos-web` with the single-page-app rewrite rule. If you create the static site by hand instead (no rewrite rule), set `VITE_ROUTER=hash` so links use `/#/reports`.

Then set the API's `CORS_ORIGIN` to the deployed frontend URL and redeploy the API.

> Render's free tier sleeps after 15 minutes of inactivity; the first request afterwards takes ~30–50 s.

---

## Tests

`backend/test/workflow.test.ts` runs the real API against a throwaway Postgres database (it re-creates the demo data):

```bash
cd backend
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/factoryos_test npm test
```

It covers:
- 403 for 18 role/route combinations, plus scope violations (other line, other department, someone else's task)
- 400 for unknown fields, negative hours, negative quantities, past due dates; 409 for invalid status jumps and over-dispatch
- the full 7-step lifecycle: order → task → material issue → shift log → reject (reason required) → correct & resubmit → approve → QC (totals must match) → automatic finished-goods receipt → order auto-completion → updated Today's factory totals for Plant Manager and CEO → audit trail
- HR seeing approved hours only, issue escalation and resolution, user deactivation revoking access immediately, dept-head report pinning, CSV/PDF export

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the typecheck and tests against Postgres 16 and builds the frontend on every push.

---

## Project structure

```
backend/
  src/
    app.ts               Express app: security middleware, CORS, /health, routers
    config.ts  db.ts     env validation; pg pool, transactions, WHERE builder
    middleware/auth.ts   JWT verification, requireRole (403), user reload per request
    lib/                 errors, Zod helpers, state machines, audit, analytics, PDF
    routes/              auth, users, org, orders, tasks, logs, qc, inventory, issues, reports, hr, audit
    scripts/db-setup.ts  applies schema / seed
  test/workflow.test.ts  end-to-end API tests
frontend/
  src/
    lib/                 API client, auth context, hooks, formatting, types
    components/          layout, UI kit, charts, status pills, workflow modals, widgets
    pages/               role dashboards + orders, reviews, QC, inventory, materials, issues,
                         team, reports, attendance, users, setup, audit, history
supabase/
  schema.sql  seed.sql  reset.sql
render.yaml  .github/workflows/ci.yml
```

---

## Design notes and decisions

- **Custom JWT instead of Supabase Auth.** The brief specifies `users.password_hash` and allows either. Keeping auth in the API means one place enforces identity, role and scope, and deactivation takes effect on the next request.
- **QC → finished goods is automatic.** When QC records a pass, the passed units are added to the SKU's finished-goods item and a `qc_receipt` ledger entry is written in the same transaction (recorded by the inspector, referenced by batch code). The Inventory Manager sees these arrive on the Stores dashboard. Defective units never enter stock.
- **Tasks connect orders to workers.** An order is a batch; a supervisor splits it into per-worker, per-day tasks with unit targets. A work log belongs to one task, so hours, output, review and QC trace back to the order.
- **Efficiency = units produced ÷ assigned target** for the period. "Produced" counts logs that are pending or approved (rejected and unsubmitted logs are excluded). QC figures use final inspections only (rework holds are interim).
- **"Today" follows the factory's time zone** (`FACTORY_TIMEZONE`, default `Asia/Karachi`), not the server's, so shifts and reports roll over at local midnight even when the API runs in UTC.
- **Visual language.** Machine-enamel navy, concrete-grey floor and one safety-yellow accent. Andon-style lamps (green / amber / red) appear only to encode status against thresholds, and hazard tape marks only items that are stopping work (machine downtime, a rejected log). The chart palette was validated for colour-blind separation and contrast.
