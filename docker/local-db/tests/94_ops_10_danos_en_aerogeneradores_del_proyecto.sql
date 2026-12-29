-- 94_ops_10_danos_en_aerogeneradores_del_proyecto.sql — prueba de supabase/proposals/ops_10_danos_en_aerogeneradores_del_proyecto.sql
-- Todo dentro de BEGIN … ROLLBACK: no deja datos.
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_10_danos_en_aerogeneradores_del_proyecto.sql; sed 's/^BEGIN;$//' docker/local-db/tests/94_ops_10_danos_en_aerogeneradores_del_proyecto.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/94_ops_10_danos_en_aerogeneradores_del_proyecto.sql
--
-- Datos propios: dos proyectos de palas en el parque SEDENA creados por el planner; el primero con 2 aerogeneradores en
-- project_turbines, el segundo sin ninguno.
-- T1  proyecto con project_turbines: crear un daño en uno de ellos pasa; en otro del parque → «El aerogenerador no es del proyecto»;
--     en uno de otro parque → «El aerogenerador no es del parque del proyecto»; un lote con uno fuera no guarda nada.
-- T2  corregir: cambiar a uno del proyecto pasa; a uno fuera → mensaje exacto y el daño no cambia.
-- T3  proyecto sin project_turbines: sigue aceptando cualquiera del parque (crear y corregir) y rechaza el de otro parque.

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
  u_plan uuid;
  v_farm uuid := 'ff20c24a-ad3f-4ed1-ac3f-9cd804883df0';   -- SEDENA
  v_q uuid := 'f0f00000-0000-4000-8000-000000000001';      -- PE-0001-26 (otro parque)
  t uuid[]; v_td uuid; v_loc smallint; v_tipo uuid; v_p1 uuid; v_p2 uuid; v_d uuid; v_ids uuid[]; v_err text; v_n int;
  sql_crear text := 'SELECT public.create_project_damages(%L::uuid, %L::jsonb)::text';
  sql_corregir text := 'SELECT public.update_project_damage(%L::uuid, %L::jsonb)::text';
BEGIN
  SELECT id INTO u_plan FROM auth.users WHERE email = 'planner_palas@vindgroup.test';
  SELECT array_agg(id ORDER BY name) INTO t FROM public.wind_turbines WHERE farm_id = v_farm;
  SELECT wt.id INTO v_td FROM public.wind_turbines wt JOIN public.projects_backoffice p ON p.wind_farm_id = wt.farm_id
   WHERE p.id = v_q ORDER BY wt.name LIMIT 1;
  SELECT id INTO v_loc FROM public.repair_locations WHERE zone = 'root' AND side = 'LW';
  SELECT id INTO v_tipo FROM public.repair_damage_types WHERE is_active ORDER BY name LIMIT 1;
  IF u_plan IS NULL OR cardinality(t) < 3 OR num_nulls(v_td, v_loc, v_tipo) > 0 THEN
    RAISE EXCEPTION 'prueba 94: faltan cuentas, aerogeneradores o catálogos';
  END IF;

  v_p1 := pg_temp.como(u_plan, format(
    'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state, wind_farm_id) '
    'VALUES (''prueba ops_10 con aeros'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'', %L) RETURNING id::text', v_farm))::uuid;
  v_p2 := pg_temp.como(u_plan, format(
    'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state, wind_farm_id) '
    'VALUES (''prueba ops_10 sin aeros'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'', %L) RETURNING id::text', v_farm))::uuid;
  ASSERT pg_temp.error_de(u_plan, format('INSERT INTO public.project_turbines (project_id, turbine_id) VALUES (%L, %L), (%L, %L)',
           v_p1, t[1], v_p1, t[2])) IS NULL, 'prueba 94: no se pudieron dar de alta los aerogeneradores del proyecto';

  -- T1 ------------------------------------------------------------------------------------------------------------------------
  v_ids := pg_temp.como(u_plan, format(sql_crear, v_p1, jsonb_build_array(
             jsonb_build_object('turbine_id', t[1], 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))))::uuid[];
  v_d := v_ids[1];
  ASSERT v_d IS NOT NULL, 'T1 no se creó el daño en un aerogenerador del proyecto';
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p1, jsonb_build_array(
             jsonb_build_object('turbine_id', t[3], 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))));
  ASSERT v_err = 'P0001 El aerogenerador no es del proyecto', format('T1 aerogenerador del parque fuera del proyecto: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p1, jsonb_build_array(
             jsonb_build_object('turbine_id', v_td, 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))));
  ASSERT v_err = 'P0001 El aerogenerador no es del parque del proyecto', format('T1 otro parque: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p1, jsonb_build_array(
             jsonb_build_object('turbine_id', t[2], 'blade_position', 'B', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2),
             jsonb_build_object('turbine_id', t[3], 'blade_position', 'B', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))));
  ASSERT v_err = 'P0001 El aerogenerador no es del proyecto', format('T1 lote con uno fuera: %s', coalesce(v_err, 'sin error'));
  SELECT count(*) INTO v_n FROM public.repair_damages WHERE project_id = v_p1;
  ASSERT v_n = 1, format('T1 el lote rechazado dejó daños (%s)', v_n);
  RAISE NOTICE 'T1 ok: solo aerogeneradores del proyecto al crear';

  -- T2 ------------------------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_plan, format(sql_corregir, v_d, jsonb_build_object('turbine_id', t[2]))) IS NULL,
         'T2 no se pudo corregir a otro aerogenerador del proyecto';
  v_err := pg_temp.error_de(u_plan, format(sql_corregir, v_d, jsonb_build_object('turbine_id', t[3])));
  ASSERT v_err = 'P0001 El aerogenerador no es del proyecto', format('T2 corregir a uno fuera: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT turbine_id FROM public.repair_damages WHERE id = v_d) = t[2], 'T2 el daño cambió de aerogenerador a pesar del rechazo';
  RAISE NOTICE 'T2 ok: corregir solo a aerogeneradores del proyecto';

  -- T3 ------------------------------------------------------------------------------------------------------------------------
  v_ids := pg_temp.como(u_plan, format(sql_crear, v_p2, jsonb_build_array(
             jsonb_build_object('turbine_id', t[3], 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))))::uuid[];
  ASSERT v_ids[1] IS NOT NULL, 'T3 sin project_turbines no aceptó uno del parque';
  ASSERT pg_temp.error_de(u_plan, format(sql_corregir, v_ids[1], jsonb_build_object('turbine_id', t[1]))) IS NULL,
         'T3 sin project_turbines no dejó corregir a otro del parque';
  v_err := pg_temp.error_de(u_plan, format(sql_crear, v_p2, jsonb_build_array(
             jsonb_build_object('turbine_id', v_td, 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))));
  ASSERT v_err = 'P0001 El aerogenerador no es del parque del proyecto', format('T3 otro parque: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T3 ok: sin project_turbines se mantiene la regla del parque';
END $$;

ROLLBACK;
