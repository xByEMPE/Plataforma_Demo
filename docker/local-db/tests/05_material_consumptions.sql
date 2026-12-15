-- Pruebas de consumos de materiales por daño (migración 20261215100000_repair_material_consumptions.sql). Todo se revierte.
-- Corre con RLS real: SET LOCAL ROLE authenticated + request.jwt.claims (nunca como postgres para lo que se prueba).
-- Uso (base prodlike, tras rehearsal.sh + prod_03/04 + F5 + la migración; ver docker/local-db/materials_rehearsal.sh):
--   docker exec -i avances-local-db psql -U postgres -d prodlike -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/05_material_consumptions.sql
-- Cada bloque DO imprime "OK <caso>" o lanza RAISE EXCEPTION.
BEGIN;

-- ---------- Datos de prueba (como postgres, sin sesión) ----------
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000000', 'cc000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated', 'rep.mat@example.com',   '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'cc000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated', 'staff.mat@example.com', '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'cc000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', 'cli.mat@example.com',   '', now(), '{}', '{}', now(), now())
ON CONFLICT DO NOTHING;

INSERT INTO public.user_profiles (id, email, full_name, role, sub_role, is_active) VALUES
  ('cc000000-0000-4000-8000-00000000000a', 'rep.mat@example.com',   'Reparador Mat', 'technician', NULL,             true),
  ('cc000000-0000-4000-8000-00000000000b', 'staff.mat@example.com', 'Staff Mat',     'management', 'administrative', true),
  ('cc000000-0000-4000-8000-00000000000c', 'cli.mat@example.com',   'Cliente Mat',   'client',     NULL,             true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, sub_role = EXCLUDED.sub_role, is_active = EXCLUDED.is_active;

-- Proyecto (mismo id en projects y projects_backoffice) donde el reparador tiene acceso de escritura
INSERT INTO public.projects (id, name) VALUES ('cc000000-0000-4000-8000-0000000000f1', 'Proyecto consumo prueba');
INSERT INTO public.project_access (project_id, user_id, role)
  VALUES ('cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-00000000000a', 'technician');
INSERT INTO public.projects_backoffice (id, name) VALUES ('cc000000-0000-4000-8000-0000000000f1', 'Proyecto consumo prueba');

INSERT INTO public.companies (id, name) VALUES ('cc000000-0000-4000-8000-0000000000c1', 'Empresa consumo prueba');
INSERT INTO public.wind_farms (id, company_id, name) VALUES ('cc000000-0000-4000-8000-0000000000e1', 'cc000000-0000-4000-8000-0000000000c1', 'PARQUE PRUEBA');
INSERT INTO public.wind_turbines (id, farm_id, name) VALUES ('cc000000-0000-4000-8000-0000000000d1', 'cc000000-0000-4000-8000-0000000000e1', 'WTG-07');
INSERT INTO public.repair_damage_types (id, name) VALUES ('cc000000-0000-4000-8000-0000000000b1', 'DAÑO PRUEBA CONSUMO');

INSERT INTO public.repair_damages (id, project_id, wind_farm_id, turbine_id, blade_position, damage_type_id, status, repair_number) VALUES
  ('cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000e1', 'cc000000-0000-4000-8000-0000000000d1', 'B', 'cc000000-0000-4000-8000-0000000000b1', 'en_proceso',  'INF-4501'),
  ('cc000000-0000-4000-8000-0000000000a2', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000e1', 'cc000000-0000-4000-8000-0000000000d1', 'C', 'cc000000-0000-4000-8000-0000000000b1', 'finalizado', 'INF-4502');

INSERT INTO public.materials (id, category, name, code, unit) VALUES
  ('cc000000-0000-4000-8000-0000000000aa', 'consumable', 'Material prueba consumo', 'MAT-T00', 'kg');

-- ---------- Ayudantes ----------
-- Ejecuta p_sql con la sesión de un usuario (RLS real). Devuelve el SQLSTATE del fallo o NULL si salió bien.
CREATE FUNCTION pg_temp.as_user(p_sql text, p_sub uuid, p_email text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v_state text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_sub, 'email', p_email, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v_state;
END $f$;

-- Cuenta filas de una consulta como un usuario (RLS real).
CREATE FUNCTION pg_temp.count_as(p_sql text, p_sub uuid, p_email text) RETURNS bigint
LANGUAGE plpgsql AS $f$
DECLARE v bigint;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_sub, 'email', p_email, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END $f$;

-- ---------- 1) materials_code_unit ----------
DO $$
BEGIN
  -- 'kg' ya se insertó en los datos de prueba con code MAT-T00; aquí se prueba MAT-T01 explícitamente.
  INSERT INTO public.materials (category, name, code, unit) VALUES ('consumable', 'Mat T01 ok', 'MAT-T01', 'kg');
  BEGIN
    INSERT INTO public.materials (category, name, code, unit) VALUES ('consumable', 'Mat T01 mala unidad', 'MAT-T02', 'Kg');
    RAISE EXCEPTION 'materials_code_unit: unit ''Kg'' debía fallar por el CHECK';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- unit NULL permitido (material sin unidad fija todavía)
  INSERT INTO public.materials (category, name, code, unit) VALUES ('consumable', 'Mat T03 sin unidad', 'MAT-T03', NULL);
  RAISE NOTICE 'OK materials_code_unit';
END $$;

-- ---------- 2) consumption_needs_damage_unless_excel ----------
DO $$
BEGIN
  BEGIN
    INSERT INTO public.repair_material_consumptions (id, source, damage_id, material_id, quantity, unit, recorded_at)
    VALUES (gen_random_uuid(), 'app', NULL, 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now());
    RAISE EXCEPTION 'consumption_needs_damage_unless_excel: source=app sin damage_id debía fallar';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, material_id, quantity, unit, recorded_at, legacy_park)
  VALUES (gen_random_uuid(), 'excel_almacen', NULL, 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now(), 'LA MESA');
  RAISE NOTICE 'OK consumption_needs_damage_unless_excel';
