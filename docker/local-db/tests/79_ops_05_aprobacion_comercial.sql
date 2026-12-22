-- Pruebas de supabase/proposals/ops_05_aprobacion_comercial.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_05_aprobacion_comercial.sql; sed '' docker/local-db/tests/79_ops_05_aprobacion_comercial.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/79_ops_05_aprobacion_comercial.sql
-- Cuentas del seed ficticio: comercial@vindgroup.test (projects:approve_commercial) y supervisor@vindgroup.test (sin ese permiso).
-- No depende de PE-0005-26 (alguien puede aprobarlo a mano): crea sus propios proyectos en cola (ids 79790000-…) con empresa,
-- parque y servicio de PE-0001-26. El planner del que se rechaza es el colaborador ligado a supervisor@ (tiene cuenta, recibe el aviso).
-- Para T5 usa PE-0001-26 (APROBADO en el seed).
-- T8: planner_palas@ (projects:write, sin approve_commercial) no aprueba por PATCH directo (guard_commercial_approval), pero sí
-- limpia return_reason, edita comentarios y reenvía. T9: POR_APROBAR_COMERCIAL con un motivo viejo en return_reason sigue en cola.

BEGIN;

SELECT set_config('t.com', (SELECT id::text FROM auth.users WHERE email = 'comercial@vindgroup.test'), true),
       set_config('t.sup', (SELECT id::text FROM auth.users WHERE email = 'supervisor@vindgroup.test'), true),
       set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.q_apr', '79790000-0000-4000-8000-0000000000a1', true),
       set_config('t.q_rech', '79790000-0000-4000-8000-0000000000a2', true),
       set_config('t.q_corto', '79790000-0000-4000-8000-0000000000a3', true),
       set_config('t.q_perm', '79790000-0000-4000-8000-0000000000a4', true),
       set_config('t.q_devuelto', '79790000-0000-4000-8000-0000000000a5', true),
       set_config('t.q_planner', '79790000-0000-4000-8000-0000000000a6', true),
       set_config('t.q_pausa', '79790000-0000-4000-8000-0000000000a7', true),
       set_config('t.pla', (SELECT id::text FROM auth.users WHERE email = 'planner_palas@vindgroup.test'), true);
SELECT set_config('t.cli', (SELECT client_id::text FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid), true),
       set_config('t.farm', (SELECT wind_farm_id::text FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid), true),
       set_config('t.svc', (SELECT service_id::text FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid), true),
       set_config('t.sup_colab', (SELECT c.id::text FROM public.collaborators c
                                   WHERE c.user_id = current_setting('t.sup')::uuid ORDER BY c.id LIMIT 1), true);

DO $$ BEGIN
  ASSERT current_setting('t.com') <> '' AND current_setting('t.sup') <> '', 'datos: faltan comercial@ o supervisor@ (seed ficticio)';
  ASSERT current_setting('t.cli') <> '' AND current_setting('t.farm') <> '' AND current_setting('t.svc') <> '',
         'datos: PE-0001-26 no existe o no tiene empresa, parque o servicio';
  ASSERT current_setting('t.sup_colab') <> '', 'datos: supervisor@ no tiene colaborador ligado';
  ASSERT (SELECT workflow_state FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid) = 'APROBADO',
         'datos: PE-0001-26 no está APROBADO';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                  WHERE ur.user_id = current_setting('t.com')::uuid AND rp.module_code = 'projects' AND rp.action = 'approve_commercial'),
         'datos: comercial@ no tiene projects:approve_commercial';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                      WHERE ur.user_id = current_setting('t.sup')::uuid AND rp.module_code = 'projects' AND rp.action = 'approve_commercial'),
         'datos: supervisor@ tiene projects:approve_commercial';
  ASSERT current_setting('t.pla') <> '', 'datos: falta planner_palas@ (seed ficticio)';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                  WHERE ur.user_id = current_setting('t.pla')::uuid AND rp.module_code = 'projects' AND rp.action = 'write'),
         'datos: planner_palas@ no tiene projects:write';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                      WHERE ur.user_id = current_setting('t.pla')::uuid AND rp.module_code = 'projects' AND rp.action = 'approve_commercial'),
         'datos: planner_palas@ tiene projects:approve_commercial';
END $$;

