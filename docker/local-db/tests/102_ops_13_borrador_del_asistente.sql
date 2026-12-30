-- 102_ops_13_borrador_del_asistente.sql — prueba de supabase/proposals/ops_13_borrador_del_asistente.sql
-- Todo dentro de BEGIN … ROLLBACK: no deja datos.
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_13_borrador_del_asistente.sql; sed 's/^BEGIN;$//' docker/local-db/tests/102_ops_13_borrador_del_asistente.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/102_ops_13_borrador_del_asistente.sql
--
-- Datos propios (creados por planner_palas en el parque SEDENA): borradores de Palas A, B y C, un proyecto D en EN_PLANEACION
-- y un técnico nuevo T (colaborador sin otros proyectos).
-- T1  insertar A con workflow_state = 'BORRADOR' → ok; no está en la cola de comercial (predicado de ops_05).
-- T2  A: editar el nombre lo deja en BORRADOR; cambiar status → 22023; BORRADOR → EN_PLANEACION ok; EN_PLANEACION → BORRADOR
--     → 22023. B: BORRADOR → APROBADO como planner → rechazo (guard de ops_05); como postgres → 22023 (guard de ops_13).
-- T3  B con aerogeneradores, parque, equipo con reparto, técnico T, un daño con ubicación (location_id, lo que pone el paso 5),
--     una foto del paso 5 (project_damage_photos) y una herramienta sin marcar (is_used = false) → discard_project_draft lo
--     borra todo (0 filas en cada tabla para ese id, foto y herramienta incluidas) y queda la auditoría
--     PROJECT_DRAFT_DISCARDED con el código.
-- T4  C con un daño; cada caso en su propia subtransacción (se deshace al final): damage_day_progress, repair_photos,
--     una zona (repair_damage_zones), un kit confirmado (repair_damage_tool_kits) o una herramienta marcada (is_used)
--     → 42501 y no se borra nada.
-- T5  D (EN_PLANEACION) → 22023; el cliente sobre C → 42501; planner_mtto sobre C (Palas) → 42501; un id que no existe → 42501;
--     anon no ejecuta la RPC.

BEGIN;