END $$;

-- ---------- 3) quantity_positive ----------
DO $$
DECLARE v numeric;
BEGIN
  BEGIN
    INSERT INTO public.repair_material_consumptions (id, source, damage_id, material_id, quantity, unit, recorded_at)
    VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000aa', 0, 'kg', now());
    RAISE EXCEPTION 'quantity_positive: quantity 0 debía fallar';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, material_id, quantity, unit, recorded_at)
  VALUES ('cc000000-0000-4000-8000-0000000000e0', 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000aa', 0.0104, 'kg', now())
  RETURNING quantity INTO v;
  IF v IS DISTINCT FROM 0.0104 THEN
    RAISE EXCEPTION 'quantity_positive: se guardó % en vez de 0.0104', v;
  END IF;
  RAISE NOTICE 'OK quantity_positive';
END $$;

-- ---------- 4) finalizado_blocks_write ----------
DO $$
DECLARE v_ok text; v_bad text;
BEGIN
  v_ok := pg_temp.as_user($q$
    INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at)
    VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1',
            'cc000000-0000-4000-8000-0000000000aa', 0.4, 'kg', now())$q$,
    'cc000000-0000-4000-8000-00000000000a', 'rep.mat@example.com');
  IF v_ok IS NOT NULL THEN
    RAISE EXCEPTION 'finalizado_blocks_write: el reparador debía poder insertar en daño en_proceso (SQLSTATE %)', v_ok;
  END IF;

  v_bad := pg_temp.as_user($q$
    INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at)
    VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a2', 'cc000000-0000-4000-8000-0000000000f1',
            'cc000000-0000-4000-8000-0000000000aa', 0.4, 'kg', now())$q$,
    'cc000000-0000-4000-8000-00000000000a', 'rep.mat@example.com');
  IF v_bad IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'finalizado_blocks_write: insertar en daño finalizado debía dar 42501 y dio %', coalesce(v_bad, 'éxito');
  END IF;

  -- UPDATE sobre un consumo de un daño finalizado tampoco se permite (la fila se inserta como postgres)
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at)
  VALUES ('cc000000-0000-4000-8000-0000000000e9', 'app', 'cc000000-0000-4000-8000-0000000000a2', 'cc000000-0000-4000-8000-0000000000f1',
          'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now());
  PERFORM pg_temp.as_user($q$UPDATE public.repair_material_consumptions SET quantity = 9 WHERE id = 'cc000000-0000-4000-8000-0000000000e9'$q$,
    'cc000000-0000-4000-8000-00000000000a', 'rep.mat@example.com');
  IF (SELECT quantity FROM public.repair_material_consumptions WHERE id = 'cc000000-0000-4000-8000-0000000000e9') <> 1 THEN
    RAISE EXCEPTION 'finalizado_blocks_write: el UPDATE en daño finalizado modificó la fila';
  END IF;
  -- Y sin DELETE para authenticated
  IF pg_temp.as_user($q$DELETE FROM public.repair_material_consumptions WHERE id = 'cc000000-0000-4000-8000-0000000000e9'$q$,
       'cc000000-0000-4000-8000-00000000000a', 'rep.mat@example.com') IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.repair_material_consumptions WHERE id = 'cc000000-0000-4000-8000-0000000000e9') THEN
    RAISE EXCEPTION 'finalizado_blocks_write: authenticated pudo borrar un consumo';
  END IF;
  RAISE NOTICE 'OK finalizado_blocks_write';
