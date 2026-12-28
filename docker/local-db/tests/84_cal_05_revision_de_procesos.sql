-- Pruebas de supabase/proposals/cal_05_revision_de_procesos.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/cal_05_revision_de_procesos.sql; sed '' docker/local-db/tests/84_cal_05_revision_de_procesos.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/84_cal_05_revision_de_procesos.sql
-- Cuentas del seed ficticio: quality@ (repair_reviews:approve, ve todos los proyectos), planner_palas@ (approve, solo la línea
-- PALAS), supervisor@ (sin approve), client@ (rol client) y repairer@ (usuario del técnico 00000000-…-0000000000a1); todas
-- @vindgroup.test. Proyectos PE-0001-26 (PALAS, f0f00000-…-000000000001) y PE-0004-26 (MANTENIMIENTO, …-000000000004).
-- Datos propios (ids 84840000-…), con la turbina y la pala del daño del seed 1b000000-…-0000000004d2:
--   D1 en PE-0001-26: EPDR y LFV ENVIADO_A_CALIDAD (técnico a1, con cuenta; LFV con espesor_mm = 2) y AR NO_REALIZADO.
--   D2 en PE-0001-26: LFV ENVIADO_A_CALIDAD de un técnico sin cuenta (espesor_mm = 2, capas = 3).
--   D3 en PE-0004-26 (planner_palas no lo ve): EPDR ENVIADO_A_CALIDAD.
--   D4 en PE-0001-26 finalizado, con solo un proceso NO_REALIZADO (no se libera: hace falta al menos un proceso aprobado).
--   (más adelante, cada uno en su sección) D7 (T8), D8 finalizado y archivado (T3), D9 y la cuenta revisor84@ sin staff (T9).
-- Lo esperado se lee aparte, como postgres (sin RLS).
-- Desde cal_07 (tarea 3 del informe PRO-002) release_repair_damage no lo ejecuta authenticated (la firma calidad la escribe la
-- aceptación del informe): sus casos se corren como postgres con la sesión (request.jwt.claims) de quality@.

BEGIN;

SELECT set_config('t.quality', (SELECT id::text FROM auth.users WHERE email = 'quality@vindgroup.test'), true),
       set_config('t.planner', (SELECT id::text FROM auth.users WHERE email = 'planner_palas@vindgroup.test'), true),
       set_config('t.supervisor', (SELECT id::text FROM auth.users WHERE email = 'supervisor@vindgroup.test'), true),
       set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.p4', 'f0f00000-0000-4000-8000-000000000004', true),
       set_config('t.tec', '00000000-0000-4000-8000-0000000000a1', true),
       set_config('t.tec_sin', '84840000-0000-4000-8000-0000000000a2', true),
       set_config('t.dano_seed', '1b000000-0000-4000-8000-0000000004d2', true),
       set_config('t.d1', '84840000-0000-4000-8000-0000000000d1', true),
       set_config('t.d2', '84840000-0000-4000-8000-0000000000d2', true),
       set_config('t.d3', '84840000-0000-4000-8000-0000000000d3', true),
       set_config('t.d4', '84840000-0000-4000-8000-0000000000d4', true),
       set_config('t.r_epdr', '84840000-0000-4000-8000-0000000000e1', true),
       set_config('t.r_lfv', '84840000-0000-4000-8000-0000000000e2', true),
       set_config('t.r_ar', '84840000-0000-4000-8000-0000000000e3', true),
       set_config('t.r_sin', '84840000-0000-4000-8000-0000000000e4', true),
       set_config('t.r_ajeno', '84840000-0000-4000-8000-0000000000e5', true),
       set_config('t.r_d4', '84840000-0000-4000-8000-0000000000e6', true),
       set_config('t.d5', '84840000-0000-4000-8000-0000000000d5', true),
       set_config('t.d6', '84840000-0000-4000-8000-0000000000d6', true);
SELECT set_config('t.tec_user', (SELECT user_id::text FROM public.collaborators WHERE id = current_setting('t.tec')::uuid), true),
       set_config('t.turbina', (SELECT turbine_id::text FROM public.repair_damages WHERE id = current_setting('t.dano_seed')::uuid), true),
       set_config('t.pala', (SELECT blade_id::text FROM public.repair_damages WHERE id = current_setting('t.dano_seed')::uuid), true),
       set_config('t.proc_epdr', (SELECT id::text FROM public.repair_processes WHERE code = 'EPDR'), true),
       set_config('t.proc_lfv', (SELECT id::text FROM public.repair_processes WHERE code = 'LFV'), true),
       set_config('t.proc_ar', (SELECT id::text FROM public.repair_processes WHERE code = 'AR'), true),
       set_config('t.lfv_nombre', (SELECT name FROM public.repair_processes WHERE code = 'LFV'), true);

DO $$ BEGIN
  ASSERT current_setting('t.quality') <> '' AND current_setting('t.planner') <> '' AND current_setting('t.supervisor') <> ''
     AND current_setting('t.cliente') <> '',
         'datos: falta alguna cuenta del seed (quality@, planner_palas@, supervisor@, client@)';
  ASSERT current_setting('t.tec_user') <> '', 'datos: el técnico 00000000-…-0000000000a1 no tiene cuenta (repairer@)';
  ASSERT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = current_setting('t.quality')::uuid),
         'datos: quality@ no está en staff_members (quality_reviewed_by apunta ahí)';
  ASSERT current_setting('t.turbina') <> '' AND current_setting('t.pala') <> '',
         'datos: falta el daño del seed 1b000000-…-0000000004d2 (turbina y pala de PE-0001-26)';
  ASSERT current_setting('t.proc_epdr') <> '' AND current_setting('t.proc_lfv') <> '' AND current_setting('t.proc_ar') <> '',
         'datos: faltan los procesos EPDR, LFV o AR en repair_processes';
  ASSERT (SELECT code FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid) = 'PE-0001-26'
     AND (SELECT service_line FROM public.projects_backoffice WHERE id = current_setting('t.p4')::uuid) = 'MANTENIMIENTO',
         'datos: PE-0001-26 o PE-0004-26 (MANTENIMIENTO) no son los del seed';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                      WHERE ur.user_id = current_setting('t.supervisor')::uuid AND rp.module_code = 'repair_reviews' AND rp.action = 'approve'),
         'datos: supervisor@ tiene repair_reviews:approve';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                  WHERE ur.user_id = current_setting('t.planner')::uuid AND rp.module_code = 'repair_reviews' AND rp.action = 'approve'),
         'datos: planner_palas@ no tiene repair_reviews:approve';
END $$;

-- Datos propios ---------------------------------------------------------------------------------------------------------------
INSERT INTO public.collaborators (id, first_name, last_name) VALUES (current_setting('t.tec_sin')::uuid, 'Técnico', 'Sin Cuenta (prueba 84)');
-- todo daño de la prueba lleva equipo (el primero del proyecto)
INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, team_id)
SELECT x.id, x.proyecto, current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid, 'A', x.estado, x.informe,
       (SELECT t.id FROM public.project_teams t WHERE t.project_id = x.proyecto ORDER BY t.id LIMIT 1)
  FROM (VALUES (current_setting('t.d1')::uuid, current_setting('t.p1')::uuid, 'en_proceso', 'INF-84-001'),
               (current_setting('t.d2')::uuid, current_setting('t.p1')::uuid, 'en_proceso', 'INF-84-002'),
               (current_setting('t.d3')::uuid, current_setting('t.p4')::uuid, 'en_proceso', 'INF-84-003'),
               (current_setting('t.d4')::uuid, current_setting('t.p1')::uuid, 'finalizado', 'INF-84-004'),
               (current_setting('t.d5')::uuid, current_setting('t.p1')::uuid, 'finalizado', 'INF-84-005'),
               (current_setting('t.d6')::uuid, current_setting('t.p1')::uuid, 'finalizado', 'INF-84-006'))
       AS x(id, proyecto, estado, informe);
