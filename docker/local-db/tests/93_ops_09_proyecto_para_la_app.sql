-- 93_ops_09_proyecto_para_la_app.sql — prueba de supabase/proposals/ops_09_proyecto_para_la_app.sql
-- Todo dentro de BEGIN … ROLLBACK: no deja datos.
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_09_proyecto_para_la_app.sql; sed 's/^BEGIN;$//' docker/local-db/tests/93_ops_09_proyecto_para_la_app.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/93_ops_09_proyecto_para_la_app.sql
--
-- Datos propios: un proyecto de palas en el parque SEDENA (5 aerogeneradores) creado por el planner de palas, equipos A y B; el
-- reparador entra al equipo A y el auxiliar al B. Como aerogenerador de otro parque se usa uno del parque de PE-0001-26 (DOLORES).
-- T1  código: sin códigos repetidos e índice único; dos altas del planner sin código → códigos consecutivos 'PE-nnnn-aa' (año en
--     America/Mexico_City), devueltos por INSERT … RETURNING; un código repetido a mano se ignora y se asigna el siguiente (también
--     como postgres); el alta toma el candado del año; un UPDATE a un código ya usado choca con el índice único (23505).
-- T2  project_turbines: el planner da de alta 4 aerogeneradores del parque; uno de otro parque → mensaje exacto (23514); el
--     coordinador (sin projects:write) no escribe; el coordinador lee los del proyecto.
-- T3  quitar daños: el técnico del equipo A quita un daño de su equipo sin trabajo de campo; no uno del equipo B; no uno con
--     trabajo de campo (mensaje exacto); el auxiliar del equipo B quita uno de su equipo; Calidad y el cliente no quitan (42501);
--     Calidad no cambia is_archived por UPDATE directo; nadie borra filas de repair_damages (ni Calidad ni el planner);
--     ya no existe repair_damages_admin_delete.
-- T1b (ronda de correcciones 1) el planner no cambia el código (42501); un UPDATE que no lo cambia pasa; postgres conserva un
--     código bien formado y libre y reasigna uno usado o mal formado; un código enorme no rompe las altas; un upsert por id no
--     reescribe el código (postgres ni planner).
-- T2  (ronda 1) el reparto del paso 4 solo con aerogeneradores del proyecto («El aerogenerador no es del proyecto»).
-- T4  baja de aerogeneradores del proyecto, siempre «No se puede quitar: tiene daños o capturas»: daño no quitado; daño quitado
--     con process_runs (trabajo de campo); y, en un aerogenerador cuyo daño está quitado, una captura en cada tabla revisada
--     (photos, damage_day_progress, repair_material_consumptions, daily_report_milestones, daily_report_segments, repair_photos,
--     repair_blade_photos, hse_submissions, process_runs). Sin capturas se quita y su reparto del paso 4 se borra; borrar el
--     proyecto (cascada) no se bloquea.
-- T5  tipo de foto 11 ya no existe.
-- T6  columnas nuevas: photos.quality_rejected (false por defecto) y daily_reports.missing_evidence_count (0 por defecto, no
--     negativo).
-- T7  vehicle_models: el reparador y el auxiliar leen marca y modelo; el cliente no.

BEGIN;

