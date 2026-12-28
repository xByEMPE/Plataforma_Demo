-- 92_ops_08_fotos_de_danos.sql — prueba de supabase/proposals/ops_08_fotos_de_danos.sql (depende de ops_07)
-- Todo dentro de BEGIN … ROLLBACK: no deja datos.
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_08_fotos_de_danos.sql; sed 's/^BEGIN;$//' docker/local-db/tests/92_ops_08_fotos_de_danos.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/92_ops_08_fotos_de_danos.sql
--
-- Datos propios: un proyecto de palas en el parque SEDENA con el equipo A (el reparador entra a él) y un proyecto de Mantenimiento
-- sin responsables que el planner no ve (con un daño y una foto puestos por postgres).
-- R1 remove_damage_photo: el planner y el coordinador quitan una foto (fila inactiva, devuelve la ruta); luego borran el archivo
--     de storage.objects; el archivo de una foto activa sigue sin poder borrarse.
-- R2 idempotente: quitar una foto ya inactiva devuelve la misma ruta; la foto quitada no cuenta para quien la lee como activa.
-- R3 supervisor, técnico, cliente → 42501; foto de un proyecto que no se ve y foto inexistente → 42501 (mismo mensaje); nada cambia.
-- R4 tope: con 10 fotos activas la 11.ª → «Máximo 10 fotos por daño» (no deja fila); reintentar una ruta ya activa sigue
--     siendo idempotente; reactivar una inactiva con 10 activas también se rechaza; tras quitar una entra la 11.ª.
-- R5 daño quitado (archivado): quitar su foto → P0001 «El daño ya se quitó»; sin permiso sigue dando 42501 primero.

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

DO $$
DECLARE
  u_plan uuid; u_coord uuid; u_sup uuid; u_cli uuid; u_tec uuid; v_tec_colab uuid;
  v_farm uuid := 'ff20c24a-ad3f-4ed1-ac3f-9cd804883df0';   -- SEDENA
  v_acciona uuid; v_p uuid; v_ta uuid; v_pr uuid; v_t1 uuid; v_loc uuid; v_tipo uuid;
  d1 uuid; d2 uuid; v_dr uuid; v_ph_otro uuid;
  v_err text; v_txt text; v_n int; v_path text;
  ph uuid[] := '{}'; v_id uuid; v_11 uuid; v_prefijo text;
  v_loc_lw smallint;
