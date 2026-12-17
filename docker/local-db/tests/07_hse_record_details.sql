-- Pruebas de los detalles HSE y la privacidad de salud (migración 20261217101000_hse_record_details.sql). Todo se revierte.
-- Corre con RLS real: SET LOCAL ROLE authenticated + request.jwt.claims.
-- Uso (ver docker/local-db/hse_rehearsal.sh):
--   docker exec -i avances-local-db psql -U postgres -d prodlike -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/07_hse_record_details.sql
-- Cada bloque DO imprime "OK <caso>" o lanza RAISE EXCEPTION.
BEGIN;

-- ---------- Datos de prueba (como postgres, sin sesión) ----------
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated', 'tec.a.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated', 'tec.b.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', 'staff.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000e', 'authenticated', 'authenticated', 'tec.c.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000f', 'authenticated', 'authenticated', 'rh.hse@example.com',    '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000001a', 'authenticated', 'authenticated', 'hse.hse@example.com',   '', now(), '{}', '{}', now(), now())
ON CONFLICT DO NOTHING;

INSERT INTO public.user_profiles (id, email, full_name, role, sub_role, is_active) VALUES
  ('ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com', 'Técnico A HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000b', 'tec.b.hse@example.com', 'Técnico B HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000c', 'staff.hse@example.com', 'Staff HSE',     'management', 'administrative', true),
  ('ee000000-0000-4000-8000-00000000000e', 'tec.c.hse@example.com', 'Técnico C HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000f', 'rh.hse@example.com',    'RH HSE',        'management', 'hr',             true),
  ('ee000000-0000-4000-8000-00000000001a', 'hse.hse@example.com',   'HSE HSE',       'management', 'administrative', true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, sub_role = EXCLUDED.sub_role, is_active = EXCLUDED.is_active;

-- Proyecto 1 (técnicos A y C), proyecto 2 (técnico B)
INSERT INTO public.projects (id, name) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'Proyecto HSE 1'),
  ('ee000000-0000-4000-8000-0000000000f2', 'Proyecto HSE 2');
INSERT INTO public.project_access (project_id, user_id, role) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'ee000000-0000-4000-8000-00000000000a', 'technician'),
  ('ee000000-0000-4000-8000-0000000000f1', 'ee000000-0000-4000-8000-00000000000e', 'technician'),
  ('ee000000-0000-4000-8000-0000000000f2', 'ee000000-0000-4000-8000-00000000000b', 'technician');
INSERT INTO public.projects_backoffice (id, name) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'Proyecto HSE 1'),
  ('ee000000-0000-4000-8000-0000000000f2', 'Proyecto HSE 2');
INSERT INTO public.project_teams (id, project_id, name) VALUES
  ('ee000000-0000-4000-8000-0000000000a1', 'ee000000-0000-4000-8000-0000000000f1', 'Equipo 1');
INSERT INTO public.vehicles (id, license_plate) VALUES ('ee000000-0000-4000-8000-0000000000d1', 'ABC-123');

INSERT INTO public.hse_form_templates (id, code, version, title, frequency, scope, due_day, active) VALUES
  ('ee000000-0000-4000-8000-0000000000e1', 'VEHICULO',        'TEST', 'T_MENSUAL_EQ',  'MONTHLY',   'TEAM',   5,    false),
  ('ee000000-0000-4000-8000-0000000000e3', 'SIGNOS_VITALES',  'TEST', 'T_DIARIO',      'DAILY',     'TEAM',   NULL, false);