-- Ejecuta p_sql como la cuenta p_uid (authenticated) y devuelve el primer valor (los errores se propagan)
CREATE FUNCTION pg_temp.como(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v;
  EXECUTE 'RESET ROLE';
  RETURN v;
END $$;

-- Ejecuta p_sql como p_uid y devuelve 'SQLSTATE mensaje' del error, o NULL si no hubo error (todo lo hecho se deshace si falla)
CREATE FUNCTION pg_temp.error_de(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE p_sql;
    EXECUTE 'RESET ROLE';
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE || ' ' || SQLERRM;
  END;
END $$;

-- Código esperado para el número n del año aa
CREATE FUNCTION pg_temp.codigo(n int, aa text) RETURNS text LANGUAGE sql AS $$
  SELECT 'PE-' || CASE WHEN n > 9999 THEN n::text ELSE lpad(n::text, 4, '0') END || '-' || aa;
$$;

DO $$
DECLARE
  u_plan uuid; u_coord uuid; u_cal uuid; u_cli uuid; u_tec uuid; u_aux uuid; v_tec_colab uuid; v_aux_colab uuid;
  v_farm uuid := 'ff20c24a-ad3f-4ed1-ac3f-9cd804883df0';   -- SEDENA
  v_q uuid := 'f0f00000-0000-4000-8000-000000000001';      -- PE-0001-26 (DOLORES)
  v_yy text := to_char(now() AT TIME ZONE 'America/Mexico_City', 'YY');
  v_next int; v_c1 text; v_c2 text; v_c3 text; v_c4 text; v_p uuid; v_p2 uuid; v_key bigint;
  t uuid[]; v_td uuid; v_ta uuid; v_tb uuid; v_loc smallint; v_tipo uuid; v_ids uuid[];
  dA1 uuid; dA2 uuid; dB uuid; dA4 uuid; v_foto uuid; v_rep uuid; v_vm uuid; v_k int;
  v_err text; v_r record;
  sql_crear text := 'SELECT public.create_project_damages(%L::uuid, %L::jsonb)::text';
  sql_quitar text := 'SELECT public.archive_project_damage(%L)';
  sql_baja text := 'WITH b AS (DELETE FROM public.project_turbines WHERE project_id = %L AND turbine_id = %L RETURNING 1) SELECT count(*)::text FROM b';
BEGIN
  -- Cuentas
  SELECT id INTO u_plan FROM auth.users WHERE email = 'planner_palas@vindgroup.test';
  SELECT id INTO u_coord FROM auth.users WHERE email = 'coord_palas@vindgroup.test';
  SELECT id INTO u_cal FROM auth.users WHERE email = 'quality@vindgroup.test';
  SELECT id INTO u_cli FROM auth.users WHERE email = 'client@vindgroup.test';
  SELECT id INTO u_tec FROM auth.users WHERE email = 'repairer@vindgroup.test';
  SELECT id INTO u_aux FROM auth.users WHERE email = 'auxiliar@vindgroup.test';
  SELECT c.id INTO v_tec_colab FROM public.collaborators c WHERE c.user_id = u_tec AND c.is_active ORDER BY c.id LIMIT 1;
  SELECT c.id INTO v_aux_colab FROM public.collaborators c WHERE c.user_id = u_aux AND c.is_active ORDER BY c.id LIMIT 1;
  IF num_nulls(u_plan, u_coord, u_cal, u_cli, u_tec, u_aux, v_tec_colab, v_aux_colab) > 0 THEN
    RAISE EXCEPTION 'prueba 93: faltan cuentas de prueba';
  END IF;

  -- Catálogos (solo lectura)
  SELECT array_agg(id ORDER BY name) INTO t FROM public.wind_turbines WHERE farm_id = v_farm;
  SELECT wt.id INTO v_td FROM public.wind_turbines wt JOIN public.projects_backoffice p ON p.wind_farm_id = wt.farm_id
   WHERE p.id = v_q ORDER BY wt.name LIMIT 1;
  SELECT id INTO v_loc FROM public.repair_locations WHERE zone = 'root' AND side = 'LW';
  SELECT id INTO v_tipo FROM public.repair_damage_types WHERE is_active ORDER BY name LIMIT 1;
  IF cardinality(t) < 5 OR num_nulls(v_td, v_loc, v_tipo) > 0 THEN
    RAISE EXCEPTION 'prueba 93: faltan aerogeneradores de SEDENA o catálogos';
  END IF;

  -- T1 código -----------------------------------------------------------------------------------------------------------------
  ASSERT NOT EXISTS (SELECT 1 FROM public.projects_backoffice GROUP BY code HAVING count(*) > 1), 'T1 hay códigos repetidos';
  ASSERT (SELECT indisunique FROM pg_index WHERE indexrelid = 'public.projects_backoffice_code_key'::regclass),
         'T1 falta el índice único projects_backoffice_code_key';
  ASSERT (SELECT count(*) FROM public.projects_backoffice WHERE code IN ('PE-0004-26', 'PE-0005-26', 'PE-0006-26')) = 3
     AND (SELECT code FROM public.projects_backoffice WHERE id = 'f0f00000-0000-4000-8000-000000000005') = 'PE-0005-26',
         'T1 el proyecto más antiguo de cada código repetido perdió su código';
  SELECT coalesce(max(substring(code FROM '^PE-([0-9]+)-[0-9]{2}$')::int), 0) + 1 INTO v_next
    FROM public.projects_backoffice WHERE code ~ ('^PE-[0-9]+-' || v_yy || '$');
  v_c1 := pg_temp.como(u_plan, format(
    'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state, wind_farm_id) '
    'VALUES (''prueba ops_09'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'', %L) RETURNING code', v_farm));
  ASSERT v_c1 = pg_temp.codigo(v_next, v_yy), format('T1 primer código %s, se esperaba %s', v_c1, pg_temp.codigo(v_next, v_yy));
  v_key := hashtextextended('ops_09.project_code:' || v_yy, 0);
  ASSERT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted AND objsubid = 1
                    AND classid::bigint = (v_key >> 32) & 4294967295 AND objid::bigint = v_key & 4294967295),
         'T1 el alta no tomó el candado del año';
  v_c2 := pg_temp.como(u_plan,
    'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state) '
    'VALUES (''prueba ops_09 (2)'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'') RETURNING code');
  ASSERT v_c2 = pg_temp.codigo(v_next + 1, v_yy), format('T1 segundo código %s, se esperaba %s', v_c2, pg_temp.codigo(v_next + 1, v_yy));
  v_c3 := pg_temp.como(u_plan,
    'INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state) '
    'VALUES (''PE-0001-26'', ''prueba ops_09 (repetido)'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'') RETURNING code');
  ASSERT v_c3 = pg_temp.codigo(v_next + 2, v_yy), format('T1 el código repetido no se ignoró: %s', v_c3);
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state)
  VALUES ('PRUEBA-OPS09', 'prueba ops_09 (postgres)', 'PALAS', 'planificacion', 'EN_PLANEACION') RETURNING code INTO v_c4;
  ASSERT v_c4 = pg_temp.codigo(v_next + 3, v_yy), format('T1 como postgres el código no se asignó: %s', v_c4);
  SELECT id INTO v_p FROM public.projects_backoffice WHERE code = v_c1;
  SELECT id INTO v_p2 FROM public.projects_backoffice WHERE code = v_c2;
  ASSERT v_p IS NOT NULL AND v_p2 IS NOT NULL, 'T1 no se encontraron los proyectos por su código';
  BEGIN
    UPDATE public.projects_backoffice SET code = v_c1 WHERE id = v_p2;
    RAISE EXCEPTION 'T1 el índice único dejó repetir un código';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT pg_temp.codigo(10000, '26') = 'PE-10000-26', 'T1 el formato corta números de 5 cifras';
  RAISE NOTICE 'T1 ok: % y % consecutivos; repetido a mano → %; postgres → %', v_c1, v_c2, v_c3, v_c4;

  -- T1b (ronda de correcciones 1) -------------------------------------------------------------------------------------------
  -- una cuenta no cambia el código (ni a uno libre); un UPDATE sin cambiarlo sí pasa
  v_err := pg_temp.error_de(u_plan, format('UPDATE public.projects_backoffice SET code = %L WHERE id = %L', 'PE-0500-' || v_yy, v_p2));
  ASSERT v_err = '42501 El código del proyecto lo asigna el sistema', format('T1b el planner cambió el código: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.como(u_plan, format('WITH u AS (UPDATE public.projects_backoffice SET code = code, name = ''renombrado'' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u',
           v_p2)) = '1', 'T1b un UPDATE que no cambia el código falló';
  -- postgres (seed/importación): un código bien formado y libre se queda; uno ya usado o mal formado se reasigna
  v_k := v_next + 500;   -- número libre muy por encima del siguiente
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state)
  VALUES (pg_temp.codigo(v_k, v_yy), 'prueba ops_09 (seed)', 'PALAS', 'planificacion', 'EN_PLANEACION') RETURNING code INTO v_c4;
  ASSERT v_c4 = pg_temp.codigo(v_k, v_yy), format('T1b el código libre de postgres no se conservó: %s', v_c4);
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state)
  VALUES (pg_temp.codigo(v_k, v_yy), 'prueba ops_09 (seed repetido)', 'PALAS', 'planificacion', 'EN_PLANEACION') RETURNING code INTO v_c4;
  ASSERT v_c4 = pg_temp.codigo(v_k + 1, v_yy), format('T1b el código repetido de postgres no se reasignó: %s', v_c4);
  -- un código enorme o mal formado (puesto por postgres) no cuenta ni rompe las altas siguientes
  UPDATE public.projects_backoffice SET code = 'PE-99999999999-' || v_yy WHERE code = v_c4;
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state)
  VALUES ('PE-1234567890-' || v_yy, 'prueba ops_09 (mal formado)', 'PALAS', 'planificacion', 'EN_PLANEACION') RETURNING code INTO v_c4;
  ASSERT v_c4 = pg_temp.codigo(v_k + 1, v_yy), format('T1b el código de 10 cifras se conservó o contó: %s', v_c4);
  v_c4 := pg_temp.como(u_plan,
    'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state) '
    'VALUES (''prueba ops_09 (tras el enorme)'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'') RETURNING code');
  ASSERT v_c4 = pg_temp.codigo(v_k + 2, v_yy), format('T1b tras un código enorme el alta dio %s', v_c4);
  -- upsert por id: no reescribe el código del proyecto existente (postgres y planner), sí el resto
  INSERT INTO public.projects_backoffice (id, code, name, service_line, status, workflow_state)
  VALUES (v_p2, 'PE-0555-' || v_yy, 'upsert postgres', 'PALAS', 'planificacion', 'EN_PLANEACION')
  ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, name = EXCLUDED.name;
  ASSERT (SELECT code = v_c2 AND name = 'upsert postgres' FROM public.projects_backoffice WHERE id = v_p2),
         'T1b el upsert de postgres reescribió el código';
  ASSERT pg_temp.error_de(u_plan, format(
           'INSERT INTO public.projects_backoffice (id, code, name, service_line, status, workflow_state) '
           'VALUES (%L, %L, ''upsert planner'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'') '
           'ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, name = EXCLUDED.name', v_p2, 'PE-0556-' || v_yy)) IS NULL,
         'T1b el upsert del planner falló';
  ASSERT (SELECT code = v_c2 AND name = 'upsert planner' FROM public.projects_backoffice WHERE id = v_p2),
         'T1b el upsert del planner reescribió el código';
  ASSERT NOT EXISTS (SELECT 1 FROM public.projects_backoffice WHERE code IN ('PE-0555-' || v_yy, 'PE-0556-' || v_yy)),
         'T1b un upsert dejó el código mandado';
  RAISE NOTICE 'T1b ok: el planner no cambia el código; postgres conserva uno libre; enorme no rompe; upsert no reescribe';

  -- Equipos y técnicos (postgres)
  INSERT INTO public.project_teams (project_id, name) VALUES (v_p, 'Equipo A') RETURNING id INTO v_ta;
  INSERT INTO public.project_teams (project_id, name) VALUES (v_p, 'Equipo B') RETURNING id INTO v_tb;
  INSERT INTO public.project_technicians (project_id, collaborator_id, team_id) VALUES (v_p, v_tec_colab, v_ta), (v_p, v_aux_colab, v_tb);

  -- T2 project_turbines -------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_turbines (project_id, turbine_id) VALUES (%L, %L), (%L, %L), (%L, %L), (%L, %L)',
           v_p, t[1], v_p, t[2], v_p, t[3], v_p, t[4])) IS NULL, 'T2 el planner no pudo dar de alta aerogeneradores del parque';
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO public.project_turbines (project_id, turbine_id) VALUES (%L, %L)', v_p, v_td));
  ASSERT v_err = '23514 El aerogenerador no es del parque del proyecto', format('T2 otro parque: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_coord, format('INSERT INTO public.project_turbines (project_id, turbine_id) VALUES (%L, %L)', v_p, t[5]));
  ASSERT v_err LIKE '42501 %', format('T2 el coordinador (sin projects:write) escribió: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.como(u_coord, format(sql_baja, v_p, t[4])) = '0', 'T2 el coordinador quitó un aerogenerador';
  -- reparto del paso 4: solo aerogeneradores del proyecto (t5 aún no lo es)
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
             v_p, v_ta, t[5]));
  ASSERT v_err = '23514 El aerogenerador no es del proyecto', format('T2 reparto fuera del proyecto: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L), (%L, %L, %L)',
           v_p, v_ta, t[1], v_p, v_ta, t[4])) IS NULL, 'T2 el planner no pudo repartir aerogeneradores del proyecto';
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_turbines (project_id, turbine_id) VALUES (%L, %L)', v_p, t[5])) IS NULL,
         'T2 el planner no pudo dar de alta el quinto aerogenerador';
  ASSERT pg_temp.como(u_coord, format('SELECT count(*)::text FROM public.project_turbines WHERE project_id = %L', v_p)) = '5',
         'T2 el coordinador no lee los aerogeneradores del proyecto';
  -- lo que ya estaba repartido quedó completado en project_turbines (relleno de ops_09)
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_team_turbines x WHERE NOT EXISTS (
           SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = x.project_id AND pt.turbine_id = x.turbine_id)),
         'T2 hay reparto con aerogeneradores que no son del proyecto';
  RAISE NOTICE 'T2 ok: alta del parque; otro parque rechazado; sin projects:write no escribe; reparto solo del proyecto';

  -- Daños (planner): t1 equipo A, t2 equipo A (con trabajo de campo), t3 equipo B, t4 equipo A
  v_ids := pg_temp.como(u_plan, format(sql_crear, v_p, jsonb_build_array(
             jsonb_build_object('turbine_id', t[1], 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2, 'team_id', v_ta),
             jsonb_build_object('turbine_id', t[2], 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2, 'team_id', v_ta),
             jsonb_build_object('turbine_id', t[3], 'blade_position', 'B', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 3, 'team_id', v_tb),
             jsonb_build_object('turbine_id', t[4], 'blade_position', 'C', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 1, 'team_id', v_ta))))::uuid[];
  dA1 := v_ids[1]; dA2 := v_ids[2]; dB := v_ids[3]; dA4 := v_ids[4];
  INSERT INTO public.process_runs (id, damage_id, process_id, status, params)
  VALUES (gen_random_uuid(), dA2, (SELECT min(id) FROM public.repair_processes), 'BORRADOR', '{}');

  -- T3 quitar daños -------------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_tec, format(sql_quitar, dA4)) IS NULL, 'T3 el técnico del equipo A no pudo quitar un daño de su equipo';
  ASSERT (SELECT is_archived FROM public.repair_damages WHERE id = dA4), 'T3 el daño del técnico no quedó quitado';
  v_err := pg_temp.error_de(u_tec, format(sql_quitar, dB));
  ASSERT v_err LIKE '42501 %', format('T3 el técnico quitó un daño de otro equipo: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_tec, format(sql_quitar, dA2));
  ASSERT v_err = 'P0001 El daño ya tiene trabajo de campo; no se puede quitar', format('T3 con trabajo de campo: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.error_de(u_aux, format(sql_quitar, dB)) IS NULL, 'T3 el auxiliar del equipo B no pudo quitar un daño de su equipo';
  FOR v_r IN SELECT * FROM (VALUES (u_cal, 'Calidad'), (u_cli, 'cliente')) AS x(uid, quien) LOOP
    v_err := pg_temp.error_de(v_r.uid, format(sql_quitar, dA1));
    ASSERT v_err LIKE '42501 %', format('T3 %s quitó un daño: %s', v_r.quien, coalesce(v_err, 'sin error'));
  END LOOP;
  v_err := pg_temp.error_de(u_cal, format('UPDATE public.repair_damages SET is_archived = true WHERE id = %L', dA1));
  ASSERT v_err = '42501 Un daño solo se quita con «Quitar daño»', format('T3 Calidad quitó por UPDATE: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.como(u_cal, format('WITH u AS (UPDATE public.repair_damages SET description = ''Calidad corrige'' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u',
           dA1)) = '1', 'T3 Calidad ya no corrige un daño';
  FOR v_r IN SELECT * FROM (VALUES (u_cal, 'Calidad'), (u_plan, 'planner')) AS x(uid, quien) LOOP
    v_err := pg_temp.error_de(v_r.uid, format('DELETE FROM public.repair_damages WHERE id = %L', dA1));
    ASSERT v_err LIKE '42501 %', format('T3 %s borró un daño: %s', v_r.quien, coalesce(v_err, 'sin error'));
  END LOOP;
  ASSERT (SELECT NOT is_archived FROM public.repair_damages WHERE id = dA1), 'T3 el daño 1 cambió';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages'
                        AND policyname = 'repair_damages_admin_delete'), 'T3 sigue repair_damages_admin_delete';
  RAISE NOTICE 'T3 ok: el técnico quita los de su equipo sin trabajo; Calidad y cliente no; nadie borra';

  -- T4 baja de aerogeneradores ----------------------------------------------------------------------------------------------------
  -- reporte diario del equipo B y una foto sin aerogenerador (para T6); postgres, sin FK, como datos de la app
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count,
                                    is_non_working_day, opened_by, opened_at)
  VALUES (gen_random_uuid(), v_p, v_tb, current_date, 'REPARACION_PALAS', 'OPEN', 576, 1, false, v_aux_colab, now())
  RETURNING id INTO v_rep;
  INSERT INTO public.photos (id, context, project_id, taken_by, captured_at, capture_elapsed_ms, storage_path, sha256,
                             width_px, height_px, size_bytes, watermark_applied, watermark_text)
  VALUES (gen_random_uuid(), 'HELPER_ASSIST', v_p, v_tec_colab, now(), 0, 'field-photos/prueba93/t6.jpg', repeat('c', 64),
          1, 1, 1, false, '')
  RETURNING id INTO v_foto;
  PERFORM set_config('session_replication_role', 'origin', true);

  -- t1: daño no quitado. t2: su daño se quita a mano (postgres) pero conserva su process_runs → trabajo de campo real
  UPDATE public.repair_damages SET is_archived = true WHERE id = dA2;
  FOR v_r IN SELECT * FROM (VALUES (1, 'daño no quitado'), (2, 'daño quitado con trabajo de campo (process_runs)')) AS x(i, porque) LOOP
    v_err := pg_temp.error_de(u_plan, format(sql_baja, v_p, t[v_r.i]));
    ASSERT v_err = 'P0001 No se puede quitar: tiene daños o capturas', format('T4 %s: %s', v_r.porque, coalesce(v_err, 'sin error'));
  END LOOP;
  v_err := pg_temp.error_de(u_plan, format('UPDATE public.project_turbines SET turbine_id = %L WHERE project_id = %L AND turbine_id = %L',
             t[5], v_p, t[1]));
  ASSERT v_err = 'P0001 No se puede quitar: tiene daños o capturas', format('T4 cambiar un aerogenerador con daño: %s', coalesce(v_err, 'sin error'));

  -- t4 (su daño ya quitado): una captura a la vez en cada tabla revisada impide la baja; sin capturas, se quita
  FOR v_r IN SELECT * FROM (VALUES
    ('photos',
     format('INSERT INTO public.photos (id, context, project_id, turbine_id, taken_by, captured_at, capture_elapsed_ms, storage_path, sha256, '
            'width_px, height_px, size_bytes, watermark_applied, watermark_text) VALUES (gen_random_uuid(), ''HELPER_ASSIST'', %L, %L, %L, now(), 0, '
            '''field-photos/prueba93/t4.jpg'', repeat(''b'', 64), 1, 1, 1, false, '''')', v_p, t[4], v_tec_colab),
     format('DELETE FROM public.photos WHERE project_id = %L AND turbine_id = %L', v_p, t[4])),
    ('damage_day_progress',
     format('INSERT INTO public.damage_day_progress (id, project_id, turbine_id, damage_id, report_id, report_date, done_count_at_close, state, '
            'recorded_by, recorded_at) VALUES (gen_random_uuid(), %L, %L, %L, %L, current_date, 0, ''CONCLUIDO'', %L, now())',
            v_p, t[4], dA4, v_rep, v_tec_colab),
     format('DELETE FROM public.damage_day_progress WHERE project_id = %L AND turbine_id = %L', v_p, t[4])),
    ('repair_material_consumptions',
     format('INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by, '
            'recorded_at) VALUES (gen_random_uuid(), %L, %L, %L, (SELECT id FROM public.materials ORDER BY id LIMIT 1), 1, ''pza'', %L, now())',
            v_p, t[4], dA4, v_tec_colab),
     format('DELETE FROM public.repair_material_consumptions WHERE project_id = %L AND turbine_id = %L', v_p, t[4])),
    ('daily_report_milestones',
     format('INSERT INTO public.daily_report_milestones (id, report_id, seq, milestone, turbine_id, photo_id, occurred_at, recorded_by, '
            'counts_for_hours) VALUES (gen_random_uuid(), %L, 1, ''LLEGADA_TORRE'', %L, gen_random_uuid(), now(), %L, true)',
            v_rep, t[4], v_aux_colab),
     format('DELETE FROM public.daily_report_milestones WHERE report_id = %L', v_rep)),
    ('daily_report_segments',
     format('INSERT INTO public.daily_report_segments (report_id, seq, pdf_row, kind, turbine_id, started_at, ended_at, minutes, bucket) '
            'VALUES (%L, 1, 1, ''TRABAJO'', %L, now(), now(), 0, ''ORDINARIA'')', v_rep, t[4]),
     format('DELETE FROM public.daily_report_segments WHERE report_id = %L', v_rep)),
    ('repair_photos',
     format('INSERT INTO public.repair_photos (project_id, turbine_id, source, file_name) VALUES (%L, %L, ''reparacion'', ''prueba93.jpg'')',
            v_p, t[4]),
     format('DELETE FROM public.repair_photos WHERE project_id = %L AND turbine_id = %L', v_p, t[4])),
    ('repair_blade_photos',
     format('INSERT INTO public.repair_blade_photos (photo_id, project_id, turbine_id) VALUES (gen_random_uuid(), %L, %L)', v_p, t[4]),
     format('DELETE FROM public.repair_blade_photos WHERE project_id = %L AND turbine_id = %L', v_p, t[4])),
    ('hse_submissions',
     format('INSERT INTO public.hse_submissions (id, template_id, project_id, turbine_id, submitted_by, signer_name, captured_at, '
            'capture_elapsed_ms, capture_boot_count) VALUES (gen_random_uuid(), gen_random_uuid(), %L, %L, %L, ''Prueba 93'', now(), 0, 0)',
            v_p, t[4], v_tec_colab),
     format('DELETE FROM public.hse_submissions WHERE project_id = %L AND turbine_id = %L', v_p, t[4])),
    ('process_runs (daño quitado)',
     format('INSERT INTO public.process_runs (id, damage_id, process_id, status, params) '
            'VALUES (gen_random_uuid(), %L, (SELECT min(id) FROM public.repair_processes), ''BORRADOR'', ''{}'')', dA4),
     format('DELETE FROM public.process_runs WHERE damage_id = %L', dA4))
  ) AS x(tabla, ins, del) LOOP
    PERFORM set_config('session_replication_role', 'replica', true);
    EXECUTE v_r.ins;
    PERFORM set_config('session_replication_role', 'origin', true);
    v_err := pg_temp.error_de(u_plan, format(sql_baja, v_p, t[4]));
    ASSERT v_err = 'P0001 No se puede quitar: tiene daños o capturas', format('T4 captura en %s: %s', v_r.tabla, coalesce(v_err, 'sin error'));
    PERFORM set_config('session_replication_role', 'replica', true);
    EXECUTE v_r.del;
    PERFORM set_config('session_replication_role', 'origin', true);
    RAISE NOTICE 'T4 % impide la baja', v_r.tabla;
  END LOOP;
  ASSERT pg_temp.como(u_plan, format(sql_baja, v_p, t[4])) = '1', 'T4 no se pudo quitar un aerogenerador con solo un daño quitado';
  ASSERT (SELECT count(*) FROM public.project_turbines WHERE project_id = v_p) = 4, 'T4 quedaron otros aerogeneradores';
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_team_turbines WHERE project_id = v_p AND turbine_id = t[4]),
         'T4 la baja dejó el aerogenerador en el reparto del paso 4';
  ASSERT EXISTS (SELECT 1 FROM public.project_team_turbines WHERE project_id = v_p AND turbine_id = t[1]),
         'T4 la baja quitó del reparto otro aerogenerador';
  RAISE NOTICE 'T4 ok: daños, trabajo de campo y capturas de cada tabla impiden la baja; un daño quitado no; el reparto se limpia';

  -- T5 tipo de foto 11
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_photo_types WHERE id = 11), 'T5 sigue el tipo de foto 11';
  RAISE NOTICE 'T5 ok: sin tipo de foto 11';

  -- T6 columnas nuevas
  ASSERT (SELECT quality_rejected = false FROM public.photos WHERE id = v_foto), 'T6 photos.quality_rejected no es false por defecto';
  ASSERT (SELECT missing_evidence_count = 0 FROM public.daily_reports WHERE id = v_rep), 'T6 missing_evidence_count no es 0 por defecto';
  ASSERT (SELECT is_nullable = 'NO' FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'photos' AND column_name = 'quality_rejected'), 'T6 quality_rejected admite nulos';
  ASSERT (SELECT is_nullable = 'NO' AND data_type = 'integer' FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'daily_reports' AND column_name = 'missing_evidence_count'),
         'T6 missing_evidence_count admite nulos o no es integer';
  BEGIN
    UPDATE public.daily_reports SET missing_evidence_count = -1 WHERE id = v_rep;
    RAISE EXCEPTION 'T6 missing_evidence_count aceptó un negativo';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'T6 ok: quality_rejected y missing_evidence_count';

  -- T7 vehicle_models
  INSERT INTO public.vehicle_models (brand, model) VALUES ('Prueba93', 'Modelo 93') RETURNING id INTO v_vm;
  FOR v_r IN SELECT * FROM (VALUES (u_tec, '1', 'reparador'), (u_aux, '1', 'auxiliar'), (u_cli, '0', 'cliente')) AS x(uid, esperado, quien) LOOP
    ASSERT pg_temp.como(v_r.uid, format('SELECT count(*)::text FROM public.vehicle_models WHERE id = %L', v_vm)) = v_r.esperado,
           format('T7 %s no lee lo esperado de vehicle_models', v_r.quien);
  END LOOP;
  RAISE NOTICE 'T7 ok: técnicos leen vehicle_models; el cliente no';

  -- Borrar el proyecto (cascada a project_turbines con daños no quitados): el guardia no lo bloquea
  DELETE FROM public.daily_reports WHERE id = v_rep;
  DELETE FROM public.photos WHERE id = v_foto;
  DELETE FROM public.process_runs WHERE damage_id = dA2;
  DELETE FROM public.projects_backoffice WHERE id = v_p;
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_turbines WHERE project_id = v_p), 'T4 la cascada dejó aerogeneradores';
  RAISE NOTICE 'T4 ok: borrar el proyecto en cascada no se bloquea';
END $$;

ROLLBACK;
