-- =====================================================================
-- FactoryOS demo seed
-- WARNING: wipes all FactoryOS data, then loads a realistic demo factory
-- (4 departments, 16 users covering every role, 13 working days of
-- history and a live "today" with work waiting at every stage).
--
-- Every demo account uses the password:  Factory@123
-- =====================================================================

begin;

truncate table audit_logs, line_issues, stock_movements, material_requests, qc_inspections,
               work_and_output_logs, production_tasks, production_orders, inventory_items,
               products_skus, users, production_lines, departments
  restart identity cascade;

-- ---------------------------------------------------------------------
-- Departments & lines
-- ---------------------------------------------------------------------
insert into departments (id, name, description) values
  ('d1000000-0000-4000-8000-000000000001', 'Fabrication', 'Sheet-metal cutting, bending and welding'),
  ('d1000000-0000-4000-8000-000000000002', 'Assembly',    'Fan and motor-housing assembly lines'),
  ('d1000000-0000-4000-8000-000000000003', 'Packaging',   'Carton packing and palletising'),
  ('d1000000-0000-4000-8000-000000000004', 'Finishing',   'Powder coating, painting and final polish');

insert into production_lines (id, name, department_id) values
  ('e0000000-0000-4000-8000-000000000001', 'Line F1', 'd1000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000002', 'Line F2', 'd1000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000003', 'Line A1', 'd1000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-000000000004', 'Line A2', 'd1000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-000000000005', 'Line P1', 'd1000000-0000-4000-8000-000000000003'),
  ('e0000000-0000-4000-8000-000000000006', 'Line FN1','d1000000-0000-4000-8000-000000000004');

-- ---------------------------------------------------------------------
-- Users (password for all: Factory@123)
-- ---------------------------------------------------------------------
insert into users (id, full_name, email, password_hash, role, department_id, line_name, supervisor_id, shift_name, employee_code, created_at) values
  ('a0000000-0000-4000-8000-000000000001','Imran Siddiqui','ceo@factoryos.demo',              '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','admin',            null, null, null,'morning','FOS-0001', now() - interval '120 days'),
  ('a0000000-0000-4000-8000-000000000002','Farah Naveed','plant.manager@factoryos.demo',      '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','plant_manager',    null, null, null,'morning','FOS-0002', now() - interval '110 days'),
  ('a0000000-0000-4000-8000-000000000003','Kamran Akhtar','head.fabrication@factoryos.demo',  '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','dept_head',        'd1000000-0000-4000-8000-000000000001', null, null,'morning','FOS-0003', now() - interval '100 days'),
  ('a0000000-0000-4000-8000-000000000004','Sana Malik','head.assembly@factoryos.demo',        '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','dept_head',        'd1000000-0000-4000-8000-000000000002', null, null,'morning','FOS-0004', now() - interval '100 days'),
  ('a0000000-0000-4000-8000-000000000005','Bilal Ahmed','supervisor.f1@factoryos.demo',       '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','supervisor',       'd1000000-0000-4000-8000-000000000001','Line F1','a0000000-0000-4000-8000-000000000003','morning','FOS-0101', now() - interval '95 days'),
  ('a0000000-0000-4000-8000-000000000006','Ayesha Khan','supervisor.a1@factoryos.demo',       '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','supervisor',       'd1000000-0000-4000-8000-000000000002','Line A1','a0000000-0000-4000-8000-000000000004','morning','FOS-0102', now() - interval '95 days'),
  ('a0000000-0000-4000-8000-000000000007','Usman Tariq','qc@factoryos.demo',                  '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','qc_inspector',     null, null, null,'morning','FOS-0201', now() - interval '90 days'),
  ('a0000000-0000-4000-8000-000000000008','Hina Javed','inventory@factoryos.demo',            '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','inventory_manager',null, null, null,'morning','FOS-0301', now() - interval '90 days'),
  ('a0000000-0000-4000-8000-000000000009','Nadia Rehman','hr@factoryos.demo',                 '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','hr',               null, null, null,'morning','FOS-0401', now() - interval '90 days'),
  ('a0000000-0000-4000-8000-000000000010','Asif Mehmood','maintenance@factoryos.demo',        '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','maintenance',      null, null, null,'morning','FOS-0501', now() - interval '90 days'),
  ('a0000000-0000-4000-8000-000000000011','Ali Raza','worker1@factoryos.demo',                '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','worker',           'd1000000-0000-4000-8000-000000000001','Line F1','a0000000-0000-4000-8000-000000000005','morning','FOS-1001', now() - interval '80 days'),
  ('a0000000-0000-4000-8000-000000000012','Hamza Iqbal','worker2@factoryos.demo',             '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','worker',           'd1000000-0000-4000-8000-000000000001','Line F1','a0000000-0000-4000-8000-000000000005','morning','FOS-1002', now() - interval '80 days'),
  ('a0000000-0000-4000-8000-000000000013','Zubair Hussain','worker3@factoryos.demo',          '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','worker',           'd1000000-0000-4000-8000-000000000001','Line F1','a0000000-0000-4000-8000-000000000005','morning','FOS-1003', now() - interval '75 days'),
  ('a0000000-0000-4000-8000-000000000014','Fatima Noor','worker4@factoryos.demo',             '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','worker',           'd1000000-0000-4000-8000-000000000002','Line A1','a0000000-0000-4000-8000-000000000006','morning','FOS-1004', now() - interval '70 days'),
  ('a0000000-0000-4000-8000-000000000015','Saad Qureshi','worker5@factoryos.demo',            '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','worker',           'd1000000-0000-4000-8000-000000000002','Line A1','a0000000-0000-4000-8000-000000000006','morning','FOS-1005', now() - interval '70 days'),
  ('a0000000-0000-4000-8000-000000000016','Rabia Anwar','worker6@factoryos.demo',             '$2a$10$IA83Jim0mtFG/Fu4/4cy3Ok54HtUuIfmlfZQlY2/3Rs20ePpwEGN6','worker',           'd1000000-0000-4000-8000-000000000002','Line A1','a0000000-0000-4000-8000-000000000006','evening','FOS-1006', now() - interval '60 days');