CREATE FUNCTION pg_temp.como(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v;
  EXECUTE 'RESET ROLE';
  RETURN v;
END $$;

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

-- Ejecuta p_sql como postgres sin disparadores ni FK (datos de la app, como en la prueba 95)
CREATE FUNCTION pg_temp.app(p_sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  EXECUTE p_sql;
  PERFORM set_config('session_replication_role', 'origin', true);
END $$;

-- Filas del proyecto en cada tabla que el descarte debe vaciar
CREATE FUNCTION pg_temp.filas(p uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object(
    'projects_backoffice',   (SELECT count(*) FROM public.projects_backoffice WHERE id = p),
    'project_turbines',      (SELECT count(*) FROM public.project_turbines WHERE project_id = p),
    'project_wind_farms',    (SELECT count(*) FROM public.project_wind_farms WHERE project_id = p),
    'project_teams',         (SELECT count(*) FROM public.project_teams WHERE project_id = p),
    'project_team_turbines', (SELECT count(*) FROM public.project_team_turbines WHERE project_id = p),
    'project_technicians',   (SELECT count(*) FROM public.project_technicians WHERE project_id = p),
    'repair_damages',        (SELECT count(*) FROM public.repair_damages WHERE project_id = p),
    'project_damage_photos', (SELECT count(*) FROM public.project_damage_photos WHERE project_id = p),
    'repair_damage_tools',   (SELECT count(*) FROM public.repair_damage_tools x JOIN public.repair_damages d ON d.id = x.damage_id
                               WHERE d.project_id = p));
$$;

DO $$
DECLARE
  u_plan uuid; u_mtto uuid; u_cli uuid; v_colab uuid;
  v_farm uuid := 'ff20c24a-ad3f-4ed1-ac3f-9cd804883df0';   -- SEDENA
  t uuid[]; v_loc smallint; v_tipo uuid; v_tool smallint; v_kit text;
  pA uuid; pB uuid; pC uuid; pD uuid; cB text; vT uuid; v_team uuid; dB uuid; dC uuid;
  v_err text; v_n int; v_f jsonb; v_antes jsonb; v_audit public.audit_logs; v_r record;
  sql_proy text := 'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state, wind_farm_id, start_date, end_date) '
                   'VALUES (%L, ''PALAS'', ''planificacion'', %L, %L, ''2027-07-01'', ''2027-07-10'') RETURNING id::text';
  sql_upd text := 'UPDATE public.projects_backoffice SET %s WHERE id = %L';
  sql_crear text := 'SELECT public.create_project_damages(%L::uuid, %L::jsonb)::text';
  sql_descartar text := 'SELECT public.discard_project_draft(%L)';
BEGIN
  SELECT id INTO u_plan FROM auth.users WHERE email = 'planner_palas@vindgroup.test';
  SELECT id INTO u_mtto FROM auth.users WHERE email = 'planner_mtto@vindgroup.test';
  SELECT id INTO u_cli FROM auth.users WHERE email = 'client@vindgroup.test';
  SELECT c.id INTO v_colab FROM public.collaborators c JOIN auth.users u ON u.id = c.user_id
   WHERE u.email = 'repairer@vindgroup.test' AND c.is_active ORDER BY c.id LIMIT 1;
  SELECT array_agg(id ORDER BY name) INTO t FROM public.wind_turbines WHERE farm_id = v_farm;
  SELECT id INTO v_loc FROM public.repair_locations WHERE zone = 'root' AND side = 'LW';
  SELECT id INTO v_tipo FROM public.repair_damage_types WHERE is_active ORDER BY name LIMIT 1;
  SELECT min(id) INTO v_tool FROM public.tools;
  SELECT min(code) INTO v_kit FROM public.field_tool_kits;
  IF num_nulls(u_plan, u_mtto, u_cli, v_colab, v_loc, v_tipo, v_tool, v_kit) > 0 OR cardinality(t) < 3 THEN
    RAISE EXCEPTION 'prueba 102: faltan cuentas, aerogeneradores o catálogos';
  END IF;

  -- Técnico nuevo (como postgres): no está en ningún proyecto
  INSERT INTO public.collaborators (first_name, last_name) VALUES ('Técnico T', 'Prueba ops_13') RETURNING id INTO vT;

  -- T1 ------------------------------------------------------------------------------------------------------------------------
  pA := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_13 A', 'BORRADOR', v_farm))::uuid;
  ASSERT (SELECT workflow_state FROM public.projects_backoffice WHERE id = pA) = 'BORRADOR', 'T1 A no quedó en BORRADOR';
  -- cola de comercial: mismo predicado que ops_05 (decide_commercial_approval y listAwaitingCommercial)
  ASSERT NOT EXISTS (
           SELECT 1 FROM public.projects_backoffice p
            WHERE p.id = pA
              AND p.status IN ('planificacion', 'programado') AND p.commercial_approved_at IS NULL
              AND (p.workflow_state IS NOT DISTINCT FROM 'POR_APROBAR_COMERCIAL'
                   OR (p.workflow_state IS NOT DISTINCT FROM 'EN_PLANEACION' AND coalesce(btrim(p.return_reason), '') = ''))),
         'T1 el borrador aparece en la cola de comercial';
  RAISE NOTICE 'T1 ok: el borrador se crea y no está en la cola de comercial';

  -- T2 ------------------------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'name = ''prueba ops_13 A (editado)''', pA)) IS NULL,
         'T2 no se pudo editar el borrador';
  ASSERT (SELECT workflow_state FROM public.projects_backoffice WHERE id = pA) = 'BORRADOR', 'T2 editar sacó a A de BORRADOR';
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'workflow_state = ''BORRADOR''', pA)) IS NULL,
         'T2 BORRADOR → BORRADOR falló';
  v_err := pg_temp.error_de(u_plan, format(sql_upd, 'status = ''cancelado''', pA));
  ASSERT v_err LIKE '22023 %', format('T2 cancelar el borrador: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'workflow_state = ''EN_PLANEACION''', pA)) IS NULL,
         'T2 BORRADOR → EN_PLANEACION falló';
  ASSERT (SELECT workflow_state FROM public.projects_backoffice WHERE id = pA) = 'EN_PLANEACION', 'T2 A no quedó en EN_PLANEACION';
  v_err := pg_temp.error_de(u_plan, format(sql_upd, 'workflow_state = ''BORRADOR''', pA));
  ASSERT v_err LIKE '22023 %', format('T2 EN_PLANEACION → BORRADOR: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT workflow_state FROM public.projects_backoffice WHERE id = pA) = 'EN_PLANEACION', 'T2 A volvió a BORRADOR';
  -- ya terminado, cambiar status vuelve a poder (la regla es solo del borrador)
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'status = ''programado''', pA)) IS NULL, 'T2 A terminado no cambia de status';

  pB := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_13 B', 'BORRADOR', v_farm))::uuid;
  v_err := pg_temp.error_de(u_plan, format(sql_upd, 'workflow_state = ''APROBADO''', pB));
  ASSERT v_err IS NOT NULL, 'T2 el planner aprobó un borrador';
  BEGIN
    UPDATE public.projects_backoffice SET workflow_state = 'APROBADO' WHERE id = pB;
    v_err := NULL;
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  ASSERT v_err LIKE '22023 %', format('T2 borrador → APROBADO como postgres: %s', coalesce(v_err, 'sin error'));
  BEGIN
    UPDATE public.projects_backoffice SET workflow_state = 'POR_APROBAR_COMERCIAL' WHERE id = pB;
    v_err := NULL;
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  ASSERT v_err LIKE '22023 %', format('T2 borrador → POR_APROBAR_COMERCIAL: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT workflow_state FROM public.projects_backoffice WHERE id = pB) = 'BORRADOR', 'T2 B salió de BORRADOR';
  RAISE NOTICE 'T2 ok: del borrador solo a EN_PLANEACION; nada vuelve a BORRADOR; el status del borrador no cambia: %', v_err;

  -- T3 ------------------------------------------------------------------------------------------------------------------------
  SELECT code INTO cB FROM public.projects_backoffice WHERE id = pB;
  ASSERT cB IS NOT NULL, 'T3 la base no asignó código a B';
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_wind_farms (project_id, wind_farm_id, is_primary) VALUES (%L, %L, true)',
                                         pB, v_farm)) IS NULL, 'T3 no se pudo poner el parque';
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_turbines (project_id, turbine_id) SELECT %L, unnest(%L::uuid[])',
                                         pB, ARRAY[t[1], t[2]])) IS NULL, 'T3 no se pudieron poner los aerogeneradores';
  v_team := pg_temp.como(u_plan, format('INSERT INTO public.project_teams (project_id, name) VALUES (%L, ''Equipo A'') RETURNING id::text',
                                        pB))::uuid;
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
                                         pB, v_team, t[1])) IS NULL, 'T3 no se pudo repartir el aerogenerador';
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_technicians (project_id, collaborator_id, team_id) VALUES (%L, %L, %L)',
                                         pB, vT, v_team)) IS NULL, 'T3 no se pudo poner al técnico';
  dB := (pg_temp.como(u_plan, format(sql_crear, pB, jsonb_build_array(
           jsonb_build_object('turbine_id', t[1], 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))))::uuid[])[1];
  ASSERT (SELECT location_id FROM public.repair_damages WHERE id = dB) = v_loc, 'T3 el daño no quedó con su ubicación';
  -- foto del paso 5 (como en la prueba 92) y una herramienta sin marcar (no es trabajo de campo: ops_11)
  INSERT INTO public.project_damage_photos (project_id, damage_id, storage_path, source)
  VALUES (pB, dB, 'prueba102/' || dB || '/paso5.jpg', 'captura');
  PERFORM pg_temp.app(format('INSERT INTO public.repair_damage_tools (damage_id, tool_id, is_used, marked_by, marked_at) '
                             'VALUES (%L, %s, false, %L, now())', dB, v_tool, v_colab));
  v_f := pg_temp.filas(pB);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_each_text(v_f) e WHERE e.value::int = 0), format('T3 faltan datos antes de descartar: %s', v_f);

  v_err := pg_temp.error_de(u_plan, format(sql_descartar, pB));
  ASSERT v_err IS NULL, format('T3 descartar B: %s', v_err);
  v_f := pg_temp.filas(pB);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_each_text(v_f) e WHERE e.value::int <> 0), format('T3 quedaron filas: %s', v_f);
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_damage_photos WHERE damage_id = dB), 'T3 quedó la foto del paso 5';
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_tools WHERE damage_id = dB), 'T3 quedó la herramienta sin marcar';
  ASSERT EXISTS (SELECT 1 FROM public.collaborators WHERE id = vT), 'T3 se borró el colaborador';
  SELECT * INTO v_audit FROM public.audit_logs WHERE action = 'PROJECT_DRAFT_DISCARDED' AND record_id = pB::text;
  ASSERT FOUND, 'T3 sin auditoría PROJECT_DRAFT_DISCARDED';
  ASSERT v_audit.old_data ->> 'code' = cB AND v_audit.user_id = u_plan AND v_audit.table_name = 'public.projects_backoffice',
         format('T3 auditoría: %s', to_jsonb(v_audit));
  RAISE NOTICE 'T3 ok: el borrador desaparece con todo y queda la auditoría de %', cB;

  -- T4 ------------------------------------------------------------------------------------------------------------------------
  pC := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_13 C', 'BORRADOR', v_farm))::uuid;
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_turbines (project_id, turbine_id) SELECT %L, unnest(%L::uuid[])',
                                         pC, ARRAY[t[1], t[2]])) IS NULL, 'T4 no se pudieron poner los aerogeneradores';
  dC := (pg_temp.como(u_plan, format(sql_crear, pC, jsonb_build_array(
           jsonb_build_object('turbine_id', t[2], 'blade_position', 'B', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))))::uuid[])[1];
  -- cada caso en su propia subtransacción: se mete el trabajo de campo, se intenta descartar y se deshace con U0102
  FOR v_r IN SELECT * FROM (VALUES
    ('damage_day_progress',
     format('INSERT INTO public.damage_day_progress (id, project_id, turbine_id, damage_id, report_id, report_date, '
            'done_count_at_close, state, recorded_by, recorded_at) '
            'VALUES (gen_random_uuid(), %L, %L, %L, gen_random_uuid(), current_date, 0, ''CONCLUIDO'', %L, now())',
            pC, t[2], dC, v_colab)),
    ('repair_photos',
     format('INSERT INTO public.repair_photos (project_id, turbine_id, source, file_name) '
            'VALUES (%L, %L, ''reparacion'', ''prueba102.jpg'')', pC, t[1])),
    ('repair_damage_zones',
     format('INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at) '
            'VALUES (gen_random_uuid(), %L, %s, %L, now())', dC, v_loc, v_colab)),
    ('repair_damage_tool_kits',
     format('INSERT INTO public.repair_damage_tool_kits (damage_id, kit_code, tool_ids, confirmed_by, confirmed_at) '
            'VALUES (%L, %L, ARRAY[%s]::smallint[], %L, now())', dC, v_kit, v_tool, v_colab)),
    ('repair_damage_tools (is_used)',
     format('INSERT INTO public.repair_damage_tools (damage_id, tool_id, is_used, marked_by, marked_at) '
            'VALUES (%L, %s, true, %L, now())', dC, v_tool, v_colab))
  ) AS x(caso, ins) LOOP
    BEGIN
      PERFORM pg_temp.app(v_r.ins);
      v_antes := pg_temp.filas(pC);
      v_err := pg_temp.error_de(u_plan, format(sql_descartar, pC));
      ASSERT v_err = '42501 El borrador ya tiene trabajo de campo; no se puede descartar',
             format('T4 descartar con %s: %s', v_r.caso, coalesce(v_err, 'sin error'));
      ASSERT pg_temp.filas(pC) = v_antes, format('T4 %s: se borró algo: %s → %s', v_r.caso, v_antes, pg_temp.filas(pC));
      ASSERT EXISTS (SELECT 1 FROM public.repair_damages WHERE id = dC), format('T4 %s: se borró el daño', v_r.caso);
      RAISE NOTICE 'T4 % impide descartar', v_r.caso;
      RAISE EXCEPTION 'deshacer el caso' USING ERRCODE = 'U0102';
    EXCEPTION WHEN SQLSTATE 'U0102' THEN
      NULL;
    END;
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_zones WHERE damage_id = dC)
     AND NOT EXISTS (SELECT 1 FROM public.repair_damage_tool_kits WHERE damage_id = dC)
     AND NOT EXISTS (SELECT 1 FROM public.repair_damage_tools WHERE damage_id = dC)
     AND NOT EXISTS (SELECT 1 FROM public.damage_day_progress WHERE project_id = pC)
     AND NOT EXISTS (SELECT 1 FROM public.repair_photos WHERE project_id = pC),
         'T4 un caso no se deshizo';
  v_antes := pg_temp.filas(pC);
  ASSERT NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'PROJECT_DRAFT_DISCARDED' AND record_id = pC::text),
         'T4 quedó auditoría de un descarte negado';
  RAISE NOTICE 'T4 ok: con trabajo de campo se niega y no se borra nada: %', v_err;

  -- T5 ------------------------------------------------------------------------------------------------------------------------
  pD := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_13 D', 'EN_PLANEACION', v_farm))::uuid;
  v_err := pg_temp.error_de(u_plan, format(sql_descartar, pD));
  ASSERT v_err LIKE '22023 %', format('T5 descartar un proyecto en EN_PLANEACION: %s', coalesce(v_err, 'sin error'));
  ASSERT EXISTS (SELECT 1 FROM public.projects_backoffice WHERE id = pD), 'T5 se borró D';
  v_err := pg_temp.error_de(u_cli, format(sql_descartar, pC));
  ASSERT v_err LIKE '42501 %', format('T5 el cliente: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_mtto, format(sql_descartar, pC));
  ASSERT v_err LIKE '42501 %', format('T5 planner_mtto sobre un borrador de Palas: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_descartar, gen_random_uuid()));
  ASSERT v_err LIKE '42501 %', format('T5 un id que no existe: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.filas(pC) = v_antes, 'T5 se borró algo de C';
  ASSERT NOT has_function_privilege('anon', 'public.discard_project_draft(uuid)', 'EXECUTE'), 'T5 anon ejecuta la RPC';
  ASSERT has_function_privilege('authenticated', 'public.discard_project_draft(uuid)', 'EXECUTE'), 'T5 authenticated no ejecuta la RPC';
  RAISE NOTICE 'T5 ok: solo borradores, solo con permiso y alcance: %', v_err;
END $$;

\echo '102_ops_13: OK'

ROLLBACK;