-- D5 y D6 finalizados con un proceso APROBADO y otro todavía ENVIADO_A_CALIDAD (D5) o en BORRADOR (D6): no se liberan
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
SELECT gen_random_uuid(), x.dano, x.proceso, current_setting('t.tec')::uuid, x.estado, '{}'::jsonb,
       CASE WHEN x.estado <> 'BORRADOR' THEN now() END
  FROM (VALUES (current_setting('t.d5')::uuid, current_setting('t.proc_epdr')::smallint, 'APROBADO'),
               (current_setting('t.d5')::uuid, current_setting('t.proc_lfv')::smallint, 'ENVIADO_A_CALIDAD'),
               (current_setting('t.d6')::uuid, current_setting('t.proc_epdr')::smallint, 'APROBADO'),
               (current_setting('t.d6')::uuid, current_setting('t.proc_ar')::smallint, 'BORRADOR'))
       AS x(dano, proceso, estado);
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
SELECT x.id, x.dano, x.proceso, x.tecnico, x.estado, x.params, CASE WHEN x.estado = 'ENVIADO_A_CALIDAD' THEN now() END
  FROM (VALUES (current_setting('t.r_epdr')::uuid, current_setting('t.d1')::uuid, current_setting('t.proc_epdr')::smallint,
                current_setting('t.tec')::uuid, 'ENVIADO_A_CALIDAD', '{"resultado": "ok"}'::jsonb),
               (current_setting('t.r_lfv')::uuid, current_setting('t.d1')::uuid, current_setting('t.proc_lfv')::smallint,
                current_setting('t.tec')::uuid, 'ENVIADO_A_CALIDAD', '{"espesor_mm": 2}'::jsonb),
               (current_setting('t.r_ar')::uuid, current_setting('t.d1')::uuid, current_setting('t.proc_ar')::smallint,
                current_setting('t.tec')::uuid, 'NO_REALIZADO', '{}'::jsonb),
               (current_setting('t.r_sin')::uuid, current_setting('t.d2')::uuid, current_setting('t.proc_lfv')::smallint,
                current_setting('t.tec_sin')::uuid, 'ENVIADO_A_CALIDAD', '{"espesor_mm": 2, "capas": 3}'::jsonb),
               (current_setting('t.r_ajeno')::uuid, current_setting('t.d3')::uuid, current_setting('t.proc_epdr')::smallint,
                current_setting('t.tec')::uuid, 'ENVIADO_A_CALIDAD', '{"espesor_mm": 2}'::jsonb),
               (current_setting('t.r_d4')::uuid, current_setting('t.d4')::uuid, current_setting('t.proc_ar')::smallint,
                current_setting('t.tec')::uuid, 'NO_REALIZADO', '{}'::jsonb))
       AS x(id, dano, proceso, tecnico, estado, params);
SELECT set_config('t.avisos_antes', (SELECT count(*)::text FROM public.notifications), true);

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.process_runs WHERE damage_id IN (current_setting('t.d1')::uuid, current_setting('t.d2')::uuid,
            current_setting('t.d3')::uuid, current_setting('t.d4')::uuid)) = 6,
         'datos: no se crearon los seis procesos de la prueba';
  ASSERT (SELECT user_id FROM public.collaborators WHERE id = current_setting('t.tec_sin')::uuid) IS NULL,
         'datos: el técnico sin cuenta tiene user_id';
END $$;

-- T1 Calidad aprueba y rechaza ----------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE caso record; estado text; msg text;
BEGIN
  PERFORM public.review_process_run(current_setting('t.r_epdr')::uuid, true);
  -- el motivo corto (o con relleno de espacios, o vacío) no rechaza, y el proceso sigue ENVIADO
  FOR caso IN SELECT * FROM (VALUES
      ('motivo corto',      format('SELECT public.review_process_run(%L::uuid, false, %L)', current_setting('t.r_lfv'), 'corto'),
                            'P0001', 'El motivo del rechazo debe tener al menos 10 caracteres'),
      ('motivo con relleno', format('SELECT public.review_process_run(%L::uuid, false, %L)', current_setting('t.r_lfv'), '   corto    '),
                            'P0001', 'El motivo del rechazo debe tener al menos 10 caracteres'),
      ('sin motivo',        format('SELECT public.review_process_run(%L::uuid, false)', current_setting('t.r_lfv')),
                            'P0001', 'El motivo del rechazo debe tener al menos 10 caracteres')
    ) AS x(nombre, sentencia, estado, mensaje)
  LOOP
    estado := NULL; msg := NULL;
    BEGIN EXECUTE caso.sentencia; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
    ASSERT estado = caso.estado AND msg = caso.mensaje,
           format('T1 (%s) se esperaba %s «%s» y fue %s «%s»', caso.nombre, caso.estado, caso.mensaje, estado, coalesce(msg, 'sin error'));
  END LOOP;
  ASSERT (SELECT status FROM public.process_runs WHERE id = current_setting('t.r_lfv')::uuid) = 'ENVIADO_A_CALIDAD',
         'T1 un rechazo con motivo corto cambió el estado del proceso';

  PERFORM public.review_process_run(current_setting('t.r_lfv')::uuid, false, '  Falta foto final del laminado ');

  FOR caso IN SELECT * FROM (VALUES
      ('aprobar un APROBADO', format('SELECT public.review_process_run(%L::uuid, true)', current_setting('t.r_epdr')),
                              'P0001', 'El proceso no está enviado a Calidad'),
      ('rechazar un RECHAZADO', format('SELECT public.review_process_run(%L::uuid, false, %L)', current_setting('t.r_lfv'),
                                       'Otro motivo suficientemente largo'),
                              'P0001', 'El proceso no está enviado a Calidad'),
      ('revisar un NO_REALIZADO', format('SELECT public.review_process_run(%L::uuid, true)', current_setting('t.r_ar')),
                              'P0001', 'El proceso no está enviado a Calidad'),
      ('proceso inexistente', 'SELECT public.review_process_run(''84840000-0000-4000-8000-0000000000ff''::uuid, true)',
                              '42501', 'Sin permiso para revisar este proceso')
    ) AS x(nombre, sentencia, estado, mensaje)
  LOOP
    estado := NULL; msg := NULL;
    BEGIN EXECUTE caso.sentencia; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
    ASSERT estado = caso.estado AND msg = caso.mensaje,
           format('T1 (%s) se esperaba %s «%s» y fue %s «%s»', caso.nombre, caso.estado, caso.mensaje, estado, coalesce(msg, 'sin error'));
  END LOOP;