-- Preguntas de una plantilla de prueba, una por tipo de respuesta
INSERT INTO public.hse_checklist_items (id, template_id, position, item_code, label, answer_kind) VALUES
  ('ee000000-0000-4000-8000-0000000001a1', 'ee000000-0000-4000-8000-0000000000e1', 1, 'T1', 'OK/NOK/NA', 'OK_NOK_NA'),
  ('ee000000-0000-4000-8000-0000000001a2', 'ee000000-0000-4000-8000-0000000000e1', 2, 'T2', 'BVRD/NA',   'BVRD_NA'),
  ('ee000000-0000-4000-8000-0000000001a3', 'ee000000-0000-4000-8000-0000000000e1', 3, 'T3', 'OK/NOK',    'OK_NOK'),
  ('ee000000-0000-4000-8000-0000000001a4', 'ee000000-0000-4000-8000-0000000000e1', 4, 'T4', 'CHOICE',    'CHOICE'),
  ('ee000000-0000-4000-8000-0000000001a5', 'ee000000-0000-4000-8000-0000000000e1', 5, 'T5', 'MULTI',     'MULTI'),
  ('ee000000-0000-4000-8000-0000000001a6', 'ee000000-0000-4000-8000-0000000000e1', 6, 'T6', 'TEXT',      'TEXT');

-- Entregas diarias (sin sesión): A del proyecto 1, y otra para el reenvío
INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, report_date, submitted_by, signer_name, captured_at, capture_elapsed_ms, capture_boot_count) VALUES
  ('ee000000-0000-4000-8000-0000000002a1', 'ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
   'ee000000-0000-4000-8000-0000000000a1', '2026-12-10', 'ee000000-0000-4000-8000-00000000000a', 'Firmante', now(), 1000, 1),
  ('ee000000-0000-4000-8000-0000000002a2', 'ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
   'ee000000-0000-4000-8000-0000000000a1', '2026-12-11', 'ee000000-0000-4000-8000-00000000000a', 'Firmante', now(), 1000, 1);

-- Entregas de la plantilla VEHICULO (para las respuestas de sus preguntas). EXTRAORDINARIA: sin llave de duplicado.
INSERT INTO public.hse_assets (id, kind, code) VALUES ('ee000000-0000-4000-8000-0000000000b1', 'EXTINTOR', 'EXT-001');
INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, period, asset_id, reason, submitted_by, signer_name, captured_at, capture_elapsed_ms, capture_boot_count) VALUES
  ('ee000000-0000-4000-8000-0000000002b1', 'ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1',
   'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b1', 'EXTRAORDINARIA', 'ee000000-0000-4000-8000-00000000000a', 'Firmante', now(), 1000, 1),
  ('ee000000-0000-4000-8000-0000000002b2', 'ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1',
   'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b1', 'EXTRAORDINARIA', 'ee000000-0000-4000-8000-00000000000a', 'Firmante', now(), 1000, 1);

-- ---------- Ayudantes ----------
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

-- Ejecuta p_sql con la sesión actual y devuelve el SQLSTATE del fallo (NULL si salió bien).
CREATE FUNCTION pg_temp.state_of(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
END $f$;

-- Inserta un renglón de signos vitales (sesión actual) y devuelve su id.
CREATE FUNCTION pg_temp.vs(p_sub uuid, p_sys smallint, p_dia smallint, p_hr smallint, p_temp numeric, p_spo2 smallint) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.hse_vital_signs (id, submission_id, person_name, systolic, diastolic, heart_rate, temperature_c, spo2)
  VALUES (v_id, p_sub, 'Persona', p_sys, p_dia, p_hr, p_temp, p_spo2);
  RETURN v_id;
END $f$;

-- ---------- 1) hse_answers_unica ----------
DO $$
DECLARE v text;
BEGIN
  INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state)
  VALUES (gen_random_uuid(), 'ee000000-0000-4000-8000-0000000002b1', 'ee000000-0000-4000-8000-0000000001a1', 'OK');
  v := pg_temp.state_of($q$INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state)
        VALUES (gen_random_uuid(), 'ee000000-0000-4000-8000-0000000002b1', 'ee000000-0000-4000-8000-0000000001a1', 'NO_OK')$q$);
  IF v IS DISTINCT FROM '23505' THEN
    RAISE EXCEPTION 'hse_answers_unica: la segunda respuesta al mismo item debía dar 23505 y dio %', coalesce(v, 'éxito');
  END IF;
  v := pg_temp.state_of($q$INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state)
        VALUES (gen_random_uuid(), 'ee000000-0000-4000-8000-0000000002b1', 'ee000000-0000-4000-8000-0000000001a3', 'X')$q$);
  IF v IS DISTINCT FROM '23514' THEN
    RAISE EXCEPTION 'hse_answers_unica: state X debía dar 23514 y dio %', coalesce(v, 'éxito');
  END IF;
  RAISE NOTICE 'OK hse_answers_unica';
