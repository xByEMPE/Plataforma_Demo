-- Pruebas de la base HSE (migración 20261217100000_hse_records.sql). Todo se revierte.
-- Corre con RLS real: SET LOCAL ROLE authenticated + request.jwt.claims (nunca como postgres para lo que se prueba).
-- Uso (base prodlike, tras rehearsal.sh + prod_03/04 + la migración; ver docker/local-db/hse_rehearsal.sh):
--   docker exec -i avances-local-db psql -U postgres -d prodlike -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/06_hse_records.sql
-- Cada bloque DO imprime "OK <caso>" o lanza RAISE EXCEPTION.
BEGIN;

-- ---------- Datos de prueba (como postgres, sin sesión) ----------
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated', 'tec.a.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated', 'tec.b.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', 'staff.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000d', 'authenticated', 'authenticated', 'cli.hse@example.com',    '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000e', 'authenticated', 'authenticated', 'tec.c.hse@example.com',  '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000001a', 'authenticated', 'authenticated', 'hse.hse@example.com',    '', now(), '{}', '{}', now(), now())
ON CONFLICT DO NOTHING;

-- staff.hse: management sin estar en la lista HSE (ve todo, no aprueba). hse.hse: management en private.hse_staff (aprueba, anula).
INSERT INTO public.user_profiles (id, email, full_name, role, sub_role, is_active) VALUES
  ('ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com', 'Técnico A HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000b', 'tec.b.hse@example.com', 'Técnico B HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000c', 'staff.hse@example.com', 'Staff HSE',     'management', 'administrative', true),
  ('ee000000-0000-4000-8000-00000000000d', 'cli.hse@example.com',   'Cliente HSE',   'client',     NULL,             true),
  ('ee000000-0000-4000-8000-00000000000e', 'tec.c.hse@example.com', 'Técnico C HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000001a', 'hse.hse@example.com',   'HSE HSE',       'management', 'administrative', true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, sub_role = EXCLUDED.sub_role, is_active = EXCLUDED.is_active;
INSERT INTO private.hse_staff (user_id, note) VALUES ('ee000000-0000-4000-8000-00000000001a', 'prueba') ON CONFLICT DO NOTHING;

-- Proyecto 1 (técnico A, zona México), proyecto 2 (técnico B), proyecto 3 (zona Tijuana, técnico A)
INSERT INTO public.projects (id, name) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'Proyecto HSE 1'),
  ('ee000000-0000-4000-8000-0000000000f2', 'Proyecto HSE 2'),
  ('ee000000-0000-4000-8000-0000000000f3', 'Proyecto HSE 3 Tijuana');
INSERT INTO public.project_access (project_id, user_id, role) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'ee000000-0000-4000-8000-00000000000a', 'technician'),
  ('ee000000-0000-4000-8000-0000000000f1', 'ee000000-0000-4000-8000-00000000000e', 'technician'),
  ('ee000000-0000-4000-8000-0000000000f3', 'ee000000-0000-4000-8000-00000000000a', 'technician'),
  ('ee000000-0000-4000-8000-0000000000f2', 'ee000000-0000-4000-8000-00000000000b', 'technician');
INSERT INTO public.projects_backoffice (id, name) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'Proyecto HSE 1'),
  ('ee000000-0000-4000-8000-0000000000f2', 'Proyecto HSE 2'),
  ('ee000000-0000-4000-8000-0000000000f3', 'Proyecto HSE 3 Tijuana');
UPDATE public.projects_backoffice SET time_zone = 'America/Tijuana' WHERE id = 'ee000000-0000-4000-8000-0000000000f3';

INSERT INTO public.project_teams (id, project_id, name) VALUES
  ('ee000000-0000-4000-8000-0000000000a1', 'ee000000-0000-4000-8000-0000000000f1', 'Equipo 1'),
  ('ee000000-0000-4000-8000-0000000000a2', 'ee000000-0000-4000-8000-0000000000f1', 'Equipo 2'),
  ('ee000000-0000-4000-8000-0000000000a3', 'ee000000-0000-4000-8000-0000000000f3', 'Equipo Tijuana'),
  ('ee000000-0000-4000-8000-0000000000a4', 'ee000000-0000-4000-8000-0000000000f2', 'Equipo B');
INSERT INTO public.collaborators (id, full_name) VALUES
  ('ee000000-0000-4000-8000-0000000000c1', 'Colaborador Uno HSE'),
  ('ee000000-0000-4000-8000-0000000000c2', 'Colaborador Dos HSE');
INSERT INTO public.vehicles (id, license_plate) VALUES ('ee000000-0000-4000-8000-0000000000d1', 'ABC-123');

-- Plantillas de prueba: inactivas y con versión 'TEST' para no chocar con el catálogo real (Task 3).
INSERT INTO public.hse_form_templates (id, code, version, title, frequency, scope, due_day, due_time, active) VALUES
  ('ee000000-0000-4000-8000-0000000000e1', 'VEHICULO',        'TEST', 'T_MENSUAL_EQ',  'MONTHLY',   'TEAM',   6,    NULL,    false),
  ('ee000000-0000-4000-8000-0000000000e2', 'EPP',             'TEST', 'T_MENSUAL_PER', 'MONTHLY',   'PERSON', 6,    NULL,    false),
  ('ee000000-0000-4000-8000-0000000000e3', 'SIGNOS_VITALES',  'TEST', 'T_DIARIO',      'DAILY',     'TEAM',   NULL, '20:00', false),
  ('ee000000-0000-4000-8000-0000000000e4', 'CABECERA',        'TEST', 'T_TORRE',       'PER_TOWER', 'TEAM',   NULL, '20:00', false),
  ('ee000000-0000-4000-8000-0000000000e5', 'REEMPLAZO_EPP',   'TEST', 'T_DEMANDA',     'ON_DEMAND', 'PERSON', NULL, NULL,    false),
  ('ee000000-0000-4000-8000-0000000000e6', 'PT',              'TEST', 'T_PT',          'DAILY',     'TEAM',   NULL, '20:00', false),
  ('ee000000-0000-4000-8000-0000000000e7', 'LOTO',            'TEST', 'T_LOTO',        'PER_TOWER', 'TEAM',   NULL, '20:00', false);

-- Id de un artículo según el contrato de hse_assets: UUIDv5(ns, 'hse-asset|' || kind || '|' || code normalizado).
-- SECURITY DEFINER: authenticated no tiene USAGE en el esquema extensions (digest) y la usan bloques que corren como técnico.
CREATE FUNCTION pg_temp.aid(p_code text, p_kind text DEFAULT 'EXTINTOR') RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT private.uuid_v5('0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36',
                         'hse-asset|' || p_kind || '|' || upper(regexp_replace(p_code, '[[:space:]-]', '', 'g')));
$f$;

INSERT INTO public.hse_assets (id, kind, code)
SELECT pg_temp.aid(c), 'EXTINTOR', c
FROM unnest(ARRAY['EXT-001', 'EXT-002', 'EXT-003', 'EXT-004', 'EXT-005', 'EXT-006', 'EXT-007', 'EXT-008',
                  'EXT-009', 'EXT-010', 'EXT-011']) AS c;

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

-- Inserta una entrega (con la sesión actual) con los datos mínimos; devuelve su id.
CREATE FUNCTION pg_temp.ins(
  p_tpl uuid, p_project uuid, p_captured timestamptz,
  p_team uuid DEFAULT NULL, p_period date DEFAULT NULL, p_asset uuid DEFAULT NULL,
  p_reason text DEFAULT NULL, p_report_date date DEFAULT NULL, p_turbine uuid DEFAULT NULL, p_collab uuid DEFAULT NULL,
  p_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := coalesce(p_id, gen_random_uuid());
BEGIN
  INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, collaborator_id, report_date, turbine_id, period, asset_id,
                                      reason, submitted_by, signer_name, captured_at, capture_elapsed_ms, capture_boot_count)
  VALUES (v_id, p_tpl, p_project, p_team, p_collab, p_report_date, p_turbine, p_period, p_asset,
          p_reason, 'ee000000-0000-4000-8000-00000000000a', 'Firmante', p_captured, 1000, 1);
  RETURN v_id;
END $f$;