END $$;
RESET ROLE;

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r_epdr')::uuid AND status = 'APROBADO'
                    AND quality_reviewed_by = current_setting('t.quality')::uuid AND quality_reviewed_at IS NOT NULL
                    AND quality_comment IS NULL),
         'T1 EPDR no quedó APROBADO con revisor (quality@) y fecha';
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r_lfv')::uuid AND status = 'RECHAZADO'
                    AND quality_comment = 'Falta foto final del laminado'
                    AND quality_reviewed_by = current_setting('t.quality')::uuid AND quality_reviewed_at IS NOT NULL),
         'T1 LFV no quedó RECHAZADO con el motivo (sin espacios a los lados), revisor y fecha';
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_antes')::bigint + 1,
         format('T1 se crearon %s avisos y debía ser 1', (SELECT count(*) FROM public.notifications) - current_setting('t.avisos_antes')::bigint);
  ASSERT EXISTS (SELECT 1 FROM public.notifications
                  WHERE user_id = current_setting('t.tec_user')::uuid AND kind = 'sistema' AND title = 'Proceso rechazado por Calidad'
                    AND body = current_setting('t.lfv_nombre') || ' · PE-0001-26 · Falta foto final del laminado' AND link IS NULL),
         'T1 el técnico no recibió el aviso «Proceso rechazado por Calidad» con proceso, proyecto y motivo';
END $$;

-- T2 corregir un valor con rastro ---------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE caso record; estado text; msg text;
BEGIN
  PERFORM public.correct_process_run_value(current_setting('t.r_sin')::uuid, 'espesor_mm', '3'::jsonb);
  FOR caso IN SELECT * FROM (VALUES
      ('corregir un APROBADO', format('SELECT public.correct_process_run_value(%L::uuid, %L, %L::jsonb)',
                                      current_setting('t.r_epdr'), 'resultado', '"mal"'),
                               'P0001', 'El proceso no está enviado a Calidad'),
      ('corregir un RECHAZADO', format('SELECT public.correct_process_run_value(%L::uuid, %L, %L::jsonb)',
                                       current_setting('t.r_lfv'), 'espesor_mm', '5'),
                               'P0001', 'El proceso no está enviado a Calidad'),
      ('clave inexistente',    format('SELECT public.correct_process_run_value(%L::uuid, %L, %L::jsonb)',
                                      current_setting('t.r_sin'), 'no_existe', '1'),
                               'P0001', 'El valor no existe en el proceso')
    ) AS x(nombre, sentencia, estado, mensaje)
  LOOP
    estado := NULL; msg := NULL;
    BEGIN EXECUTE caso.sentencia; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
    ASSERT estado = caso.estado AND msg = caso.mensaje,
           format('T2 (%s) se esperaba %s «%s» y fue %s «%s»', caso.nombre, caso.estado, caso.mensaje, estado, coalesce(msg, 'sin error'));
  END LOOP;
  -- el revisor lee la bitácora del proceso que ve
  ASSERT (SELECT count(*) FROM public.process_run_corrections WHERE run_id = current_setting('t.r_sin')::uuid) = 1,
         'T2 Calidad no lee la corrección que hizo';
END $$;
RESET ROLE;

DO $$ BEGIN
  ASSERT (SELECT params FROM public.process_runs WHERE id = current_setting('t.r_sin')::uuid) = '{"espesor_mm": 3, "capas": 3}'::jsonb,
         'T2 params no quedó con espesor_mm = 3 (y capas sin cambio)';
  ASSERT (SELECT status FROM public.process_runs WHERE id = current_setting('t.r_sin')::uuid) = 'ENVIADO_A_CALIDAD',
         'T2 corregir un valor cambió el estado del proceso';
  ASSERT (SELECT count(*) FROM public.process_run_corrections WHERE run_id = current_setting('t.r_sin')::uuid) = 1
     AND EXISTS (SELECT 1 FROM public.process_run_corrections WHERE run_id = current_setting('t.r_sin')::uuid
                    AND param_key = 'espesor_mm' AND old_value = '2'::jsonb AND new_value = '3'::jsonb
                    AND corrected_by = current_setting('t.quality')::uuid AND corrected_at IS NOT NULL),
         'T2 la bitácora no tiene 1 corrección de espesor_mm 2 → 3 hecha por quality@';
  ASSERT NOT EXISTS (SELECT 1 FROM public.process_run_corrections WHERE run_id IN (current_setting('t.r_epdr')::uuid,
                       current_setting('t.r_lfv')::uuid)),
         'T2 una corrección rechazada dejó fila en la bitácora';
  ASSERT (SELECT params FROM public.process_runs WHERE id = current_setting('t.r_epdr')::uuid) = '{"resultado": "ok"}'::jsonb,
         'T2 se corrigió un proceso APROBADO';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.process_run_corrections' AND action = 'INSERT'
                    AND new_data ->> 'run_id' = current_setting('t.r_sin')),
         'T2 la corrección no quedó en audit_logs';
END $$;

-- T2b el valor corregido respeta value_type de repair_parameters (claves del catálogo) ----------------------------------------------
-- D2 recibe un EPDR ENVIADO con claves del catálogo: temp_curado (numeric), numero_capas (integer), descripcion_capas (text).
SELECT set_config('t.r_tipos', '84840000-0000-4000-8000-0000000000e7', true);
DO $$ BEGIN
  ASSERT (SELECT value_type FROM public.repair_parameters WHERE parameter_code = 'temp_curado') = 'numeric'
     AND (SELECT value_type FROM public.repair_parameters WHERE parameter_code = 'numero_capas') = 'integer'
     AND (SELECT value_type FROM public.repair_parameters WHERE parameter_code = 'descripcion_capas') = 'text',
         'datos: temp_curado / numero_capas / descripcion_capas no son numeric / integer / text en repair_parameters';
END $$;
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
VALUES (current_setting('t.r_tipos')::uuid, current_setting('t.d2')::uuid, current_setting('t.proc_epdr')::smallint,
        current_setting('t.tec')::uuid, 'ENVIADO_A_CALIDAD',
        '{"temp_curado": 38, "numero_capas": 3, "descripcion_capas": "dos capas"}', now());
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE caso record; estado text; msg text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('numeric con coma',     'temp_curado', '"38,5"', 'El valor debe ser numérico'),
      ('numeric con unidad',   'temp_curado', '"40 °C"', 'El valor debe ser numérico'),
      ('integer con texto',    'numero_capas', '"4"', 'El valor debe ser numérico'),
      ('integer con decimal',  'numero_capas', '3.5', 'El valor debe ser un número entero'),
      ('text con número',      'descripcion_capas', '5', 'El valor debe ser texto')
    ) AS x(nombre, clave, valor, mensaje)
  LOOP
    estado := NULL; msg := NULL;
    BEGIN PERFORM public.correct_process_run_value(current_setting('t.r_tipos')::uuid, caso.clave, caso.valor::jsonb);
    EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
    ASSERT estado = 'P0001' AND msg = caso.mensaje,
           format('T2b (%s) se esperaba P0001 «%s» y fue %s «%s»', caso.nombre, caso.mensaje, estado, coalesce(msg, 'sin error'));
  END LOOP;
  -- valores del tipo correcto (dos correcciones seguidas de temp_curado: 38 → 38.5 → 39)
  PERFORM public.correct_process_run_value(current_setting('t.r_tipos')::uuid, 'temp_curado', '38.5'::jsonb);
  PERFORM public.correct_process_run_value(current_setting('t.r_tipos')::uuid, 'temp_curado', '39'::jsonb);
  PERFORM public.correct_process_run_value(current_setting('t.r_tipos')::uuid, 'numero_capas', '4'::jsonb);
  PERFORM public.correct_process_run_value(current_setting('t.r_tipos')::uuid, 'descripcion_capas', '"tres capas"'::jsonb);
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT params FROM public.process_runs WHERE id = current_setting('t.r_tipos')::uuid)
         = '{"temp_curado": 39, "numero_capas": 4, "descripcion_capas": "tres capas"}'::jsonb,
         'T2b params no quedó con los valores corregidos del tipo correcto';
  ASSERT (SELECT count(*) FROM public.process_run_corrections WHERE run_id = current_setting('t.r_tipos')::uuid) = 4,
         'T2b se esperaban 4 correcciones (los intentos de tipo equivocado no dejan fila)';
  ASSERT EXISTS (SELECT 1 FROM public.process_run_corrections WHERE run_id = current_setting('t.r_tipos')::uuid
                    AND param_key = 'temp_curado' AND old_value = '38'::jsonb AND new_value = '38.5'::jsonb)
     AND EXISTS (SELECT 1 FROM public.process_run_corrections WHERE run_id = current_setting('t.r_tipos')::uuid
                    AND param_key = 'temp_curado' AND old_value = '38.5'::jsonb AND new_value = '39'::jsonb),
         'T2b la bitácora no tiene las dos correcciones de temp_curado (38 → 38.5 y 38.5 → 39)';