END $$;

-- ---------- 5) view_excludes_voided_and_respects_rls ----------
DO $$
DECLARE n_staff bigint; n_client bigint; v_code text;
BEGIN
  -- Estado limpio: solo las filas de este bloque
  DELETE FROM public.repair_material_consumptions;
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at, voided, voided_at) VALUES
    ('cc000000-0000-4000-8000-0000000000e1', 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 0.5, 'kg', now(), false, NULL),
    ('cc000000-0000-4000-8000-0000000000e2', 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 7,   'kg', now(), true, now());

  n_staff := pg_temp.count_as('SELECT count(*) FROM public.repair_material_consumption_v', 'cc000000-0000-4000-8000-00000000000b', 'staff.mat@example.com');
  IF n_staff <> 1 THEN
    RAISE EXCEPTION 'view_excludes_voided_and_respects_rls: staff debía ver 1 fila (la no anulada) y vio %', n_staff;
  END IF;
  IF pg_temp.count_as('SELECT count(*) FROM public.repair_material_consumption_v WHERE id = ''cc000000-0000-4000-8000-0000000000e2''',
       'cc000000-0000-4000-8000-00000000000b', 'staff.mat@example.com') <> 0 THEN
    RAISE EXCEPTION 'view_excludes_voided_and_respects_rls: la fila anulada aparece en la vista';
  END IF;

  n_client := pg_temp.count_as('SELECT count(*) FROM public.repair_material_consumption_v', 'cc000000-0000-4000-8000-00000000000c', 'cli.mat@example.com');
  IF n_client <> 0 THEN
    RAISE EXCEPTION 'view_excludes_voided_and_respects_rls: un client debía ver 0 filas y vio % (¿falta security_invoker?)', n_client;
  END IF;

  IF pg_temp.count_as('SELECT count(*) FROM public.repair_material_consumptions', 'cc000000-0000-4000-8000-00000000000c', 'cli.mat@example.com') <> 0 THEN
    RAISE EXCEPTION 'view_excludes_voided_and_respects_rls: un client debía ver 0 filas directo en la tabla';
  END IF;

  IF NOT (SELECT coalesce((reloptions @> ARRAY['security_invoker=true']), false) FROM pg_class WHERE oid = 'public.repair_material_consumption_v'::regclass) THEN
    RAISE EXCEPTION 'view_excludes_voided_and_respects_rls: la vista no tiene security_invoker=true';
  END IF;

  -- Campos resueltos para filas de la app
  SELECT damage_code INTO v_code FROM public.repair_material_consumption_v WHERE id = 'cc000000-0000-4000-8000-0000000000e1';
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'view_excludes_voided_and_respects_rls: damage_code vacío para una fila app';
  END IF;
  IF (SELECT concat_ws('|', wind_farm, turbine, damage_type, report_no, material_code, material_name, unit)
        FROM public.repair_material_consumption_v WHERE id = 'cc000000-0000-4000-8000-0000000000e1')
     IS DISTINCT FROM 'PARQUE PRUEBA|WTG-07|DAÑO PRUEBA CONSUMO|INF-4501|MAT-T00|Material prueba consumo|kg' THEN
    RAISE EXCEPTION 'view_excludes_voided_and_respects_rls: columnas resueltas incorrectas: %',
      (SELECT concat_ws('|', wind_farm, turbine, damage_type, report_no, material_code, material_name, unit)
         FROM public.repair_material_consumption_v WHERE id = 'cc000000-0000-4000-8000-0000000000e1');
  END IF;
  RAISE NOTICE 'OK view_excludes_voided_and_respects_rls';
END $$;

