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
  ('00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', 'staff.hse@example.com',  '', now(), '{}', '{}', now(), now())
ON CONFLICT DO NOTHING;

INSERT INTO public.user_profiles (id, email, full_name, role, sub_role, is_active) VALUES
  ('ee000000-0000-4000-8000-00000000000a', 'tec.a.hse@example.com', 'Técnico A HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000b', 'tec.b.hse@example.com', 'Técnico B HSE', 'technician', NULL,             true),
  ('ee000000-0000-4000-8000-00000000000c', 'staff.hse@example.com', 'Staff HSE',     'management', 'administrative', true)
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
    ('mensual persona sin collaborator', format($q$SELECT pg_temp.ins('ee000000-0000-4000-8000-0000000000e2', %L, now(), NULL, '2026-12-01')$q$, c_p1)),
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

  -- Solo staff pasa a APROBADA/RECHAZADA (solicitud ON_DEMAND, que entra PENDIENTE).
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

ROLLBACK;
