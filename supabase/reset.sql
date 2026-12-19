-- =====================================================================
-- FactoryOS reset: DROPS every table FactoryOS uses, with all its data.
--
-- Use it only when schema.sql reports that tables with these names
-- already exist with a different structure AND you do not need them.
-- If they belong to another app, use a fresh Supabase project instead.
--
-- Then run schema.sql and seed.sql again.
-- =====================================================================

drop table if exists
  audit_logs,
  line_issues,
  stock_movements,
  material_requests,
  qc_inspections,
  work_and_output_logs,
  production_tasks,
  production_orders,
  inventory_items,
  products_skus,
  users,
  production_lines,
  departments
cascade;

drop function if exists set_updated_at() cascade;