-- ---------- 1) hse_uuid_v5_rfc ----------
DO $$
BEGIN
  IF private.uuid_v5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'python.org') IS DISTINCT FROM '886313e1-3b8a-5372-9b90-0c9aee199e5d'::uuid THEN
    RAISE EXCEPTION 'hse_uuid_v5_rfc: uuid_v5 dio % (RFC 4122: 886313e1-3b8a-5372-9b90-0c9aee199e5d)',
      private.uuid_v5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'python.org');
  END IF;
  RAISE NOTICE 'OK hse_uuid_v5_rfc';
END $$;

-- ---------- 2) hse_asset_code_normalizado ----------
DO $$
DECLARE v text; v_id uuid;
BEGIN
  -- Sin id: el trigger lo calcula (mismo id en dos teléfonos para 'abc-12 3' y 'ABC123').
  INSERT INTO public.hse_assets (kind, code) VALUES ('VEHICULO', 'abc-12 3')
  RETURNING code_normalized, id INTO v, v_id;
  IF v IS DISTINCT FROM 'ABC123' OR v_id IS DISTINCT FROM pg_temp.aid('ABC123', 'VEHICULO') THEN
    RAISE EXCEPTION 'hse_asset_code_normalizado: code_normalized = % (esperado ABC123), id = %', v, v_id;
  END IF;
  BEGIN
    INSERT INTO public.hse_assets (kind, code) VALUES ('VEHICULO', 'ABC123');
    RAISE EXCEPTION 'hse_asset_code_normalizado: el segundo artículo ABC123 debía fallar por unique_violation';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RAISE NOTICE 'OK hse_asset_code_normalizado';
END $$;

-- ---------- 3) hse_campos_por_frecuencia ----------
DO $$
DECLARE
  v text;
  c_p1 constant text := 'ee000000-0000-4000-8000-0000000000f1';
  c_a  constant text := 'ee000000-0000-4000-8000-00000000000a';
  c_t1 constant text := 'ee000000-0000-4000-8000-0000000000a1';
  c_ex constant text := pg_temp.aid('EXT-001');
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('mensual equipo sin period',      format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', %L, now(), %L, NULL, %L)$q$, c_p1, c_t1, c_ex)),
    ('mensual equipo sin asset_id',    format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', %L, now(), %L, '2026-12-01')$q$, c_p1, c_t1)),
    ('diario sin report_date',         format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', %L, now(), %L)$q$, c_p1, c_t1)),
    ('torre sin turbine_id',           format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e4', %L, now(), %L, NULL, NULL, NULL, '2026-12-03')$q$, c_p1, c_t1)),
    ('mensual persona sin collaborator', format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e2', %L, now(), %L, '2026-12-01')$q$, c_p1, c_t1)),
    ('mensual persona sin team_id',    format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e2', %L, now(), NULL, '2026-12-01', NULL, NULL, NULL, NULL, 'ee000000-0000-4000-8000-0000000000c1')$q$, c_p1)),
    ('period no es día 1',             format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', %L, now(), %L, '2026-12-02', %L)$q$, c_p1, c_t1, c_ex))
  ) AS t(caso, sql) LOOP
    v := pg_temp.as_user(r.sql, c_a::uuid, 'tec.a.hse@example.com');
    IF v IS DISTINCT FROM '23514' THEN
      RAISE EXCEPTION 'hse_campos_por_frecuencia: "%" debía dar 23514 y dio %', r.caso, coalesce(v, 'éxito');
    END IF;
  END LOOP;
  RAISE NOTICE 'OK hse_campos_por_frecuencia';
END $$;

-- ---------- 4) hse_late_due_day ----------
DO $$
DECLARE v_id uuid; v boolean;
BEGIN
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-06 23:00-06',
                      'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', pg_temp.aid('EXT-001'));
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_due_day: 6-dic 23:00 México debía ser a tiempo (is_late=%)', v; END IF;

  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-07 00:10-06',
                      'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', pg_temp.aid('EXT-002'));
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_due_day: 7-dic 00:10 México debía ser retardo (is_late=%)', v; END IF;
  RAISE NOTICE 'OK hse_late_due_day';
END $$;

-- ---------- 5) hse_late_uses_project_zone ----------
DO $$
DECLARE v_id uuid; v boolean;
BEGIN
  -- 2026-12-07 07:30Z = 6-dic 23:30 en Tijuana (UTC-8): a tiempo aunque en UTC ya sea día 7.
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f3', '2026-12-07 07:30Z',
                      'ee000000-0000-4000-8000-0000000000a3', '2026-12-01', pg_temp.aid('EXT-001'));
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_uses_project_zone: debía contar la zona del proyecto (is_late=%)', v; END IF;
  BEGIN
    UPDATE public.projects_backoffice SET time_zone = 'Marte/Olimpo' WHERE id = 'ee000000-0000-4000-8000-0000000000f1';
    RAISE EXCEPTION 'hse_late_uses_project_zone: time_zone inválido debía fallar por CHECK';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK hse_late_uses_project_zone';
END $$;

-- ---------- 6) hse_late_solo_mensual (ahora: corte diario 20:00 local; bajo demanda nunca) ----------
DO $$
DECLARE v_id uuid; v boolean;
BEGIN
  -- México (UTC-6): mismo report_date, 19:59 local a tiempo, 20:01 local retardo.
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-20 19:59-06',
                      'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-20');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_solo_mensual: diario capturado 19:59 local debía ser a tiempo (is_late=%)', v; END IF;

  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-20 20:01-06',
                      'ee000000-0000-4000-8000-0000000000a2', NULL, NULL, NULL, '2026-12-20');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_solo_mensual: diario capturado 20:01 local debía ser retardo (is_late=%)', v; END IF;

  -- Tijuana (UTC-8): 2026-12-21 03:30Z = 20-dic 19:30 local (a tiempo, aunque en UTC ya es el día 21);
  -- 2026-12-21 04:30Z = 20-dic 20:30 local (retardo).
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f3', '2026-12-21 03:30Z',
                      'ee000000-0000-4000-8000-0000000000a3', NULL, NULL, NULL, '2026-12-20');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_solo_mensual: Tijuana 19:30 local debía ser a tiempo (is_late=%)', v; END IF;

  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f3', '2026-12-21 01:30Z',
                      'ee000000-0000-4000-8000-0000000000a3', NULL, NULL, NULL, '2026-12-21');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_solo_mensual: Tijuana, otro report_date, debía calcularse contra su propio día (is_late=%)', v; END IF;

  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f3', '2026-12-21 04:30Z',
                      'ee000000-0000-4000-8000-0000000000a3', NULL, NULL, NULL, '2026-12-20', NULL);
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_solo_mensual: Tijuana 20:30 local debía ser retardo (is_late=%)', v; END IF;

  -- Por torre usa el mismo corte
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e4', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-20 20:30-06',
                      'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-20', gen_random_uuid());
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_solo_mensual: por torre 20:30 local debía ser retardo (is_late=%)', v; END IF;

  -- Bajo demanda: nunca
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e5', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-20 23:00-06',
                      NULL, NULL, NULL, NULL, NULL, NULL, 'ee000000-0000-4000-8000-0000000000c1');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_solo_mensual: bajo demanda nunca tiene retardo (is_late=%)', v; END IF;
  RAISE NOTICE 'OK hse_late_solo_mensual';
END $$;

-- ---------- 6b) hse_late_ingreso ----------
DO $$
DECLARE
  v_id uuid; v boolean;
  c_p1 constant uuid := 'ee000000-0000-4000-8000-0000000000f1';
  c_tm constant uuid := 'ee000000-0000-4000-8000-0000000000e1';
  c_ep constant uuid := 'ee000000-0000-4000-8000-0000000000e2';
  t15 constant uuid := 'ee000000-0000-4000-8000-0000000000a5';
  t03 constant uuid := 'ee000000-0000-4000-8000-0000000000a6';
  tno constant uuid := 'ee000000-0000-4000-8000-0000000000a7';
  tpe constant uuid := 'ee000000-0000-4000-8000-0000000000a8';
  k1 constant uuid := 'ee000000-0000-4000-8000-0000000000c1';
  k2 constant uuid := 'ee000000-0000-4000-8000-0000000000c2';
  k3 constant uuid := 'ee000000-0000-4000-8000-0000000000c3';
  k4 constant uuid := 'ee000000-0000-4000-8000-0000000000c4';
  k5 constant uuid := 'ee000000-0000-4000-8000-0000000000c5';
