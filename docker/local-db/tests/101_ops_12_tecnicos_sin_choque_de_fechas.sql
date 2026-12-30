-- 101_ops_12_tecnicos_sin_choque_de_fechas.sql — prueba de supabase/proposals/ops_12_tecnicos_sin_choque_de_fechas.sql
-- Todo dentro de BEGIN … ROLLBACK: no deja datos.
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_12_tecnicos_sin_choque_de_fechas.sql; sed 's/^BEGIN;$//' docker/local-db/tests/101_ops_12_tecnicos_sin_choque_de_fechas.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/101_ops_12_tecnicos_sin_choque_de_fechas.sql
--
-- Datos propios (creados por planner_palas): proyectos de Palas A 2027-03-01→2027-03-31, B 2027-03-15→2027-04-10,
-- C 2027-05-01→2027-05-31 y E 2027-03-01→(sin fin); técnicos nuevos T, U y V (colaboradores sin otros proyectos).
-- T1  T en A; T en B → 23P01 con el código de A; T en C → ok.
-- T2  B cancelado → T entra en B; B vuelve a planificacion → 23P01 (disparador de projects_backoffice).
-- T3  C a 2027-03-20→2027-03-25 con T dentro → 23P01 con el código de A; C a junio → ok.
-- T4  technicians_busy(B, 2027-03-15, 2027-04-10) como planner_palas → T con el código y fechas de A (y nada de B ni de C);
--     solo cuatro columnas (collaborator_id, project_code, start_date, end_date), sin project_id;
--     con fechas nulas → 0 filas; el cliente → 42501; anon no la ejecuta.
-- T5  choque previo (T en A y B, preparado con el disparador apagado): cambiar el nombre, el estatus o acortar B sin
--     quitar el choque → ok; ampliar B hasta junio (cruza con C, donde está T) → 23P01 con el código de C.
-- T6  dos altas de U en A y en B en la misma transacción → la segunda 23P01; un solo INSERT de V en A y B → 23P01 y no
--     queda nada.
-- T7  un proyecto sin end_date (E) no choca: T entra en E; technicians_busy con E y sin fin → 0 filas.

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
  u_plan uuid; u_cli uuid;
  pA uuid; pB uuid; pC uuid; pE uuid; cA text; cB text; cC text;
  vT uuid; vU uuid; vV uuid;
  v_err text; v_n int; v_tot int; v_cols text[];
  sql_proy text := 'INSERT INTO public.projects_backoffice (name, service_line, status, workflow_state, start_date, end_date) '
                   'VALUES (%L, ''PALAS'', ''planificacion'', ''EN_PLANEACION'', %L::date, %L::date) RETURNING id::text';
  sql_alta text := 'INSERT INTO public.project_technicians (project_id, collaborator_id) VALUES (%L, %L)';
  sql_upd text := 'UPDATE public.projects_backoffice SET %s WHERE id = %L';
  sql_busy text := 'SELECT count(*)::text FROM public.technicians_busy(%L, %L::date, %L::date)';