END $$;

-- ---------- 2) hse_answers_estados ----------
DO $$
DECLARE
  v text; s text; r uuid;
  c_sub constant text := 'ee000000-0000-4000-8000-0000000002b2';
BEGIN
  -- OK_NOK_NA: acepta OK, NO_OK, NA; rechaza B
  r := gen_random_uuid();
  INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state) VALUES (r, c_sub::uuid, 'ee000000-0000-4000-8000-0000000001a1', 'OK');
  FOREACH s IN ARRAY ARRAY['NO_OK', 'NA'] LOOP
    UPDATE public.hse_checklist_answers SET state = s WHERE id = r;
  END LOOP;
  v := pg_temp.state_of(format($q$UPDATE public.hse_checklist_answers SET state = 'B' WHERE id = %L$q$, r));
  IF v IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'hse_answers_estados: OK_NOK_NA con B debía dar 23514 y dio %', coalesce(v, 'éxito'); END IF;

  -- BVRD_NA: acepta B, V, R, D, NA; rechaza OK
  r := gen_random_uuid();
  INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state) VALUES (r, c_sub::uuid, 'ee000000-0000-4000-8000-0000000001a2', 'B');
  FOREACH s IN ARRAY ARRAY['V', 'R', 'D', 'NA'] LOOP
    UPDATE public.hse_checklist_answers SET state = s WHERE id = r;
  END LOOP;
  v := pg_temp.state_of(format($q$UPDATE public.hse_checklist_answers SET state = 'OK' WHERE id = %L$q$, r));
  IF v IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'hse_answers_estados: BVRD_NA con OK debía dar 23514 y dio %', coalesce(v, 'éxito'); END IF;

  -- OK_NOK: acepta OK y NO_OK; rechaza NA
  r := gen_random_uuid();
  INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state) VALUES (r, c_sub::uuid, 'ee000000-0000-4000-8000-0000000001a3', 'OK');
  UPDATE public.hse_checklist_answers SET state = 'NO_OK' WHERE id = r;
  v := pg_temp.state_of(format($q$UPDATE public.hse_checklist_answers SET state = 'NA' WHERE id = %L$q$, r));
  IF v IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'hse_answers_estados: OK_NOK con NA debía dar 23514 y dio %', coalesce(v, 'éxito'); END IF;

  -- CHOICE, MULTI y TEXT: exigen state NULL
  FOREACH s IN ARRAY ARRAY['ee000000-0000-4000-8000-0000000001a4', 'ee000000-0000-4000-8000-0000000001a5', 'ee000000-0000-4000-8000-0000000001a6'] LOOP
    v := pg_temp.state_of(format($q$INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state)
          VALUES (gen_random_uuid(), %L, %L, 'OK')$q$, c_sub, s));
    IF v IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'hse_answers_estados: item % con state debía dar 23514 y dio %', s, coalesce(v, 'éxito'); END IF;
    v := pg_temp.state_of(format($q$INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state, text_value)
          VALUES (gen_random_uuid(), %L, %L, NULL, 'x')$q$, c_sub, s));
    IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_answers_estados: item % con state NULL debía aceptarse (SQLSTATE %)', s, v; END IF;
  END LOOP;
  RAISE NOTICE 'OK hse_answers_estados';
END $$;