BEGIN
  -- project_technicians tiene una sola fila por (proyecto, colaborador): un colaborador por caso
  INSERT INTO public.collaborators (id, full_name) VALUES (k3, 'Colaborador Tres HSE'), (k4, 'Colaborador Cuatro HSE'), (k5, 'Colaborador Cinco HSE');
  INSERT INTO public.project_teams (id, project_id, name) VALUES
    (t15, c_p1, 'Equipo ingreso 15'), (t03, c_p1, 'Equipo ingreso 03'), (tno, c_p1, 'Equipo sin arranque'), (tpe, c_p1, 'Equipo persona');
  -- Equipo t15: el más temprano es el 15-dic (el otro miembro entró el 20)
  INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, start_date) VALUES
    (c_p1, k1, t15, '2026-12-15'), (c_p1, k3, t15, '2026-12-20'),
    (c_p1, k4, t03, '2026-12-03'),
    (c_p1, k5, tno, NULL),
    (c_p1, k2, tpe, '2026-12-03');

  -- TEAM con arranque el 15: captura el 15 a tiempo, el 16 retardo
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-15 10:00-06', t15, '2026-12-01', pg_temp.aid('EXT-005'), 'INGRESO');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_ingreso: equipo con arranque 15, captura 15 debía ser a tiempo (is_late=%)', v; END IF;
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-16 10:00-06', t15, '2026-12-01', pg_temp.aid('EXT-006'), 'INGRESO');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_ingreso: equipo con arranque 15, captura 16 debía ser retardo (is_late=%)', v; END IF;

  -- El arranque solo amplía el plazo con reason INGRESO: la misma captura del 15 como RUTINARIA es retardo
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-15 10:00-06', t15, '2026-12-01', pg_temp.aid('EXT-007'), 'RUTINARIA');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_ingreso: RUTINARIA no usa el arranque (is_late=%)', v; END IF;

  -- Arranque el 3: rige el día 6 (el 6 a tiempo, el 7 retardo)
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-06 20:00-06', t03, '2026-12-01', pg_temp.aid('EXT-005'), 'INGRESO');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_ingreso: arranque 3, captura 6 debía ser a tiempo (is_late=%)', v; END IF;
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-07 09:00-06', t03, '2026-12-01', pg_temp.aid('EXT-006'), 'INGRESO');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_ingreso: arranque 3, captura 7 debía ser retardo (is_late=%)', v; END IF;

  -- Sin fecha de arranque: día 6
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-06 20:00-06', tno, '2026-12-01', pg_temp.aid('EXT-005'), 'INGRESO');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_ingreso: sin arranque, captura 6 debía ser a tiempo (is_late=%)', v; END IF;
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-07 09:00-06', tno, '2026-12-01', pg_temp.aid('EXT-006'), 'INGRESO');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_ingreso: sin arranque, captura 7 debía ser retardo (is_late=%)', v; END IF;

  -- Arranque de otro mes (noviembre): no cuenta, rige el día 6
  UPDATE public.project_technicians SET start_date = '2026-11-20' WHERE team_id = t03;
  v_id := pg_temp.ins(c_tm, c_p1, '2026-12-16 09:00-06', t03, '2026-12-01', pg_temp.aid('EXT-007'), 'INGRESO');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_ingreso: arranque de otro mes no amplía el plazo (is_late=%)', v; END IF;

  -- PERSON (EPP): usa el start_date del propio colaborador en el proyecto, no el del equipo.
  -- k1 (arranque 15): captura 15 a tiempo, 16 retardo (la segunda queda DUPLICADA, pero is_late se calcula igual)
  v_id := pg_temp.ins(c_ep, c_p1, '2026-12-15 10:00-06', t15, '2026-12-01', NULL, 'INGRESO', NULL, NULL, k1);
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_ingreso: persona con arranque 15, captura 15 debía ser a tiempo (is_late=%)', v; END IF;
  v_id := pg_temp.ins(c_ep, c_p1, '2026-12-16 10:00-06', t15, '2026-12-01', NULL, 'INGRESO', NULL, NULL, k1);
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_ingreso: persona con arranque 15, captura 16 debía ser retardo (is_late=%)', v; END IF;
  -- k2 (arranque 3): día 6
  v_id := pg_temp.ins(c_ep, c_p1, '2026-12-07 10:00-06', tpe, '2026-12-01', NULL, 'INGRESO', NULL, NULL, k2);
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_ingreso: persona con arranque 3, captura 7 debía ser retardo (is_late=%)', v; END IF;
  RAISE NOTICE 'OK hse_late_ingreso';
END $$;

-- ---------- 7) hse_duplicate_earliest_wins ----------
DO $$
DECLARE a uuid; b uuid; c uuid; n int; sa text; sb text; sc text;
BEGIN
  -- Mismo equipo, periodo y artículo (extintor 3); mes distinto al de los otros bloques no hace falta: el artículo es propio.
  a := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-003'));
  b := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 09:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-003'));
  c := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 11:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-003'));
  SELECT status INTO sa FROM public.hse_submissions WHERE id = a;
  SELECT status INTO sb FROM public.hse_submissions WHERE id = b;
  SELECT status INTO sc FROM public.hse_submissions WHERE id = c;
  IF sb IS DISTINCT FROM 'ENTREGADA' OR sa IS DISTINCT FROM 'DUPLICADA' OR sc IS DISTINCT FROM 'DUPLICADA' THEN
    RAISE EXCEPTION 'hse_duplicate_earliest_wins: 10:00=% (DUPLICADA), 09:00=% (ENTREGADA), 11:00=% (DUPLICADA)', sa, sb, sc;
  END IF;
  SELECT count(*) INTO n FROM public.hse_submissions WHERE id IN (a, b, c);
  IF n <> 3 THEN RAISE EXCEPTION 'hse_duplicate_earliest_wins: se perdieron entregas (count=%)', n; END IF;
  RAISE NOTICE 'OK hse_duplicate_earliest_wins';
END $$;

-- ---------- 8) hse_extraordinaria_no_cierra ----------
DO $$
DECLARE a uuid; x uuid; sa text; sx text; k text;
BEGIN
  a := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-02 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-004'), 'RUTINARIA');
  x := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-09 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-004'), 'EXTRAORDINARIA');
  SELECT status INTO sa FROM public.hse_submissions WHERE id = a;
  SELECT status, dedupe_key INTO sx, k FROM public.hse_submissions WHERE id = x;
  IF sa IS DISTINCT FROM 'ENTREGADA' OR sx IS DISTINCT FROM 'ENTREGADA' OR k IS NOT NULL THEN
    RAISE EXCEPTION 'hse_extraordinaria_no_cierra: rutinaria=% extraordinaria=% dedupe_key=%', sa, sx, k;
  END IF;
  RAISE NOTICE 'OK hse_extraordinaria_no_cierra';
END $$;

-- ---------- 9) hse_clock_suspect_futuro ----------
DO $$
DECLARE a uuid; b uuid; va boolean; vb boolean;
BEGIN
  a := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', now() + interval '1 hour',
                   'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-11');
  -- report_date = hoy en la zona del proyecto: una captura a menos de un día de su fecha no es sospechosa.
  b := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', now() - interval '1 hour',
                   'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, (now() AT TIME ZONE 'America/Mexico_City')::date);
  SELECT clock_suspect INTO va FROM public.hse_submissions WHERE id = a;
  SELECT clock_suspect INTO vb FROM public.hse_submissions WHERE id = b;
  IF va IS DISTINCT FROM true OR vb IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'hse_clock_suspect_futuro: futuro=% (true) pasado=% (false)', va, vb;
  END IF;
  RAISE NOTICE 'OK hse_clock_suspect_futuro';
END $$;

-- ---------- 10) hse_rls_submissions ----------
DO $$
DECLARE
  c_a  constant uuid := 'ee000000-0000-4000-8000-00000000000a';
  c_b  constant uuid := 'ee000000-0000-4000-8000-00000000000b';
  c_s  constant uuid := 'ee000000-0000-4000-8000-00000000000c';
  c_h  constant uuid := 'ee000000-0000-4000-8000-00000000001a';
  v text; n bigint; n_all bigint; v_dem uuid;