END $$;

-- T3 liberar el daño; un rechazo sobre un daño finalizado lo devuelve a en_proceso ---------------------------------------------------
-- D8 propio: finalizado y archivado, con un proceso APROBADO (no se libera: está archivado).
SELECT set_config('t.d8', '84840000-0000-4000-8000-0000000000d8', true);
INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, is_archived, team_id)
VALUES (current_setting('t.d8')::uuid, current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid,
        'A', 'finalizado', 'INF-84-008', true, (SELECT t.id FROM public.project_teams t WHERE t.project_id = current_setting('t.p1')::uuid ORDER BY t.id LIMIT 1));
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
VALUES (gen_random_uuid(), current_setting('t.d8')::uuid, current_setting('t.proc_epdr')::smallint, current_setting('t.tec')::uuid,
        'APROBADO', '{}', now());
UPDATE public.repair_damages SET status = 'finalizado' WHERE id = current_setting('t.d1')::uuid;
-- (cal_07) release_repair_damage ya no lo ejecuta authenticated: aquí se llama como postgres con la sesión de quality@ (sus
-- reglas de permiso y estado siguen leyendo auth.uid())
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
DO $$
DECLARE caso record; estado text; msg text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('LFV RECHAZADO',            current_setting('t.d1'), 'P0001', 'El daño tiene procesos sin aprobar'),
      ('solo procesos NO_REALIZADO', current_setting('t.d4'), 'P0001', 'El daño tiene procesos sin aprobar'),
      ('uno ENVIADO_A_CALIDAD',    current_setting('t.d5'), 'P0001', 'El daño tiene procesos sin aprobar'),
      ('uno en BORRADOR',          current_setting('t.d6'), 'P0001', 'El daño tiene procesos sin aprobar'),
      ('archivado',                current_setting('t.d8'), 'P0001', 'El daño está archivado'),
      ('daño inexistente',         '84840000-0000-4000-8000-0000000000ff', '42501', 'Sin permiso para liberar este daño')
    ) AS x(nombre, dano, estado, mensaje)
  LOOP
    estado := NULL; msg := NULL;
    BEGIN PERFORM public.release_repair_damage(caso.dano::uuid); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
    ASSERT estado = caso.estado AND msg = caso.mensaje,
           format('T3 (%s) se esperaba %s «%s» y fue %s «%s»', caso.nombre, caso.estado, caso.mensaje, estado, coalesce(msg, 'sin error'));
  END LOOP;
END $$;
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id IN (current_setting('t.d1')::uuid, current_setting('t.d4')::uuid,
                       current_setting('t.d5')::uuid, current_setting('t.d6')::uuid, current_setting('t.d8')::uuid)),
         'T3 un intento de liberación fallido dejó firma';
END $$;
-- (arreglo del escenario: D1 vuelve a en_proceso con LFV RECHAZADO, como quedó tras T1)
UPDATE public.repair_damages SET status = 'en_proceso' WHERE id = current_setting('t.d1')::uuid;

-- T3a la app (repairer@, el técnico de verdad) reenvía LFV (intento 2) y finaliza el daño con LFV todavía ENVIADO_A_CALIDAD
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tec_user'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  UPDATE public.process_runs SET status = 'ENVIADO_A_CALIDAD', attempt = 2, params = '{"espesor_mm": 3}', submitted_at = now()
   WHERE id = current_setting('t.r_lfv')::uuid;
  UPDATE public.repair_damages SET status = 'finalizado' WHERE id = current_setting('t.d1')::uuid;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.repair_damages WHERE id = current_setting('t.d1')::uuid AND status = 'finalizado'
                    AND finalized_at IS NOT NULL AND finalized_by = current_setting('t.tec')::uuid),
         'T3a la app no finalizó D1 (con sello)';
  ASSERT (SELECT status FROM public.process_runs WHERE id = current_setting('t.r_lfv')::uuid) = 'ENVIADO_A_CALIDAD',
         'T3a la app no reenvió LFV';
END $$;
SELECT set_config('t.avisos_t3', (SELECT count(*)::text FROM public.notifications), true);

-- T3b Calidad rechaza LFV con el daño finalizado: el daño vuelve a en_proceso y el técnico recibe el aviso
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM public.review_process_run(current_setting('t.r_lfv')::uuid, false, 'El espesor final no coincide con la foto');
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.repair_damages WHERE id = current_setting('t.d1')::uuid AND status = 'en_proceso'
                    AND finalized_at IS NULL AND finalized_by IS NULL),
         'T3b el rechazo no devolvió D1 a en_proceso (sin sello de finalizado)';
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r_lfv')::uuid AND status = 'RECHAZADO'
                    AND quality_comment = 'El espesor final no coincide con la foto'),
         'T3b LFV no quedó RECHAZADO con el motivo';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.repair_damages' AND action = 'UPDATE'
                    AND old_data ->> 'id' = current_setting('t.d1') AND old_data ->> 'status' = 'finalizado'
                    AND new_data ->> 'status' = 'en_proceso'),
         'T3b la vuelta a en_proceso no quedó en audit_logs';
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t3')::bigint + 1
     AND EXISTS (SELECT 1 FROM public.notifications
                  WHERE user_id = current_setting('t.tec_user')::uuid AND title = 'Proceso rechazado por Calidad'
                    AND body = current_setting('t.lfv_nombre')
                               || ' · PE-0001-26 · El espesor final no coincide con la foto · El daño volvió a en proceso'),
         'T3b el técnico no recibió el aviso del rechazo con «El daño volvió a en proceso»';
END $$;

-- T3c el técnico de verdad reenvía LFV (intento 3): ya no lo frena guard_finalized_damage_children
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tec_user'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE n bigint;
BEGIN
  UPDATE public.process_runs SET status = 'ENVIADO_A_CALIDAD', attempt = 3, params = '{"espesor_mm": 4}', submitted_at = now()
   WHERE id = current_setting('t.r_lfv')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, format('T3c el técnico no pudo reenviar LFV tras el rechazo (%s filas)', n);
END $$;
RESET ROLE;

-- T3d con el daño en_proceso no se libera (como postgres con la sesión de quality@, ver T3)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
DO $$
DECLARE estado text; msg text;
BEGIN
  BEGIN PERFORM public.release_repair_damage(current_setting('t.d1')::uuid); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
  ASSERT estado = 'P0001' AND msg = 'El daño no está finalizado',
         format('T3d (en_proceso) se esperaba «El daño no está finalizado» y fue %s «%s»', estado, coalesce(msg, 'sin error'));