BEGIN
  SELECT id INTO u_plan FROM auth.users WHERE email = 'planner_palas@vindgroup.test';
  SELECT id INTO u_cli FROM auth.users WHERE email = 'client@vindgroup.test';
  IF num_nulls(u_plan, u_cli) > 0 THEN RAISE EXCEPTION 'prueba 101: faltan las cuentas de prueba'; END IF;

  -- Técnicos nuevos (como postgres): no están en ningún proyecto
  INSERT INTO public.collaborators (first_name, last_name) VALUES ('Técnico T', 'Prueba ops_12') RETURNING id INTO vT;
  INSERT INTO public.collaborators (first_name, last_name) VALUES ('Técnico U', 'Prueba ops_12') RETURNING id INTO vU;
  INSERT INTO public.collaborators (first_name, last_name) VALUES ('Técnico V', 'Prueba ops_12') RETURNING id INTO vV;

  pA := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_12 A', '2027-03-01', '2027-03-31'))::uuid;
  pB := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_12 B', '2027-03-15', '2027-04-10'))::uuid;
  pC := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_12 C', '2027-05-01', '2027-05-31'))::uuid;
  pE := pg_temp.como(u_plan, format(sql_proy, 'prueba ops_12 E', '2027-03-01', NULL))::uuid;
  SELECT code INTO cA FROM public.projects_backoffice WHERE id = pA;
  SELECT code INTO cB FROM public.projects_backoffice WHERE id = pB;
  SELECT code INTO cC FROM public.projects_backoffice WHERE id = pC;
  IF num_nulls(cA, cB, cC) > 0 THEN RAISE EXCEPTION 'prueba 101: la base no asignó códigos'; END IF;

  -- T1 ------------------------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_plan, format(sql_alta, pA, vT)) IS NULL, 'T1 T no entró en A';
  v_err := pg_temp.error_de(u_plan, format(sql_alta, pB, vT));
  ASSERT v_err LIKE '23P01 %' AND position(cA IN v_err) > 0 AND position('Técnico T Prueba ops_12' IN v_err) > 0,
         format('T1 T en B: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_technicians WHERE project_id = pB AND collaborator_id = vT), 'T1 T quedó en B';
  ASSERT pg_temp.error_de(u_plan, format(sql_alta, pC, vT)) IS NULL, 'T1 T no entró en C';
  RAISE NOTICE 'T1 ok: %', v_err;

  -- T2 ------------------------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'status = ''cancelado''', pB)) IS NULL, 'T2 no se pudo cancelar B';
  ASSERT pg_temp.error_de(u_plan, format(sql_alta, pB, vT)) IS NULL, 'T2 T no entró en B cancelado';
  v_err := pg_temp.error_de(u_plan, format(sql_upd, 'status = ''planificacion''', pB));
  ASSERT v_err LIKE '23P01 %' AND position(cA IN v_err) > 0, format('T2 B vuelve a planificacion: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT status FROM public.projects_backoffice WHERE id = pB) = 'cancelado', 'T2 B cambió de estatus';
  RAISE NOTICE 'T2 ok: %', v_err;

  -- T3 ------------------------------------------------------------------------------------------------------------------------
  v_err := pg_temp.error_de(u_plan, format(sql_upd, 'start_date = ''2027-03-20'', end_date = ''2027-03-25''', pC));
  ASSERT v_err LIKE '23P01 %' AND position(cA IN v_err) > 0, format('T3 C a marzo: %s', coalesce(v_err, 'sin error'));
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'start_date = ''2027-06-01'', end_date = ''2027-06-30''', pC)) IS NULL,
         'T3 C no se pudo mover a junio';
  RAISE NOTICE 'T3 ok: %', v_err;

  -- T4 ------------------------------------------------------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_plan, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) FILTER (WHERE b.project_code = cA AND b.start_date = '2027-03-01' AND b.end_date = '2027-03-31'),
         count(*)
    INTO v_n, v_tot FROM public.technicians_busy(pB, '2027-03-15', '2027-04-10') b WHERE b.collaborator_id = vT;
  SELECT array_agg(k ORDER BY k) INTO v_cols
    FROM public.technicians_busy(pB, '2027-03-15', '2027-04-10') b, jsonb_object_keys(to_jsonb(b)) k
   WHERE b.collaborator_id = vT;
  RESET ROLE;
  ASSERT v_n = 1 AND v_tot = 1, format('T4 T ocupado: %s filas con A de %s (se esperaba solo A)', v_n, v_tot);
  -- solo código y fechas (diseño §2): cuatro columnas, sin project_id
  ASSERT v_cols = ARRAY['collaborator_id', 'end_date', 'project_code', 'start_date'], format('T4 columnas de la RPC: %s', v_cols);
  ASSERT pg_get_function_result('public.technicians_busy(uuid,date,date)'::regprocedure)
         = 'TABLE(collaborator_id uuid, project_code text, start_date date, end_date date)',
         format('T4 salida de la RPC: %s', pg_get_function_result('public.technicians_busy(uuid,date,date)'::regprocedure));
  ASSERT position('project_id' IN pg_get_function_result('public.technicians_busy(uuid,date,date)'::regprocedure)) = 0,
         'T4 la RPC devuelve project_id';
  ASSERT pg_temp.como(u_plan, format(sql_busy, NULL, NULL, NULL)) = '0', 'T4 con fechas nulas devolvió filas';
  ASSERT pg_temp.como(u_plan, format(sql_busy, NULL, '2027-03-15', NULL)) = '0', 'T4 sin fin devolvió filas';
  ASSERT pg_temp.como(u_plan, format(sql_busy, NULL, '2027-03-15', '2027-04-10'))::int >= 1, 'T4 alta (p_project nulo) sin filas';
  v_err := pg_temp.error_de(u_cli, format(sql_busy, pB, '2027-03-15', '2027-04-10'));
  ASSERT v_err LIKE '42501 %', format('T4 el cliente: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT has_function_privilege('anon', 'public.technicians_busy(uuid,date,date)', 'EXECUTE'), 'T4 anon ejecuta la RPC';
  ASSERT has_function_privilege('authenticated', 'public.technicians_busy(uuid,date,date)', 'EXECUTE'),
         'T4 authenticated no ejecuta la RPC';
  RAISE NOTICE 'T4 ok: technicians_busy da a T en A; fechas nulas → 0; cliente → %', v_err;

  -- T5 ------------------------------------------------------------------------------------------------------------------------
  -- preparar el choque previo: B vigente con T dentro (T ya está en A y en B, B cancelado)
  ALTER TABLE public.projects_backoffice DISABLE TRIGGER projects_backoffice_technicians_no_overlap;
  UPDATE public.projects_backoffice SET status = 'planificacion' WHERE id = pB;
  ALTER TABLE public.projects_backoffice ENABLE TRIGGER projects_backoffice_technicians_no_overlap;
  ASSERT EXISTS (SELECT 1 FROM private.technician_conflicts(vT, pB, '2027-03-15', '2027-04-10') c WHERE c.project_id = pA),
         'T5 no quedó el choque previo A–B';
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'name = ''prueba ops_12 B (renombrado)''', pB)) IS NULL,
         'T5 no se pudo cambiar el nombre de B';
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'status = ''programado''', pB)) IS NULL,
         'T5 no se pudo programar B (choque previo)';
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'start_date = ''2027-03-20''', pB)) IS NULL,
         'T5 no se pudo acortar B sin quitar el choque previo';
  -- volver a mandar una asignación que ya está activa (upsert) no es una asignación nueva
  ASSERT pg_temp.error_de(u_plan, format(sql_alta || ' ON CONFLICT (project_id, collaborator_id) DO UPDATE SET is_active = true',
                                         pB, vT)) IS NULL,
         'T5 el upsert de una asignación activa con choque previo falló';
  -- quitar a T de B y reactivarlo sí es nuevo
  ASSERT pg_temp.error_de(u_plan, format('UPDATE public.project_technicians SET is_active = false WHERE project_id = %L AND collaborator_id = %L',
                                         pB, vT)) IS NULL, 'T5 no se pudo quitar a T de B';
  v_err := pg_temp.error_de(u_plan, format('UPDATE public.project_technicians SET is_active = true WHERE project_id = %L AND collaborator_id = %L',
                                           pB, vT));
  ASSERT v_err LIKE '23P01 %' AND position(cA IN v_err) > 0, format('T5 reactivar a T en B: %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format(sql_alta || ' ON CONFLICT (project_id, collaborator_id) DO UPDATE SET is_active = true',
                                           pB, vT));
  ASSERT v_err LIKE '23P01 %', format('T5 reactivar a T en B por upsert: %s', coalesce(v_err, 'sin error'));
  ALTER TABLE public.project_technicians DISABLE TRIGGER project_technicians_no_overlap;
  UPDATE public.project_technicians SET is_active = true WHERE project_id = pB AND collaborator_id = vT;
  ALTER TABLE public.project_technicians ENABLE TRIGGER project_technicians_no_overlap;
  v_err := pg_temp.error_de(u_plan, format(sql_upd, 'end_date = ''2027-06-15''', pB));
  ASSERT v_err LIKE '23P01 %' AND position(cC IN v_err) > 0, format('T5 ampliar B a junio: %s', coalesce(v_err, 'sin error'));
  ASSERT (SELECT end_date FROM public.projects_backoffice WHERE id = pB) = '2027-04-10', 'T5 B quedó ampliado';
  RAISE NOTICE 'T5 ok: el choque previo no bloquea; el nuevo sí: %', v_err;

  -- T6 ------------------------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_plan, format(sql_alta, pA, vU)) IS NULL, 'T6 U no entró en A';
  v_err := pg_temp.error_de(u_plan, format(sql_alta, pB, vU));
  ASSERT v_err LIKE '23P01 %' AND position(cA IN v_err) > 0, format('T6 U en B (misma transacción): %s', coalesce(v_err, 'sin error'));
  v_err := pg_temp.error_de(u_plan, format('INSERT INTO public.project_technicians (project_id, collaborator_id) VALUES (%L, %L), (%L, %L)',
                                           pA, vV, pB, vV));
  ASSERT v_err LIKE '23P01 %', format('T6 V en A y B en un solo INSERT: %s', coalesce(v_err, 'sin error'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_technicians WHERE collaborator_id = vV), 'T6 V quedó en algún proyecto';
  RAISE NOTICE 'T6 ok: %', v_err;

  -- T7 ------------------------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.error_de(u_plan, format(sql_alta, pE, vT)) IS NULL, 'T7 T no entró en E (sin fin)';
  ASSERT pg_temp.como(u_plan, format(sql_busy, pA, '2027-03-01', NULL)) = '0', 'T7 technicians_busy sin fin devolvió filas';
  ASSERT NOT EXISTS (SELECT 1 FROM private.technician_conflicts(vT, pA, '2027-03-01', '2027-03-31') c WHERE c.project_id = pE),
         'T7 E (sin fin) cuenta como choque';
  ASSERT pg_temp.error_de(u_plan, format(sql_upd, 'start_date = ''2027-02-01''', pE)) IS NULL, 'T7 no se pudo mover E (sin fin)';
  RAISE NOTICE 'T7 ok: un proyecto sin fin no choca';
END $$;

\echo '101_ops_12: OK'

ROLLBACK;
