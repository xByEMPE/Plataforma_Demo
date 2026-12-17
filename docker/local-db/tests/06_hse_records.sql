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
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000d', 'authenticated', 'authenticated', 'cli.hse@example.com',    '', now(), '{}', '{}', now(), now())
ON CONFLICT DO NOTHING;

INSERT INTO public.user_profiles (id, email, full_name, role, sub_role, is_active) VALUES
  ('ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com', 'Técnico A HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000b', 'tec.b.hse@example.com', 'Técnico B HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000c', 'staff.hse@example.com', 'Staff HSE',     'management', 'administrative', true),
  ('ee000000-0000-4000-8000-00000000000d', 'cli.hse@example.com',   'Cliente HSE',   'client',     NULL,             true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, sub_role = EXCLUDED.sub_role, is_active = EXCLUDED.is_active;

-- Proyecto 1 (técnico A, zona México), proyecto 2 (técnico B), proyecto 3 (zona Tijuana, técnico A)
INSERT INTO public.projects (id, name) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'Proyecto HSE 1'),
  ('ee000000-0000-4000-8000-0000000000f2', 'Proyecto HSE 2'),
  ('ee000000-0000-4000-8000-0000000000f3', 'Proyecto HSE 3 Tijuana');
INSERT INTO public.project_access (project_id, user_id, role) VALUES
  ('ee000000-0000-4000-8000-0000000000f1', 'ee000000-0000-4000-8000-00000000000a', 'technician'),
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
INSERT INTO public.hse_form_templates (id, code, version, title, frequency, scope, due_day, active) VALUES
  ('ee000000-0000-4000-8000-0000000000e1', 'VEHICULO',        'TEST', 'T_MENSUAL_EQ',  'MONTHLY',   'TEAM',   5,    false),
  ('ee000000-0000-4000-8000-0000000000e2', 'EPP',             'TEST', 'T_MENSUAL_PER', 'MONTHLY',   'PERSON', 5,    false),
  ('ee000000-0000-4000-8000-0000000000e3', 'SIGNOS_VITALES',  'TEST', 'T_DIARIO',      'DAILY',     'TEAM',   NULL, false),
  ('ee000000-0000-4000-8000-0000000000e4', 'CABECERA',        'TEST', 'T_TORRE',       'PER_TOWER', 'TEAM',   NULL, false),
  ('ee000000-0000-4000-8000-0000000000e5', 'REEMPLAZO_EPP',   'TEST', 'T_DEMANDA',     'ON_DEMAND', 'PERSON', NULL, false);

INSERT INTO public.hse_assets (id, kind, code) VALUES
  ('ee000000-0000-4000-8000-0000000000b1', 'EXTINTOR', 'EXT-001'),
  ('ee000000-0000-4000-8000-0000000000b2', 'EXTINTOR', 'EXT-002'),
  ('ee000000-0000-4000-8000-0000000000b3', 'EXTINTOR', 'EXT-003'),
  ('ee000000-0000-4000-8000-0000000000b4', 'EXTINTOR', 'EXT-004'),
  ('ee000000-0000-4000-8000-0000000000b5', 'EXTINTOR', 'EXT-005'),
  ('ee000000-0000-4000-8000-0000000000b6', 'EXTINTOR', 'EXT-006'),
  ('ee000000-0000-4000-8000-0000000000b7', 'EXTINTOR', 'EXT-007'),
  ('ee000000-0000-4000-8000-0000000000b8', 'EXTINTOR', 'EXT-008');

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
  p_reason text DEFAULT NULL, p_report_date date DEFAULT NULL, p_turbine uuid DEFAULT NULL, p_collab uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql AS $f$
DECLARE v_id uuid := gen_random_uuid();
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
DECLARE v text;
BEGIN
  INSERT INTO public.hse_assets (id, kind, code) VALUES ('ee000000-0000-4000-8000-0000000000b9', 'VEHICULO', 'abc-12 3')
  RETURNING code_normalized INTO v;
  IF v IS DISTINCT FROM 'ABC123' THEN
    RAISE EXCEPTION 'hse_asset_code_normalizado: code_normalized = % (esperado ABC123)', v;
  END IF;
  BEGIN
    INSERT INTO public.hse_assets (id, kind, code) VALUES (gen_random_uuid(), 'VEHICULO', 'ABC123');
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
  c_ex constant text := 'ee000000-0000-4000-8000-0000000000b1';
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
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-05 23:00-06',
                      'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b1');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_due_day: 5-dic 23:00 México debía ser a tiempo (is_late=%)', v; END IF;

  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-06 00:10-06',
                      'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b2');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'hse_late_due_day: 6-dic 00:10 México debía ser retardo (is_late=%)', v; END IF;
  RAISE NOTICE 'OK hse_late_due_day';