END $$;

-- T3e la app vuelve a finalizar; Calidad aprueba LFV con el daño finalizado (aprobar no lo reabre) y libera
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tec_user'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  UPDATE public.repair_damages SET status = 'finalizado' WHERE id = current_setting('t.d1')::uuid;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM public.review_process_run(current_setting('t.r_lfv')::uuid, true);
  ASSERT (SELECT status FROM public.repair_damages WHERE id = current_setting('t.d1')::uuid) = 'finalizado',
         'T3e aprobar reabrió el daño';
END $$;
RESET ROLE;
-- liberar: como postgres con la sesión de quality@ (ver T3)
DO $$
DECLARE estado text; msg text;
BEGIN
  -- EPDR y LFV APROBADO, AR NO_REALIZADO (no cuenta)
  PERFORM public.release_repair_damage(current_setting('t.d1')::uuid);
  BEGIN PERFORM public.release_repair_damage(current_setting('t.d1')::uuid); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
  ASSERT estado = 'P0001' AND msg = 'El daño ya está liberado',
         format('T3e (liberar otra vez) se esperaba «El daño ya está liberado» y fue %s «%s»', estado, coalesce(msg, 'sin error'));
END $$;

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r_lfv')::uuid AND status = 'APROBADO' AND attempt = 3
                    AND quality_comment IS NULL AND quality_reviewed_by = current_setting('t.quality')::uuid),
         'T3e LFV reenviado no quedó APROBADO (con el daño finalizado) o conserva el motivo del rechazo anterior';
  ASSERT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d1')::uuid AND signer_role = 'calidad'
                    AND signed_by = current_setting('t.quality')::uuid AND legacy_signer_id = current_setting('t.quality')
                    AND signed_at IS NOT NULL),
         'T3e no quedó la firma calidad con signed_by = quality@ y legacy_signer_id';
  ASSERT (SELECT count(*) FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d1')::uuid) = 1,
         'T3e el daño liberado tiene más de una firma';
  ASSERT private.repair_released(current_setting('t.d1')::uuid), 'T3e private.repair_released(D1) no es true tras liberar';
END $$;

-- T3f un daño liberado no se reabre con un rechazo. En la práctica no pasa (liberar exige todo APROBADO y la app ya no escribe un
-- daño finalizado); se fuerza como postgres un proceso ENVIADO en D1 liberado.
SELECT set_config('t.r_liberado', '84840000-0000-4000-8000-0000000000e8', true);
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
VALUES (current_setting('t.r_liberado')::uuid, current_setting('t.d1')::uuid, (SELECT id FROM public.repair_processes WHERE code = 'EGCL'),
        current_setting('t.tec')::uuid, 'ENVIADO_A_CALIDAD', '{}', now());
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE estado text; msg text;
BEGIN
  BEGIN PERFORM public.review_process_run(current_setting('t.r_liberado')::uuid, false, 'Motivo suficientemente largo');
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
  ASSERT estado = 'P0001' AND msg = 'El daño ya está liberado',
         format('T3f rechazar en un daño liberado: se esperaba «El daño ya está liberado» y fue %s «%s»', estado, coalesce(msg, 'sin error'));
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT status FROM public.repair_damages WHERE id = current_setting('t.d1')::uuid) = 'finalizado'
     AND private.repair_released(current_setting('t.d1')::uuid),
         'T3f un rechazo reabrió un daño liberado';
  ASSERT (SELECT status FROM public.process_runs WHERE id = current_setting('t.r_liberado')::uuid) = 'ENVIADO_A_CALIDAD',
         'T3f el proceso del daño liberado cambió de estado';
END $$;
DELETE FROM public.process_runs WHERE id = current_setting('t.r_liberado')::uuid;

-- T4 técnico sin cuenta: el rechazo se guarda y no hay aviso -------------------------------------------------------------------------
SELECT set_config('t.avisos_t4', (SELECT count(*)::text FROM public.notifications), true);
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM public.review_process_run(current_setting('t.r_sin')::uuid, false, 'Sin foto del espesor final medido');
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r_sin')::uuid AND status = 'RECHAZADO'
                    AND quality_comment = 'Sin foto del espesor final medido'),
         'T4 el rechazo del proceso del técnico sin cuenta no se guardó';
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t4')::bigint,
         'T4 el rechazo del técnico sin cuenta creó un aviso';
END $$;

-- T5 sin permiso: planner_palas sobre un daño que no ve, supervisor (sin approve) y cliente -------------------------------------------
DO $$
DECLARE
  cuenta record;
  caso record;
  estado text;
  msg text;
  antes_corr bigint := (SELECT count(*) FROM public.process_run_corrections);
  antes_firmas bigint := (SELECT count(*) FROM public.repair_damage_signoffs);
  visible boolean;
  leidas bigint;
BEGIN
  FOR cuenta IN SELECT * FROM (VALUES
      ('planner_palas', current_setting('t.planner'), 'planner_palas@vindgroup.test', current_setting('t.r_ajeno'), current_setting('t.d3')),
      ('supervisor', current_setting('t.supervisor'), 'supervisor@vindgroup.test', current_setting('t.r_epdr'), current_setting('t.d2')),
      ('cliente', current_setting('t.cliente'), 'client@vindgroup.test', current_setting('t.r_epdr'), current_setting('t.d2'))
    ) AS x(nombre, sub, email, proceso, dano)
  LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', cuenta.sub, 'email', cuenta.email, 'role', 'authenticated')::text, true);
    IF cuenta.nombre = 'planner_palas' THEN
      SET LOCAL ROLE authenticated;
      visible := cuenta.dano::uuid IN (SELECT private.visible_damage_ids());
      RESET ROLE;
      ASSERT NOT visible, 'datos: planner_palas@ ve el daño D3 de PE-0004-26 (MANTENIMIENTO)';
    END IF;
    FOR caso IN SELECT * FROM (VALUES
        ('revisar',  format('SELECT public.review_process_run(%L::uuid, true)', cuenta.proceso), 'Sin permiso para revisar este proceso'),
        ('rechazar', format('SELECT public.review_process_run(%L::uuid, false, %L)', cuenta.proceso, 'Motivo suficientemente largo'),
                     'Sin permiso para revisar este proceso'),
        ('corregir', format('SELECT public.correct_process_run_value(%L::uuid, %L, %L::jsonb)', cuenta.proceso, 'espesor_mm', '9'),
                     'Sin permiso para revisar este proceso'),
        -- (cal_07) liberar ya no lo ejecuta ninguna cuenta
        ('liberar',  format('SELECT public.release_repair_damage(%L::uuid)', cuenta.dano), 'permission denied for function release_repair_damage')
      ) AS x(nombre, sentencia, mensaje)
    LOOP
      estado := NULL; msg := NULL;
      BEGIN
        SET LOCAL ROLE authenticated;
        EXECUTE caso.sentencia;
      EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM;
      END;
      RESET ROLE;
      ASSERT estado = '42501' AND msg = caso.mensaje,
             format('T5 %s pudo %s (se esperaba 42501 «%s» y fue %s «%s»)', cuenta.nombre, caso.nombre, caso.mensaje, estado,
                    coalesce(msg, 'sin error'));
    END LOOP;
  END LOOP;

  ASSERT (SELECT count(*) FROM public.process_run_corrections) = antes_corr, 'T5 un intento sin permiso dejó corrección';
  ASSERT (SELECT count(*) FROM public.repair_damage_signoffs) = antes_firmas, 'T5 un intento sin permiso dejó firma';
  ASSERT (SELECT status FROM public.process_runs WHERE id = current_setting('t.r_ajeno')::uuid) = 'ENVIADO_A_CALIDAD'
     AND (SELECT params FROM public.process_runs WHERE id = current_setting('t.r_ajeno')::uuid) = '{"espesor_mm": 2}'::jsonb,
         'T5 planner_palas cambió el proceso de un daño que no ve';

  -- el cliente no lee la bitácora de correcciones (ni del daño ya liberado)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                             'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  leidas := (SELECT count(*) FROM public.process_run_corrections);
  RESET ROLE;
  ASSERT leidas = 0, format('T5 el cliente lee %s filas de process_run_corrections', leidas);
  PERFORM set_config('request.jwt.claims', '', true);