BEGIN
  v := pg_temp.as_user($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', now(),
        'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', pg_temp.aid('EXT-005'))$q$, c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_rls_submissions: el técnico A debía poder insertar en su proyecto (SQLSTATE %)', v; END IF;

  v := pg_temp.as_user($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', now(),
        'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', pg_temp.aid('EXT-006'))$q$, c_b, 'tec.b.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'hse_rls_submissions: el técnico B insertando en otro proyecto debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;

  n := pg_temp.count_as('SELECT count(*) FROM public.hse_submissions', c_b, 'tec.b.hse@example.com');
  IF n <> 0 THEN RAISE EXCEPTION 'hse_rls_submissions: el técnico B veía % entregas de otro proyecto', n; END IF;

  SELECT count(*) INTO n_all FROM public.hse_submissions;
  n := pg_temp.count_as('SELECT count(*) FROM public.hse_submissions', c_s, 'staff.hse@example.com');
  IF n <> n_all OR n = 0 THEN RAISE EXCEPTION 'hse_rls_submissions: staff veía % de % entregas', n, n_all; END IF;

  v := pg_temp.as_user('DELETE FROM public.hse_submissions', c_a, 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'hse_rls_submissions: DELETE como authenticated debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;
  v := pg_temp.as_user('DELETE FROM public.hse_submissions', c_s, 'staff.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'hse_rls_submissions: DELETE de staff debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;

  -- Aprobar/rechazar es solo de HSE (private.hse_is_hse_staff): se prueba con una solicitud ON_DEMAND, que entra PENDIENTE.
  -- El técnico A (con acceso al proyecto) no puede; el usuario HSE sí, y queda como verified_by (management sin HSE: bloque 23).
  v_dem := pg_temp.ins('ee000000-0000-4000-8000-0000000000e5', 'ee000000-0000-4000-8000-0000000000f1', now(),
                       NULL, NULL, NULL, NULL, NULL, NULL, 'ee000000-0000-4000-8000-0000000000c1');
  IF (SELECT status FROM public.hse_submissions WHERE id = v_dem) IS DISTINCT FROM 'PENDIENTE' THEN
    RAISE EXCEPTION 'hse_rls_submissions: la solicitud ON_DEMAND debía entrar PENDIENTE';
  END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET status = ''APROBADA'' WHERE id = %L', v_dem), c_a, 'tec.a.hse@example.com');
  IF (SELECT status FROM public.hse_submissions WHERE id = v_dem) = 'APROBADA' THEN
    RAISE EXCEPTION 'hse_rls_submissions: el técnico A no debía poder aprobar (SQLSTATE %)', coalesce(v, 'éxito');
  END IF;
  IF v IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'hse_rls_submissions: aprobar como técnico A debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET status = ''APROBADA'' WHERE id = %L', v_dem), c_h, 'hse.hse@example.com');
  IF v IS NOT NULL OR (SELECT status FROM public.hse_submissions WHERE id = v_dem) IS DISTINCT FROM 'APROBADA'
     OR (SELECT verified_by FROM public.hse_submissions WHERE id = v_dem) IS DISTINCT FROM c_h THEN
    RAISE EXCEPTION 'hse_rls_submissions: HSE debía poder aprobar y quedar como verified_by (SQLSTATE %)', coalesce(v, 'éxito');
  END IF;
  RAISE NOTICE 'OK hse_rls_submissions';
END $$;

-- ---------- 11) hse_team_de_otro_proyecto ----------
DO $$
DECLARE v text; v_p2 uuid; s text;
BEGIN
  -- Entrega ENTREGADA del equipo B (proyecto 2), capturada a las 10:00.
  v_p2 := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f2', '2026-12-04 10:00-06',
                      'ee000000-0000-4000-8000-0000000000a4', '2026-12-01', pg_temp.aid('EXT-007'));
  -- El técnico A escribe en su proyecto 1 pero con el equipo de otro proyecto y una captura más temprana.
  v := pg_temp.as_user($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-04 09:00-06',
        'ee000000-0000-4000-8000-0000000000a4', '2026-12-01', pg_temp.aid('EXT-007'))$q$,
        'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '23514' THEN
    RAISE EXCEPTION 'hse_team_de_otro_proyecto: equipo de otro proyecto debía dar 23514 y dio %', coalesce(v, 'éxito');
  END IF;
  SELECT status INTO s FROM public.hse_submissions WHERE id = v_p2;
  IF s IS DISTINCT FROM 'ENTREGADA' THEN
    RAISE EXCEPTION 'hse_team_de_otro_proyecto: la entrega del otro proyecto quedó % (esperada ENTREGADA)', s;
  END IF;
  RAISE NOTICE 'OK hse_team_de_otro_proyecto';
END $$;

-- ---------- 12) hse_update_restringido ----------
DO $$
DECLARE
  c_a constant uuid := 'ee000000-0000-4000-8000-00000000000a';
  c_h constant uuid := 'ee000000-0000-4000-8000-00000000001a';
  v text; r uuid; v_dem uuid; rec record;
BEGIN
  -- Fila del técnico A (created_by = A) con reloj sospechoso (captura en el futuro).
  r := gen_random_uuid();
  v := pg_temp.as_user(format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
        now() + interval '2 hours', 'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-14', NULL, NULL, %L)$q$, r),
        c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_update_restringido: el técnico A debía poder insertar (SQLSTATE %)', v; END IF;
  IF NOT (SELECT clock_suspect FROM public.hse_submissions WHERE id = r) THEN
    RAISE EXCEPTION 'hse_update_restringido: la fila de prueba debía nacer con clock_suspect';
  END IF;

  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET clock_suspect = false WHERE id = %L', r), c_a, 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_update_restringido: apagar clock_suspect debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET captured_at = now() - interval ''1 day'' WHERE id = %L', r), c_a, 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_update_restringido: cambiar captured_at debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET voided = true, voided_at = now() WHERE id = %L', r), c_a, 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_update_restringido: anular debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;

  -- Sí puede corregir comentarios y firma.
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET comments = ''corregido'', signature_path = ''signatures/x.png'' WHERE id = %L', r), c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_update_restringido: editar comments/signature_path debía poder (SQLSTATE %)', v; END IF;
  SELECT comments, signature_path, clock_suspect INTO rec FROM public.hse_submissions WHERE id = r;
  IF rec.comments IS DISTINCT FROM 'corregido' OR rec.signature_path IS DISTINCT FROM 'signatures/x.png' OR NOT rec.clock_suspect THEN
    RAISE EXCEPTION 'hse_update_restringido: la edición permitida no se guardó bien (%)', rec;
  END IF;

  -- No reabre una solicitud ya aprobada (la aprueba el servidor sin sesión: staff real se prueba abajo).
  v_dem := pg_temp.ins('ee000000-0000-4000-8000-0000000000e5', 'ee000000-0000-4000-8000-0000000000f1', now(),
                       NULL, NULL, NULL, NULL, NULL, NULL, 'ee000000-0000-4000-8000-0000000000c2');
  UPDATE public.hse_submissions SET status = 'APROBADA' WHERE id = v_dem;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET status = ''PENDIENTE'' WHERE id = %L', v_dem), c_a, 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '42501' OR (SELECT status FROM public.hse_submissions WHERE id = v_dem) <> 'APROBADA' THEN
    RAISE EXCEPTION 'hse_update_restringido: reabrir una APROBADA debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;

  -- INSERT con verified_by falsificado: queda NULL.
  v := pg_temp.as_user($q$INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, report_date, submitted_by, signer_name,
        captured_at, capture_elapsed_ms, capture_boot_count, verified_by, verified_at)
        VALUES ('ee000000-0000-4000-8000-0000000000f9', 'ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
        'ee000000-0000-4000-8000-0000000000a1', '2026-12-15', 'ee000000-0000-4000-8000-00000000000a', 'Firmante', now(), 1, 1,
        'ee000000-0000-4000-8000-00000000000c', now())$q$, c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_update_restringido: el INSERT con verified_by debía aceptarse limpiándolo (SQLSTATE %)', v; END IF;
  IF (SELECT verified_by FROM public.hse_submissions WHERE id = 'ee000000-0000-4000-8000-0000000000f9') IS NOT NULL
     OR (SELECT verified_at FROM public.hse_submissions WHERE id = 'ee000000-0000-4000-8000-0000000000f9') IS NOT NULL THEN
    RAISE EXCEPTION 'hse_update_restringido: verified_by/verified_at falsificados en el INSERT debían quedar NULL';
  END IF;

  -- HSE sí anula, y queda quién y cuándo.
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET voided = true WHERE id = %L', r), c_h, 'hse.hse@example.com');
  SELECT voided, voided_by, voided_at INTO rec FROM public.hse_submissions WHERE id = r;
  IF v IS NOT NULL OR NOT rec.voided OR rec.voided_by IS DISTINCT FROM c_h OR rec.voided_at IS NULL THEN
    RAISE EXCEPTION 'hse_update_restringido: HSE debía anular con voided_by/voided_at (SQLSTATE %, %)', coalesce(v, 'éxito'), rec;
  END IF;
  RAISE NOTICE 'OK hse_update_restringido';
