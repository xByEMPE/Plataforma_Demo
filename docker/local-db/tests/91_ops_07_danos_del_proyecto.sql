-- 91_ops_07_danos_del_proyecto.sql — prueba de supabase/proposals/ops_07_danos_del_proyecto.sql
-- Todo dentro de BEGIN … ROLLBACK: no deja datos. No modifica la inspección con dron de SEDENA (solo lee dos hallazgos).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_07_danos_del_proyecto.sql; sed 's/^BEGIN;$//' docker/local-db/tests/91_ops_07_danos_del_proyecto.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/91_ops_07_danos_del_proyecto.sql
--
-- Datos propios: un proyecto de palas en el parque SEDENA (cliente ACCIONA) con los equipos A y B; el reparador entra al
-- equipo A. Como otro proyecto (otro parque, otro equipo) se usa PE-0001-26 (DOLORES).
-- T1  my_damage_permissions: planner y coordinador de palas pueden; supervisor, Calidad, técnico y cliente no.
--     can_read: planner, coordinador, Calidad y supervisor sí; comercial, dirección y cliente no; proyecto no visible no.
-- T2  planner crea 2 daños (números 1 y 2, en el orden pedido, blade_id NULL, parque, lados, en_proceso); el coordinador crea el 3;
--     la numeración toma el candado del proyecto (pg_advisory_xact_lock).
-- T3  supervisor, Calidad, técnico y cliente no crean (42501); nadie inserta directo en project_damage_photos.
-- T4  rechazos: aerogenerador de otro parque, severidad 6, medida 0, equipo de otro proyecto, campo desconocido.
-- T5  importar un hallazgo: entra; otra vez → «Ya importado»; repetido en el mismo lote → «Ya importado» y no crea nada;
--     en un proyecto de otro parque → rechazado.
-- T6  numeración: un daño legado «E3-001» no cuenta; archivar no libera el número (el siguiente no lo reutiliza).
-- T7  con un process_runs: corregir y quitar dan los mensajes exactos; sin trabajo se corrige (lados recalculados);
--     source_finding_id no se corrige; un daño legado no se toca.
-- T8  assign_damages_team: en lote, NULL quita el equipo, equipo de otro proyecto rechazado, un daño finalizado → error.
-- T9  project_team_turbines: un aerogenerador en dos equipos del proyecto falla, de otro parque falla, equipo de otro proyecto
--     falla; el coordinador (sin projects:write) no escribe.
-- T10 register_damage_photo: ruta de otro daño falla, origen inválido falla, la misma ruta dos veces devuelve el mismo id.
-- T11 el técnico del equipo lee las fotos de su daño y no las de otro equipo; planner y Calidad leen todas; cliente ninguna.
-- T12 storage (bucket damage-photos): sube el planner en la ruta de un daño del proyecto; no el supervisor, ni con un daño de otro
--     proyecto, ni con un nombre que termina en «/»; el técnico lee el archivo de su daño y no el de otro equipo; el planner
--     borra un archivo huérfano pero no uno con foto activa.
-- Ronda de correcciones 1:
-- T13 sin INSERT directo en repair_damages (Calidad y planner → 42501); Calidad sigue corrigiendo un daño visible por UPDATE.
-- T14 el supervisor lee los daños nuevos de sus proyectos y sus fotos; no los legados, ni los quitados, ni los de otra línea; no
--     escribe.
-- T15 huecos: proyecto que el planner no ve → 42501; quitar bloqueado por consumos, fotos de la app, avance diario y finalizado;
--     corregir un daño finalizado; tipos jsonb equivocados; equipo inactivo en project_team_turbines; register_damage_photo exige
--     el archivo, reactiva una foto inactiva y rechaza una captura de otro parque.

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

DO $$
DECLARE
  u_plan uuid; u_coord uuid; u_sup uuid; u_cal uuid; u_cli uuid; u_tec uuid; v_tec_colab uuid; u_com uuid; u_dir uuid;
  v_farm uuid := 'ff20c24a-ad3f-4ed1-ac3f-9cd804883df0';   -- SEDENA
  v_q uuid := 'f0f00000-0000-4000-8000-000000000001';      -- PE-0001-26 (DOLORES)
  v_acciona uuid; v_p uuid; v_ta uuid; v_tb uuid; v_tq uuid;
  v_t1 uuid; v_t2 uuid; v_t3 uuid; v_td uuid; v_loc_lw smallint; v_loc_le smallint; v_tipo uuid; v_f1 uuid; v_f2 uuid;
  v_ids uuid[]; d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; d6 uuid; v_legacy uuid; v_dq uuid;
  v_err text; v_txt text; v_n int; v_foto1 uuid; v_foto2 uuid; v_foto3 uuid; v_r record;
  v_tc uuid; v_pr uuid; v_dr uuid; v_dq_new uuid; v_cap uuid; v_key bigint; e uuid[];
  sql_crear text := 'SELECT public.create_project_damages(%L::uuid, %L::jsonb)::text';