-- ---------- 6) view_dates_app_rows ----------
DO $$
DECLARE r record; n int := 0;
BEGIN
  DELETE FROM public.repair_material_consumptions;
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at) VALUES
    ('cc000000-0000-4000-8000-0000000000e3', 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 0.4,    'kg', '2026-12-01 12:00:00+00'),
    ('cc000000-0000-4000-8000-0000000000e4', 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 0.0104, 'kg', '2026-12-03 12:00:00+00');
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, material_id, quantity, unit, recorded_at, legacy_park, legacy_turbine, legacy_damage_type, legacy_report_no, legacy_started_on, legacy_finished_on, recorded_by_name) VALUES
    ('cc000000-0000-4000-8000-0000000000e5', 'excel_almacen', NULL, 'cc000000-0000-4000-8000-0000000000aa', 2, 'kg', '2026-06-30 12:00:00+00', 'LA MESA', '12', 'GRIETAS', 'R-77', '2026-06-01', '2026-06-30', 'Juan Excel');

  FOR r IN SELECT id, started_on, finished_on FROM public.repair_material_consumption_v WHERE source = 'app' LOOP
    n := n + 1;
    IF r.started_on <> DATE '2026-12-01' OR r.finished_on <> DATE '2026-12-03' THEN
      RAISE EXCEPTION 'view_dates_app_rows: % dio started_on=% finished_on=% (esperaba 2026-12-01 / 2026-12-03)', r.id, r.started_on, r.finished_on;
    END IF;
  END LOOP;
  IF n <> 2 THEN RAISE EXCEPTION 'view_dates_app_rows: esperaba 2 filas app y hubo %', n; END IF;

  SELECT * INTO r FROM public.repair_material_consumption_v WHERE source = 'excel_almacen';
  IF r.started_on IS DISTINCT FROM DATE '2026-06-01' OR r.finished_on IS DISTINCT FROM DATE '2026-06-30' THEN
    RAISE EXCEPTION 'view_dates_app_rows: la fila Excel debía usar legacy_started_on/finished_on y dio % / %', r.started_on, r.finished_on;
  END IF;
  IF r.wind_farm IS DISTINCT FROM 'LA MESA' OR r.turbine IS DISTINCT FROM '12' OR r.damage_type IS DISTINCT FROM 'GRIETAS'
     OR r.report_no IS DISTINCT FROM 'R-77' OR r.repairer IS DISTINCT FROM 'Juan Excel' THEN
    RAISE EXCEPTION 'view_dates_app_rows: la fila Excel debía usar las columnas legacy_* y recorded_by_name';
  END IF;
  RAISE NOTICE 'OK view_dates_app_rows';
END $$;

-- ---------- 7) write_guards: otro proyecto, excel_almacen y writer no staff (service_ai) ----------
DO $$
DECLARE v text;
  R constant uuid := 'cc000000-0000-4000-8000-00000000000a'; S constant uuid := 'cc000000-0000-4000-8000-00000000000d';
BEGIN
  DELETE FROM public.repair_material_consumptions;
  -- Otro proyecto B con su propio daño; el reparador solo escribe en el proyecto A (f1)
  INSERT INTO public.projects (id, name) VALUES ('cc000000-0000-4000-8000-0000000000f2', 'Proyecto B consumo prueba');
  INSERT INTO public.projects_backoffice (id, name) VALUES ('cc000000-0000-4000-8000-0000000000f2', 'Proyecto B consumo prueba');
  INSERT INTO public.repair_damages (id, project_id, status) VALUES ('cc000000-0000-4000-8000-0000000000a3', 'cc000000-0000-4000-8000-0000000000f2', 'en_proceso');

  -- (a) daño de otro proyecto con project_id propio
  v := pg_temp.as_user($q$INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at)
    VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a3', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now())$q$,
    R, 'rep.mat@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'write_guards(a): daño de otro proyecto debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;

  -- (b) excel_almacen desde authenticated
  v := pg_temp.as_user($q$INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at, legacy_park)
    VALUES (gen_random_uuid(), 'excel_almacen', NULL, 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now(), 'LA MESA')$q$,
    R, 'rep.mat@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'write_guards(b): excel_almacen desde authenticated debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;

  -- (c) service_ai: puede escribir el proyecto pero no es staff (no lee repair_damages por RLS)
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    VALUES ('00000000-0000-0000-0000-000000000000', S, 'authenticated', 'authenticated', 'ai.mat@example.com', '', now(), '{}', '{}', now(), now()) ON CONFLICT DO NOTHING;
  INSERT INTO public.user_profiles (id, email, full_name, role, sub_role, is_active) VALUES (S, 'ai.mat@example.com', 'AI Mat', 'service_ai', NULL, true)
    ON CONFLICT (id) DO UPDATE SET role = 'service_ai', sub_role = NULL, is_active = true;
  INSERT INTO public.project_access (project_id, user_id, role) VALUES ('cc000000-0000-4000-8000-0000000000f1', S, 'service_ai');
  v := pg_temp.as_user($q$INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at)
    VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a2', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now())$q$,
    S, 'ai.mat@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'write_guards(c): service_ai en daño finalizado debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  v := pg_temp.as_user($q$INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at)
    VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now())$q$,
    S, 'ai.mat@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'write_guards(c): service_ai debía poder insertar en daño en_proceso (SQLSTATE %)', v; END IF;
  RAISE NOTICE 'OK write_guards';
