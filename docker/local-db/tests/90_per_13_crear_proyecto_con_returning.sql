-- 90_per_13_crear_proyecto_con_returning.sql — prueba de supabase/proposals/per_13_crear_proyecto_con_returning.sql
-- Todo dentro de BEGIN … ROLLBACK: no deja datos.
-- T1 Para cada cuenta de prueba, visible_project_ids() nueva = la definición anterior (per_10, copiada abajo tal cual).
-- T2 Lo que cada cuenta lee de projects_backoffice = visible_project_ids() (vacío para el cliente, como antes).
-- T3 INSERT … RETURNING id de un proyecto de su línea funciona para planner de palas y TI (el fallo del 28-dic).
-- T4 Un planner de palas que crea un proyecto de otra línea sin ser responsable sigue sin verlo (RETURNING falla; sin
--    RETURNING el INSERT pasa): la regla de visibilidad no se abrió.
-- T5 UPDATE … RETURNING de un proyecto visible sigue funcionando para TI.
-- T6 Como antes de per_13: un planner de palas puede cambiar a otra línea un proyecto que ve (UPDATE con WHERE).

BEGIN;

CREATE TEMP TABLE cuentas (etiqueta text, uid uuid) ON COMMIT DROP;
INSERT INTO cuentas
SELECT 'planner_palas', id FROM auth.users WHERE email = 'planner_palas@vindgroup.test'
UNION ALL SELECT 'coord_palas', id FROM auth.users WHERE email = 'coord_palas@vindgroup.test'
UNION ALL (SELECT 'ti_dev', ur.user_id FROM public.user_roles ur WHERE ur.role_key = 'ti_dev' LIMIT 1)
UNION ALL (SELECT 'cliente', cc.user_id FROM public.company_contacts cc JOIN public.user_roles ur
             ON ur.user_id = cc.user_id AND ur.role_key = 'client' WHERE cc.is_active
             AND EXISTS (SELECT 1 FROM public.projects_backoffice p WHERE p.client_id = cc.company_id) LIMIT 1)
UNION ALL (SELECT 'tecnico', c.user_id FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id
            WHERE pt.is_active AND pt.team_id IS NOT NULL AND c.user_id IS NOT NULL LIMIT 1);
GRANT SELECT ON cuentas TO authenticated;

DO $$
DECLARE
  r record; v_n int; v_antes uuid[]; v_nueva uuid[]; v_lee uuid[]; v_id uuid; v_es_cliente boolean; v_id_ti uuid; v_id_plan uuid;