BEGIN
  -- Cuentas
  SELECT id INTO u_plan FROM auth.users WHERE email = 'planner_palas@vindgroup.test';
  SELECT id INTO u_coord FROM auth.users WHERE email = 'coord_palas@vindgroup.test';
  SELECT id INTO u_sup FROM auth.users WHERE email = 'supervisor@vindgroup.test';
  SELECT id INTO u_cal FROM auth.users WHERE email = 'quality@vindgroup.test';
  SELECT id INTO u_cli FROM auth.users WHERE email = 'client@vindgroup.test';
  SELECT id INTO u_tec FROM auth.users WHERE email = 'repairer@vindgroup.test';
  SELECT c.id INTO v_tec_colab FROM public.collaborators c WHERE c.user_id = u_tec ORDER BY c.id LIMIT 1;
  SELECT user_id INTO u_com FROM public.user_roles WHERE role_key = 'comercial' ORDER BY user_id LIMIT 1;
  SELECT user_id INTO u_dir FROM public.user_roles WHERE role_key = 'direccion' ORDER BY user_id LIMIT 1;
  SELECT cc.company_id INTO v_acciona FROM public.company_contacts cc WHERE cc.user_id = u_cli AND cc.is_active LIMIT 1;
  IF num_nulls(u_plan, u_coord, u_sup, u_cal, u_cli, u_tec, v_tec_colab, v_acciona, u_com, u_dir) > 0 THEN
    RAISE EXCEPTION 'prueba 91: faltan cuentas de prueba';
  END IF;

  -- Catálogos e inspección (solo lectura)
  SELECT id INTO v_t1 FROM public.wind_turbines WHERE farm_id = v_farm AND name = 'WTG 01';
  SELECT id INTO v_t2 FROM public.wind_turbines WHERE farm_id = v_farm AND name = 'WTG 02';
  SELECT id INTO v_t3 FROM public.wind_turbines WHERE farm_id = v_farm AND name = 'WTG 03';
  SELECT wt.id INTO v_td FROM public.wind_turbines wt JOIN public.projects_backoffice p ON p.wind_farm_id = wt.farm_id
   WHERE p.id = v_q ORDER BY wt.name LIMIT 1;
  SELECT id INTO v_loc_lw FROM public.repair_locations WHERE zone = 'root' AND side = 'LW';
  SELECT id INTO v_loc_le FROM public.repair_locations WHERE zone = 'tip' AND side = 'LE';
  SELECT id INTO v_tipo FROM public.repair_damage_types WHERE is_active ORDER BY name LIMIT 1;
  SELECT f.id INTO v_f1 FROM public.findings f JOIN public.captures c ON c.id = f.capture_id JOIN public.blades b ON b.id = c.blade_id
    JOIN public.turbines t ON t.id = b.turbine_id
   WHERE t.project_id = '5e1e69ff-4574-49bd-a816-b16e7544a6a7' AND f.type = 'damage' ORDER BY f.id LIMIT 1;
  SELECT f.id INTO v_f2 FROM public.findings f JOIN public.captures c ON c.id = f.capture_id JOIN public.blades b ON b.id = c.blade_id
    JOIN public.turbines t ON t.id = b.turbine_id
   WHERE t.project_id = '5e1e69ff-4574-49bd-a816-b16e7544a6a7' AND f.type = 'damage' AND f.id <> v_f1 ORDER BY f.id LIMIT 1;
  SELECT id INTO v_tq FROM public.project_teams WHERE project_id = v_q ORDER BY id LIMIT 1;
  IF num_nulls(v_t1, v_t2, v_t3, v_td, v_loc_lw, v_loc_le, v_tipo, v_f1, v_f2, v_tq) > 0 THEN
    RAISE EXCEPTION 'prueba 91: faltan datos de catálogo o de la inspección de SEDENA';
  END IF;

  -- Proyecto propio en SEDENA, equipos A y B, el reparador en el equipo A
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state, wind_farm_id, client_id)
  VALUES ('PRUEBA-OPS07', 'prueba ops_07', 'PALAS', 'planificacion', 'EN_PLANEACION', v_farm, v_acciona) RETURNING id INTO v_p;
  INSERT INTO public.project_teams (project_id, name) VALUES (v_p, 'Equipo A') RETURNING id INTO v_ta;
  INSERT INTO public.project_teams (project_id, name) VALUES (v_p, 'Equipo B') RETURNING id INTO v_tb;
  INSERT INTO public.project_teams (project_id, name, is_active) VALUES (v_p, 'Equipo C (inactivo)', false) RETURNING id INTO v_tc;
  -- Proyecto de Mantenimiento sin responsables (ni el planner de palas ni el supervisor lo ven) con un daño puesto por postgres
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state, wind_farm_id)
  VALUES ('PRUEBA-OPS07-MTTO', 'prueba ops_07 mtto', 'MANTENIMIENTO', 'planificacion', 'EN_PLANEACION',
          (SELECT wind_farm_id FROM public.projects_backoffice WHERE id = v_q)) RETURNING id INTO v_pr;
  INSERT INTO public.repair_damages (project_id, wind_farm_id, turbine_id, blade_position, location_id, damage_type_id, severity)
  VALUES (v_pr, (SELECT wind_farm_id FROM public.projects_backoffice WHERE id = v_q), v_td, 'A', v_loc_lw, v_tipo, 2)
  RETURNING id INTO v_dr;
  SELECT c.id INTO v_cap FROM public.captures c JOIN public.findings f ON f.capture_id = c.id WHERE f.id = v_f1;
  INSERT INTO public.project_technicians (project_id, collaborator_id, team_id) VALUES (v_p, v_tec_colab, v_ta);
  -- con ops_09 el reparto del paso 4 (T9) solo admite aerogeneradores del proyecto (project_turbines)
  INSERT INTO public.project_turbines (project_id, turbine_id) VALUES (v_p, v_t1), (v_p, v_t2), (v_p, v_t3);

  -- T1
  ASSERT pg_temp.como(u_plan, format('SELECT public.my_damage_permissions(%L)::text', v_p))::jsonb->>'can_manage' = 'true',
         'T1 el planner de palas no puede gestionar';
  ASSERT pg_temp.como(u_coord, format('SELECT public.my_damage_permissions(%L)::text', v_p))::jsonb->>'can_manage' = 'true',
         'T1 el coordinador de palas no puede gestionar';
  ASSERT pg_temp.como(u_sup, format('SELECT public.my_damage_permissions(%L)::text', v_p))::jsonb->>'can_manage' = 'false',
         'T1 el supervisor puede gestionar';
  ASSERT pg_temp.como(u_cal, format('SELECT public.my_damage_permissions(%L)::text', v_p))::jsonb->>'can_manage' = 'false',
         'T1 Calidad puede gestionar';
  ASSERT pg_temp.como(u_tec, format('SELECT public.my_damage_permissions(%L)::text', v_p))::jsonb->>'can_manage' = 'false',
         'T1 el técnico puede gestionar';
  ASSERT pg_temp.como(u_cli, format('SELECT public.my_damage_permissions(%L)::text', v_p))::jsonb->>'can_manage' = 'false',
         'T1 el cliente puede gestionar';
  -- can_read (ronda final): la oficina que revisa reparaciones y el supervisor leen; comercial, dirección y cliente no
  FOR v_r IN SELECT * FROM (VALUES (u_plan, true, 'planner'), (u_coord, true, 'coordinador'), (u_cal, true, 'Calidad'),
                                    (u_sup, true, 'supervisor'), (u_com, false, 'comercial'), (u_dir, false, 'dirección'),
                                    (u_cli, false, 'cliente')) AS x(uid, esperado, quien) LOOP
    ASSERT (pg_temp.como(v_r.uid, format('SELECT public.my_damage_permissions(%L)::text', v_p))::jsonb->>'can_read')::boolean
           = v_r.esperado, format('T1 can_read de %s no es %s', v_r.quien, v_r.esperado);
  END LOOP;
  ASSERT (pg_temp.como(u_plan, format('SELECT public.my_damage_permissions(%L)::text', v_pr))::jsonb->>'can_read') = 'false',
         'T1 el planner lee los daños de un proyecto que no ve';
  RAISE NOTICE 'T1 ok';

  -- T2
  v_ids := pg_temp.como(u_plan, format(sql_crear, v_p, jsonb_build_array(
             jsonb_build_object('turbine_id', v_t1, 'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo,
                                'severity', 3, 'length_mm', 120, 'width_mm', 30, 'radius_start_mm', 5000, 'radius_end_mm', 5120,
                                'team_id', v_ta),
             jsonb_build_object('turbine_id', v_t2, 'blade_position', 'B', 'location_id', v_loc_le, 'damage_type_id', v_tipo,
                                'severity', 2, 'team_id', NULL))))::uuid[];
  ASSERT cardinality(v_ids) = 2, 'T2 no devolvió 2 ids';
  d1 := v_ids[1]; d2 := v_ids[2];
  SELECT * INTO v_r FROM public.repair_damages WHERE id = d1;
  ASSERT v_r.repair_number = '1' AND v_r.blade_id IS NULL AND v_r.turbine_id = v_t1 AND v_r.blade_position = 'A'
         AND v_r.wind_farm_id = v_farm AND v_r.status = 'en_proceso' AND v_r.shell_side = 'LW' AND v_r.edge_side IS NULL
         AND v_r.team_id = v_ta AND v_r.length_mm = 120 AND v_r.radius_end_mm = 5120 AND NOT v_r.is_archived
         AND v_r.source_finding_id IS NULL,
         format('T2 el daño 1 quedó mal: %s', to_jsonb(v_r));
  SELECT * INTO v_r FROM public.repair_damages WHERE id = d2;
  ASSERT v_r.repair_number = '2' AND v_r.blade_id IS NULL AND v_r.turbine_id = v_t2 AND v_r.edge_side = 'LE'
         AND v_r.shell_side IS NULL AND v_r.team_id IS NULL AND v_r.length_mm IS NULL,
         format('T2 el daño 2 quedó mal: %s', to_jsonb(v_r));
  v_key := hashtextextended('ops_07.repair_number:' || v_p::text, 0);
  ASSERT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted AND objsubid = 1
                    AND classid::bigint = (v_key >> 32) & 4294967295 AND objid::bigint = v_key & 4294967295),
         'T2 la numeración no tomó el candado de este proyecto';
  v_ids := pg_temp.como(u_coord, format(sql_crear, v_p, jsonb_build_array(
             jsonb_build_object('turbine_id', v_t1, 'blade_position', 'C', 'location_id', v_loc_lw, 'damage_type_id', v_tipo,
                                'severity', 1, 'team_id', v_tb))))::uuid[];
  d3 := v_ids[1];
  ASSERT (SELECT repair_number FROM public.repair_damages WHERE id = d3) = '3', 'T2 el coordinador no recibió el número 3';
  RAISE NOTICE 'T2 ok: números 1, 2 (planner) y 3 (coordinador), blade_id NULL';

  -- T3
  v_txt := jsonb_build_array(jsonb_build_object('turbine_id', v_t1, 'blade_position', 'A', 'location_id', v_loc_lw,
                                                'damage_type_id', v_tipo, 'severity', 3))::text;
  FOR v_r IN SELECT * FROM (VALUES ('supervisor', u_sup), ('quality', u_cal), ('tecnico', u_tec), ('cliente', u_cli)) a(etiqueta, uid) LOOP
    v_err := pg_temp.error_de(v_r.uid, format(sql_crear, v_p, v_txt));
    ASSERT v_err LIKE '42501 %', format('T3 %s creó un daño o falló distinto: %s', v_r.etiqueta, coalesce(v_err, 'sin error'));
  END LOOP;
  v_err := pg_temp.error_de(u_plan, format(
    'INSERT INTO public.project_damage_photos (project_id, damage_id, storage_path, source) VALUES (%L, %L, %L, ''captura'')',
    v_p, d1, v_p || '/' || d1 || '/directo.jpg'));
  ASSERT v_err LIKE '42501 %', format('T3 el planner insertó directo en project_damage_photos: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T3 ok: supervisor, Calidad, técnico y cliente no crean; sin escritura directa de fotos';

  -- T4
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(jsonb_build_object('turbine_id', v_td,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 3))));
  ASSERT v_err = 'P0001 El aerogenerador no es del parque del proyecto', format('T4 otro parque: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(jsonb_build_object('turbine_id', v_t1,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 6))));
  ASSERT v_err = 'P0001 La categoría debe ser de 1 a 5', format('T4 severidad 6: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(jsonb_build_object('turbine_id', v_t1,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 3, 'width_mm', 0))));
  ASSERT v_err = 'P0001 Las medidas deben ser mayores que cero', format('T4 medida 0: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(jsonb_build_object('turbine_id', v_t1,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 3, 'team_id', v_tq))));
  ASSERT v_err = 'P0001 El equipo no es un equipo activo de este proyecto', format('T4 equipo ajeno: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(jsonb_build_object('turbine_id', v_t1,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 3, 'repair_number', '99'))));
  ASSERT v_err = 'P0001 Campo desconocido en el daño: repair_number', format('T4 campo desconocido: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE project_id = v_p) = 3, 'T4 un rechazo dejó daños';
  RAISE NOTICE 'T4 ok: otro parque, severidad 6, medida 0, equipo ajeno y campo desconocido rechazados';

  -- T5
  v_txt := jsonb_build_array(jsonb_build_object('turbine_id', v_t3, 'blade_position', 'A', 'location_id', v_loc_le,
                                                'damage_type_id', v_tipo, 'severity', 4, 'source_finding_id', v_f1))::text;
  d4 := (pg_temp.como(u_plan, format(sql_crear, v_p, v_txt))::uuid[])[1];
  ASSERT (SELECT source_finding_id = v_f1 AND repair_number = '4' FROM public.repair_damages WHERE id = d4), 'T5 la importación quedó mal';
  v_err := pg_temp.error_de(u_coord, format(sql_crear, v_p, v_txt));
  ASSERT v_err = 'P0001 Ya importado', format('T5 el mismo hallazgo otra vez: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(
             jsonb_build_object('turbine_id', v_t3, 'blade_position', 'B', 'location_id', v_loc_le, 'damage_type_id', v_tipo,
                                'severity', 2, 'source_finding_id', v_f2),
             jsonb_build_object('turbine_id', v_t3, 'blade_position', 'B', 'location_id', v_loc_le, 'damage_type_id', v_tipo,
                                'severity', 2, 'source_finding_id', v_f2))));
  ASSERT v_err = 'P0001 Ya importado', format('T5 repetido en el lote: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damages WHERE source_finding_id = v_f2), 'T5 el lote rechazado dejó un daño';
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_q, jsonb_build_array(jsonb_build_object('turbine_id', v_td,
             'blade_position', 'A', 'location_id', v_loc_le, 'damage_type_id', v_tipo, 'severity', 2, 'source_finding_id', v_f2))));
  ASSERT v_err = 'P0001 El hallazgo no es un daño de una inspección de este parque',
         format('T5 hallazgo de otro parque: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T5 ok: importa una vez; «Ya importado» en otra llamada y en el mismo lote; otro parque rechazado';

  -- T6 (el daño legado lo inserta postgres: el portal no crea daños legados)
  INSERT INTO public.repair_damages (project_id, wind_farm_id, turbine_id, blade_position, location_id, damage_type_id, severity,
                                     repair_number, legacy_source, legacy_id)
  VALUES (v_p, v_farm, v_t2, 'C', v_loc_lw, v_tipo, 2, 'E3-001', 'prueba_91', 'E3-001') RETURNING id INTO v_legacy;
  v_txt := jsonb_build_array(jsonb_build_object('turbine_id', v_t2, 'blade_position', 'A', 'location_id', v_loc_lw,
                                                'damage_type_id', v_tipo, 'severity', 1))::text;
  d5 := (pg_temp.como(u_plan, format(sql_crear, v_p, v_txt))::uuid[])[1];
  ASSERT (SELECT repair_number FROM public.repair_damages WHERE id = d5) = '5', 'T6 el legado E3-001 movió la numeración';
  ASSERT pg_temp.error_de(u_plan, format('SELECT public.archive_project_damage(%L)', d5)) IS NULL, 'T6 no se pudo quitar el daño 5';
  ASSERT (SELECT is_archived AND repair_number = '5' FROM public.repair_damages WHERE id = d5), 'T6 el daño quitado perdió su número';
  d6 := (pg_temp.como(u_plan, format(sql_crear, v_p, v_txt))::uuid[])[1];
  ASSERT (SELECT repair_number FROM public.repair_damages WHERE id = d6) = '6', 'T6 se reutilizó el número de un daño quitado';
  v_err := pg_temp.error_de(u_plan, format('SELECT public.archive_project_damage(%L)', d5));
  ASSERT v_err = 'P0001 El daño ya se quitó', format('T6 quitar dos veces: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T6 ok: E3-001 no cuenta (siguiente 5); quitar el 5 no lo libera (siguiente 6)';

  -- T7 (el process_runs lo inserta postgres, como si lo hubiera mandado la app)
  INSERT INTO public.process_runs (id, damage_id, process_id, status, params)
  VALUES (gen_random_uuid(), d1, (SELECT min(id) FROM public.repair_processes), 'BORRADOR', '{}');
  v_err := pg_temp.error_de(u_plan, format('SELECT public.update_project_damage(%L, %L)', d1, '{"severity": 4}'));
  ASSERT v_err = 'P0001 El daño ya tiene trabajo de campo; no se puede corregir', format('T7 corregir: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('SELECT public.archive_project_damage(%L)', d1));
  ASSERT v_err = 'P0001 El daño ya tiene trabajo de campo; no se puede quitar', format('T7 quitar: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.error_de(u_coord, format('SELECT public.update_project_damage(%L, %L)', d2,
           jsonb_build_object('severity', 5, 'location_id', v_loc_lw, 'length_mm', 80))) IS NULL, 'T7 no se pudo corregir el daño 2';
  SELECT * INTO v_r FROM public.repair_damages WHERE id = d2;
  ASSERT v_r.severity = 5 AND v_r.shell_side = 'LW' AND v_r.edge_side IS NULL AND v_r.length_mm = 80 AND v_r.turbine_id = v_t2
         AND v_r.repair_number = '2' AND v_r.team_id IS NULL, format('T7 la corrección quedó mal: %s', to_jsonb(v_r));
  v_err := pg_temp.error_de(u_plan, format('SELECT public.update_project_damage(%L, %L)', d2,
             jsonb_build_object('source_finding_id', v_f2)));
  ASSERT v_err = 'P0001 Campo no editable: source_finding_id', format('T7 source_finding_id: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('SELECT public.update_project_damage(%L, %L)', d2, '{"turbine_id": null}'));
  ASSERT v_err = 'P0001 El aerogenerador no es del parque del proyecto', format('T7 quitar aerogenerador: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('SELECT public.update_project_damage(%L, %L)', v_legacy, '{"severity": 4}'));
  ASSERT v_err = 'P0001 Este daño no se gestiona desde el portal', format('T7 daño legado: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_sup, format('SELECT public.update_project_damage(%L, %L)', d2, '{"severity": 4}'));
  ASSERT v_err LIKE '42501 %', format('T7 el supervisor corrigió: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T7 ok: con process_runs no se corrige ni se quita (mensajes exactos); sin trabajo se corrige';

  -- T8
  ASSERT pg_temp.como(u_plan, format('SELECT public.assign_damages_team(%L::uuid[], %L)::text', ARRAY[d2, d3], v_tb)) = '2',
         'T8 la asignación en lote no cambió 2 daños';
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE id IN (d2, d3) AND team_id = v_tb) = 2, 'T8 la asignación no quedó';
  ASSERT pg_temp.como(u_coord, format('SELECT public.assign_damages_team(%L::uuid[], NULL)::text', ARRAY[d2])) = '1',
         'T8 quitar el equipo no cambió 1 daño';
  ASSERT (SELECT team_id IS NULL FROM public.repair_damages WHERE id = d2), 'T8 el equipo no se quitó';
  v_err := pg_temp.error_de(u_plan, format('SELECT public.assign_damages_team(%L::uuid[], %L)', ARRAY[d2], v_tq));
  ASSERT v_err = 'P0001 El equipo no es un equipo activo de este proyecto', format('T8 equipo ajeno: %s', coalesce(v_err, 'sin error'));
  UPDATE public.repair_damages SET status = 'finalizado' WHERE id = d3;   -- como lo haría la app
  v_err := pg_temp.error_de(u_plan, format('SELECT public.assign_damages_team(%L::uuid[], %L)', ARRAY[d2, d3], v_ta));
  ASSERT v_err = 'P0001 Hay daños finalizados: su equipo ya no cambia', format('T8 finalizado: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT team_id IS NULL FROM public.repair_damages WHERE id = d2), 'T8 el lote rechazado cambió un daño';
  v_err := pg_temp.error_de(u_sup, format('SELECT public.assign_damages_team(%L::uuid[], %L)', ARRAY[d2], v_ta));
  ASSERT v_err LIKE '42501 %', format('T8 el supervisor asignó: %s', coalesce(v_err, 'sin error'));
  PERFORM pg_temp.como(u_plan, format('SELECT public.assign_damages_team(%L::uuid[], %L)::text', ARRAY[d2], v_tb));
  RAISE NOTICE 'T8 ok: lote, quitar equipo, equipo ajeno y daño finalizado';

  -- T9
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
           v_p, v_ta, v_t1)) IS NULL, 'T9 el planner no pudo dar un aerogenerador al equipo A';
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
             v_p, v_tb, v_t1));
  ASSERT v_err = '23505 El aerogenerador ya es de otro equipo del proyecto', format('T9 dos equipos: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
             v_p, v_ta, v_td));
  ASSERT v_err = '23514 El aerogenerador no es del parque del proyecto', format('T9 otro parque: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
             v_p, v_tq, v_t2));
  ASSERT v_err = '23514 El equipo no es de este proyecto', format('T9 equipo ajeno: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
             v_p, v_tc, v_t3));
  ASSERT v_err = '23514 El equipo no está activo', format('T9 equipo inactivo: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_coord, format('INSERT INTO public.project_team_turbines (project_id, team_id, turbine_id) VALUES (%L, %L, %L)',
             v_p, v_tb, v_t2));
  ASSERT v_err LIKE '42501 %', format('T9 el coordinador (sin projects:write) escribió: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.error_de(u_plan, format('UPDATE public.project_team_turbines SET team_id = %L WHERE project_id = %L AND turbine_id = %L',
           v_tb, v_p, v_t1)) IS NULL, 'T9 no se pudo pasar el aerogenerador al equipo B';
  ASSERT pg_temp.como(u_coord, format('SELECT count(*)::text FROM public.project_team_turbines WHERE project_id = %L', v_p)) = '1',
         'T9 el coordinador no lee los aerogeneradores del equipo';
  ASSERT pg_temp.como(u_cli, format('SELECT count(*)::text FROM public.project_team_turbines WHERE project_id = %L', v_p)) = '0',
         'T9 el cliente lee los aerogeneradores del equipo';
  RAISE NOTICE 'T9 ok: un aerogenerador por equipo, del parque y de un equipo del proyecto';

  -- T10 (fotos: d1 es del equipo A, d2 del equipo B). Primero se sube el archivo (storage.objects), luego se registra.
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L), (''damage-photos'', %L), (''damage-photos'', %L)',
           v_p || '/' || d1 || '/a.jpg', v_p || '/' || d2 || '/b.jpg', v_p || '/' || d2 || '/insp.jpg')) IS NULL, 'T10 el planner no pudo subir';
  v_err := pg_temp.error_de(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')', d2, v_p || '/' || d1 || '/a.jpg'));
  ASSERT v_err = 'P0001 La ruta de la foto no es de este daño', format('T10 ruta de otro daño: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''otro'')', d2, v_p || '/' || d2 || '/b.jpg'));
  ASSERT v_err = 'P0001 El origen de la foto debe ser captura o inspeccion', format('T10 origen: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_sup, format('SELECT public.register_damage_photo(%L, %L, ''captura'')', d2, v_p || '/' || d2 || '/b.jpg'));
  ASSERT v_err LIKE '42501 %', format('T10 el supervisor registró una foto: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')', d2, v_p || '/' || d2 || '/nosubida.jpg'));
  ASSERT v_err = 'P0001 La foto no se ha subido', format('T10 foto sin archivo: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_damage_photos WHERE storage_path LIKE '%/nosubida.jpg'), 'T10 quedó una fila sin archivo';
  v_foto1 := pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d1, v_p || '/' || d1 || '/a.jpg'));
  v_foto2 := pg_temp.como(u_coord, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d2, v_p || '/' || d2 || '/b.jpg'));
  v_foto3 := pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''inspeccion'', %L)::text', d2,
                                         v_p || '/' || d2 || '/insp.jpg', v_cap));
  ASSERT (SELECT source = 'inspeccion' AND source_capture_id = v_cap FROM public.project_damage_photos WHERE id = v_foto3),
         'T10 la foto de la inspección quedó mal';
  ASSERT pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d1, v_p || '/' || d1 || '/a.jpg'))::uuid
         = v_foto1, 'T10 registrar la misma ruta dos veces dio otra fila';
  ASSERT (SELECT uploaded_by = u_plan AND project_id = v_p AND is_active FROM public.project_damage_photos WHERE id = v_foto1),
         'T10 la foto quedó mal';
  UPDATE public.project_damage_photos SET is_active = false WHERE id = v_foto1;   -- foto dada de baja; un reintento la reactiva
  v_txt := pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d1, v_p || '/' || d1 || '/a.jpg'));
  ASSERT v_txt::uuid = v_foto1, 'T10 el reintento de una foto inactiva dio otra fila';
  ASSERT (SELECT is_active FROM public.project_damage_photos WHERE id = v_foto1), 'T10 el reintento no reactivó la foto';
  RAISE NOTICE 'T10 ok: exige el archivo, ruta y origen; captura de la inspección; reintento idempotente y reactiva';

  -- T11
  ASSERT pg_temp.como(u_tec, format('SELECT count(*)::text FROM public.project_damage_photos WHERE damage_id = %L', d1)) = '1',
         'T11 el técnico del equipo A no lee la foto de su daño';
  ASSERT pg_temp.como(u_tec, format('SELECT count(*)::text FROM public.project_damage_photos WHERE damage_id = %L', d2)) = '0',
         'T11 el técnico del equipo A lee la foto de un daño del equipo B';
  ASSERT pg_temp.como(u_plan, format('SELECT count(*)::text FROM public.project_damage_photos WHERE project_id = %L', v_p)) = '3',
         'T11 el planner no lee todas las fotos';
  ASSERT pg_temp.como(u_cal, format('SELECT count(*)::text FROM public.project_damage_photos WHERE project_id = %L', v_p)) = '3',
         'T11 Calidad no lee todas las fotos';
  ASSERT pg_temp.como(u_cli, format('SELECT count(*)::text FROM public.project_damage_photos WHERE project_id = %L', v_p)) = '0',
         'T11 el cliente lee fotos';
  RAISE NOTICE 'T11 ok: el técnico lee la foto de su daño y no la de otro equipo';

  -- T12
  v_err := pg_temp.error_de(u_sup, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L)',
             v_p || '/' || d2 || '/c.jpg'));
  ASSERT v_err LIKE '42501 %', format('T12 el supervisor subió: %s', coalesce(v_err, 'sin error'));
  SELECT id INTO v_dq FROM public.repair_damages WHERE project_id = v_q ORDER BY id LIMIT 1;
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L)',
             v_p || '/' || v_dq || '/c.jpg'));
  ASSERT v_err LIKE '42501 %', format('T12 subió con un daño de otro proyecto: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L)',
             v_p || '/' || d2 || '/carpeta/'));
  ASSERT v_err LIKE '42501 %', format('T12 subió un nombre que termina en «/»: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.como(u_tec, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L',
           v_p || '/' || d1 || '/a.jpg')) = '1', 'T12 el técnico no lee el archivo de su daño';
  ASSERT pg_temp.como(u_tec, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L',
           v_p || '/' || d2 || '/b.jpg')) = '0', 'T12 el técnico lee el archivo de un daño de otro equipo';
  ASSERT pg_temp.como(u_cli, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''damage-photos'''))  = '0',
         'T12 el cliente lee archivos de daños';
  -- borrar: un archivo con foto activa no se borra; uno huérfano (registro fallido) sí; el supervisor no borra
  ASSERT pg_temp.como(u_plan, format('WITH b AS (DELETE FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L RETURNING 1) SELECT count(*)::text FROM b',
           v_p || '/' || d1 || '/a.jpg')) = '0', 'T12 se borró un archivo con foto activa';
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L)',
           v_p || '/' || d2 || '/huerfana.jpg')) IS NULL, 'T12 no se pudo subir la huérfana';
  ASSERT pg_temp.como(u_sup, format('WITH b AS (DELETE FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L RETURNING 1) SELECT count(*)::text FROM b',
           v_p || '/' || d2 || '/huerfana.jpg')) = '0', 'T12 el supervisor borró un archivo';
  ASSERT pg_temp.como(u_plan, format('WITH b AS (DELETE FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L RETURNING 1) SELECT count(*)::text FROM b',
           v_p || '/' || d2 || '/huerfana.jpg')) = '1', 'T12 el planner no pudo borrar la huérfana';
  RAISE NOTICE 'T12 ok: storage damage-photos (subir, leer, borrar huérfanas)';

  -- T13 sin INSERT directo en repair_damages
  v_txt := format('INSERT INTO public.repair_damages (project_id, wind_farm_id, turbine_id, blade_position, repair_number) '
                  'VALUES (%L, %L, %L, ''A'', ''999'')', v_p, v_farm, v_t1);
  v_err := pg_temp.error_de(u_cal, v_txt);
  ASSERT v_err LIKE '42501 %', format('T13 Calidad insertó un daño directo: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, v_txt);
  ASSERT v_err LIKE '42501 %', format('T13 el planner insertó un daño directo: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.como(u_cal, format('WITH u AS (UPDATE public.repair_damages SET description = ''corregido por Calidad'' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u',
           d2)) = '1', 'T13 Calidad ya no corrige un daño visible';
  ASSERT (SELECT description = 'corregido por Calidad' FROM public.repair_damages WHERE id = d2), 'T13 la corrección de Calidad no quedó';
  RAISE NOTICE 'T13 ok: sin INSERT directo (Calidad, planner); Calidad sigue corrigiendo por UPDATE';

  -- T14 supervisor: solo lectura de daños nuevos de sus proyectos
  ASSERT pg_temp.como(u_sup, format('SELECT count(*)::text FROM public.repair_damages WHERE id = %L', d1)) = '1',
         'T14 el supervisor no lee un daño nuevo de su proyecto';
  ASSERT pg_temp.como(u_sup, format('SELECT count(*)::text FROM public.repair_damages WHERE id = %L', v_legacy)) = '0',
         'T14 el supervisor lee un daño legado';
  ASSERT pg_temp.como(u_sup, format('SELECT count(*)::text FROM public.repair_damages WHERE id = %L', d5)) = '0',
         'T14 el supervisor lee un daño quitado';
  ASSERT pg_temp.como(u_sup, format('SELECT count(*)::text FROM public.repair_damages WHERE id = %L', v_dr)) = '0',
         'T14 el supervisor lee un daño de un proyecto de otra línea';
  ASSERT pg_temp.como(u_sup, format('SELECT count(*)::text FROM public.project_damage_photos WHERE project_id = %L', v_p)) = '3',
         'T14 el supervisor no lee las fotos de los daños de su proyecto';
  ASSERT pg_temp.como(u_sup, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L',
           v_p || '/' || d1 || '/a.jpg')) = '1', 'T14 el supervisor no lee el archivo de una foto';
  ASSERT pg_temp.como(u_sup, format('WITH u AS (UPDATE public.repair_damages SET description = ''supervisor'' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u',
           d1)) = '0', 'T14 el supervisor corrigió un daño';
  v_err := pg_temp.error_de(u_sup, format('SELECT public.archive_project_damage(%L)', d2));
  ASSERT v_err LIKE '42501 %', format('T14 el supervisor quitó un daño: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T14 ok: el supervisor lee daños nuevos y sus fotos; no legados, quitados ni de otra línea; no escribe';

  -- T15 huecos
  ASSERT pg_temp.como(u_plan, format('SELECT public.my_damage_permissions(%L)::text', v_pr))::jsonb->>'can_manage' = 'false',
         'T15 el planner gestiona un proyecto que no ve';
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_pr, jsonb_build_array(jsonb_build_object('turbine_id', v_td,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 3))));
  ASSERT v_err LIKE '42501 %', format('T15 proyecto que no ve: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(jsonb_build_object('turbine_id', v_t1,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 3, 'length_mm', 'abc'))));
  ASSERT v_err = 'P0001 Las medidas deben ser números', format('T15 medida "abc": %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p, jsonb_build_array(jsonb_build_object('turbine_id', 5,
             'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 3))));
  ASSERT v_err = 'P0001 El aerogenerador no es del parque del proyecto', format('T15 turbine_id número: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('SELECT public.update_project_damage(%L, %L)', d3, '{"severity": 2}'));
  ASSERT v_err = 'P0001 El daño está finalizado y no admite cambios', format('T15 corregir finalizado: %s', coalesce(v_err, 'sin error'));
  -- quitar: cuatro daños, cada uno con un solo tipo de trabajo (puestos por postgres sin disparadores ni FK, como datos de la app)
  e := pg_temp.como(u_plan, format(sql_crear, v_p, (SELECT jsonb_agg(jsonb_build_object('turbine_id', v_t2, 'blade_position', 'A',
         'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 2)) FROM generate_series(1, 4))))::uuid[];
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by, recorded_at)
  VALUES (gen_random_uuid(), v_p, v_t2, e[1], (SELECT id FROM public.materials ORDER BY id LIMIT 1), 1, 'pza', v_tec_colab, now());
  INSERT INTO public.photos (id, context, project_id, taken_by, captured_at, capture_elapsed_ms, storage_path, sha256, width_px, height_px,
                             size_bytes, watermark_applied, watermark_text, damage_id, process_id, photo_type_id)
  VALUES (gen_random_uuid(), 'REPAIR', v_p, v_tec_colab, now(), 0, 'prueba91/foto.jpg', repeat('a', 64), 1, 1, 1, false, '', e[2],
          (SELECT min(id) FROM public.repair_processes), (SELECT min(id) FROM public.repair_photo_types));
  INSERT INTO public.damage_day_progress (id, project_id, turbine_id, damage_id, report_id, report_date, done_count_at_close, state,
                                          recorded_by, recorded_at)
  VALUES (gen_random_uuid(), v_p, v_t2, e[3], gen_random_uuid(), current_date, 0, 'CONCLUIDO', v_tec_colab, now());
  PERFORM set_config('session_replication_role', 'origin', true);
  UPDATE public.repair_damages SET status = 'finalizado' WHERE id = e[4];
  FOR v_n IN 1..4 LOOP
    v_err := pg_temp.error_de(u_coord, format('SELECT public.archive_project_damage(%L)', e[v_n]));
    ASSERT v_err = 'P0001 El daño ya tiene trabajo de campo; no se puede quitar',
           format('T15 quitar con trabajo %s (consumo, foto, avance, finalizado): %s', v_n, coalesce(v_err, 'sin error'));
  END LOOP;
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE id = ANY (e) AND is_archived) = 0, 'T15 se quitó un daño con trabajo';
  -- foto «inspeccion» con una captura de otro parque: un daño nuevo en PE-0001-26 (DOLORES) con la captura de SEDENA
  v_dq_new := (pg_temp.como(u_plan, format(sql_crear, v_q, jsonb_build_array(jsonb_build_object('turbine_id', v_td,
                'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo, 'severity', 2))))::uuid[])[1];
  v_err := pg_temp.error_de(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''inspeccion'', %L)', v_dq_new,
             v_q || '/' || v_dq_new || '/x.jpg', v_cap));
  ASSERT v_err = 'P0001 La captura no es de una inspección de este parque', format('T15 captura de otro parque: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T15 ok: proyecto no visible, tipos jsonb, corregir finalizado, quitar con consumo/foto/avance/finalizado, captura de otro parque';
END $$;

ROLLBACK;