END $$;

-- ---------- 13) hse_on_conflict_reintento ----------
DO $$
DECLARE a uuid; b uuid; sa text; sb text; n bigint;
BEGIN
  a := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-008'));
  b := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 09:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-008'));
  -- La app reenvía A (ya DUPLICADA): no debe pasar nada.
  INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, period, asset_id, submitted_by, signer_name,
                                      captured_at, capture_elapsed_ms, capture_boot_count)
  VALUES (a, 'ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', 'ee000000-0000-4000-8000-0000000000a2',
          '2026-12-01', pg_temp.aid('EXT-008'), 'ee000000-0000-4000-8000-00000000000a', 'Firmante',
          '2026-12-03 10:00-06', 1000, 1)
  ON CONFLICT (id) DO NOTHING;
  SELECT status INTO sa FROM public.hse_submissions WHERE id = a;
  SELECT status INTO sb FROM public.hse_submissions WHERE id = b;
  SELECT count(*) INTO n FROM public.hse_submissions WHERE asset_id = pg_temp.aid('EXT-008');
  IF sa IS DISTINCT FROM 'DUPLICADA' OR sb IS DISTINCT FROM 'ENTREGADA' OR n <> 2 THEN
    RAISE EXCEPTION 'hse_on_conflict_reintento: A=% (DUPLICADA) B=% (ENTREGADA) filas=% (2)', sa, sb, n;
  END IF;
  RAISE NOTICE 'OK hse_on_conflict_reintento';
END $$;

-- ---------- 14) hse_asset_insert_solo_equipo ----------
DO $$
DECLARE v text;
BEGIN
  v := pg_temp.as_user($q$INSERT INTO public.hse_assets (kind, code) VALUES ('CUERDA', 'CUERDA-CLI')$q$,
                       'ee000000-0000-4000-8000-00000000000d', 'cli.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'hse_asset_insert_solo_equipo: un cliente insertando artículo debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;
  v := pg_temp.as_user($q$INSERT INTO public.hse_assets (kind, code) VALUES ('CUERDA', 'CUERDA-TEC')$q$,
                       'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'hse_asset_insert_solo_equipo: el técnico A debía poder insertar un artículo (SQLSTATE %)', v;
  END IF;
  RAISE NOTICE 'OK hse_asset_insert_solo_equipo';
END $$;

-- ---------- 15) hse_flag_forjado ----------
DO $$
DECLARE v text; r uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); s text;
BEGIN
  -- Dos entregas del técnico A con la misma llave: r ENTREGADA (10:00), r2 DUPLICADA (11:00).
  v := pg_temp.as_user(format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
        '2026-12-16 10:00-06', 'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-16', NULL, NULL, %L);
        SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
        '2026-12-16 11:00-06', 'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-16', NULL, NULL, %L)$q$, r, r2),
        'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_flag_forjado: los inserts del técnico A dieron %', v; END IF;
  -- Un técnico fija la bandera interna a mano y baja su propia entrega a DUPLICADA: no debe poder.
  v := pg_temp.as_user(format($q$SELECT set_config('hse.demoting', 'on', true);
        UPDATE public.hse_submissions SET status = 'DUPLICADA', comments = 'x', voided = true WHERE id = %L$q$, r),
        'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  PERFORM set_config('hse.demoting', 'off', true);
  SELECT status INTO s FROM public.hse_submissions WHERE id = r;
  IF v IS DISTINCT FROM '42501' OR s IS DISTINCT FROM 'ENTREGADA' THEN
    RAISE EXCEPTION 'hse_flag_forjado: bandera forjada debía dar 42501 y dejar ENTREGADA; dio % y status %', coalesce(v, 'éxito'), s;
  END IF;
  -- Tampoco puede subir su DUPLICADA a ENTREGADA con la bandera (la promoción interna exige profundidad de trigger > 1).
  v := pg_temp.as_user(format($q$SELECT set_config('hse.demoting', 'on', true);
        UPDATE public.hse_submissions SET status = 'ENTREGADA' WHERE id = %L$q$, r2),
        'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  PERFORM set_config('hse.demoting', 'off', true);
  SELECT status INTO s FROM public.hse_submissions WHERE id = r2;
  IF v IS DISTINCT FROM '42501' OR s IS DISTINCT FROM 'DUPLICADA' THEN
    RAISE EXCEPTION 'hse_flag_forjado: promoción forjada debía dar 42501 y dejar DUPLICADA; dio % y status %', coalesce(v, 'éxito'), s;
  END IF;
  RAISE NOTICE 'OK hse_flag_forjado';
END $$;

-- ---------- 16) hse_epp_llave_por_proyecto (I1) ----------
DO $$
DECLARE v text; a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); sa text; sb text;
BEGIN
  -- El mismo colaborador C1 en dos proyectos: el EPP del proyecto 2 (más temprano) no debe demotar el del proyecto 1.
  v := pg_temp.as_user(format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e2', 'ee000000-0000-4000-8000-0000000000f1',
        '2026-12-03 10:00-06', 'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', NULL, NULL, NULL, NULL,
        'ee000000-0000-4000-8000-0000000000c1', %L)$q$, a), 'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_epp_llave_por_proyecto: EPP de A dio %', v; END IF;
  v := pg_temp.as_user(format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e2', 'ee000000-0000-4000-8000-0000000000f2',
        '2026-12-03 09:00-06', 'ee000000-0000-4000-8000-0000000000a4', '2026-12-01', NULL, NULL, NULL, NULL,
        'ee000000-0000-4000-8000-0000000000c1', %L)$q$, b), 'ee000000-0000-4000-8000-00000000000b', 'tec.b.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_epp_llave_por_proyecto: EPP de B dio %', v; END IF;
  SELECT status INTO sa FROM public.hse_submissions WHERE id = a;
  SELECT status INTO sb FROM public.hse_submissions WHERE id = b;
  IF sa IS DISTINCT FROM 'ENTREGADA' OR sb IS DISTINCT FROM 'ENTREGADA' THEN
    RAISE EXCEPTION 'hse_epp_llave_por_proyecto: proyecto 1=% proyecto 2=% (ambas ENTREGADA)', sa, sb;
  END IF;
  RAISE NOTICE 'OK hse_epp_llave_por_proyecto';
END $$;

-- ---------- 17) hse_reloj_captura_vieja (I2) ----------
DO $$
DECLARE a uuid; x uuid; ra record; rx record;
BEGIN
  -- Entrega real del día 10 y luego una "capturada" en 2020 para el mismo día: la de 2020 queda sospechosa y DUPLICADA.
  a := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-10 08:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', NULL, NULL, NULL, '2026-12-10');
  x := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', '2020-01-01 08:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', NULL, NULL, NULL, '2026-12-10');
  SELECT status, clock_suspect INTO ra FROM public.hse_submissions WHERE id = a;
  SELECT status, clock_suspect INTO rx FROM public.hse_submissions WHERE id = x;
  IF ra.status IS DISTINCT FROM 'ENTREGADA' OR ra.clock_suspect OR rx.status IS DISTINCT FROM 'DUPLICADA' OR NOT rx.clock_suspect THEN
    RAISE EXCEPTION 'hse_reloj_captura_vieja: real=% (ENTREGADA, no sospechosa) 2020=% (DUPLICADA, sospechosa)', ra, rx;
  END IF;
  RAISE NOTICE 'OK hse_reloj_captura_vieja';
END $$;