END $$;

-- T6 permisos: solo authenticated ejecuta (release_repair_damage, desde cal_07, nadie); la bitácora solo se lee ------------------
DO $$
DECLARE f text; estado text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.review_process_run(uuid, boolean, text)', 'public.correct_process_run_value(uuid, text, jsonb)',
                           'public.release_repair_damage(uuid)']
  LOOP
    ASSERT has_function_privilege('authenticated', f, 'EXECUTE') = (f <> 'public.release_repair_damage(uuid)'),
           format('T6 authenticated %s ejecutar %s', CASE WHEN f = 'public.release_repair_damage(uuid)' THEN 'no debe' ELSE 'debe' END, f);
    ASSERT NOT has_function_privilege('anon', f, 'EXECUTE'), format('T6 anon ejecuta %s', f);
    ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure), format('T6 %s no es SECURITY DEFINER', f);
    ASSERT (SELECT proconfig FROM pg_proc WHERE oid = f::regprocedure) = ARRAY['search_path=""'],
           format('T6 %s no fija search_path vacío', f);
  END LOOP;
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.process_run_corrections'::regclass),
         'T6 process_run_corrections sin RLS';
  ASSERT has_table_privilege('authenticated', 'public.process_run_corrections', 'SELECT')
     AND NOT has_table_privilege('authenticated', 'public.process_run_corrections', 'INSERT')
     AND NOT has_table_privilege('authenticated', 'public.process_run_corrections', 'UPDATE')
     AND NOT has_table_privilege('authenticated', 'public.process_run_corrections', 'DELETE'),
         'T6 authenticated debe solo leer process_run_corrections';
  ASSERT NOT has_table_privilege('anon', 'public.process_run_corrections', 'SELECT'), 'T6 anon lee process_run_corrections';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.process_run_corrections'::regclass
                    AND tgname = 'audit_capture_row_changes'),
         'T6 process_run_corrections sin auditoría';
  ASSERT (SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.repair_damage_signoffs'::regclass AND attname = 'signed_at'),
         'T6 repair_damage_signoffs.signed_at no es NOT NULL';
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE signed_at IS NULL),
         'T6 hay firmas sin signed_at';

  -- quality@ no escribe la bitácora a mano
  PERFORM set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                             'role', 'authenticated')::text, true);
  estado := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.process_run_corrections (run_id, param_key, old_value, new_value, corrected_by)
    VALUES (current_setting('t.r_ajeno')::uuid, 'espesor_mm', '2', '7', current_setting('t.quality')::uuid);
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE;
  END;
  RESET ROLE;
  ASSERT estado = '42501', format('T6 quality@ insertó a mano en process_run_corrections (SQLSTATE %s)', coalesce(estado, 'sin error'));
  PERFORM set_config('request.jwt.claims', '', true);
END $$;

-- T7 la firma calidad solo la escribe release_repair_damage (anti-meta: liberar con procesos pendientes o rechazados) ---------------
-- quality@ tiene repair_reviews:approve y ve D1 (liberado en T3), D2 (en_proceso, LFV RECHAZADO: no liberable) y el daño del seed
-- 1b000000-…-0000000004d1 (firma calidad del seed).
SELECT set_config('t.dano_seed_lib', '1b000000-0000-4000-8000-0000000004d1', true);
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.dano_seed_lib')::uuid
                    AND signer_role = 'calidad'),
         'datos: falta la firma calidad del seed en 1b000000-…-0000000004d1';
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE estado text; msg text; n bigint;
BEGIN
  -- INSERT directo de la firma calidad en un daño no liberable: lo frena la RLS
  BEGIN
    INSERT INTO public.repair_damage_signoffs (damage_id, signer_role, legacy_signer_id, signed_by)
    VALUES (current_setting('t.d2')::uuid, 'calidad', current_setting('t.quality'), current_setting('t.quality')::uuid);
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM;
  END;
  ASSERT estado = '42501' AND msg LIKE '%row-level security%',
         format('T7 quality@ insertó a mano la firma calidad de D2 (fue %s «%s»)', estado, coalesce(msg, 'sin error'));

  -- DELETE / UPDATE directos de una firma calidad existente: la RLS no deja tocar ninguna fila
  DELETE FROM public.repair_damage_signoffs
   WHERE damage_id IN (current_setting('t.d1')::uuid, current_setting('t.dano_seed_lib')::uuid) AND signer_role = 'calidad';
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 0, format('T7 quality@ borró a mano %s firmas calidad', n);
  UPDATE public.repair_damage_signoffs SET legacy_signer_id = 'manual'
   WHERE damage_id = current_setting('t.d1')::uuid AND signer_role = 'calidad';
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 0, format('T7 quality@ cambió a mano %s firmas calidad', n);

  -- TRUNCATE salta la RLS: authenticated no lo tiene
  estado := NULL;
  BEGIN TRUNCATE public.repair_damage_signoffs; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T7 quality@ vació repair_damage_signoffs (SQLSTATE %s)', coalesce(estado, 'sin error'));

  -- las otras firmas del legado ('tecnico', 'cliente') siguen escribiéndose a mano, pero no se convierten en calidad
  INSERT INTO public.repair_damage_signoffs (damage_id, signer_role, legacy_signer_id)
  VALUES (current_setting('t.d2')::uuid, 'tecnico', 'tecnico-84');
  estado := NULL;
  BEGIN
    UPDATE public.repair_damage_signoffs SET signer_role = 'calidad'
     WHERE damage_id = current_setting('t.d2')::uuid AND signer_role = 'tecnico';
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE;
  END;
  ASSERT estado = '42501', format('T7 quality@ convirtió una firma tecnico en calidad (SQLSTATE %s)', coalesce(estado, 'sin error'));
END $$;
RESET ROLE;

DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d2')::uuid AND signer_role = 'calidad'),
         'T7 quedó una firma calidad en D2';
  ASSERT NOT private.repair_released(current_setting('t.d2')::uuid), 'T7 D2 quedó liberado sin la función';
  ASSERT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d2')::uuid AND signer_role = 'tecnico'),
         'T7 el revisor ya no escribe a mano la firma tecnico';
  ASSERT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d1')::uuid AND signer_role = 'calidad'
                    AND legacy_signer_id = current_setting('t.quality'))
     AND EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.dano_seed_lib')::uuid
                    AND signer_role = 'calidad' AND legacy_signer_id = 'seed'),
         'T7 una firma calidad existente se borró o cambió a mano';
END $$;