update departments set head_user_id = 'a0000000-0000-4000-8000-000000000003' where id = 'd1000000-0000-4000-8000-000000000001';
update departments set head_user_id = 'a0000000-0000-4000-8000-000000000004' where id = 'd1000000-0000-4000-8000-000000000002';

-- ---------------------------------------------------------------------
-- Products / SKUs and their finished-goods stock items
-- ---------------------------------------------------------------------
insert into products_skus (id, sku_code, name, unit_name, default_daily_target) values
  ('b0000000-0000-4000-8000-000000000001','BRK-200','Steel Mounting Bracket','pcs',   390),
  ('b0000000-0000-4000-8000-000000000002','PNL-450','Aluminium Side Panel',  'pcs',   255),
  ('b0000000-0000-4000-8000-000000000003','FAN-56', 'Ceiling Fan Assembly 56"','units',120),
  ('b0000000-0000-4000-8000-000000000004','MTR-75', 'Motor Housing Unit',    'units', 150),
  ('b0000000-0000-4000-8000-000000000005','PKG-12', 'Retail Carton Pack (12)','cartons',300);

insert into inventory_items (id, name, type, product_id, reorder_level, unit) values
  ('c1000000-0000-4000-8000-000000000001','Steel Mounting Bracket (FG)','finished_good','b0000000-0000-4000-8000-000000000001', 200,'pcs'),
  ('c1000000-0000-4000-8000-000000000002','Aluminium Side Panel (FG)',  'finished_good','b0000000-0000-4000-8000-000000000002', 150,'pcs'),
  ('c1000000-0000-4000-8000-000000000003','Ceiling Fan Assembly 56" (FG)','finished_good','b0000000-0000-4000-8000-000000000003', 60,'units'),
  ('c1000000-0000-4000-8000-000000000004','Motor Housing Unit (FG)',    'finished_good','b0000000-0000-4000-8000-000000000004',  80,'units'),
  ('c1000000-0000-4000-8000-000000000005','Retail Carton Pack (FG)',    'finished_good','b0000000-0000-4000-8000-000000000005', 100,'cartons');

insert into inventory_items (id, name, type, reorder_level, unit) values
  ('c0000000-0000-4000-8000-000000000001','Cold-Rolled Steel Sheet 2mm','raw_material',  500,'kg'),
  ('c0000000-0000-4000-8000-000000000002','Aluminium Coil 1.2mm',       'raw_material',  600,'kg'),
  ('c0000000-0000-4000-8000-000000000003','M6 Hex Bolts',               'raw_material', 5000,'pcs'),
  ('c0000000-0000-4000-8000-000000000004','Copper Winding Wire',        'raw_material', 1500,'m'),
  ('c0000000-0000-4000-8000-000000000005','Corrugated Cartons',         'raw_material', 1000,'pcs'),
  ('c0000000-0000-4000-8000-000000000006','Grey Enamel Paint',          'raw_material',   50,'L'),
  ('c0000000-0000-4000-8000-000000000007','Fan Blade Set (3 pcs)',      'raw_material',  150,'sets');