-- ---------- 3) hse_vital_signs_fuera_de_rango ----------
DO $$
DECLARE
  c_sub constant uuid := 'ee000000-0000-4000-8000-0000000002a1';
  r record; v_id uuid; v boolean;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('normal',            120, 80, 75, 36.5, 97, false),
    ('límite inferior',    90, 60, 60, 35.5, 90, false),
    ('límite superior',   130, 90, 90, 37.5, 100, false),
    ('sistólica 140',     140, 80, 75, 36.5, 97, true),
    ('diastólica 55',     120, 55, 75, 36.5, 97, true),
    ('frecuencia 95',     120, 80, 95, 36.5, 97, true),
    ('temperatura 37.8',  120, 80, 75, 37.8, 97, true),
    ('spo2 89',           120, 80, 75, 36.5, 89, true)
  ) AS t(caso, sys, dia, hr, tmp, spo2, esperado) LOOP
    v_id := pg_temp.vs(c_sub, r.sys::smallint, r.dia::smallint, r.hr::smallint, r.tmp, r.spo2::smallint);
    SELECT out_of_range INTO v FROM public.hse_vital_signs WHERE id = v_id;
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'hse_vital_signs_fuera_de_rango: "%" dio out_of_range=% (esperado %)', r.caso, v, r.esperado;
    END IF;
  END LOOP;
  -- Un UPDATE recalcula la marca
  UPDATE public.hse_vital_signs SET systolic = 150, out_of_range = false WHERE id = v_id;
  SELECT out_of_range INTO v FROM public.hse_vital_signs WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_vital_signs_fuera_de_rango: el UPDATE debía recalcular out_of_range'; END IF;
  RAISE NOTICE 'OK hse_vital_signs_fuera_de_rango';
END $$;

-- ---------- 4) hse_vital_signs_privacidad ----------
DO $$
DECLARE
  c_a  constant uuid := 'ee000000-0000-4000-8000-00000000000a';
  c_b  constant uuid := 'ee000000-0000-4000-8000-00000000000b';
  c_s  constant uuid := 'ee000000-0000-4000-8000-00000000000c';
  c_c  constant uuid := 'ee000000-0000-4000-8000-00000000000e';
  c_rh constant uuid := 'ee000000-0000-4000-8000-00000000000f';
  c_hs constant uuid := 'ee000000-0000-4000-8000-00000000001a';
  c_sub constant uuid := 'ee000000-0000-4000-8000-0000000002a2';
  q constant text := 'SELECT count(*) FROM public.hse_vital_signs';
  v text; n bigint; v_id uuid := gen_random_uuid(); n_before bigint;