END $$;

-- ---------- 5) hse_late_uses_project_zone ----------
DO $$
DECLARE v_id uuid; v boolean;
BEGIN
  -- 2026-12-06 07:30Z = 5-dic 23:30 en Tijuana (UTC-8): a tiempo aunque en UTC ya sea día 6.
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f3', '2026-12-06 07:30Z',
                      'ee000000-0000-4000-8000-0000000000a3', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b1');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_uses_project_zone: debía contar la zona del proyecto (is_late=%)', v; END IF;
  BEGIN
    UPDATE public.projects_backoffice SET time_zone = 'Marte/Olimpo' WHERE id = 'ee000000-0000-4000-8000-0000000000f1';
    RAISE EXCEPTION 'hse_late_uses_project_zone: time_zone inválido debía fallar por CHECK';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK hse_late_uses_project_zone';
END $$;

-- ---------- 6) hse_late_solo_mensual ----------
DO $$
DECLARE v_id uuid; v boolean;
BEGIN
  v_id := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-20 10:00-06',
                      'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-20');
  SELECT is_late INTO v FROM public.hse_submissions WHERE id = v_id;
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'hse_late_solo_mensual: un diario nunca tiene retardo (is_late=%)', v; END IF;
  RAISE NOTICE 'OK hse_late_solo_mensual';
END $$;

-- ---------- 7) hse_duplicate_earliest_wins ----------
DO $$
DECLARE a uuid; b uuid; c uuid; n int; sa text; sb text; sc text;
BEGIN
  -- Mismo equipo, periodo y artículo (extintor 3); mes distinto al de los otros bloques no hace falta: el artículo es propio.
  a := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b3');
  b := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 09:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b3');
  c := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 11:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b3');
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
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b4', 'RUTINARIA');
  x := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-09 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b4', 'EXTRAORDINARIA');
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
  b := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', now() - interval '1 hour',
                   'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-12');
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
  v text; n bigint; n_all bigint; v_dem uuid;
BEGIN
  v := pg_temp.as_user($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', now(),
        'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b5')$q$, c_a, 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'hse_rls_submissions: el técnico A debía poder insertar en su proyecto (SQLSTATE %)', v; END IF;

  v := pg_temp.as_user($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', now(),
        'ee000000-0000-4000-8000-0000000000a1', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b6')$q$, c_b, 'tec.b.hse@example.com');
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

  -- Aprobar/rechazar es solo de admin (management/dev): se prueba con una solicitud ON_DEMAND, que entra PENDIENTE.
  -- El técnico A (con acceso al proyecto) no puede; el staff sí, y queda como verified_by.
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
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET status = ''APROBADA'' WHERE id = %L', v_dem), c_s, 'staff.hse@example.com');
  IF v IS NOT NULL OR (SELECT status FROM public.hse_submissions WHERE id = v_dem) IS DISTINCT FROM 'APROBADA'
     OR (SELECT verified_by FROM public.hse_submissions WHERE id = v_dem) IS DISTINCT FROM c_s THEN
    RAISE EXCEPTION 'hse_rls_submissions: staff debía poder aprobar y quedar como verified_by (SQLSTATE %)', coalesce(v, 'éxito');
  END IF;
  RAISE NOTICE 'OK hse_rls_submissions';
END $$;

-- ---------- 11) hse_team_de_otro_proyecto ----------
DO $$
DECLARE v text; v_p2 uuid; s text;
BEGIN
  -- Entrega ENTREGADA del equipo B (proyecto 2), capturada a las 10:00.
  v_p2 := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f2', '2026-12-04 10:00-06',
                      'ee000000-0000-4000-8000-0000000000a4', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b7');
  -- El técnico A escribe en su proyecto 1 pero con el equipo de otro proyecto y una captura más temprana.
  v := pg_temp.as_user($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-04 09:00-06',
        'ee000000-0000-4000-8000-0000000000a4', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b7')$q$,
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
  c_s constant uuid := 'ee000000-0000-4000-8000-00000000000c';
  v text; r uuid; v_dem uuid; rec record;
BEGIN
  -- Fila con reloj sospechoso (captura en el futuro).
  r := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', now() + interval '2 hours',
                   'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-14');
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

  -- Staff (admin) sí anula, y queda quién y cuándo.
  v := pg_temp.as_user(format('UPDATE public.hse_submissions SET voided = true WHERE id = %L', r), c_s, 'staff.hse@example.com');
  SELECT voided, voided_by, voided_at INTO rec FROM public.hse_submissions WHERE id = r;
  IF v IS NOT NULL OR NOT rec.voided OR rec.voided_by IS DISTINCT FROM c_s OR rec.voided_at IS NULL THEN
    RAISE EXCEPTION 'hse_update_restringido: staff debía anular con voided_by/voided_at (SQLSTATE %, %)', coalesce(v, 'éxito'), rec;
  END IF;
  RAISE NOTICE 'OK hse_update_restringido';
