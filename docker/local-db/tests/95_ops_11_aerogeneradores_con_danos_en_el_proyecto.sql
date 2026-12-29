-- 95_ops_11_aerogeneradores_con_danos_en_el_proyecto.sql — prueba de supabase/proposals/ops_11_aerogeneradores_con_daños_en_el_proyecto.sql
-- Todo dentro de BEGIN … ROLLBACK: no deja datos.
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_11_aerogeneradores_con_daños_en_el_proyecto.sql; sed 's/^BEGIN;$//' docker/local-db/tests/95_ops_11_aerogeneradores_con_danos_en_el_proyecto.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/95_ops_11_aerogeneradores_con_danos_en_el_proyecto.sql
--
-- Datos propios: un proyecto de palas en el parque SEDENA creado por el planner, «viejo» (sin project_turbines), con un daño en
-- t1, una captura (repair_photos) en t2 y otra en un aerogenerador de otro parque (el de PE-0001-26).
-- T1  RPC project_locked_turbines: el planner recibe {t1, t2} (el de otro parque no cuenta); el cliente → 42501; anon no la ejecuta.
-- T2  alta del paso 3 sin los bloqueados → «Hay daños o capturas en aerogeneradores fuera del proyecto» y no queda nada; con
--     ellos en la misma sentencia pasa.
-- T3  una captura nueva fuera del proyecto (t4) no impide quitar otro aerogenerador (t3); un alta sin t4 se rechaza; con t4
--     pasa; quitar t1 (daño vivo) → «No se puede quitar: tiene daños o capturas».
-- T4  guardia de ops_09 con la app: un daño quitado en t5 con herramientas marcadas, kit o zona impide quitar t5 (y t5 sale
--     bloqueado en la RPC); una herramienta desmarcada (is_used = false) no; sin nada se quita.
-- T5  archive_project_damage con la app: herramientas marcadas, kit o zona → «El daño ya tiene trabajo de campo; no se puede
--     quitar»; con la herramienta desmarcada se quita.
-- T6  ningún proyecto con project_turbines tiene daños o capturas de su parque fuera de ellos (relleno de ops_11).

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