BEGIN
  IF (SELECT count(*) FROM cuentas WHERE uid IS NOT NULL) < 5 THEN
    RAISE EXCEPTION 'prueba 90: faltan cuentas de prueba (%)', (SELECT string_agg(etiqueta, ',') FROM cuentas);
  END IF;

  FOR r IN SELECT * FROM cuentas LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);

    -- T1: definición anterior (per_10), evaluada como postgres con las mismas credenciales
    WITH yo AS (
      SELECT (SELECT auth.uid()) AS uid, (SELECT private.my_collaborator_id()) AS colab,
             (SELECT private.has_permission('projects', 'read')) AS lee
    ), todos AS (
      SELECT EXISTS (SELECT 1 FROM public.user_roles ur, yo WHERE ur.user_id = yo.uid
                      AND NOT EXISTS (SELECT 1 FROM private.role_project_scopes s WHERE s.role_key = ur.role_key)) AS si
    ), lineas AS (
      SELECT s.service_line FROM public.user_roles ur JOIN private.role_project_scopes s ON s.role_key = ur.role_key, yo
       WHERE ur.user_id = yo.uid AND s.scope = 'linea'
    ), equipo AS (
      SELECT pt.project_id FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id, yo
       WHERE pt.team_id IS NOT NULL AND pt.is_active AND c.user_id = yo.uid
    ), cliente AS (
      SELECT cc.company_id FROM public.company_contacts cc, yo
       WHERE cc.user_id = yo.uid AND cc.is_active AND (SELECT private.has_role('client'))
    )
    SELECT coalesce(array_agg(p.id ORDER BY p.id), '{}') INTO v_antes
      FROM public.projects_backoffice p, yo, todos
     WHERE (yo.lee AND (todos.si OR p.service_line IN (SELECT service_line FROM lineas)))
        OR (yo.colab IS NOT NULL AND yo.colab IN (p.planner_id, p.supervisor_id, p.coordinator_id))
        OR p.id IN (SELECT project_id FROM equipo)
        OR p.client_id IN (SELECT company_id FROM cliente);

    SELECT coalesce(array_agg(v ORDER BY v), '{}') INTO v_nueva FROM private.visible_project_ids() v;
    IF v_antes IS DISTINCT FROM v_nueva THEN
      RAISE EXCEPTION 'T1 %: visible_project_ids cambió (antes % / ahora %)', r.etiqueta, cardinality(v_antes), cardinality(v_nueva);
    END IF;
    v_es_cliente := private.has_role('client');

    -- T2: lectura real como authenticated
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO v_lee FROM public.projects_backoffice;
    EXECUTE 'RESET ROLE';
    IF v_lee IS DISTINCT FROM (CASE WHEN v_es_cliente THEN '{}'::uuid[] ELSE v_nueva END) THEN
      RAISE EXCEPTION 'T2 %: lee % proyectos, se esperaban %', r.etiqueta, cardinality(v_lee),
        CASE WHEN v_es_cliente THEN 0 ELSE cardinality(v_nueva) END;
    END IF;
    RAISE NOTICE 'T1/T2 % ok: % proyectos visibles, lee %', r.etiqueta, cardinality(v_nueva), cardinality(v_lee);
  END LOOP;

  -- T3: crear con RETURNING (planner de palas y TI)
  FOR r IN SELECT * FROM cuentas WHERE etiqueta IN ('planner_palas', 'ti_dev') LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state)
    VALUES ('PRUEBA-P13-' || r.etiqueta, 'prueba per_13', 'PALAS', 'planificacion', 'EN_PLANEACION')
    RETURNING id INTO v_id;
    EXECUTE 'RESET ROLE';
    IF v_id IS NULL THEN RAISE EXCEPTION 'T3 %: RETURNING no devolvió el id', r.etiqueta; END IF;
    -- con ops_09 la base asigna el código (ignora el que se manda): T5 y T6 buscan el proyecto por id
    IF r.etiqueta = 'ti_dev' THEN v_id_ti := v_id; ELSE v_id_plan := v_id; END IF;
    RAISE NOTICE 'T3 % ok: crea con RETURNING', r.etiqueta;
  END LOOP;

  -- T4: planner de palas, proyecto de otra línea sin ser responsable
  SELECT * INTO r FROM cuentas WHERE etiqueta = 'planner_palas';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state)
    VALUES ('PRUEBA-P13-OTRA', 'prueba per_13', 'MANTENIMIENTO', 'planificacion', 'EN_PLANEACION')
    RETURNING id INTO v_id;
    RAISE EXCEPTION 'T4: el planner de palas vio un proyecto de otra línea';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'T4 ok: RETURNING de otra línea rechazado (%)', SQLERRM;
  END;
  INSERT INTO public.projects_backoffice (code, name, service_line, status, workflow_state)
  VALUES ('PRUEBA-P13-OTRA2', 'prueba per_13', 'MANTENIMIENTO', 'planificacion', 'EN_PLANEACION');
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'T4 ok: sin RETURNING el INSERT pasa (como antes)';

  -- T5: UPDATE … RETURNING como TI
  SELECT * INTO r FROM cuentas WHERE etiqueta = 'ti_dev';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_id := NULL;
  UPDATE public.projects_backoffice SET name = name WHERE id = v_id_ti RETURNING id INTO v_id;
  EXECUTE 'RESET ROLE';
  IF v_id IS NULL THEN RAISE EXCEPTION 'T5: UPDATE … RETURNING no devolvió el id'; END IF;
  RAISE NOTICE 'T5 ok';

  -- T6: planner de palas cambia la línea de un proyecto de su línea (antes pasaba; no debe cerrarse)
  SELECT * INTO r FROM cuentas WHERE etiqueta = 'planner_palas';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.projects_backoffice SET service_line = 'MANTENIMIENTO' WHERE id = v_id_plan;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  EXECUTE 'RESET ROLE';
  IF v_n <> 1 THEN RAISE EXCEPTION 'T6: el UPDATE cambió % filas', v_n; END IF;
  RAISE NOTICE 'T6 ok';
END $$;

ROLLBACK;