-- ---------- 18) hse_periodo_futuro (I2) ----------
DO $$
DECLARE v_next date := (date_trunc('month', now() AT TIME ZONE 'America/Mexico_City') + interval '1 month')::date;
BEGIN
  BEGIN
    PERFORM pg_temp.ins('ee000000-0000-4000-8000-0000000000e2', 'ee000000-0000-4000-8000-0000000000f1', now(),
                        'ee000000-0000-4000-8000-0000000000a1', v_next, NULL, NULL, NULL, NULL, 'ee000000-0000-4000-8000-0000000000c2');
    RAISE EXCEPTION 'hse_periodo_futuro: period % (mes siguiente) debía dar 23514', v_next;
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- El mes en curso sí se acepta.
  PERFORM pg_temp.ins('ee000000-0000-4000-8000-0000000000e2', 'ee000000-0000-4000-8000-0000000000f1', now(),
                      'ee000000-0000-4000-8000-0000000000a1', (v_next - interval '1 month')::date, NULL, NULL, NULL, NULL,
                      'ee000000-0000-4000-8000-0000000000c2');
  RAISE NOTICE 'OK hse_periodo_futuro';
END $$;

-- ---------- 19) hse_reloj_lejos_de_fecha (I2) ----------
DO $$
DECLARE r record; v_id uuid; v boolean;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    -- caso, plantilla, captura, report_date, period, sospechosa esperada
    ('diario 3 días después',     'ee000000-0000-4000-8000-0000000000e3', '2026-12-08 10:00-06'::timestamptz, '2026-12-05'::date, NULL::date,   true),
    ('diario 1 día después',      'ee000000-0000-4000-8000-0000000000e3', '2026-12-07 01:00-06',              '2026-12-06',       NULL,         false),
    ('diario 2 días antes',       'ee000000-0000-4000-8000-0000000000e3', '2026-12-02 10:00-06',              '2026-12-04',       NULL,         true),
    ('mensual antes del periodo', 'ee000000-0000-4000-8000-0000000000e1', '2026-10-25 10:00-06',              NULL,               '2026-11-01', true),
    ('mensual al límite (+31)',   'ee000000-0000-4000-8000-0000000000e1', '2026-12-01 10:00-06',              NULL,               '2026-10-01', false),
    ('mensual pasado el límite',  'ee000000-0000-4000-8000-0000000000e1', '2026-12-02 10:00-06',              NULL,               '2026-09-01', true)
  ) AS t(caso, tpl, cap, rdate, per, esperado) LOOP
    v_id := pg_temp.ins(r.tpl::uuid, 'ee000000-0000-4000-8000-0000000000f1', r.cap, 'ee000000-0000-4000-8000-0000000000a2',
                        r.per, CASE WHEN r.per IS NOT NULL THEN pg_temp.aid('EXT-011') END, NULL, r.rdate);
    SELECT clock_suspect INTO v FROM public.hse_submissions WHERE id = v_id;
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'hse_reloj_lejos_de_fecha: "%" dio clock_suspect=% (esperado %)', r.caso, v, r.esperado;
    END IF;
  END LOOP;
  RAISE NOTICE 'OK hse_reloj_lejos_de_fecha';
END $$;

-- ---------- 20) hse_created_at_servidor (I2) ----------
DO $$
DECLARE v text; v_c timestamptz;
BEGIN
  v := pg_temp.as_user($q$INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, report_date, submitted_by, signer_name,
        captured_at, capture_elapsed_ms, capture_boot_count, created_at, updated_at)
        VALUES ('ee000000-0000-4000-8000-0000000000fa', 'ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
        'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', 'ee000000-0000-4000-8000-00000000000a', 'Firmante', '2026-12-01 10:00-06', 1, 1,
        '2020-01-01', '2020-01-01')$q$, 'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_created_at_servidor: el insert dio %', v; END IF;
  SELECT created_at INTO v_c FROM public.hse_submissions WHERE id = 'ee000000-0000-4000-8000-0000000000fa';
  IF v_c IS DISTINCT FROM now() OR (SELECT updated_at FROM public.hse_submissions WHERE id = 'ee000000-0000-4000-8000-0000000000fa') IS DISTINCT FROM now() THEN
    RAISE EXCEPTION 'hse_created_at_servidor: created_at/updated_at debían ser now() del servidor y created_at es %', v_c;
  END IF;
  RAISE NOTICE 'OK hse_created_at_servidor';
END $$;

-- ---------- 21) hse_asset_id_contrato (I3) ----------
DO $$
DECLARE v text; v_id uuid;
BEGIN
  -- id distinto del UUIDv5 de (kind, code): 23514, también para el técnico.
  v := pg_temp.as_user($q$INSERT INTO public.hse_assets (id, kind, code) VALUES (gen_random_uuid(), 'BOTIQUIN', 'BOT-77')$q$,
                       'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'hse_asset_id_contrato: id falso debía dar 23514 y dio %', coalesce(v, 'éxito'); END IF;
  -- id correcto calculado por el teléfono: se acepta.
  v := pg_temp.as_user($q$INSERT INTO public.hse_assets (id, kind, code) VALUES (pg_temp.aid('bot 77', 'BOTIQUIN'), 'BOTIQUIN', 'bot 77')$q$,
                       'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_asset_id_contrato: id correcto debía aceptarse (SQLSTATE %)', v; END IF;
  -- Sin id: lo llena el trigger.
  INSERT INTO public.hse_assets (kind, code) VALUES ('CUERDA', 'cu-9 9') RETURNING id INTO v_id;
  IF v_id IS DISTINCT FROM pg_temp.aid('CU99', 'CUERDA') THEN
    RAISE EXCEPTION 'hse_asset_id_contrato: id calculado % (esperado %)', v_id, pg_temp.aid('CU99', 'CUERDA');
  END IF;
  -- kind y code no cambian (ni siquiera sin sesión).
  BEGIN
    UPDATE public.hse_assets SET code = 'CU-100' WHERE id = v_id;
    RAISE EXCEPTION 'hse_asset_id_contrato: cambiar code debía dar 23514';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.hse_assets SET kind = 'EXTINTOR' WHERE id = v_id;
    RAISE EXCEPTION 'hse_asset_id_contrato: cambiar kind debía dar 23514';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE public.hse_assets SET description = 'Cuerda 99' WHERE id = v_id;
  RAISE NOTICE 'OK hse_asset_id_contrato';
END $$;

-- ---------- 22) hse_anular_promueve (I4) ----------
DO $$
DECLARE
  c_h constant uuid := 'ee000000-0000-4000-8000-00000000001a';
  e uuid; d0 uuid; d1 uuid; d2 uuid; v text; r record;
BEGIN
  e  := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 09:00-06',
                    'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-010'));
  d1 := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 10:00-06',
                    'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-010'));
  d2 := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 11:00-06',
                    'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-010'));
  -- Captura anterior al periodo: sospechosa; no demota a la ENTREGADA ni gana la promoción aunque sea la más temprana.
  d0 := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-11-20 08:00-06',
                    'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-010'));
  IF (SELECT status FROM public.hse_submissions WHERE id = e) IS DISTINCT FROM 'ENTREGADA'
     OR (SELECT status FROM public.hse_submissions WHERE id = d0) IS DISTINCT FROM 'DUPLICADA' THEN
    RAISE EXCEPTION 'hse_anular_promueve: antes de anular, 09:00 debía ser ENTREGADA y la sospechosa DUPLICADA';
  END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET voided = true WHERE id = %L', e), c_h, 'hse.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_anular_promueve: HSE debía poder anular (SQLSTATE %)', v; END IF;
  SELECT (SELECT status FROM public.hse_submissions WHERE id = d0) AS s0, (SELECT status FROM public.hse_submissions WHERE id = d1) AS s1,
         (SELECT status FROM public.hse_submissions WHERE id = d2) AS s2, (SELECT voided FROM public.hse_submissions WHERE id = e) AS ve
    INTO r;
  IF r.s1 IS DISTINCT FROM 'ENTREGADA' OR r.s0 IS DISTINCT FROM 'DUPLICADA' OR r.s2 IS DISTINCT FROM 'DUPLICADA' OR NOT r.ve THEN
    RAISE EXCEPTION 'hse_anular_promueve: tras anular, 10:00=% (ENTREGADA) sospechosa=% 11:00=% (DUPLICADA) anulada=%', r.s1, r.s0, r.s2, r.ve;
  END IF;
  RAISE NOTICE 'OK hse_anular_promueve';
END $$;

-- ---------- 23) hse_solo_hse_aprueba (Ruling 16) ----------
DO $$
DECLARE
  c_s constant uuid := 'ee000000-0000-4000-8000-00000000000c';
  c_h constant uuid := 'ee000000-0000-4000-8000-00000000001a';
  v text; u text; v_dem uuid;