-- Datos propios: cuatro proyectos en cola y uno devuelto (con return_reason, fuera de la cola) ----------------------------------
INSERT INTO public.projects_backoffice (id, code, name, client_id, wind_farm_id, service_id, service_line, status, workflow_state,
                                        planner_id, return_reason)
SELECT x.id, x.code, 'Proyecto en cola (prueba 79) ' || x.code, current_setting('t.cli')::uuid, current_setting('t.farm')::uuid,
       current_setting('t.svc')::uuid, 'PALAS', x.estado, x.flujo, x.planner, x.motivo
  FROM (VALUES (current_setting('t.q_apr')::uuid,      'PX-7901-26', 'programado',   'POR_APROBAR_COMERCIAL', NULL::uuid, NULL::text),
               (current_setting('t.q_rech')::uuid,     'PX-7902-26', 'programado',   'EN_PLANEACION',         current_setting('t.sup_colab')::uuid, NULL),
               (current_setting('t.q_corto')::uuid,    'PX-7903-26', 'planificacion','POR_APROBAR_COMERCIAL', current_setting('t.sup_colab')::uuid, NULL),
               (current_setting('t.q_perm')::uuid,     'PX-7904-26', 'programado',   'POR_APROBAR_COMERCIAL', NULL, NULL),
               (current_setting('t.q_devuelto')::uuid, 'PX-7905-26', 'programado',   'EN_PLANEACION',         NULL, 'Ya devuelto antes'),
               -- T8: devuelto por comercial; el planner lo corrige (limpia el motivo, edita columnas) pero no puede aprobarlo
               (current_setting('t.q_planner')::uuid,  'PX-7906-26', 'programado',   'EN_PLANEACION',         NULL, 'Revisar fechas del plan'),
               -- T9: en espera de comercial con un motivo viejo (pausa) en return_reason: sigue en la cola
               (current_setting('t.q_pausa')::uuid,    'PX-7907-26', 'planificacion','POR_APROBAR_COMERCIAL', NULL, 'Pausado por clima (motivo anterior)')
       ) AS x(id, code, estado, flujo, planner, motivo);

SELECT set_config('t.user_planner', (SELECT c.user_id::text FROM public.collaborators c WHERE c.id = current_setting('t.sup_colab')::uuid), true);
SELECT set_config('t.avisos0', (SELECT count(*)::text FROM public.notifications
                                 WHERE user_id = current_setting('t.user_planner')::uuid
                                   AND link = '/operaciones/proyectos/' || current_setting('t.q_rech') || '/editar'), true);
DO $$ BEGIN
  ASSERT current_setting('t.avisos0') = '0', 'datos: ya hay avisos del proyecto de prueba';
END $$;

-- T1 aprobar: comercial@ aprueba un proyecto en cola ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT public.decide_commercial_approval(current_setting('t.q_apr')::uuid, true);
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_apr')::uuid;
  ASSERT p.workflow_state = 'APROBADO', format('T1 workflow_state quedó en %s', p.workflow_state);
  ASSERT p.commercial_approved_at IS NOT NULL, 'T1 commercial_approved_at sigue nulo';
  ASSERT p.return_reason IS NULL, 'T1 aprobar dejó un motivo de devolución';
END $$;

-- T2 rechazar: queda en EN_PLANEACION con el motivo y avisa al planner (1 fila nueva) --------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT public.decide_commercial_approval(current_setting('t.q_rech')::uuid, false, 'Falta cotización firmada');
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice; n bigint; a public.notifications;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_rech')::uuid;
  ASSERT p.workflow_state = 'EN_PLANEACION', format('T2 workflow_state quedó en %s', p.workflow_state);
  ASSERT p.return_reason = 'Falta cotización firmada', format('T2 return_reason quedó en %L', p.return_reason);
  ASSERT p.commercial_approved_at IS NULL, 'T2 el rechazo marcó commercial_approved_at';
  SELECT count(*) INTO n FROM public.notifications
   WHERE user_id = current_setting('t.user_planner')::uuid AND link = '/operaciones/proyectos/' || current_setting('t.q_rech') || '/editar';
  ASSERT n = current_setting('t.avisos0')::bigint + 1, format('T2 hay %s avisos nuevos y debería haber 1', n - current_setting('t.avisos0')::bigint);
  SELECT * INTO a FROM public.notifications
   WHERE user_id = current_setting('t.user_planner')::uuid AND link = '/operaciones/proyectos/' || current_setting('t.q_rech') || '/editar';
  ASSERT a.kind = 'sistema', format('T2 el aviso es de tipo %s', a.kind);
  ASSERT a.title = 'Proyecto devuelto por comercial: PX-7902-26', format('T2 título del aviso: %s', a.title);
  ASSERT a.body = 'Falta cotización firmada', format('T2 cuerpo del aviso: %s', a.body);