-- T8 sin atajos en process_runs: la app sigue igual; un revisor solo revisa con las funciones --------------------------------------
-- D7 propio (en_proceso, PE-0001-26). repairer@ (técnico a1, equipo d0d00000-…-000000000001) captura con la app.
SELECT set_config('t.d7', '84840000-0000-4000-8000-0000000000d7', true),
       set_config('t.r8a', '84840000-0000-4000-8000-0000000000f1', true),
       set_config('t.r8b', '84840000-0000-4000-8000-0000000000f2', true),
       set_config('t.r8c', '84840000-0000-4000-8000-0000000000f3', true),
       set_config('t.equipo', 'd0d00000-0000-4000-8000-000000000001', true),
       set_config('t.q_colab', '84840000-0000-4000-8000-0000000000a3', true),
       set_config('t.proc_egcl', (SELECT id::text FROM public.repair_processes WHERE code = 'EGCL'), true),
       set_config('t.corr_antes', (SELECT count(*)::text FROM public.process_run_corrections), true);
INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, team_id)
VALUES (current_setting('t.d7')::uuid, current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid,
        'A', 'en_proceso', 'INF-84-007', (SELECT t.id FROM public.project_teams t WHERE t.project_id = current_setting('t.p1')::uuid ORDER BY t.id LIMIT 1));
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians WHERE project_id = current_setting('t.p1')::uuid
                    AND collaborator_id = current_setting('t.tec')::uuid AND team_id = current_setting('t.equipo')::uuid AND is_active),
         'datos: el técnico a1 no está activo en el equipo d0d00000-…-000000000001 de PE-0001-26';
  ASSERT current_setting('t.proc_egcl') <> '', 'datos: falta el proceso EGCL';
END $$;

-- T8a flujo de la app (técnico): BORRADOR → ENVIADO, NO_REALIZADO, ENVIADO directo; no aprueba
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tec_user'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE estado text; msg text;
BEGIN
  INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params)
  VALUES (current_setting('t.r8a')::uuid, current_setting('t.d7')::uuid, current_setting('t.proc_epdr')::smallint,
          current_setting('t.tec')::uuid, 'BORRADOR', '{"resultado": "ok"}');
  UPDATE public.process_runs SET status = 'ENVIADO_A_CALIDAD', submitted_at = now() WHERE id = current_setting('t.r8a')::uuid;
  INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params)
  VALUES (current_setting('t.r8b')::uuid, current_setting('t.d7')::uuid, current_setting('t.proc_ar')::smallint,
          current_setting('t.tec')::uuid, 'NO_REALIZADO', '{}');
  INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
  VALUES (current_setting('t.r8c')::uuid, current_setting('t.d7')::uuid, current_setting('t.proc_lfv')::smallint,
          current_setting('t.tec')::uuid, 'ENVIADO_A_CALIDAD', '{"espesor_mm": 2}', now());
  BEGIN UPDATE public.process_runs SET status = 'APROBADO' WHERE id = current_setting('t.r8a')::uuid;
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
  ASSERT estado = '42501' AND msg = 'Solo Calidad aprueba o rechaza un proceso',
         format('T8a el técnico aprobó su proceso (fue %s «%s»)', estado, coalesce(msg, 'sin error'));
END $$;
RESET ROLE;

-- Calidad, con las funciones: aprueba r8a y rechaza r8c
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM public.review_process_run(current_setting('t.r8a')::uuid, true);
  PERFORM public.review_process_run(current_setting('t.r8c')::uuid, false, 'Falta medir el espesor final');
END $$;
RESET ROLE;

-- La app reenvía el rechazado (intento 2, valores nuevos) y no toca el aprobado
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tec_user'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE estado text; msg text;
BEGIN
  UPDATE public.process_runs SET status = 'ENVIADO_A_CALIDAD', attempt = 2, params = '{"espesor_mm": 4}', submitted_at = now(),
                                 quality_comment = NULL, quality_reviewed_by = NULL
   WHERE id = current_setting('t.r8c')::uuid;
  BEGIN UPDATE public.process_runs SET params = '{"resultado": "otro"}' WHERE id = current_setting('t.r8a')::uuid;
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
  ASSERT estado = '42501' AND msg = 'El proceso ya está aprobado por Calidad',
         format('T8a la app cambió un proceso aprobado (fue %s «%s»)', estado, coalesce(msg, 'sin error'));
END $$;
RESET ROLE;

DO $$ BEGIN
  ASSERT (SELECT status FROM public.process_runs WHERE id = current_setting('t.r8b')::uuid) = 'NO_REALIZADO',
         'T8a el NO_REALIZADO de la app no quedó';
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r8a')::uuid AND status = 'APROBADO'
                    AND params = '{"resultado": "ok"}'::jsonb AND quality_reviewed_by = current_setting('t.quality')::uuid),
         'T8a el BORRADOR → ENVIADO de la app no llegó a APROBADO con la función, o la app lo cambió después';
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r8c')::uuid AND status = 'ENVIADO_A_CALIDAD'
                    AND attempt = 2 AND params = '{"espesor_mm": 4}'::jsonb AND quality_comment = 'Falta medir el espesor final'
                    AND quality_reviewed_by = current_setting('t.quality')::uuid),
         'T8a el reenvío de la app tras el rechazo no quedó (intento 2, valores nuevos, conservando lo de Calidad)';
END $$;

-- T8b quality@ (approve, fuera del equipo) directo sobre process_runs: no cambia nada ni inserta
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.quality'), 'email', 'quality@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE caso record; n bigint; estado text; msg text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('aprobar un ENVIADO',           format('UPDATE public.process_runs SET status = ''APROBADO'' WHERE id = %L', current_setting('t.r8c'))),
      ('rechazar sin motivo',          format('UPDATE public.process_runs SET status = ''RECHAZADO'' WHERE id = %L', current_setting('t.r8c'))),
      ('params de un APROBADO',        format('UPDATE public.process_runs SET params = ''{"resultado": "mal"}'' WHERE id = %L', current_setting('t.r_epdr'))),
      ('params de un ENVIADO',         format('UPDATE public.process_runs SET params = ''{"espesor_mm": 9}'' WHERE id = %L', current_setting('t.r8c'))),
      ('quality_comment',              format('UPDATE public.process_runs SET quality_comment = ''manual'' WHERE id = %L', current_setting('t.r8c'))),
      ('devolver a BORRADOR',          format('UPDATE public.process_runs SET status = ''BORRADOR'' WHERE id = %L', current_setting('t.r8c')))
    ) AS x(nombre, sentencia)
  LOOP
    EXECUTE caso.sentencia;
    GET DIAGNOSTICS n = ROW_COUNT;
    ASSERT n = 0, format('T8b quality@ hizo «%s» directo en process_runs (%s filas)', caso.nombre, n);
  END LOOP;

  FOR caso IN SELECT * FROM (VALUES ('APROBADO'), ('RECHAZADO'), ('BORRADOR')) AS x(nombre) LOOP
    estado := NULL; msg := NULL;
    BEGIN
      INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, quality_comment)
      VALUES (gen_random_uuid(), current_setting('t.d7')::uuid, current_setting('t.proc_egcl')::smallint, current_setting('t.tec')::uuid,
              caso.nombre, '{}', 'insertado a mano');
    EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM;
    END;
    ASSERT estado = '42501', format('T8b quality@ insertó un proceso %s directo (fue %s «%s»)', caso.nombre, estado, coalesce(msg, 'sin error'));
  END LOOP;