BEGIN
  v_dem := pg_temp.ins('ee000000-0000-4000-8000-0000000000e5', 'ee000000-0000-4000-8000-0000000000f1', now(),
                       NULL, NULL, NULL, NULL, NULL, NULL, 'ee000000-0000-4000-8000-0000000000c2');
  -- management sin HSE: no aprueba, no rechaza, no anula.
  FOREACH u IN ARRAY ARRAY['status = ''APROBADA''', 'status = ''RECHAZADA''', 'voided = true'] LOOP
    v := pg_temp.as_user(format('UPDATE public.hse_submissions SET %s WHERE id = %L', u, v_dem), c_s, 'staff.hse@example.com');
    IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_solo_hse_aprueba: management sin HSE (%) debía dar 42501 y dio %', u, coalesce(v, 'éxito'); END IF;
  END LOOP;
  IF (SELECT status FROM public.hse_submissions WHERE id = v_dem) <> 'PENDIENTE' OR (SELECT voided FROM public.hse_submissions WHERE id = v_dem) THEN
    RAISE EXCEPTION 'hse_solo_hse_aprueba: la solicitud cambió con management sin HSE';
  END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET status = ''RECHAZADA'' WHERE id = %L', v_dem), c_h, 'hse.hse@example.com');
  IF v IS NOT NULL OR (SELECT verified_by FROM public.hse_submissions WHERE id = v_dem) IS DISTINCT FROM c_h THEN
    RAISE EXCEPTION 'hse_solo_hse_aprueba: HSE debía poder rechazar (SQLSTATE %)', coalesce(v, 'éxito');
  END IF;

  -- Asignación de artículos: solo HSE.
  v := pg_temp.as_user($q$INSERT INTO public.hse_team_assets (id, team_id, asset_id)
        VALUES (gen_random_uuid(), 'ee000000-0000-4000-8000-0000000000a1', pg_temp.aid('EXT-001'))$q$, c_s, 'staff.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_solo_hse_aprueba: management sin HSE asignando artículo debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  v := pg_temp.as_user($q$INSERT INTO public.hse_team_assets (id, team_id, asset_id)
        VALUES ('ee000000-0000-4000-8000-0000000000fb', 'ee000000-0000-4000-8000-0000000000a1', pg_temp.aid('EXT-001'))$q$, c_h, 'hse.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_solo_hse_aprueba: HSE debía poder asignar artículos (SQLSTATE %)', v; END IF;
  v := pg_temp.as_user($q$UPDATE public.hse_team_assets SET valid_to = '2026-12-31' WHERE id = 'ee000000-0000-4000-8000-0000000000fb'$q$, c_s, 'staff.hse@example.com');
  IF (SELECT valid_to FROM public.hse_team_assets WHERE id = 'ee000000-0000-4000-8000-0000000000fb') IS NOT NULL THEN
    RAISE EXCEPTION 'hse_solo_hse_aprueba: management sin HSE modificó una asignación';
  END IF;

  -- Edición de artículos: solo HSE (management sin HSE no ve filas que actualizar).
  v := pg_temp.as_user($q$UPDATE public.hse_assets SET description = 'staff' WHERE code = 'EXT-002'$q$, c_s, 'staff.hse@example.com');
  IF (SELECT description FROM public.hse_assets WHERE code = 'EXT-002') IS NOT DISTINCT FROM 'staff' THEN
    RAISE EXCEPTION 'hse_solo_hse_aprueba: management sin HSE editó un artículo';
  END IF;
  v := pg_temp.as_user($q$UPDATE public.hse_assets SET description = 'hse' WHERE code = 'EXT-002'$q$, c_h, 'hse.hse@example.com');
  IF v IS NOT NULL OR (SELECT description FROM public.hse_assets WHERE code = 'EXT-002') IS DISTINCT FROM 'hse' THEN
    RAISE EXCEPTION 'hse_solo_hse_aprueba: HSE debía poder editar un artículo (SQLSTATE %)', coalesce(v, 'éxito');
  END IF;
  RAISE NOTICE 'OK hse_solo_hse_aprueba';
END $$;

-- ---------- 24) hse_edicion_solo_autor (m1) ----------
DO $$
DECLARE
  c_a constant uuid := 'ee000000-0000-4000-8000-00000000000a';
  c_c constant uuid := 'ee000000-0000-4000-8000-00000000000e';
  c_h constant uuid := 'ee000000-0000-4000-8000-00000000001a';
  r uuid := gen_random_uuid(); v text;
BEGIN
  v := pg_temp.as_user(format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1',
        '2026-12-13 10:00-06', 'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-13', NULL, NULL, %L)$q$, r),
        c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_edicion_solo_autor: insert de A dio %', v; END IF;
  -- El técnico C, del mismo proyecto, no corrige la entrega de A.
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET comments = ''de C'' WHERE id = %L', r), c_c, 'tec.c.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_edicion_solo_autor: C editando la entrega de A debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  -- A sí, mientras no esté anulada.
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET comments = ''de A'' WHERE id = %L', r), c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_edicion_solo_autor: A debía poder corregir su entrega (SQLSTATE %)', v; END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET voided = true WHERE id = %L', r), c_h, 'hse.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_edicion_solo_autor: HSE debía poder anular (SQLSTATE %)', v; END IF;
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET comments = ''tras anular'' WHERE id = %L', r), c_a, 'tec.a.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'hse_edicion_solo_autor: A editando tras la anulación debía dar 42501 y dio %', coalesce(v, 'éxito'); END IF;
  IF (SELECT comments FROM public.hse_submissions WHERE id = r) IS DISTINCT FROM 'de A' THEN
    RAISE EXCEPTION 'hse_edicion_solo_autor: comments quedó %', (SELECT comments FROM public.hse_submissions WHERE id = r);
  END IF;
  RAISE NOTICE 'OK hse_edicion_solo_autor';
END $$;

-- ---------- 25) hse_assets_select_sin_cliente (m3) ----------
DO $$
DECLARE n bigint;
BEGIN
  INSERT INTO public.hse_team_assets (id, team_id, asset_id)
  VALUES ('ee000000-0000-4000-8000-0000000000fc', 'ee000000-0000-4000-8000-0000000000a2', pg_temp.aid('EXT-003'));
  n := pg_temp.count_as('SELECT count(*) FROM public.hse_assets', 'ee000000-0000-4000-8000-00000000000d', 'cli.hse@example.com');
  IF n <> 0 THEN RAISE EXCEPTION 'hse_assets_select_sin_cliente: el cliente veía % artículos', n; END IF;
  n := pg_temp.count_as('SELECT count(*) FROM public.hse_team_assets', 'ee000000-0000-4000-8000-00000000000d', 'cli.hse@example.com');
  IF n <> 0 THEN RAISE EXCEPTION 'hse_assets_select_sin_cliente: el cliente veía % asignaciones', n; END IF;
  n := pg_temp.count_as('SELECT count(*) FROM public.hse_assets', 'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF n = 0 THEN RAISE EXCEPTION 'hse_assets_select_sin_cliente: el técnico A debía ver los artículos'; END IF;
  n := pg_temp.count_as('SELECT count(*) FROM public.hse_team_assets', 'ee000000-0000-4000-8000-00000000000c', 'staff.hse@example.com');
  IF n = 0 THEN RAISE EXCEPTION 'hse_assets_select_sin_cliente: management debía ver las asignaciones'; END IF;
  RAISE NOTICE 'OK hse_assets_select_sin_cliente';
END $$;

-- ---------- 26) hse_reason_solo_mensual (m5) ----------
DO $$
DECLARE r text; v_id uuid;
BEGIN
  FOREACH r IN ARRAY ARRAY['RUTINARIA', 'EXTRAORDINARIA'] LOOP
    BEGIN
      PERFORM pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-09 10:00-06',
                          'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, r, '2026-12-09');
      RAISE EXCEPTION 'hse_reason_solo_mensual: reason % en un diario debía dar 23514', r;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-04 10:00-06',
                      'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', pg_temp.aid('EXT-009'), 'INGRESO');
  IF (SELECT dedupe_key FROM public.hse_submissions WHERE id = v_id) IS NULL THEN
    RAISE EXCEPTION 'hse_reason_solo_mensual: INGRESO en mensual debía tener llave de duplicado';
  END IF;
  RAISE NOTICE 'OK hse_reason_solo_mensual';
END $$;