END $$;

-- ---------- 13) hse_on_conflict_reintento ----------
DO $$
DECLARE a uuid; b uuid; sa text; sb text; n bigint;
BEGIN
  a := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b8');
  b := pg_temp.ins('ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-03 09:00-06',
                   'ee000000-0000-4000-8000-0000000000a2', '2026-12-01', 'ee000000-0000-4000-8000-0000000000b8');
  -- La app reenvía A (ya DUPLICADA): no debe pasar nada.
  INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, period, asset_id, submitted_by, signer_name,
                                      captured_at, capture_elapsed_ms, capture_boot_count)
  VALUES (a, 'ee000000-0000-4000-8000-0000000000e1', 'ee000000-0000-4000-8000-0000000000f1', 'ee000000-0000-4000-8000-0000000000a2',
          '2026-12-01', 'ee000000-0000-4000-8000-0000000000b8', 'ee000000-0000-4000-8000-00000000000a', 'Firmante',
          '2026-12-03 10:00-06', 1000, 1)
  ON CONFLICT (id) DO NOTHING;
  SELECT status INTO sa FROM public.hse_submissions WHERE id = a;
  SELECT status INTO sb FROM public.hse_submissions WHERE id = b;
  SELECT count(*) INTO n FROM public.hse_submissions WHERE asset_id = 'ee000000-0000-4000-8000-0000000000b8';
  IF sa IS DISTINCT FROM 'DUPLICADA' OR sb IS DISTINCT FROM 'ENTREGADA' OR n <> 2 THEN
    RAISE EXCEPTION 'hse_on_conflict_reintento: A=% (DUPLICADA) B=% (ENTREGADA) filas=% (2)', sa, sb, n;
  END IF;
  RAISE NOTICE 'OK hse_on_conflict_reintento';
END $$;

-- ---------- 14) hse_asset_insert_solo_equipo ----------
DO $$
DECLARE v text;
BEGIN
  v := pg_temp.as_user($q$INSERT INTO public.hse_assets (id, kind, code) VALUES (gen_random_uuid(), 'CUERDA', 'CUERDA-CLI')$q$,
                       'ee000000-0000-4000-8000-00000000000d', 'cli.hse@example.com');
  IF v IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'hse_asset_insert_solo_equipo: un cliente insertando artículo debía dar 42501 y dio %', coalesce(v, 'éxito');
  END IF;
  v := pg_temp.as_user($q$INSERT INTO public.hse_assets (id, kind, code) VALUES (gen_random_uuid(), 'CUERDA', 'CUERDA-TEC')$q$,
                       'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'hse_asset_insert_solo_equipo: el técnico A debía poder insertar un artículo (SQLSTATE %)', v;
  END IF;
  RAISE NOTICE 'OK hse_asset_insert_solo_equipo';
END $$;

-- ---------- 15) hse_flag_forjado ----------
DO $$
DECLARE v text; r uuid; s text;
BEGIN
  r := pg_temp.ins('ee000000-0000-4000-8000-0000000000e3', 'ee000000-0000-4000-8000-0000000000f1', '2026-12-16 10:00-06',
                   'ee000000-0000-4000-8000-0000000000a1', NULL, NULL, NULL, '2026-12-16');
  -- Un técnico fija la bandera interna a mano y baja su propia entrega a DUPLICADA: no debe poder.
  v := pg_temp.as_user(format($q$SELECT set_config('hse.demoting', 'on', true);
        UPDATE public.hse_submissions SET status = 'DUPLICADA', comments = 'x', voided = true WHERE id = %L$q$, r),
        'ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com');
  PERFORM set_config('hse.demoting', 'off', true);
  SELECT status INTO s FROM public.hse_submissions WHERE id = r;
  IF v IS DISTINCT FROM '42501' OR s IS DISTINCT FROM 'ENTREGADA' THEN
    RAISE EXCEPTION 'hse_flag_forjado: bandera forjada debía dar 42501 y dejar ENTREGADA; dio % y status %', coalesce(v, 'éxito'), s;
  END IF;
  RAISE NOTICE 'OK hse_flag_forjado';
END $$;

ROLLBACK;