BEGIN
  -- El técnico A registra signos vitales en su entrega
  v := pg_temp.as_user(format($q$INSERT INTO public.hse_vital_signs (id, submission_id, person_name, systolic, diastolic, heart_rate, temperature_c, spo2)
        VALUES (%L, %L, 'Persona A', 120, 80, 75, 36.5, 97)$q$, v_id, c_sub), c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: el técnico A debía poder insertar (SQLSTATE %)', v; END IF;
  IF (SELECT count(*) FROM public.hse_vital_signs WHERE id = v_id) <> 1 THEN
    RAISE EXCEPTION 'hse_vital_signs_privacidad: el renglón no quedó guardado';
  END IF;

  n := pg_temp.count_as(q, c_a, 'tec.a.hse@example.com');
  IF n <> 0 THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: el técnico A (creador) veía % renglones', n; END IF;
  n := pg_temp.count_as(q, c_c, 'tec.c.hse@example.com');
  IF n <> 0 THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: el técnico C del mismo proyecto veía % renglones', n; END IF;
  n := pg_temp.count_as(q, c_s, 'staff.hse@example.com');
  IF n <> 0 THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: staff administrativo sin permiso de salud veía % renglones', n; END IF;
  n := pg_temp.count_as(q, c_rh, 'rh.hse@example.com');
  IF n < 1 THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: RH (sub_role hr) debía ver el renglón y vio %', n; END IF;

  -- HSE: se agrega a la lista como postgres
  INSERT INTO private.hse_health_readers (user_id, note) VALUES (c_hs, 'prueba');
  n := pg_temp.count_as(q, c_hs, 'hse.hse@example.com');
  IF n < 1 THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: HSE (hse_health_readers) debía ver el renglón y vio %', n; END IF;
  -- La lista no es accesible a authenticated
  v := pg_temp.as_user('SELECT count(*) FROM private.hse_health_readers', c_hs, 'hse.hse@example.com');
  IF v IS NULL THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: authenticated no debía poder leer private.hse_health_readers'; END IF;

  -- El técnico B, de otro proyecto, no puede insertar en esa entrega
  v := pg_temp.as_user(format($q$INSERT INTO public.hse_vital_signs (id, submission_id, person_name) VALUES (gen_random_uuid(), %L, 'Intruso')$q$, c_sub),
                       c_b, 'tec.b.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'hse_vital_signs_privacidad: el técnico B debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;

  -- El técnico A no puede corregir un renglón ya enviado (no lo ve: 0 filas)
  SELECT count(*) INTO n_before FROM public.hse_vital_signs WHERE person_name = 'Persona A' AND systolic = 120;
  v := pg_temp.as_user(format($q$UPDATE public.hse_vital_signs SET systolic = 100 WHERE id = %L$q$, v_id), c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_vital_signs_privacidad: UPDATE del técnico A debía afectar 0 filas sin error (SQLSTATE %)', v; END IF;
  IF (SELECT systolic FROM public.hse_vital_signs WHERE id = v_id) <> 120 THEN
    RAISE EXCEPTION 'hse_vital_signs_privacidad: el técnico A pudo modificar un renglón enviado';
  END IF;
  RAISE NOTICE 'OK hse_vital_signs_privacidad';
END $$;

-- ---------- 5) hse_detalle_reenvio ----------
DO $$
DECLARE
  c_a constant uuid := 'ee000000-0000-4000-8000-00000000000a';
  c_sub constant uuid := 'ee000000-0000-4000-8000-0000000002a2';
  v_vs uuid := gen_random_uuid();
  v_ca uuid := gen_random_uuid();
  v text; i int; n_vs bigint; n_ca bigint;
BEGIN
  FOR i IN 1..2 LOOP
    -- Signos vitales: INSERT simple (el técnico no lee, y ON CONFLICT exigiría SELECT); el trigger descarta el id ya enviado.
    v := pg_temp.as_user(format($q$INSERT INTO public.hse_vital_signs (id, submission_id, person_name, systolic) VALUES (%L, %L, 'Reenvío', 120)$q$,
          v_vs, c_sub), c_a, 'tec.a.hse@example.com');
    IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_detalle_reenvio: reenvío % de signos vitales dio %', i, v; END IF;
    -- Item sin respuesta previa en esa entrega (el bloque 2 contestó a1..a3 y a4..a6 solo con texto; a1 de 02a1 es del bloque 1)
    v := pg_temp.as_user(format($q$INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state) VALUES (%L, %L, 'ee000000-0000-4000-8000-0000000001a2', 'B')
          ON CONFLICT (id) DO NOTHING$q$, v_ca, 'ee000000-0000-4000-8000-0000000002b1'), c_a, 'tec.a.hse@example.com');
    IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_detalle_reenvio: reenvío % de respuestas dio %', i, v; END IF;
  END LOOP;
  SELECT count(*) INTO n_vs FROM public.hse_vital_signs WHERE id = v_vs;
  SELECT count(*) INTO n_ca FROM public.hse_checklist_answers WHERE id = v_ca;
  IF n_vs <> 1 OR n_ca <> 1 THEN RAISE EXCEPTION 'hse_detalle_reenvio: filas signos=% (1) respuestas=% (1)', n_vs, n_ca; END IF;
  -- Documenta el límite: ON CONFLICT DO NOTHING sobre signos vitales da 42501 al técnico (PostgreSQL exige SELECT), por eso no se usa.
  v := pg_temp.as_user(format($q$INSERT INTO public.hse_vital_signs (id, submission_id, person_name) VALUES (%L, %L, 'Reenvío')
        ON CONFLICT (id) DO NOTHING$q$, gen_random_uuid(), c_sub), c_a, 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_detalle_reenvio: ON CONFLICT en signos vitales debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  RAISE NOTICE 'OK hse_detalle_reenvio';
END $$;

-- ---------- 6) hse_detalle_sin_delete ----------
DO $$
DECLARE t text; v text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hse_submission_photos', 'hse_checklist_answers', 'hse_vital_signs', 'hse_safety_talks', 'hse_safety_talk_attendees',
                           'hse_anchor_installations', 'hse_vehicle_inspections', 'hse_extinguisher_inspections', 'hse_rope_inspections',
                           'hse_ppe_replacement_items'] LOOP
    v := pg_temp.as_user(format('DELETE FROM public.%I', t), 'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
    IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_detalle_sin_delete: DELETE en % debía dar 42501 y dio %', t, coalesce(v, 'éxito'); END IF;
    v := pg_temp.as_user(format('DELETE FROM public.%I', t), 'ee000000-0000-4000-8000-00000000000c', 'staff.hse@example.com');
    IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_detalle_sin_delete: DELETE de staff en % debía dar 42501 y dio %', t, coalesce(v, 'éxito'); END IF;
  END LOOP;
  RAISE NOTICE 'OK hse_detalle_sin_delete';
END $$;

-- ---------- 7) hse_answers_plantilla ----------
DO $$
DECLARE v text;
BEGIN
  -- Pregunta de VEHICULO (a1) en una entrega de SIGNOS_VITALES (02a1): 23514.
  v := pg_temp.state_of($q$INSERT INTO public.hse_checklist_answers (id, submission_id, item_id, state)
        VALUES (gen_random_uuid(), 'ee000000-0000-4000-8000-0000000002a1', 'ee000000-0000-4000-8000-0000000001a4', NULL)$q$);
  IF v IS DISTINCT FROM '23514' THEN
    RAISE EXCEPTION 'hse_answers_plantilla: pregunta de otro formato debía dar 23514 y dio %', coalesce(v, 'éxito');
  END IF;
  RAISE NOTICE 'OK hse_answers_plantilla';