END $$;

-- T3 rechazar otra vez el mismo: error y sigue habiendo 1 aviso --------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE msg text; estado text; n bigint;
BEGIN
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.q_rech')::uuid, false, 'Otro motivo distinto');
    msg := NULL;
  EXCEPTION WHEN others THEN
    msg := SQLERRM;
    ASSERT SQLSTATE = 'P0001', format('T3 SQLSTATE %s', SQLSTATE);
  END;
  ASSERT msg = 'El proyecto no está esperando aprobación comercial', format('T3 el segundo rechazo dio %L', msg);
  -- aprobar un proyecto ya devuelto (con motivo) tampoco entra
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.q_rech')::uuid, true);
    msg := NULL;
  EXCEPTION WHEN others THEN msg := SQLERRM;
  END;
  ASSERT msg = 'El proyecto no está esperando aprobación comercial', format('T3 aprobar un devuelto dio %L', msg);
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.q_devuelto')::uuid, true);
    msg := NULL;
  EXCEPTION WHEN others THEN msg := SQLERRM;
  END;
  ASSERT msg = 'El proyecto no está esperando aprobación comercial', format('T3 aprobar el devuelto (return_reason) dio %L', msg);
  -- proyecto que no existe
  BEGIN
    PERFORM public.decide_commercial_approval('79790000-0000-4000-8000-0000000000ff'::uuid, true);
    msg := NULL;
  EXCEPTION WHEN others THEN msg := SQLERRM;
  END;
  ASSERT msg = 'El proyecto no está esperando aprobación comercial', format('T3 un proyecto inexistente dio %L', msg);
END $$;
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice; n bigint;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_rech')::uuid;
  ASSERT p.workflow_state = 'EN_PLANEACION' AND p.return_reason = 'Falta cotización firmada' AND p.commercial_approved_at IS NULL,
         'T3 el segundo intento cambió el proyecto';
  SELECT count(*) INTO n FROM public.notifications
   WHERE user_id = current_setting('t.user_planner')::uuid AND link = '/operaciones/proyectos/' || current_setting('t.q_rech') || '/editar';
  ASSERT n = current_setting('t.avisos0')::bigint + 1, format('T3 hay %s avisos y debería seguir habiendo 1', n - current_setting('t.avisos0')::bigint);
  ASSERT (SELECT return_reason FROM public.projects_backoffice WHERE id = current_setting('t.q_devuelto')::uuid) = 'Ya devuelto antes'
     AND (SELECT commercial_approved_at FROM public.projects_backoffice WHERE id = current_setting('t.q_devuelto')::uuid) IS NULL,
         'T3 el proyecto ya devuelto cambió';
END $$;

-- T4 motivo corto (y vacío / solo espacios): error del motivo, sin cambios ni aviso ----------------------------------------------
SELECT set_config('t.avisos_corto0', (SELECT count(*)::text FROM public.notifications
                                       WHERE user_id = current_setting('t.user_planner')::uuid
                                         AND link = '/operaciones/proyectos/' || current_setting('t.q_corto') || '/editar'), true);
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE msg text; motivo text;
BEGIN
  FOREACH motivo IN ARRAY ARRAY['abc', '     ', ' ab ']::text[] LOOP
    BEGIN
      PERFORM public.decide_commercial_approval(current_setting('t.q_corto')::uuid, false, motivo);
      msg := NULL;
    EXCEPTION WHEN others THEN
      msg := SQLERRM;
      ASSERT SQLSTATE = 'P0001', format('T4 SQLSTATE %s', SQLSTATE);
    END;
    ASSERT msg = 'El motivo del rechazo debe tener al menos 5 caracteres', format('T4 el motivo %L dio %L', motivo, msg);
  END LOOP;
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.q_corto')::uuid, false, NULL);
    msg := NULL;
  EXCEPTION WHEN others THEN msg := SQLERRM;
  END;
  ASSERT msg = 'El motivo del rechazo debe tener al menos 5 caracteres', format('T4 el motivo nulo dio %L', msg);