BEGIN
  SELECT id INTO u_plan FROM auth.users WHERE email = 'planner_palas@vindgroup.test';
  SELECT id INTO u_coord FROM auth.users WHERE email = 'coord_palas@vindgroup.test';
  SELECT id INTO u_sup FROM auth.users WHERE email = 'supervisor@vindgroup.test';
  SELECT id INTO u_cli FROM auth.users WHERE email = 'client@vindgroup.test';
  SELECT id INTO u_tec FROM auth.users WHERE email = 'repairer@vindgroup.test';
  SELECT c.id INTO v_tec_colab FROM public.collaborators c WHERE c.user_id = u_tec ORDER BY c.id LIMIT 1;
  SELECT cc.company_id INTO v_acciona FROM public.company_contacts cc WHERE cc.user_id = u_cli AND cc.is_active LIMIT 1;
  IF num_nulls(u_plan, u_coord, u_sup, u_cli, u_tec, v_tec_colab, v_acciona) > 0 THEN
    RAISE EXCEPTION 'prueba 92: faltan cuentas de prueba';
  END IF;
  SELECT id INTO v_t1 FROM public.wind_turbines WHERE farm_id = v_farm AND name = 'WTG 01';
  SELECT id INTO v_loc_lw FROM public.repair_locations WHERE zone = 'root' AND side = 'LW';
  SELECT id INTO v_tipo FROM public.repair_damage_types WHERE is_active ORDER BY name LIMIT 1;
  IF num_nulls(v_t1, v_loc_lw, v_tipo) > 0 THEN RAISE EXCEPTION 'prueba 92: faltan datos de catálogo'; END IF;

  -- Proyecto propio con el equipo A (el reparador dentro) y dos daños creados por el planner
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state, wind_farm_id, client_id)
  VALUES ('PRUEBA-OPS08', 'prueba ops_08', 'PALAS', 'planificacion', 'EN_PLANEACION', v_farm, v_acciona) RETURNING id INTO v_p;
  INSERT INTO public.project_teams (project_id, name) VALUES (v_p, 'Equipo A') RETURNING id INTO v_ta;
  INSERT INTO public.project_technicians (project_id, collaborator_id, team_id) VALUES (v_p, v_tec_colab, v_ta);
  SELECT x INTO v_txt FROM (SELECT (pg_temp.como(u_plan, format(
    'SELECT public.create_project_damages(%L::uuid, %L::jsonb)::text', v_p, jsonb_build_array(
      jsonb_build_object('turbine_id', v_t1, 'blade_position', 'A', 'location_id', v_loc_lw, 'damage_type_id', v_tipo,
                         'severity', 3, 'team_id', v_ta),
      jsonb_build_object('turbine_id', v_t1, 'blade_position', 'B', 'location_id', v_loc_lw, 'damage_type_id', v_tipo,
                         'severity', 2, 'team_id', v_ta))))) AS x) s;
  d1 := (v_txt::uuid[])[1]; d2 := (v_txt::uuid[])[2];

  -- Proyecto de Mantenimiento que el planner no ve, con un daño y una foto puestos por postgres
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state, wind_farm_id)
  VALUES ('PRUEBA-OPS08-MTTO', 'prueba ops_08 mtto', 'MANTENIMIENTO', 'planificacion', 'EN_PLANEACION', v_farm) RETURNING id INTO v_pr;
  INSERT INTO public.repair_damages (project_id, wind_farm_id, turbine_id, blade_position, location_id, damage_type_id, severity)
  VALUES (v_pr, v_farm, v_t1, 'A', v_loc_lw, v_tipo, 2) RETURNING id INTO v_dr;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('damage-photos', v_pr || '/' || v_dr || '/ajena.jpg');
  INSERT INTO public.project_damage_photos (project_id, damage_id, storage_path, source)
  VALUES (v_pr, v_dr, v_pr || '/' || v_dr || '/ajena.jpg', 'captura') RETURNING id INTO v_ph_otro;
  ASSERT pg_temp.error_de(u_plan, format('SELECT public.my_damage_permissions(%L)', v_pr)) IS NULL
     AND pg_temp.como(u_plan, format('SELECT public.my_damage_permissions(%L)::text', v_pr))::jsonb->>'can_manage' = 'false',
         'R0 el planner gestiona el proyecto de Mantenimiento';

  v_prefijo := v_p || '/' || d1 || '/';

  -- R1 quitar: planner y coordinador
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L), (''damage-photos'', %L)',
           v_prefijo || 'p1.jpg', v_prefijo || 'p2.jpg')) IS NULL, 'R1 el planner no pudo subir';
  ph := ph || pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d1, v_prefijo || 'p1.jpg'))::uuid;
  ph := ph || pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d1, v_prefijo || 'p2.jpg'))::uuid;
  -- con la foto activa el archivo no se borra
  ASSERT pg_temp.como(u_plan, format('WITH b AS (DELETE FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L RETURNING 1) SELECT count(*)::text FROM b',
           v_prefijo || 'p1.jpg')) = '0', 'R1 se borró un archivo con foto activa';
  v_path := pg_temp.como(u_plan, format('SELECT public.remove_damage_photo(%L)', ph[1]));
  ASSERT v_path = v_prefijo || 'p1.jpg', format('R1 el planner no recibió la ruta: %s', coalesce(v_path, 'NULL'));
  ASSERT (SELECT NOT is_active FROM public.project_damage_photos WHERE id = ph[1]), 'R1 la foto no quedó inactiva';
  ASSERT pg_temp.como(u_plan, format('WITH b AS (DELETE FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L RETURNING 1) SELECT count(*)::text FROM b',
           v_path)) = '1', 'R1 el planner no pudo borrar el archivo de la foto quitada';
  v_path := pg_temp.como(u_coord, format('SELECT public.remove_damage_photo(%L)', ph[2]));
  ASSERT v_path = v_prefijo || 'p2.jpg' AND (SELECT NOT is_active FROM public.project_damage_photos WHERE id = ph[2]),
         format('R1 el coordinador no quitó la foto: %s', coalesce(v_path, 'NULL'));
  ASSERT pg_temp.como(u_coord, format('WITH b AS (DELETE FROM storage.objects WHERE bucket_id = ''damage-photos'' AND name = %L RETURNING 1) SELECT count(*)::text FROM b',
           v_path)) = '1', 'R1 el coordinador no pudo borrar el archivo de la foto quitada';
  RAISE NOTICE 'R1 ok: planner y coordinador quitan la foto, reciben la ruta y borran el archivo';

  -- R2 idempotente
  v_path := pg_temp.como(u_plan, format('SELECT public.remove_damage_photo(%L)', ph[1]));
  ASSERT v_path = v_prefijo || 'p1.jpg', 'R2 quitar una foto ya inactiva no devolvió la ruta';
  ASSERT (SELECT NOT is_active FROM public.project_damage_photos WHERE id = ph[1]), 'R2 la foto se reactivó';
  ASSERT pg_temp.como(u_plan, format('SELECT count(*)::text FROM public.project_damage_photos WHERE damage_id = %L AND is_active', d1)) = '0',
         'R2 quedan fotos activas';
  RAISE NOTICE 'R2 ok: idempotente';

  -- R3 sin permiso
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L)', v_prefijo || 'p3.jpg')) IS NULL,
         'R3 no se pudo subir p3';
  ph := ph || pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d1, v_prefijo || 'p3.jpg'))::uuid;
  FOR v_n IN 1..3 LOOP
    v_err := pg_temp.error_de((ARRAY[u_sup, u_tec, u_cli])[v_n], format('SELECT public.remove_damage_photo(%L)', ph[3]));
    ASSERT v_err LIKE '42501 %', format('R3 quitó la foto el rol %s o falló distinto: %s', v_n, coalesce(v_err, 'sin error'));
  END LOOP;
  ASSERT (SELECT is_active FROM public.project_damage_photos WHERE id = ph[3]), 'R3 un rol sin permiso desactivó la foto';
  v_err := pg_temp.error_de(u_plan, format('SELECT public.remove_damage_photo(%L)', v_ph_otro));
  ASSERT v_err = '42501 Sin permiso para gestionar los daños de este proyecto', format('R3 foto de un proyecto que no ve: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT is_active FROM public.project_damage_photos WHERE id = v_ph_otro), 'R3 se desactivó la foto de otro proyecto';
  v_err := pg_temp.error_de(u_plan, format('SELECT public.remove_damage_photo(%L)', gen_random_uuid()));
  ASSERT v_err = '42501 Sin permiso para gestionar los daños de este proyecto', format('R3 foto inexistente: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, 'SELECT public.remove_damage_photo(NULL)');
  ASSERT v_err LIKE '42501 %', format('R3 foto NULL: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'R3 ok: supervisor, técnico, cliente, proyecto ajeno e inexistente → 42501';

  -- R4 tope de 10 (en d2; la foto ph[3] es de d1). Se suben y registran 10.
  v_prefijo := v_p || '/' || d2 || '/';
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) SELECT ''damage-photos'', %L || ''t'' || g || ''.jpg'' FROM generate_series(1, 11) g',
           v_prefijo)) IS NULL, 'R4 no se pudieron subir 11 archivos';
  FOR v_n IN 1..10 LOOP
    v_id := pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d2, v_prefijo || 't' || v_n || '.jpg'))::uuid;
    ASSERT v_id IS NOT NULL, format('R4 la foto %s no se registró', v_n);
  END LOOP;
  ASSERT (SELECT count(*) FROM public.project_damage_photos WHERE damage_id = d2 AND is_active) = 10, 'R4 no hay 10 fotos activas';
  v_err := pg_temp.error_de(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')', d2, v_prefijo || 't11.jpg'));
  ASSERT v_err = 'P0001 Máximo 10 fotos por daño', format('R4 la 11.ª foto: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_damage_photos WHERE storage_path = v_prefijo || 't11.jpg'), 'R4 la 11.ª dejó una fila';
  v_err := pg_temp.error_de(u_coord, format('SELECT public.register_damage_photo(%L, %L, ''captura'')', d2, v_prefijo || 't11.jpg'));
  ASSERT v_err = 'P0001 Máximo 10 fotos por daño', format('R4 la 11.ª foto del coordinador: %s', coalesce(v_err, 'sin error'));
  -- reintentar una ruta ya activa no cuenta contra sí misma
  v_id := pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d2, v_prefijo || 't1.jpg'))::uuid;
  ASSERT v_id IS NOT NULL AND (SELECT count(*) FROM public.project_damage_photos WHERE damage_id = d2 AND is_active) = 10,
         'R4 reintentar una foto activa con 10 activas falló o cambió la cuenta';
  -- las fotos de otro daño no cuentan: d1 acepta fotos aunque d2 esté lleno
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''damage-photos'', %L)', v_p || '/' || d1 || '/otra.jpg')) IS NULL,
         'R4 no se pudo subir la foto de d1';
  ASSERT pg_temp.error_de(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')', d1, v_p || '/' || d1 || '/otra.jpg')) IS NULL,
         'R4 el tope de un daño afectó a otro';
  -- quitar una (t3) y reactivarla con 10 activas → rechazada; la 11.ª nueva entra al quitar
  SELECT id INTO v_id FROM public.project_damage_photos WHERE storage_path = v_prefijo || 't3.jpg';
  PERFORM pg_temp.como(u_plan, format('SELECT public.remove_damage_photo(%L)', v_id));
  ASSERT (SELECT count(*) FROM public.project_damage_photos WHERE damage_id = d2 AND is_active) = 9, 'R4 quitar no bajó a 9';
  v_11 := pg_temp.como(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')::text', d2, v_prefijo || 't11.jpg'))::uuid;
  ASSERT v_11 IS NOT NULL AND (SELECT count(*) FROM public.project_damage_photos WHERE damage_id = d2 AND is_active) = 10,
         'R4 la 11.ª no entró tras quitar una';
  v_err := pg_temp.error_de(u_plan, format('SELECT public.register_damage_photo(%L, %L, ''captura'')', d2, v_prefijo || 't3.jpg'));
  ASSERT v_err = 'P0001 Máximo 10 fotos por daño', format('R4 reactivar la quitada con 10 activas: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT NOT is_active FROM public.project_damage_photos WHERE id = v_id), 'R4 se reactivó una foto con 10 activas';
  RAISE NOTICE 'R4 ok: tope de 10 por daño, reintento idempotente, reactivar rechazado con 10, la 11.ª entra tras quitar una';

  -- R5 daño quitado (archivado): quitar su foto → P0001; el 42501 sigue primero para quien no gestiona
  UPDATE public.repair_damages SET is_archived = true WHERE id = d1;
  v_err := pg_temp.error_de(u_plan, format('SELECT public.remove_damage_photo(%L)', ph[3]));
  ASSERT v_err = 'P0001 El daño ya se quitó', format('R5 foto de un daño quitado: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT is_active FROM public.project_damage_photos WHERE id = ph[3]), 'R5 se desactivó la foto de un daño quitado';
  v_err := pg_temp.error_de(u_sup, format('SELECT public.remove_damage_photo(%L)', ph[3]));
  ASSERT v_err LIKE '42501 %', format('R5 sin permiso debe dar 42501 antes: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'R5 ok: foto de un daño quitado → P0001';
END $$;

ROLLBACK;