END $$;
RESET ROLE;

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r8c')::uuid AND status = 'ENVIADO_A_CALIDAD'
                    AND params = '{"espesor_mm": 4}'::jsonb AND quality_comment = 'Falta medir el espesor final'),
         'T8b un UPDATE directo de quality@ cambió el proceso enviado';
  ASSERT (SELECT params FROM public.process_runs WHERE id = current_setting('t.r_epdr')::uuid) = '{"resultado": "ok"}'::jsonb,
         'T8b un UPDATE directo de quality@ cambió params de un APROBADO';
  ASSERT NOT EXISTS (SELECT 1 FROM public.process_runs WHERE damage_id = current_setting('t.d7')::uuid
                        AND process_id = current_setting('t.proc_egcl')::smallint),
         'T8b quedó un proceso insertado a mano por quality@';
  ASSERT (SELECT count(*) FROM public.process_run_corrections) = current_setting('t.corr_antes')::bigint,
         'T8b hubo correcciones sin pasar por la función';
END $$;

-- T8c aunque el revisor esté en el equipo del daño (la RLS lo deja escribir), el guarda no le da poderes de revisor
INSERT INTO public.collaborators (id, first_name, last_name, user_id)
VALUES (current_setting('t.q_colab')::uuid, 'Calidad', 'En Equipo (prueba 84)', current_setting('t.quality')::uuid);
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id)
VALUES (current_setting('t.p1')::uuid, current_setting('t.q_colab')::uuid, current_setting('t.equipo')::uuid);
SET LOCAL ROLE authenticated;   -- request.jwt.claims sigue siendo quality@
DO $$
DECLARE caso record; estado text; msg text;
BEGIN
  ASSERT private.is_damage_member(current_setting('t.d7')::uuid), 'datos: quality@ no quedó en el equipo de D7';
  FOR caso IN SELECT * FROM (VALUES
      ('aprobar un ENVIADO',    format('UPDATE public.process_runs SET status = ''APROBADO'' WHERE id = %L', current_setting('t.r8c')),
                                'Solo Calidad aprueba o rechaza un proceso'),
      ('rechazar un ENVIADO',   format('UPDATE public.process_runs SET status = ''RECHAZADO'', quality_comment = ''Motivo largo de prueba'' WHERE id = %L',
                                       current_setting('t.r8c')),
                                'Solo Calidad aprueba o rechaza un proceso'),
      ('params de un APROBADO', format('UPDATE public.process_runs SET params = ''{"resultado": "mal"}'' WHERE id = %L', current_setting('t.r8a')),
                                'El proceso ya está aprobado por Calidad'),
      ('insertar APROBADO',     format('INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params) '
                                       'VALUES (gen_random_uuid(), %L, %s, %L, ''APROBADO'', ''{}'')',
                                       current_setting('t.d7'), current_setting('t.proc_egcl'), current_setting('t.q_colab')),
                                'Solo Calidad aprueba o rechaza un proceso')
    ) AS x(nombre, sentencia, mensaje)
  LOOP
    estado := NULL; msg := NULL;
    BEGIN EXECUTE caso.sentencia; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM; END;
    ASSERT estado = '42501' AND msg = caso.mensaje,
           format('T8c quality@ en el equipo pudo «%s» directo (se esperaba «%s» y fue %s «%s»)', caso.nombre, caso.mensaje, estado,
                  coalesce(msg, 'sin error'));
  END LOOP;
  -- tocar los campos de Calidad no tiene efecto
  UPDATE public.process_runs SET quality_comment = 'manual', quality_reviewed_by = NULL, quality_reviewed_at = NULL
   WHERE id = current_setting('t.r8c')::uuid;
END $$;
RESET ROLE;

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r8c')::uuid AND status = 'ENVIADO_A_CALIDAD'
                    AND quality_comment = 'Falta medir el espesor final' AND quality_reviewed_by = current_setting('t.quality')::uuid
                    AND quality_reviewed_at IS NOT NULL),
         'T8c un UPDATE directo cambió el estado o los campos de Calidad';
  ASSERT (SELECT params FROM public.process_runs WHERE id = current_setting('t.r8a')::uuid) = '{"resultado": "ok"}'::jsonb,
         'T8c un UPDATE directo cambió params de un APROBADO';
END $$;

-- T9 un revisor que no está en staff_members (la FK de quality_reviewed_by apunta ahí) revisa sin error 23503 --------------------
-- Hoy los datos no lo permiten (guard_user_role exige ficha de personal para quality, y borrar la ficha quita los roles): es una
-- defensa. Para probarla, cuenta propia revisor84@example.test (cliente, sin ficha) a la que se le pone el rol quality
-- (repair_reviews:approve) con user_roles_guard apagado solo dentro de esta transacción. D9 propio en PE-0001-26 con dos procesos
-- ENVIADO_A_CALIDAD.
SELECT set_config('t.revisor', '84840000-0000-4000-8000-0000000000b1', true),
       set_config('t.d9', '84840000-0000-4000-8000-0000000000d9', true),
       set_config('t.r9a', '84840000-0000-4000-8000-0000000000f4', true),
       set_config('t.r9b', '84840000-0000-4000-8000-0000000000f5', true);
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                        created_at, updated_at)
VALUES ('00000000-0000-0000-0000-000000000000', current_setting('t.revisor')::uuid, 'authenticated', 'authenticated',
        'revisor84@example.test', '', now(), '{}', '{"full_name": "Revisor 84"}', now(), now());
DELETE FROM public.user_roles WHERE user_id = current_setting('t.revisor')::uuid;
ALTER TABLE public.user_roles DISABLE TRIGGER user_roles_guard;
INSERT INTO public.user_roles (user_id, role_key) VALUES (current_setting('t.revisor')::uuid, 'quality');
ALTER TABLE public.user_roles ENABLE TRIGGER user_roles_guard;
INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, team_id)
VALUES (current_setting('t.d9')::uuid, current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid,
        'A', 'en_proceso', 'INF-84-009', (SELECT t.id FROM public.project_teams t WHERE t.project_id = current_setting('t.p1')::uuid ORDER BY t.id LIMIT 1));
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
VALUES (current_setting('t.r9a')::uuid, current_setting('t.d9')::uuid, current_setting('t.proc_epdr')::smallint, current_setting('t.tec')::uuid,
        'ENVIADO_A_CALIDAD', '{}', now()),
       (current_setting('t.r9b')::uuid, current_setting('t.d9')::uuid, current_setting('t.proc_lfv')::smallint, current_setting('t.tec')::uuid,
        'ENVIADO_A_CALIDAD', '{}', now());
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.revisor'), 'email', 'revisor84@example.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT private.has_permission('repair_reviews', 'approve')) AND current_setting('t.d9')::uuid IN (SELECT private.visible_damage_ids()),
         'datos: revisor84@ no tiene repair_reviews:approve o no ve D9';
  PERFORM public.review_process_run(current_setting('t.r9a')::uuid, true);
  PERFORM public.review_process_run(current_setting('t.r9b')::uuid, false, 'Falta la foto del laminado final');
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = current_setting('t.revisor')::uuid),
         'datos: revisor84@ está en staff_members';
  ASSERT EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r9a')::uuid AND status = 'APROBADO'
                    AND quality_reviewed_by IS NULL AND quality_reviewed_at IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.process_runs WHERE id = current_setting('t.r9b')::uuid AND status = 'RECHAZADO'
                    AND quality_reviewed_by IS NULL AND quality_reviewed_at IS NOT NULL
                    AND quality_comment = 'Falta la foto del laminado final'),
         'T9 la revisión de alguien fuera de staff_members no quedó (con quality_reviewed_by NULL y fecha)';
END $$;

ROLLBACK;