END $$;
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_corto')::uuid;
  ASSERT p.workflow_state = 'POR_APROBAR_COMERCIAL' AND p.return_reason IS NULL AND p.commercial_approved_at IS NULL,
         'T4 un motivo corto cambió el proyecto';
  ASSERT (SELECT count(*) FROM public.notifications WHERE user_id = current_setting('t.user_planner')::uuid
             AND link = '/operaciones/proyectos/' || current_setting('t.q_corto') || '/editar') = current_setting('t.avisos_corto0')::bigint,
         'T4 un motivo corto generó un aviso';
END $$;

-- T5 aprobar un proyecto ya APROBADO (PE-0001-26): error, sin cambios --------------------------------------------------------------
SELECT set_config('t.p1_antes', (SELECT row(workflow_state, commercial_approved_at, return_reason, updated_at)::text
                                   FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid), true);
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE msg text;
BEGIN
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.p1')::uuid, true);
    msg := NULL;
  EXCEPTION WHEN others THEN
    msg := SQLERRM;
    ASSERT SQLSTATE = 'P0001', format('T5 SQLSTATE %s', SQLSTATE);
  END;
  ASSERT msg = 'El proyecto no está esperando aprobación comercial', format('T5 aprobar un APROBADO dio %L', msg);
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.p1')::uuid, false, 'Motivo suficiente');
    msg := NULL;
  EXCEPTION WHEN others THEN msg := SQLERRM;
  END;
  ASSERT msg = 'El proyecto no está esperando aprobación comercial', format('T5 rechazar un APROBADO dio %L', msg);
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT row(workflow_state, commercial_approved_at, return_reason, updated_at)::text
            FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid) = current_setting('t.p1_antes'),
         'T5 el proyecto ya aprobado cambió';
END $$;

-- T6 supervisor@ (sin projects:approve_commercial): error de permiso (42501), sin cambios ------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sup'), 'email', 'supervisor@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE msg text; estado text;
BEGIN
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.q_perm')::uuid, true);
    msg := NULL;
  EXCEPTION WHEN others THEN
    msg := SQLERRM;
    ASSERT SQLSTATE = '42501', format('T6 SQLSTATE %s', SQLSTATE);
  END;
  ASSERT msg = 'Sin permiso para aprobar comercialmente', format('T6 aprobar sin permiso dio %L', msg);
  BEGIN
    PERFORM public.decide_commercial_approval(current_setting('t.q_perm')::uuid, false, 'Motivo suficiente');
    msg := NULL;
  EXCEPTION WHEN others THEN
    msg := SQLERRM;
    ASSERT SQLSTATE = '42501', format('T6 SQLSTATE %s', SQLSTATE);
  END;
  ASSERT msg = 'Sin permiso para aprobar comercialmente', format('T6 rechazar sin permiso dio %L', msg);
END $$;
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_perm')::uuid;
  ASSERT p.workflow_state = 'POR_APROBAR_COMERCIAL' AND p.return_reason IS NULL AND p.commercial_approved_at IS NULL,
         'T6 quien no tiene el permiso cambió el proyecto';
END $$;

