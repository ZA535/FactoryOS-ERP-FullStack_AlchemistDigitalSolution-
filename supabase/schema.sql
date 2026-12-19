-- =====================================================================
-- FactoryOS — Role-Based Factory ERP & Production Hierarchy
-- PostgreSQL schema (Supabase compatible)
--
-- Run in the Supabase SQL editor, or `npm run db:setup` from /backend.
-- The API connects with the database owner role and enforces RBAC on
-- the server. Row Level Security is enabled with NO policies on every
-- table so the public Supabase Data API (anon / authenticated keys)
-- cannot read or write anything directly.
-- =====================================================================

-- gen_random_uuid() is built into PostgreSQL 13+.

-- ---------------------------------------------------------------------
-- Pre-flight: stop with a clear message if another app already created
-- tables with these names (e.g. its own "users" or "audit_logs"), since
-- "create table if not exists" would silently keep the foreign table.
-- Fix: use a fresh Supabase project, or run supabase/reset.sql first
-- (only if those existing tables are not needed).
-- ---------------------------------------------------------------------
do $$
declare
  clashes text;
begin
  select string_agg(format('%s (no column %s)', t.tbl, t.col), ', ')
    into clashes
    from (values
      ('departments', 'head_user_id'),        ('production_lines', 'department_id'),
      ('users', 'password_hash'),             ('users', 'shift_name'),
      ('products_skus', 'sku_code'),          ('inventory_items', 'reorder_level'),
      ('production_orders', 'batch_code'),    ('production_tasks', 'work_date'),
      ('work_and_output_logs', 'approval_status'), ('qc_inspections', 'passed_qty'),
      ('material_requests', 'requested_by'),  ('stock_movements', 'movement_type'),
      ('line_issues', 'issue_type'),          ('audit_logs', 'actor_user_id')
    ) as t(tbl, col)
   where exists (select 1 from information_schema.tables
                  where table_schema = current_schema() and table_name = t.tbl)
     and not exists (select 1 from information_schema.columns
                      where table_schema = current_schema() and table_name = t.tbl and column_name = t.col);

  if clashes is not null then
    raise exception using
      message = format('FactoryOS: schema "%s" already has tables with these names but a different structure: %s',
                       current_schema(), clashes),
      hint = 'They were probably created by another app. Use a fresh Supabase project, '
             'or run supabase/reset.sql first if you do not need those tables, then run schema.sql again.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Helper: keep updated_at current