-- Ejecuta p_sql como postgres sin disparadores ni FK (datos de la app, como en la prueba 93)
CREATE FUNCTION pg_temp.app(p_sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  EXECUTE p_sql;
  PERFORM set_config('session_replication_role', 'origin', true);
END $$;

CREATE FUNCTION pg_temp.ordenado(a uuid[]) RETURNS uuid[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg(x ORDER BY x), '{}'::uuid[]) FROM unnest(a) x;
$$;

DO $$
DECLARE
  u_plan uuid; u_cli uuid; v_colab uuid;
  v_farm uuid := 'ff20c24a-ad3f-4ed1-ac3f-9cd804883df0';   -- SEDENA
  v_q uuid := 'f0f00000-0000-4000-8000-000000000001';      -- PE-0001-26 (otro parque)
  t uuid[]; v_td uuid; v_loc smallint; v_tipo uuid; v_tool smallint; v_kit text;
  v_p uuid; v_ids uuid[]; dA uuid; dB uuid; dC uuid; v_err text; v_r record; v_locked uuid[];
  sql_crear text := 'SELECT public.create_project_damages(%L::uuid, %L::jsonb)::text';
  sql_quitar text := 'SELECT public.archive_project_damage(%L)';
  sql_rpc text := 'SELECT public.project_locked_turbines(%L)::text';
  sql_alta text := 'INSERT INTO public.project_turbines (project_id, turbine_id) SELECT %L, unnest(%L::uuid[])';
  sql_baja text := 'WITH b AS (DELETE FROM public.project_turbines WHERE project_id = %L AND turbine_id = %L RETURNING 1) SELECT count(*)::text FROM b';
  msg_fuera text := 'P0001 Hay daños o capturas en aerogeneradores fuera del proyecto';
  msg_baja text := 'P0001 No se puede quitar: tiene daños o capturas';
  msg_campo text := 'P0001 El daño ya tiene trabajo de campo; no se puede quitar';
BEGIN
  SELECT id INTO u_plan FROM auth.users WHERE email = 'planner_palas@vindgroup.test';
  SELECT id INTO u_cli FROM auth.users WHERE email = 'client@vindgroup.test';
  SELECT c.id INTO v_colab FROM public.collaborators c JOIN auth.users u ON u.id = c.user_id
   WHERE u.email = 'repairer@vindgroup.test' AND c.is_active ORDER BY c.id LIMIT 1;
  SELECT array_agg(id ORDER BY name) INTO t FROM public.wind_turbines WHERE farm_id = v_farm;
  SELECT wt.id INTO v_td FROM public.wind_turbines wt JOIN public.projects_backoffice p ON p.wind_farm_id = wt.farm_id
   WHERE p.id = v_q ORDER BY wt.name LIMIT 1;
  SELECT id INTO v_loc FROM public.repair_locations WHERE zone = 'root' AND side = 'LW';
  SELECT id INTO v_tipo FROM public.repair_damage_types WHERE is_active ORDER BY name LIMIT 1;
  SELECT min(id) INTO v_tool FROM public.tools;
  SELECT min(code) INTO v_kit FROM public.field_tool_kits;
  IF num_nulls(u_plan, u_cli, v_colab, v_td, v_loc, v_tipo, v_tool, v_kit) > 0 OR cardinality(t) < 5 THEN
    RAISE EXCEPTION 'prueba 95: faltan cuentas, aerogeneradores o catálogos';
  END IF;

  -- Proyecto «viejo»: sin project_turbines, con un daño en t1 y capturas en t2 y en otro parque
  v_p := pg_temp.como(u_plan, format(
    'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state, wind_farm_id) '
    'VALUES (''prueba ops_11'', ''PALAS'', ''planificacion'', ''EN_PLANEACION'', %L) RETURNING id::text', v_farm))::uuid;
  v_ids := pg_temp.como(u_plan, format(sql_crear, v_p, jsonb_build_array(
             jsonb_build_object('turbine_id', t[1], 'blade_position', 'A', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))))::uuid[];
  dA := v_ids[1];
  PERFORM pg_temp.app(format('INSERT INTO public.repair_photos (project_id, turbine_id, source, file_name) VALUES '
                             '(%L, %L, ''reparacion'', ''prueba95-t2.jpg''), (%L, %L, ''reparacion'', ''prueba95-otro.jpg'')',
                             v_p, t[2], v_p, v_td));

  -- T1 ------------------------------------------------------------------------------------------------------------------------
  v_locked := pg_temp.como(u_plan, format(sql_rpc, v_p))::uuid[];
  ASSERT pg_temp.ordenado(v_locked) = pg_temp.ordenado(ARRAY[t[1], t[2]]),
         format('T1 bloqueados %s, se esperaban t1 y t2', v_locked);
  v_err := pg_temp.error_de(u_cli, format(sql_rpc, v_p));
  ASSERT v_err = '42501 Sin permiso para ver este proyecto', format('T1 el cliente: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT has_function_privilege('anon', 'public.project_locked_turbines(uuid)', 'EXECUTE'), 'T1 anon ejecuta la RPC';
  RAISE NOTICE 'T1 ok: la RPC da los aerogeneradores con daños o capturas del parque; el cliente no';

  -- T2 ------------------------------------------------------------------------------------------------------------------------
  v_err := pg_temp.error_de(u_plan, format(sql_alta, v_p, ARRAY[t[3]]));
  ASSERT v_err = msg_fuera, format('T2 alta sin los bloqueados: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_turbines WHERE project_id = v_p), 'T2 el alta rechazada dejó filas';
  ASSERT pg_temp.error_de(u_plan, format(sql_alta, v_p, ARRAY[t[1], t[2], t[3]])) IS NULL, 'T2 el alta con los bloqueados falló';
  RAISE NOTICE 'T2 ok: el paso 3 no deja fuera los aerogeneradores con daños o capturas';

  -- T3 ------------------------------------------------------------------------------------------------------------------------
  PERFORM pg_temp.app(format('INSERT INTO public.repair_photos (project_id, turbine_id, source, file_name) '
                             'VALUES (%L, %L, ''reparacion'', ''prueba95-t4.jpg'')', v_p, t[4]));
  ASSERT pg_temp.como(u_plan, format(sql_baja, v_p, t[3])) = '1', 'T3 una captura fuera del proyecto impidió quitar otro';
  v_err := pg_temp.error_de(u_plan, format(sql_alta, v_p, ARRAY[t[5]]));
  ASSERT v_err = msg_fuera, format('T3 alta sin t4: %s', coalesce(v_err, 'sin error'));
  ASSERT t[4] = ANY (pg_temp.como(u_plan, format(sql_rpc, v_p))::uuid[]), 'T3 la RPC no bloquea t4';
  ASSERT pg_temp.error_de(u_plan, format(sql_alta, v_p, ARRAY[t[4], t[5]])) IS NULL, 'T3 el alta con t4 falló';
  v_err := pg_temp.error_de(u_plan, format(sql_baja, v_p, t[1]));
  ASSERT v_err = msg_baja, format('T3 quitar t1 con daño: %s', coalesce(v_err, 'sin error'));
  RAISE NOTICE 'T3 ok: una captura nueva fuera no bloquea quitar; el alta la exige; el daño vivo no se quita';

  -- T4 ------------------------------------------------------------------------------------------------------------------------
  v_ids := pg_temp.como(u_plan, format(sql_crear, v_p, jsonb_build_array(
             jsonb_build_object('turbine_id', t[5], 'blade_position', 'B', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 2))))::uuid[];
  dB := v_ids[1];
  ASSERT pg_temp.error_de(u_plan, format(sql_quitar, dB)) IS NULL, 'T4 no se pudo quitar el daño de t5';
  FOR v_r IN SELECT * FROM (VALUES
    ('repair_damage_tools (is_used)',
     format('INSERT INTO public.repair_damage_tools (damage_id, tool_id, is_used, marked_by, marked_at) VALUES (%L, %s, true, %L, now())',
            dB, v_tool, v_colab),
     format('DELETE FROM public.repair_damage_tools WHERE damage_id = %L', dB)),
    ('repair_damage_tool_kits',
     format('INSERT INTO public.repair_damage_tool_kits (damage_id, kit_code, tool_ids, confirmed_by, confirmed_at) VALUES (%L, %L, ARRAY[%s]::smallint[], %L, now())',
            dB, v_kit, v_tool, v_colab),
     format('DELETE FROM public.repair_damage_tool_kits WHERE damage_id = %L', dB)),
    ('repair_damage_zones',
     format('INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at) VALUES (gen_random_uuid(), %L, %s, %L, now())',
            dB, v_loc, v_colab),
     format('DELETE FROM public.repair_damage_zones WHERE damage_id = %L', dB))
  ) AS x(tabla, ins, del) LOOP
    PERFORM pg_temp.app(v_r.ins);
    v_err := pg_temp.error_de(u_plan, format(sql_baja, v_p, t[5]));
    ASSERT v_err = msg_baja, format('T4 %s: %s', v_r.tabla, coalesce(v_err, 'sin error'));
    ASSERT t[5] = ANY (pg_temp.como(u_plan, format(sql_rpc, v_p))::uuid[]), format('T4 la RPC no bloquea t5 con %s', v_r.tabla);
    PERFORM pg_temp.app(v_r.del);
    RAISE NOTICE 'T4 % impide quitar el aerogenerador', v_r.tabla;
  END LOOP;
  PERFORM pg_temp.app(format('INSERT INTO public.repair_damage_tools (damage_id, tool_id, is_used, marked_by, marked_at) '
                             'VALUES (%L, %s, false, %L, now())', dB, v_tool, v_colab));
  ASSERT NOT (t[5] = ANY (pg_temp.como(u_plan, format(sql_rpc, v_p))::uuid[])), 'T4 una herramienta desmarcada bloquea t5';
  ASSERT pg_temp.como(u_plan, format(sql_baja, v_p, t[5])) = '1', 'T4 no se pudo quitar t5 con la herramienta desmarcada';
  RAISE NOTICE 'T4 ok: herramientas marcadas, kit y zonas impiden quitar el aerogenerador; desmarcada no';

  -- T5 ------------------------------------------------------------------------------------------------------------------------
  v_ids := pg_temp.como(u_plan, format(sql_crear, v_p, jsonb_build_array(
             jsonb_build_object('turbine_id', t[2], 'blade_position', 'C', 'location_id', v_loc, 'damage_type_id', v_tipo, 'severity', 3))))::uuid[];
  dC := v_ids[1];
  FOR v_r IN SELECT * FROM (VALUES
    ('repair_damage_tools (is_used)',
     format('INSERT INTO public.repair_damage_tools (damage_id, tool_id, is_used, marked_by, marked_at) VALUES (%L, %s, true, %L, now())',
            dC, v_tool, v_colab),
     format('DELETE FROM public.repair_damage_tools WHERE damage_id = %L', dC)),
    ('repair_damage_tool_kits',
     format('INSERT INTO public.repair_damage_tool_kits (damage_id, kit_code, tool_ids, confirmed_by, confirmed_at) VALUES (%L, %L, ARRAY[%s]::smallint[], %L, now())',
            dC, v_kit, v_tool, v_colab),
     format('DELETE FROM public.repair_damage_tool_kits WHERE damage_id = %L', dC)),
    ('repair_damage_zones',
     format('INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at) VALUES (gen_random_uuid(), %L, %s, %L, now())',
            dC, v_loc, v_colab),
     format('DELETE FROM public.repair_damage_zones WHERE damage_id = %L', dC))
  ) AS x(tabla, ins, del) LOOP
    PERFORM pg_temp.app(v_r.ins);
    v_err := pg_temp.error_de(u_plan, format(sql_quitar, dC));
    ASSERT v_err = msg_campo, format('T5 %s: %s', v_r.tabla, coalesce(v_err, 'sin error'));
    PERFORM pg_temp.app(v_r.del);
    RAISE NOTICE 'T5 % impide quitar el daño', v_r.tabla;
  END LOOP;
  PERFORM pg_temp.app(format('INSERT INTO public.repair_damage_tools (damage_id, tool_id, is_used, marked_by, marked_at) '
                             'VALUES (%L, %s, false, %L, now())', dC, v_tool, v_colab));
  ASSERT pg_temp.error_de(u_plan, format(sql_quitar, dC)) IS NULL, 'T5 no se pudo quitar el daño con la herramienta desmarcada';
  ASSERT (SELECT is_archived FROM public.repair_damages WHERE id = dC), 'T5 el daño no quedó quitado';
  ASSERT (SELECT NOT is_archived FROM public.repair_damages WHERE id = dA), 'T5 el daño de t1 cambió';
  RAISE NOTICE 'T5 ok: herramientas marcadas, kit y zonas impiden quitar el daño; desmarcada no';

  -- T6 ------------------------------------------------------------------------------------------------------------------------
  ASSERT NOT EXISTS (
           SELECT 1 FROM public.projects_backoffice p
            CROSS JOIN LATERAL unnest(private.project_locked_turbine_ids(p.id)) AS x(id)
            WHERE EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p.id)
              AND NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p.id AND pt.turbine_id = x.id)),
         'T6 hay proyectos con daños o capturas fuera de sus aerogeneradores';
  RAISE NOTICE 'T6 ok: ningún proyecto con aerogeneradores tiene daños o capturas fuera de ellos';
END $$;

ROLLBACK;