-- ---------------------------------------------------------------------
-- 13 days of production history (Sundays off) + a live "today"
-- ---------------------------------------------------------------------
do $$
declare
  tz        constant text := 'Asia/Karachi';
  v_today   date := (now() at time zone 'Asia/Karachi')::date;
  v_day     date;
  r         record;
  w         record;
  v_prod    uuid; v_sku text; v_fg uuid; v_per int; v_raw uuid; v_raw_rate numeric;
  v_order   uuid; v_task uuid; v_log uuid; v_insp uuid; v_mr uuid;
  v_units   int; v_def int; v_pass int; v_brk int; v_hours numeric;
  v_in      timestamptz; v_out timestamptz; v_batch text; v_reason text;
  v_reasons text[] := array['Surface scratch','Size mismatch','Weld porosity','Paint run','Burr on edge','Loose fastener'];
  -- ids
  sup_f1 constant uuid := 'a0000000-0000-4000-8000-000000000005';
  sup_a1 constant uuid := 'a0000000-0000-4000-8000-000000000006';
  head_f constant uuid := 'a0000000-0000-4000-8000-000000000003';
  head_a constant uuid := 'a0000000-0000-4000-8000-000000000004';
  ceo    constant uuid := 'a0000000-0000-4000-8000-000000000001';
  qc     constant uuid := 'a0000000-0000-4000-8000-000000000007';
  inv    constant uuid := 'a0000000-0000-4000-8000-000000000008';
  mnt    constant uuid := 'a0000000-0000-4000-8000-000000000010';
  dep_f  constant uuid := 'd1000000-0000-4000-8000-000000000001';
  dep_a  constant uuid := 'd1000000-0000-4000-8000-000000000002';
  dep_p  constant uuid := 'd1000000-0000-4000-8000-000000000003';
  p_brk  constant uuid := 'b0000000-0000-4000-8000-000000000001';
  p_pnl  constant uuid := 'b0000000-0000-4000-8000-000000000002';
  p_fan  constant uuid := 'b0000000-0000-4000-8000-000000000003';
  p_mtr  constant uuid := 'b0000000-0000-4000-8000-000000000004';
  p_pkg  constant uuid := 'b0000000-0000-4000-8000-000000000005';
  rm_steel  constant uuid := 'c0000000-0000-4000-8000-000000000001';
  rm_alu    constant uuid := 'c0000000-0000-4000-8000-000000000002';
  rm_bolt   constant uuid := 'c0000000-0000-4000-8000-000000000003';
  rm_copper constant uuid := 'c0000000-0000-4000-8000-000000000004';
  rm_carton constant uuid := 'c0000000-0000-4000-8000-000000000005';
  rm_paint  constant uuid := 'c0000000-0000-4000-8000-000000000006';
  rm_blade  constant uuid := 'c0000000-0000-4000-8000-000000000007';
  o_f1_today uuid := gen_random_uuid();
  o_a1_today uuid := gen_random_uuid();
  o_f1_next  uuid := gen_random_uuid();
  o_a1_next  uuid := gen_random_uuid();
  o_pkg_next uuid := gen_random_uuid();