END $$;

-- ---------- 8) repairer_name_without_hr ----------
DO $$
DECLARE v text;
BEGIN
  DELETE FROM public.repair_material_consumptions;
  INSERT INTO public.collaborators (id, full_name) VALUES ('cc000000-0000-4000-8000-0000000000c9', 'Colaborador Reparador');
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at, recorded_by)
  VALUES ('cc000000-0000-4000-8000-0000000000e6', 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now(), 'cc000000-0000-4000-8000-0000000000c9');
  -- staff 'administrative' no tiene el registro rh: no lee collaborators directo
  IF pg_temp.count_as('SELECT count(*) FROM public.collaborators', 'cc000000-0000-4000-8000-00000000000b', 'staff.mat@example.com') <> 0 THEN
    RAISE EXCEPTION 'repairer_name_without_hr: el staff de la prueba no debía leer collaborators directo';
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'cc000000-0000-4000-8000-00000000000b', 'email', 'staff.mat@example.com', 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT repairer INTO v FROM public.repair_material_consumption_v WHERE id = 'cc000000-0000-4000-8000-0000000000e6';
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  IF v IS DISTINCT FROM 'Colaborador Reparador' THEN RAISE EXCEPTION 'repairer_name_without_hr: repairer = %', coalesce(v, 'NULL'); END IF;
  RAISE NOTICE 'OK repairer_name_without_hr';
END $$;

-- ---------- 9) view_local_dates ----------
DO $$
DECLARE r record;
BEGIN
  DELETE FROM public.repair_material_consumptions;
  -- 2026-12-01 23:30 en UTC-6 = 2026-12-02 05:30 UTC: debe contar como 2026-12-01
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at)
  VALUES ('cc000000-0000-4000-8000-0000000000e7', 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', '2026-12-01 23:30:00-06');
  SELECT started_on, finished_on INTO r FROM public.repair_material_consumption_v;
  IF r.started_on <> DATE '2026-12-01' OR r.finished_on <> DATE '2026-12-01' THEN
    RAISE EXCEPTION 'view_local_dates: dio % / % (esperaba 2026-12-01)', r.started_on, r.finished_on;
  END IF;
  RAISE NOTICE 'OK view_local_dates';
END $$;

-- ---------- 10) void_needs_timestamp ----------
DO $$
BEGIN
  BEGIN
    INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at, voided)
    VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now(), true);
    RAISE EXCEPTION 'void_needs_timestamp: voided=true sin voided_at debía fallar';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public.repair_material_consumptions (id, source, damage_id, project_id, material_id, quantity, unit, recorded_at, voided, voided_at)
  VALUES (gen_random_uuid(), 'app', 'cc000000-0000-4000-8000-0000000000a1', 'cc000000-0000-4000-8000-0000000000f1', 'cc000000-0000-4000-8000-0000000000aa', 1, 'kg', now(), true, now());
  RAISE NOTICE 'OK void_needs_timestamp';
END $$;

-- ---------- 11) service_role_reads_view ----------
DO $$
DECLARE n bigint;
BEGIN
  -- En Supabase service_role tiene BYPASSRLS; la base local no lo crea así. Se iguala dentro de la transacción (ALTER ROLE se revierte).
  ALTER ROLE service_role BYPASSRLS;
  EXECUTE 'SET LOCAL ROLE service_role';
  SELECT count(*) INTO n FROM public.repair_material_consumption_v;  -- falla con 42501 si falta el GRANT EXECUTE de la función
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'OK service_role_reads_view';
END $$;

-- ---------- 12) display_name_staff_only ----------
DO $$
DECLARE v_client text; v_staff text;
BEGIN
  -- c9 'Colaborador Reparador' lo creó el bloque 8 en esta misma transacción
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'cc000000-0000-4000-8000-00000000000c', 'email', 'cli.mat@example.com', 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT private.collaborator_display_name('cc000000-0000-4000-8000-0000000000c9') INTO v_client;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'cc000000-0000-4000-8000-00000000000b', 'email', 'staff.mat@example.com', 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT private.collaborator_display_name('cc000000-0000-4000-8000-0000000000c9') INTO v_staff;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_client IS NOT NULL THEN RAISE EXCEPTION 'display_name_staff_only: un client debía recibir NULL y recibió %', v_client; END IF;
  IF v_staff IS DISTINCT FROM 'Colaborador Reparador' THEN RAISE EXCEPTION 'display_name_staff_only: staff recibió %', coalesce(v_staff, 'NULL'); END IF;
  RAISE NOTICE 'OK display_name_staff_only';
END $$;

ROLLBACK;