-- ---------------------------------------------------------------------
create or replace function set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Departments (Fabrication, Assembly, Packaging, Finishing …)
-- ---------------------------------------------------------------------
create table if not exists departments (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique check (length(trim(name)) between 2 and 80),
  description   text,
  head_user_id  uuid,                       -- FK added after users exists
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Production lines (each belongs to one department)
-- users.line_name references production_lines.name (natural key)
-- ---------------------------------------------------------------------
create table if not exists production_lines (
  id             uuid primary key default gen_random_uuid(),
  name           text not null unique check (length(trim(name)) between 2 and 60),
  department_id  uuid not null references departments(id) on delete restrict,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists production_lines_department_idx on production_lines(department_id);

-- ---------------------------------------------------------------------
-- Users & roles
-- ---------------------------------------------------------------------
create table if not exists users (
  id             uuid primary key default gen_random_uuid(),
  full_name      text not null check (length(trim(full_name)) between 2 and 120),
  email          text not null,
  password_hash  text not null,
  role           text not null check (role in (
                   'worker','supervisor','qc_inspector','inventory_manager',
                   'dept_head','plant_manager','admin','hr','maintenance')),
  department_id  uuid references departments(id) on delete set null,
  line_name      text references production_lines(name) on update cascade on delete set null,
  supervisor_id  uuid references users(id) on delete set null,
  shift_name     text not null default 'morning' check (shift_name in ('morning','evening','night')),
  employee_code  text unique,
  is_active      boolean not null default true,
  last_login_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint users_not_own_supervisor check (supervisor_id is null or supervisor_id <> id)
);
create unique index if not exists users_email_lower_uidx on users (lower(email));
create index if not exists users_department_idx on users(department_id);
create index if not exists users_supervisor_idx on users(supervisor_id);
create index if not exists users_role_idx on users(role);
create index if not exists users_line_idx on users(line_name);

do $$ begin
  alter table departments
    add constraint departments_head_user_fk
    foreign key (head_user_id) references users(id) on delete set null;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Products / SKUs (master data)
-- ---------------------------------------------------------------------
create table if not exists products_skus (
  id                    uuid primary key default gen_random_uuid(),
  sku_code              text not null unique check (sku_code ~ '^[A-Z0-9][A-Z0-9-]{2,31}$'),
  name                  text not null check (length(trim(name)) between 2 and 120),
  unit_name             text not null default 'pcs',
  default_daily_target  integer not null default 0 check (default_daily_target >= 0),
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Inventory items: raw materials and finished goods
-- A finished good is tied 1:1 to a product SKU.
-- ---------------------------------------------------------------------
create table if not exists inventory_items (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) between 2 and 120),
  type           text not null check (type in ('raw_material','finished_good')),
  product_id     uuid references products_skus(id) on delete restrict,
  current_qty    numeric(14,3) not null default 0 check (current_qty >= 0),
  reorder_level  numeric(14,3) not null default 0 check (reorder_level >= 0),
  unit           text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint inventory_finished_good_has_product check (
    (type = 'raw_material'  and product_id is null) or
    (type = 'finished_good' and product_id is not null))
);
create unique index if not exists inventory_items_name_uidx on inventory_items (lower(name));
create unique index if not exists inventory_items_fg_product_uidx on inventory_items(product_id) where type = 'finished_good';
create index if not exists inventory_items_type_idx on inventory_items(type);

-- ---------------------------------------------------------------------
-- Production orders (one batch each)
-- assigned_to = the line supervisor responsible for the batch
-- ---------------------------------------------------------------------
create table if not exists production_orders (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references products_skus(id) on delete restrict,
  department_id  uuid not null references departments(id) on delete restrict,
  assigned_to    uuid references users(id) on delete set null,
  assigned_by    uuid not null references users(id) on delete restrict,
  batch_code     text not null unique,
  target_qty     integer not null check (target_qty > 0),
  due_date       date not null,
  status         text not null default 'pending'
                 check (status in ('pending','in_progress','on_hold','completed','cancelled')),
  notes          text,
  completed_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists production_orders_department_idx on production_orders(department_id);
create index if not exists production_orders_assigned_to_idx on production_orders(assigned_to);
create index if not exists production_orders_status_idx on production_orders(status);
create index if not exists production_orders_due_date_idx on production_orders(due_date);
create index if not exists production_orders_product_idx on production_orders(product_id);

-- ---------------------------------------------------------------------
-- Production tasks: a supervisor assigns part of an order to a worker
-- for a given work date with a unit target.
-- ---------------------------------------------------------------------
create table if not exists production_tasks (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references production_orders(id) on delete cascade,
  worker_id    uuid not null references users(id) on delete restrict,
  assigned_by  uuid not null references users(id) on delete restrict,
  work_date    date not null,
  target_qty   integer not null check (target_qty > 0),
  status       text not null default 'assigned' check (status in (
                 'assigned','in_progress','submitted','approved','rejected',
                 'qc_passed','qc_rework','qc_rejected','cancelled')),
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint production_tasks_unique_per_day unique (order_id, worker_id, work_date)
);
create index if not exists production_tasks_worker_date_idx on production_tasks(worker_id, work_date);
create index if not exists production_tasks_order_idx on production_tasks(order_id);
create index if not exists production_tasks_status_idx on production_tasks(status);

-- ---------------------------------------------------------------------
-- Work & output logs: hours + units for one task
-- approval_status: draft (clocked in) → pending → approved | rejected
-- qc_status mirrors the latest QC inspection for quick filtering
-- ---------------------------------------------------------------------
create table if not exists work_and_output_logs (
  id                uuid primary key default gen_random_uuid(),
  worker_id         uuid not null references users(id) on delete restrict,
  order_id          uuid not null references production_orders(id) on delete restrict,
  task_id           uuid references production_tasks(id) on delete set null,
  work_date         date not null,
  clock_in          timestamptz not null,
  clock_out         timestamptz,
  break_minutes     integer not null default 0 check (break_minutes between 0 and 240),
  hours_worked      numeric(5,2) check (hours_worked >= 0 and hours_worked <= 16),
  units_submitted   integer not null default 0 check (units_submitted >= 0),
  notes             text,
  approval_status   text not null default 'draft'
                    check (approval_status in ('draft','pending','approved','rejected')),
  submitted_at      timestamptz,
  reviewed_by       uuid references users(id) on delete set null,
  reviewed_at       timestamptz,
  rejection_reason  text,
  qc_status         text check (qc_status in ('passed','rework','rejected')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint logs_clock_order check (clock_out is null or clock_out > clock_in),
  constraint logs_submitted_needs_clock_out check (approval_status = 'draft' or clock_out is not null),
  constraint logs_rejection_reason_required check (
    approval_status <> 'rejected' or length(trim(coalesce(rejection_reason, ''))) >= 3),
  constraint logs_qc_only_after_approval check (qc_status is null or approval_status = 'approved')
);
create unique index if not exists logs_task_uidx on work_and_output_logs(task_id) where task_id is not null;
create index if not exists logs_worker_date_idx on work_and_output_logs(worker_id, work_date);
create index if not exists logs_order_idx on work_and_output_logs(order_id);
create index if not exists logs_work_date_idx on work_and_output_logs(work_date);
create index if not exists logs_approval_status_idx on work_and_output_logs(approval_status);
create index if not exists logs_qc_status_idx on work_and_output_logs(qc_status);

-- ---------------------------------------------------------------------
-- QC inspections (one or more per approved log; rework can be re-inspected)
-- ---------------------------------------------------------------------
create table if not exists qc_inspections (
  id             uuid primary key default gen_random_uuid(),
  log_id         uuid not null references work_and_output_logs(id) on delete restrict,
  batch_code     text not null,
  inspector_id   uuid not null references users(id) on delete restrict,
  passed_qty     integer not null check (passed_qty >= 0),
  defect_qty     integer not null check (defect_qty >= 0),
  defect_reason  text,
  qc_status      text not null check (qc_status in ('passed','rework','rejected')),
  notes          text,
  inspected_at   timestamptz not null default now(),
  constraint qc_defect_reason_required check (defect_qty = 0 or length(trim(coalesce(defect_reason, ''))) >= 3),
  constraint qc_rejected_has_no_passed check (qc_status <> 'rejected' or passed_qty = 0),
  constraint qc_passed_has_units check (qc_status <> 'passed' or passed_qty > 0)
);
create index if not exists qc_inspections_log_idx on qc_inspections(log_id);
create index if not exists qc_inspections_batch_idx on qc_inspections(batch_code);
create index if not exists qc_inspections_inspected_at_idx on qc_inspections(inspected_at);
create index if not exists qc_inspections_inspector_idx on qc_inspections(inspector_id);

-- ---------------------------------------------------------------------
-- Raw material requests from supervisors
-- ---------------------------------------------------------------------
create table if not exists material_requests (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references production_orders(id) on delete restrict,
  item_id          uuid not null references inventory_items(id) on delete restrict,
  requested_by     uuid not null references users(id) on delete restrict,
  quantity         numeric(14,3) not null check (quantity > 0),
  status           text not null default 'pending' check (status in ('pending','approved','issued','rejected')),
  notes            text,
  reviewed_by      uuid references users(id) on delete set null,
  reviewed_at      timestamptz,
  decision_reason  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint material_requests_reject_reason check (
    status <> 'rejected' or length(trim(coalesce(decision_reason, ''))) >= 3)
);
create index if not exists material_requests_status_idx on material_requests(status);
create index if not exists material_requests_order_idx on material_requests(order_id);
create index if not exists material_requests_requested_by_idx on material_requests(requested_by);

-- ---------------------------------------------------------------------
-- Stock ledger: every change to inventory_items.current_qty
-- ---------------------------------------------------------------------
create table if not exists stock_movements (
  id                   uuid primary key default gen_random_uuid(),
  item_id              uuid not null references inventory_items(id) on delete restrict,
  movement_type        text not null check (movement_type in ('in','out')),
  quantity             numeric(14,3) not null check (quantity > 0),
  reason               text not null check (reason in (
                         'supplier_receipt','qc_receipt','issue_to_line','dispatch','adjustment')),
  reference_batch      text,
  material_request_id  uuid references material_requests(id) on delete set null,
  qc_inspection_id     uuid references qc_inspections(id) on delete set null,
  notes                text,
  recorded_by          uuid not null references users(id) on delete restrict,
  created_at           timestamptz not null default now()
);
create index if not exists stock_movements_item_idx on stock_movements(item_id);
create index if not exists stock_movements_created_at_idx on stock_movements(created_at);
create index if not exists stock_movements_batch_idx on stock_movements(reference_batch);

-- ---------------------------------------------------------------------
-- Line issues / escalations (machine downtime, material shortage …)
-- ---------------------------------------------------------------------
create table if not exists line_issues (
  id                uuid primary key default gen_random_uuid(),
  department_id     uuid not null references departments(id) on delete restrict,
  line_name         text references production_lines(name) on update cascade on delete set null,
  raised_by         uuid not null references users(id) on delete restrict,
  issue_type        text not null check (issue_type in ('machine_downtime','material_shortage','quality','safety','other')),
  severity          text not null default 'medium' check (severity in ('low','medium','high','critical')),
  title             text not null check (length(trim(title)) between 3 and 140),
  description       text,
  status            text not null default 'open' check (status in ('open','in_progress','resolved')),
  assigned_to       uuid references users(id) on delete set null,
  resolved_by       uuid references users(id) on delete set null,
  resolution_notes  text,
  resolved_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint line_issues_resolution_notes check (
    status <> 'resolved' or length(trim(coalesce(resolution_notes, ''))) >= 3)
);
create index if not exists line_issues_department_idx on line_issues(department_id);
create index if not exists line_issues_status_idx on line_issues(status);
create index if not exists line_issues_type_idx on line_issues(issue_type);

-- ---------------------------------------------------------------------
-- Audit log: who created / approved / rejected / edited / deleted what
-- ---------------------------------------------------------------------
create table if not exists audit_logs (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid references users(id) on delete set null,
  action         text not null,
  target_table   text not null,
  target_id      text,
  details        jsonb not null default '{}'::jsonb,
  ip_address     text,
  created_at     timestamptz not null default now()
);
create index if not exists audit_logs_created_at_idx on audit_logs(created_at desc);
create index if not exists audit_logs_actor_idx on audit_logs(actor_user_id);
create index if not exists audit_logs_target_idx on audit_logs(target_table, target_id);
create index if not exists audit_logs_action_idx on audit_logs(action);

-- ---------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['departments','production_lines','users','products_skus','inventory_items',
                           'production_orders','production_tasks','work_and_output_logs',
                           'material_requests','line_issues']
  loop
    execute format('drop trigger if exists %I_set_updated_at on %I', t, t);
    execute format('create trigger %I_set_updated_at before update on %I
                    for each row execute function set_updated_at()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Lock down the Supabase Data API: RLS on, no policies.
-- (The table owner used by the backend bypasses RLS.)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['departments','production_lines','users','products_skus','inventory_items',
                           'production_orders','production_tasks','work_and_output_logs','qc_inspections',
                           'material_requests','stock_movements','line_issues','audit_logs']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