begin
  perform setseed(0.42);

  -- ---------------- history ----------------
  for v_day in select g::date from generate_series(v_today - 13, v_today - 1, interval '1 day') g loop
    continue when extract(isodow from v_day) = 7;  -- Sunday off

    for r in select * from (values
        ('Line F1', sup_f1, dep_f, head_f),
        ('Line A1', sup_a1, dep_a, head_a)) v(line, sup, dept, head)
    loop
      if r.line = 'Line F1' then
        if extract(day from v_day)::int % 2 = 0 then v_prod := p_brk; v_per := 130; v_raw := rm_steel;  v_raw_rate := 0.9;
        else                                         v_prod := p_pnl; v_per := 85;  v_raw := rm_alu;    v_raw_rate := 1.4; end if;
      else
        if extract(day from v_day)::int % 2 = 0 then v_prod := p_fan; v_per := 40;  v_raw := rm_copper; v_raw_rate := 6;
        else                                         v_prod := p_mtr; v_per := 50;  v_raw := rm_bolt;   v_raw_rate := 8; end if;
      end if;

      select sku_code into v_sku from products_skus where id = v_prod;
      select id into v_fg from inventory_items where product_id = v_prod and type = 'finished_good';
      v_batch := v_sku || '-' || to_char(v_day, 'YYMMDD');
      v_order := gen_random_uuid();

      insert into production_orders (id, product_id, department_id, assigned_to, assigned_by, batch_code,
                                     target_qty, due_date, status, completed_at, created_at, updated_at)
      values (v_order, v_prod, r.dept, r.sup, r.head, v_batch, v_per * 3, v_day, 'completed',
              (v_day + time '19:00') at time zone tz,
              (v_day - 1 + time '16:00') at time zone tz,
              (v_day + time '19:00') at time zone tz);

      -- raw material requested by the supervisor and issued by inventory
      v_mr := gen_random_uuid();
      insert into material_requests (id, order_id, item_id, requested_by, quantity, status, reviewed_by, reviewed_at, created_at, updated_at)
      values (v_mr, v_order, v_raw, r.sup, round(v_per * 3 * v_raw_rate), 'issued', inv,
              (v_day + time '07:30') at time zone tz, (v_day - 1 + time '17:00') at time zone tz, (v_day + time '07:30') at time zone tz);
      insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, material_request_id, recorded_by, created_at)
      values (v_raw, 'out', round(v_per * 3 * v_raw_rate), 'issue_to_line', v_batch, v_mr, inv, (v_day + time '07:30') at time zone tz);

      for w in select id from users where supervisor_id = r.sup and role = 'worker' order by email loop
        continue when random() < 0.07;  -- occasional absence

        v_task := gen_random_uuid();
        v_log  := gen_random_uuid();
        v_insp := gen_random_uuid();
        v_in   := (v_day + time '08:00') at time zone tz + make_interval(mins => (random() * 20)::int);
        v_brk  := case when random() < 0.5 then 30 else 45 end;
        v_out  := v_in + interval '8 hours' + make_interval(mins => (random() * 75)::int)
                  + case when random() < 0.18 then interval '2 hours' else interval '0' end;   -- some overtime
        v_hours := round((extract(epoch from (v_out - v_in)) / 3600 - v_brk / 60.0)::numeric, 2);
        v_units := round(v_per * (0.80 + random() * 0.27));
        v_def   := round(v_units * (0.004 + random() * 0.045));
        v_pass  := v_units - v_def;
        v_reason := case when v_def > 0 then v_reasons[1 + floor(random() * array_length(v_reasons, 1))::int] end;

        insert into production_tasks (id, order_id, worker_id, assigned_by, work_date, target_qty, status, created_at, updated_at)
        values (v_task, v_order, w.id, r.sup, v_day, v_per, 'qc_passed',
                (v_day - 1 + time '17:30') at time zone tz, v_out + interval '3 hours');

        insert into work_and_output_logs (id, worker_id, order_id, task_id, work_date, clock_in, clock_out, break_minutes,
                                          hours_worked, units_submitted, approval_status, submitted_at, reviewed_by,
                                          reviewed_at, qc_status, created_at, updated_at)
        values (v_log, w.id, v_order, v_task, v_day, v_in, v_out, v_brk, v_hours, v_units, 'approved',
                v_out + interval '5 minutes', r.sup, v_out + interval '1 hour', 'passed', v_in, v_out + interval '3 hours');

        -- a few batches were first held for rework, then passed on re-inspection
        if random() < 0.08 then
          insert into qc_inspections (log_id, batch_code, inspector_id, passed_qty, defect_qty, defect_reason, qc_status, notes, inspected_at)
          values (v_log, v_batch, qc, 0, v_units, 'Size mismatch', 'rework', 'Hold: re-check dimensions after jig adjustment',
                  v_out + interval '2 hours');
        end if;

        insert into qc_inspections (id, log_id, batch_code, inspector_id, passed_qty, defect_qty, defect_reason, qc_status, inspected_at)
        values (v_insp, v_log, v_batch, qc, v_pass, v_def, v_reason, 'passed', v_out + interval '3 hours');

        insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, qc_inspection_id, notes, recorded_by, created_at)
        values (v_fg, 'in', v_pass, 'qc_receipt', v_batch, v_insp, 'Auto-received from QC', qc, v_out + interval '3 hours');
      end loop;
    end loop;
  end loop;

  -- finished-goods dispatches (shipments) over the period
  insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, notes, recorded_by, created_at)
  select i.id, 'out', floor(sum(m.quantity) * 0.6), 'dispatch',
         'DSP-' || to_char(v_today - 2, 'YYMMDD') || '-' || substr(p.sku_code, 1, 3),
         'Dispatched to distributor (Lahore warehouse)', inv, (v_today - 2 + time '15:00') at time zone tz
  from inventory_items i
  join products_skus p on p.id = i.product_id
  join stock_movements m on m.item_id = i.id and m.movement_type = 'in'
  where i.type = 'finished_good'
  group by i.id, p.sku_code
  having floor(sum(m.quantity) * 0.6) > 0;

  -- ---------------- today: work waiting at every stage ----------------
  insert into production_orders (id, product_id, department_id, assigned_to, assigned_by, batch_code, target_qty, due_date, status, notes, created_at) values
    (o_f1_today, p_brk, dep_f, sup_f1, head_f, 'BRK-200-' || to_char(v_today, 'YYMMDD'), 390, v_today,     'in_progress', 'Priority order for distributor restock', now() - interval '20 hours'),
    (o_a1_today, p_fan, dep_a, sup_a1, head_a, 'FAN-56-'  || to_char(v_today, 'YYMMDD'), 120, v_today,     'in_progress', null, now() - interval '20 hours'),
    (o_f1_next,  p_pnl, dep_f, sup_f1, head_f, 'PNL-450-' || to_char(v_today + 2, 'YYMMDD'), 255, v_today + 2, 'pending', null, now() - interval '2 hours'),
    (o_a1_next,  p_mtr, dep_a, sup_a1, head_a, 'MTR-75-'  || to_char(v_today + 1, 'YYMMDD'), 150, v_today + 1, 'pending', null, now() - interval '3 hours'),
    (o_pkg_next, p_pkg, dep_p, null,   ceo,    'PKG-12-'  || to_char(v_today + 3, 'YYMMDD'), 300, v_today + 3, 'pending', 'Awaiting a Packaging line supervisor', now() - interval '1 hour');

  -- Line F1: worker1 not started, worker2 waiting for supervisor, worker3 waiting for QC
  insert into production_tasks (order_id, worker_id, assigned_by, work_date, target_qty, status, created_at) values
    (o_f1_today, 'a0000000-0000-4000-8000-000000000011', sup_f1, v_today, 130, 'assigned',  now() - interval '19 hours'),
    (o_f1_today, 'a0000000-0000-4000-8000-000000000012', sup_f1, v_today, 130, 'submitted', now() - interval '19 hours'),
    (o_f1_today, 'a0000000-0000-4000-8000-000000000013', sup_f1, v_today, 130, 'approved',  now() - interval '19 hours'),
  -- Line A1: worker4 not started, worker5 waiting for supervisor, worker6 waiting for QC
    (o_a1_today, 'a0000000-0000-4000-8000-000000000014', sup_a1, v_today, 40,  'assigned',  now() - interval '19 hours'),
    (o_a1_today, 'a0000000-0000-4000-8000-000000000015', sup_a1, v_today, 40,  'submitted', now() - interval '19 hours'),
    (o_a1_today, 'a0000000-0000-4000-8000-000000000016', sup_a1, v_today, 40,  'approved',  now() - interval '19 hours');

  insert into work_and_output_logs (worker_id, order_id, task_id, work_date, clock_in, clock_out, break_minutes, hours_worked,
                                    units_submitted, notes, approval_status, submitted_at, reviewed_by, reviewed_at, created_at)
  select t.worker_id, t.order_id, t.id, v_today,
         now() - interval '8 hours 40 minutes', now() - interval '25 minutes', 30, 7.75,
         case t.worker_id
           when 'a0000000-0000-4000-8000-000000000012' then 124
           when 'a0000000-0000-4000-8000-000000000013' then 128
           when 'a0000000-0000-4000-8000-000000000015' then 38
           else 41 end,
         case t.worker_id when 'a0000000-0000-4000-8000-000000000012' then 'Die change at 11:00 cost ~20 min' end,
         case t.status when 'submitted' then 'pending' else 'approved' end,
         now() - interval '20 minutes',
         case t.status when 'approved' then (select o.assigned_to from production_orders o where o.id = t.order_id) end,
         case t.status when 'approved' then now() - interval '10 minutes' end,
         now() - interval '8 hours 40 minutes'
  from production_tasks t
  where t.work_date = v_today and t.status in ('submitted','approved');

  -- material requests in flight
  insert into material_requests (order_id, item_id, requested_by, quantity, status, notes, reviewed_by, reviewed_at, created_at) values
    (o_f1_next,  rm_alu,    sup_f1, 360, 'pending',  'Needed before PNL-450 run starts', null, null, now() - interval '90 minutes'),
    (o_a1_today, rm_copper, sup_a1, 720, 'approved', 'Second spool for the afternoon',  inv,  now() - interval '40 minutes', now() - interval '3 hours');

  v_mr := gen_random_uuid();
  insert into material_requests (id, order_id, item_id, requested_by, quantity, status, reviewed_by, reviewed_at, created_at)
  values (v_mr, o_a1_today, rm_blade, sup_a1, 120, 'issued', inv, now() - interval '8 hours', now() - interval '20 hours');
  insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, material_request_id, recorded_by, created_at)
  values (rm_blade, 'out', 120, 'issue_to_line', 'FAN-56-' || to_char(v_today, 'YYMMDD'), v_mr, inv, now() - interval '8 hours');

  -- opening balances so the raw-material ledger ends at realistic levels
  -- (Aluminium Coil and Corrugated Cartons end below reorder level)
  insert into stock_movements (item_id, movement_type, quantity, reason, reference_batch, notes, recorded_by, created_at)
  select v.item, 'in',
         v.final_qty + coalesce((select sum(quantity) from stock_movements m where m.item_id = v.item and m.movement_type = 'out'), 0),
         'supplier_receipt', 'GRN-' || to_char(v_today - 14, 'YYMMDD') || '-' || v.code, 'Opening balance / supplier delivery',
         inv, (v_today - 14 + time '09:00') at time zone tz
  from (values (rm_steel, 1850, 'STL'), (rm_alu, 420, 'ALU'), (rm_bolt, 12000, 'BLT'), (rm_copper, 3500, 'CU'),
               (rm_carton, 900, 'CTN'), (rm_paint, 140, 'PNT'), (rm_blade, 260, 'BLD')) v(item, final_qty, code);

  -- current stock = sum of the ledger
  update inventory_items i
     set current_qty = coalesce((select sum(case when m.movement_type = 'in' then m.quantity else -m.quantity end)
                                   from stock_movements m where m.item_id = i.id), 0);

  -- line issues / escalations
  insert into line_issues (department_id, line_name, raised_by, issue_type, severity, title, description, status, assigned_to,
                           resolved_by, resolution_notes, resolved_at, created_at) values
    (dep_f, 'Line F1', sup_f1, 'machine_downtime', 'high', 'Press brake #2 hydraulic leak',
     'Oil leaking from the main cylinder seal; machine stopped at 10:40. Line F1 output down ~30%.',
     'open', mnt, null, null, null, now() - interval '5 hours'),
    (dep_a, 'Line A1', sup_a1, 'material_shortage', 'medium', 'Copper winding wire running low',
     'Only one spool left on the line; afternoon run at risk without a second spool.',
     'in_progress', null, null, null, null, now() - interval '3 hours'),
    (dep_a, 'Line A1', sup_a1, 'machine_downtime', 'medium', 'Torque driver calibration drift',
     'Screws on motor housings under-torqued on random checks.',
     'resolved', mnt, mnt, 'Recalibrated torque driver to 4.5 Nm and verified on 10 units.', now() - interval '3 days', now() - interval '4 days');

  -- a few audit entries so the log is not empty on first login
  insert into audit_logs (actor_user_id, action, target_table, target_id, details, created_at) values
    (ceo,    'system.seed',      'all',               null,              jsonb_build_object('note','Demo data loaded'), now() - interval '1 day'),
    (head_f, 'order.create',     'production_orders', o_f1_today::text,  jsonb_build_object('batch_code','BRK-200-' || to_char(v_today,'YYMMDD'),'target_qty',390), now() - interval '20 hours'),
    (head_a, 'order.create',     'production_orders', o_a1_today::text,  jsonb_build_object('batch_code','FAN-56-'  || to_char(v_today,'YYMMDD'),'target_qty',120), now() - interval '20 hours'),
    (sup_f1, 'task.assign',      'production_tasks',  null,              jsonb_build_object('batch_code','BRK-200-' || to_char(v_today,'YYMMDD'),'workers',3), now() - interval '19 hours'),
    (inv,    'material.issue',   'material_requests', v_mr::text,        jsonb_build_object('item','Fan Blade Set (3 pcs)','quantity',120), now() - interval '8 hours'),
    (sup_f1, 'issue.create',     'line_issues',       null,              jsonb_build_object('title','Press brake #2 hydraulic leak','severity','high'), now() - interval '5 hours');
end $$;

commit;