END $$;

-- ---------- 8) hse_vital_signs_reenvio_ajeno ----------
DO $$
DECLARE
  c_a constant uuid := 'ee000000-0000-4000-8000-00000000000a';
  c_b constant uuid := 'ee000000-0000-4000-8000-00000000000b';
  v_id uuid := gen_random_uuid();
  v text;
BEGIN
  v := pg_temp.as_user(format($q$INSERT INTO public.hse_vital_signs (id, submission_id, person_name) VALUES (%L, 'ee000000-0000-4000-8000-0000000002a1', 'A')$q$, v_id),
                       c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_vital_signs_reenvio_ajeno: el insert de A dio %', v; END IF;
  -- B (otro proyecto) con el mismo id y la misma entrega, o con una entrega al azar: 42501, sin sondear si el id existe.
  v := pg_temp.as_user(format($q$INSERT INTO public.hse_vital_signs (id, submission_id, person_name) VALUES (%L, 'ee000000-0000-4000-8000-0000000002a1', 'B')$q$, v_id),
                       c_b, 'tec.b.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_vital_signs_reenvio_ajeno: B con id existente debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  v := pg_temp.as_user(format($q$INSERT INTO public.hse_vital_signs (id, submission_id, person_name) VALUES (%L, gen_random_uuid(), 'B')$q$, v_id),
                       c_b, 'tec.b.hse@example.com');
  IF v IS NOT DISTINCT FROM NULL THEN RAISE EXCEPTION 'hse_vital_signs_reenvio_ajeno: B con id existente y entrega ajena no debía tragarse el insert'; END IF;
  RAISE NOTICE 'OK hse_vital_signs_reenvio_ajeno';
END $$;

ROLLBACK;