-- ---------- 27) hse_duplicado_entre_usuarios (M6) ----------
DO $$
DECLARE
  c_a constant uuid := 'ee000000-0000-4000-8000-00000000000a';
  c_c constant uuid := 'ee000000-0000-4000-8000-00000000000e';
  a uuid := gen_random_uuid(); c uuid := gen_random_uuid(); v text; ra record; rc record;
BEGIN
  -- A captura a las 10:00 y llega primero; C capturó a las 09:00 y llega después: gana C.
  v := pg_temp.as_user(format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1',
        '2026-12-04 10:00-06', 'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-009'), NULL, NULL, NULL, NULL, %L)$q$, a),
        c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_duplicado_entre_usuarios: insert de A dio %', v; END IF;
  v := pg_temp.as_user(format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1',
        '2026-12-04 09:00-06', 'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', pg_temp.aid('EXT-009'), NULL, NULL, NULL, NULL, %L)$q$, c),
        c_c, 'tec.c.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_duplicado_entre_usuarios: insert de C dio %', v; END IF;
  SELECT status, created_by INTO ra FROM public.hse_submissions WHERE id = a;
  SELECT status, created_by INTO rc FROM public.hse_submissions WHERE id = c;
  IF rc.status IS DISTINCT FROM 'ENTREGADA' OR ra.status IS DISTINCT FROM 'DUPLICADA' OR ra.created_by IS DISTINCT FROM c_a OR rc.created_by IS DISTINCT FROM c_c THEN
    RAISE EXCEPTION 'hse_duplicado_entre_usuarios: A=% (DUPLICADA, creada por A) C=% (ENTREGADA, creada por C)', ra, rc;
  END IF;
  RAISE NOTICE 'OK hse_duplicado_entre_usuarios';
END $$;

-- ---------- 28) hse_pt_coverage ----------
CREATE FUNCTION pg_temp.ins_pt(p_tpl uuid, p_date date, p_coverage text, p_valid_until date, p_team uuid DEFAULT 'ee000000-0000-4000-8000-0000000000a1')
RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, report_date, coverage, valid_until,
                                      submitted_by, signer_name, captured_at, capture_elapsed_ms, capture_boot_count)
  VALUES (v_id, p_tpl, 'ee000000-0000-4000-8000-0000000000f1', p_team, p_date, p_coverage, p_valid_until,
          'ee000000-0000-4000-8000-00000000000a', 'Firmante', (p_date + time '09:00') AT TIME ZONE 'America/Mexico_City', 1000, 1);
  RETURN v_id;
END $f$;

DO $$
DECLARE
  c_pt constant uuid := 'ee000000-0000-4000-8000-0000000000e6';
  v_id uuid; vu date; st text;
BEGIN
  v_id := pg_temp.ins_pt(c_pt, '2026-12-21', 'DIARIO', NULL);
  SELECT valid_until INTO vu FROM public.hse_submissions WHERE id = v_id;
  IF vu IS DISTINCT FROM DATE '2026-12-21' THEN RAISE EXCEPTION 'hse_pt_coverage: DIARIO debía dar valid_until = report_date (%)', vu; END IF;

  v_id := pg_temp.ins_pt(c_pt, '2026-12-22', 'SEMANAL', NULL);
  SELECT valid_until INTO vu FROM public.hse_submissions WHERE id = v_id;
  IF vu IS DISTINCT FROM DATE '2026-12-28' THEN RAISE EXCEPTION 'hse_pt_coverage: SEMANAL sin valid_until debía dar report_date + 6 (%)', vu; END IF;

  v_id := pg_temp.ins_pt(c_pt, '2026-12-23', 'SEMANAL', '2026-12-25');
  SELECT valid_until INTO vu FROM public.hse_submissions WHERE id = v_id;
  IF vu IS DISTINCT FROM DATE '2026-12-25' THEN RAISE EXCEPTION 'hse_pt_coverage: SEMANAL con valid_until válido debía conservarse (%)', vu; END IF;

  BEGIN
    PERFORM pg_temp.ins_pt(c_pt, '2026-12-24', 'SEMANAL', '2026-12-31');
    RAISE EXCEPTION 'hse_pt_coverage: SEMANAL con report_date + 7 debía fallar';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.ins_pt(c_pt, '2026-12-24', 'SEMANAL', '2026-12-23');
    RAISE EXCEPTION 'hse_pt_coverage: SEMANAL con valid_until anterior a report_date debía fallar';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.ins_pt(c_pt, '2026-12-24', NULL, NULL);
    RAISE EXCEPTION 'hse_pt_coverage: PT sin coverage debía fallar';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.ins_pt('ee000000-0000-4000-8000-0000000000e3', '2026-12-24', 'DIARIO', NULL);
    RAISE EXCEPTION 'hse_pt_coverage: un formato distinto de PT con coverage debía fallar';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.ins_pt('ee000000-0000-4000-8000-0000000000e3', '2026-12-24', NULL, '2026-12-24');
    RAISE EXCEPTION 'hse_pt_coverage: un formato distinto de PT con valid_until debía fallar';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Retardo del PT semanal: solo contra su report_date (captura 20:30 local del día 22 = retardo; 19:30 = a tiempo)
  v_id := pg_temp.ins_pt(c_pt, '2026-12-29', 'SEMANAL', NULL, 'ee000000-0000-4000-8000-0000000000a2');
  IF (SELECT is_late FROM public.hse_submissions WHERE id = v_id) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'hse_pt_coverage: PT semanal capturado 09:00 de su report_date no debía ser retardo';
  END IF;
  RAISE NOTICE 'OK hse_pt_coverage';
END $$;

-- ---------- 29) hse_loto_per_tower ----------
DO $$
DECLARE
  c_cab constant uuid := 'ee000000-0000-4000-8000-0000000000e4';
  c_lot constant uuid := 'ee000000-0000-4000-8000-0000000000e7';
  p1 constant uuid := 'ee000000-0000-4000-8000-0000000000f1';
  a2 constant uuid := 'ee000000-0000-4000-8000-0000000000a2';
  tw uuid := gen_random_uuid();
  cab uuid; l1 uuid; l2 uuid; l3 uuid; s1 text; s2 text; s3 text; s4 text;
BEGIN
  cab := pg_temp.ins(c_cab, p1, '2026-12-22 10:00-06', a2, NULL, NULL, NULL, '2026-12-22', tw);
  l1  := pg_temp.ins(c_lot, p1, '2026-12-22 10:05-06', a2, NULL, NULL, NULL, '2026-12-22', tw);
  SELECT status INTO s1 FROM public.hse_submissions WHERE id = cab;
  SELECT status INTO s2 FROM public.hse_submissions WHERE id = l1;
  IF s1 IS DISTINCT FROM 'ENTREGADA' OR s2 IS DISTINCT FROM 'ENTREGADA' THEN
    RAISE EXCEPTION 'hse_loto_per_tower: CABECERA y LOTO de la misma torre y día debían quedar ENTREGADA (cabecera=%, loto=%)', s1, s2;
  END IF;

  -- Segundo LOTO, más tarde: queda DUPLICADA; el primero sigue ENTREGADA
  l2 := pg_temp.ins(c_lot, p1, '2026-12-22 11:00-06', a2, NULL, NULL, NULL, '2026-12-22', tw);
  SELECT status INTO s3 FROM public.hse_submissions WHERE id = l2;
  SELECT status INTO s4 FROM public.hse_submissions WHERE id = l1;
  IF s3 IS DISTINCT FROM 'DUPLICADA' OR s4 IS DISTINCT FROM 'ENTREGADA' THEN
    RAISE EXCEPTION 'hse_loto_per_tower: el segundo LOTO debía ser DUPLICADA (%) y el primero seguir ENTREGADA (%)', s3, s4;
  END IF;

  -- LOTO "no aplica en esta torre" aceptado
  l3 := gen_random_uuid();
  INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, report_date, turbine_id, not_applicable,
                                      submitted_by, signer_name, captured_at, capture_elapsed_ms, capture_boot_count)
  VALUES (l3, c_lot, p1, a2, '2026-12-22', gen_random_uuid(), true,
          'ee000000-0000-4000-8000-00000000000a', 'Firmante', '2026-12-22 12:00-06', 1000, 1);
  IF NOT (SELECT not_applicable FROM public.hse_submissions WHERE id = l3) THEN
    RAISE EXCEPTION 'hse_loto_per_tower: LOTO con not_applicable debía aceptarse';
  END IF;
  RAISE NOTICE 'OK hse_loto_per_tower';
END $$;

ROLLBACK;