-- T8 solo Comercial aprueba: planner_palas@ (projects:write, sin approve_commercial) no puede saltarse el RPC ----------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.pla'), 'email', 'planner_palas@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE msg text; n bigint;
BEGIN
  -- corregir el proyecto devuelto: limpiar el motivo y editar columnas normales sí puede
  UPDATE public.projects_backoffice SET return_reason = NULL, comments = 'Fechas corregidas (prueba 79)'
   WHERE id = current_setting('t.q_planner')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, format('T8 el planner no pudo limpiar el motivo ni editar comentarios (%s filas)', n);
  -- reenviarlo a comercial también puede
  UPDATE public.projects_backoffice SET workflow_state = 'POR_APROBAR_COMERCIAL' WHERE id = current_setting('t.q_planner')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, format('T8 el planner no pudo reenviar a comercial (%s filas)', n);
  -- aprobar directo (PATCH workflow_state = APROBADO): no
  BEGIN
    UPDATE public.projects_backoffice SET workflow_state = 'APROBADO' WHERE id = current_setting('t.q_planner')::uuid;
    msg := NULL;
  EXCEPTION WHEN others THEN
    msg := SQLERRM;
    ASSERT SQLSTATE = '42501', format('T8 SQLSTATE %s', SQLSTATE);
  END;
  ASSERT msg = 'Solo Comercial puede aprobar comercialmente', format('T8 el planner puso APROBADO y dio %L', msg);
  -- sellar commercial_approved_at directo: no
  BEGIN
    UPDATE public.projects_backoffice SET commercial_approved_at = now() WHERE id = current_setting('t.q_planner')::uuid;
    msg := NULL;
  EXCEPTION WHEN others THEN
    msg := SQLERRM;
    ASSERT SQLSTATE = '42501', format('T8 SQLSTATE %s', SQLSTATE);
  END;
  ASSERT msg = 'Solo Comercial puede aprobar comercialmente', format('T8 el planner selló commercial_approved_at y dio %L', msg);
  -- las dos a la vez: no
  BEGIN
    UPDATE public.projects_backoffice SET workflow_state = 'APROBADO', commercial_approved_at = now()
     WHERE id = current_setting('t.q_planner')::uuid;
    msg := NULL;
  EXCEPTION WHEN others THEN msg := SQLERRM;
  END;
  ASSERT msg = 'Solo Comercial puede aprobar comercialmente', format('T8 el planner aprobó con ambas columnas y dio %L', msg);
  -- tampoco al crear un proyecto ya aprobado
  BEGIN
    INSERT INTO public.projects_backoffice (id, code, name, client_id, wind_farm_id, service_id, service_line, status, workflow_state)
    VALUES ('79790000-0000-4000-8000-0000000000a8', 'PX-7908-26', 'Proyecto aprobado al crear (prueba 79)', current_setting('t.cli')::uuid,
            current_setting('t.farm')::uuid, current_setting('t.svc')::uuid, 'PALAS', 'planificacion', 'APROBADO');
    msg := NULL;
  EXCEPTION WHEN others THEN msg := SQLERRM;
  END;
  ASSERT msg = 'Solo Comercial puede aprobar comercialmente', format('T8 el planner creó un proyecto APROBADO y dio %L', msg);
END $$;
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_planner')::uuid;
  ASSERT p.workflow_state = 'POR_APROBAR_COMERCIAL', format('T8 workflow_state quedó en %s', p.workflow_state);
  ASSERT p.commercial_approved_at IS NULL, 'T8 commercial_approved_at quedó sellado';
  ASSERT p.return_reason IS NULL AND p.comments = 'Fechas corregidas (prueba 79)', 'T8 la corrección del planner no quedó';
END $$;
-- comercial@ por el RPC sí lo aprueba (el RPC corre como dueño, no como authenticated)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT public.decide_commercial_approval(current_setting('t.q_planner')::uuid, true);
-- y comercial@ (con approve_commercial) tampoco está bloqueado por el trigger si escribe directo
DO $$
DECLARE n bigint;
BEGIN
  UPDATE public.projects_backoffice SET commercial_approved_at = commercial_approved_at - interval '1 minute'
   WHERE id = current_setting('t.q_planner')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, format('T8 comercial@ no pudo ajustar commercial_approved_at (%s filas)', n);
END $$;
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_planner')::uuid;
  ASSERT p.workflow_state = 'APROBADO' AND p.commercial_approved_at IS NOT NULL, 'T8 comercial@ no pudo aprobar por el RPC';
END $$;

-- T9 un proyecto POR_APROBAR_COMERCIAL con un motivo viejo (pausa/cancelación) en return_reason sigue en la cola ----------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT public.decide_commercial_approval(current_setting('t.q_pausa')::uuid, true);
RESET ROLE;
DO $$
DECLARE p public.projects_backoffice;
BEGIN
  SELECT * INTO p FROM public.projects_backoffice WHERE id = current_setting('t.q_pausa')::uuid;
  ASSERT p.workflow_state = 'APROBADO', format('T9 workflow_state quedó en %s', p.workflow_state);
  ASSERT p.commercial_approved_at IS NOT NULL, 'T9 commercial_approved_at sigue nulo';
END $$;

-- T7 grants: authenticated ejecuta, anon no ------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT has_function_privilege('authenticated', 'public.decide_commercial_approval(uuid, boolean, text)', 'EXECUTE'),
         'T7 authenticated no puede ejecutar decide_commercial_approval';
  ASSERT NOT has_function_privilege('anon', 'public.decide_commercial_approval(uuid, boolean, text)', 'EXECUTE'),
         'T7 anon puede ejecutar decide_commercial_approval';
END $$;

ROLLBACK;
