-- ops_13_borrador_del_asistente.sql  (APLICADA en avances-norm-db el 2026-12-30; reaplicada con la corrección 1 —zonas, kits,
-- herramientas marcadas, firmas y material usado cuentan como trabajo de campo—; pruebas 102, 87, 91–95 y 101 en verde;
-- reaplicada el 2026-12-30 con la verificación previa de todas las tablas y el candado de los daños, mismas pruebas en verde.
-- SOLO Docker; la nube de pruebas solo con aprobación del usuario)
-- Correcciones del planner, 29-dic (docs/superpowers/specs/2026-12-29-correcciones-planner-design.md, secciones 3, 4 y 5).
--
-- Por qué: el asistente de Palas crea el proyecto en el paso 1 y lo deja a medias si el planner sale; hoy queda en
-- EN_PLANEACION (cola de comercial) y aparta a sus técnicos aunque nadie lo haya terminado.
--
-- Regla: un proyecto de Palas nace en workflow_state = 'BORRADOR' (lo pone el front) y solo sale de ahí de dos formas:
--   «Terminar» (PATCH workflow_state = 'EN_PLANEACION' donde workflow_state = 'BORRADOR') o «Descartar borrador» (RPC).
--   BORRADOR no está en la cola de comercial (ops_05 solo mira POR_APROBAR_COMERCIAL y EN_PLANEACION sin motivo).
--
-- Qué hace:
-- 1) private.guard_project_draft + disparador BEFORE UPDATE OF workflow_state, status en projects_backoffice (para todos,
--    también funciones SECURITY DEFINER):
--      de BORRADOR solo a BORRADOR o EN_PLANEACION; de otro estado a BORRADOR → 22023; el status de un borrador no cambia
--      (no se pausa ni se cancela un borrador) → 22023. El guard de ops_05 (que corre antes, por nombre) ya impide que un
--      planner salte a APROBADO con 42501; este también lo impide a quien llega sin pasar por él.
-- 2) public.discard_project_draft(p_project uuid) RETURNS void, SECURITY DEFINER:
--      - private.has_permission('projects','write') y el proyecto dentro del alcance de escritura del llamador: el mismo
--        predicado que el USING de la política projects_backoffice_admin_write, evaluado sobre la fila. Sin permiso, fuera
--        de alcance o inexistente → 42501 (el mismo mensaje: no revela si existe).
--      - SELECT … FOR UPDATE del proyecto (dos descartes o un «Terminar» al mismo tiempo: el segundo espera y ve el cambio;
--        un alta de trabajo de campo que apunta al proyecto espera su candado KEY SHARE y luego falla por la llave).
--      - no BORRADOR → 22023.
--      - SELECT … FOR UPDATE de los daños del proyecto antes de revisar el trabajo de campo: un alta de campo simultánea en
--        un daño espera y luego falla por la llave, en vez de borrarse en cascada sin aviso.
--      - trabajo de campo → 42501: damage_day_progress, repair_process_runs, repair_photos, daily_reports o photos del
--        proyecto (o de sus daños). También process_runs, repair_material_consumptions, repair_blade_photos y
--        hse_submissions: sus llaves (sin cascada) impedirían el borrado con un 23503 poco claro, y son trabajo de campo.
--        Y lo que solo crea la app de campo en un daño (mismo criterio que ops_11): repair_damage_zones, repair_damage_tool_kits,
--        repair_damage_tools con is_used, repair_damage_signoffs y repair_material_usage.
--      - borra en orden: hijos de daños sin cascada (repair_damage_tools sin marcar y repair_damage_photos; las demás hijas
--        caen en cascada: project_damage_photos, las fotos del paso 5), repair_damages, project_technicians,
--        project_team_turbines, project_teams, project_turbines (el guard de ops_11 pasa: ya no hay daños ni capturas),
--        project_wind_farms y el proyecto (lo demás con cascada: planning_drafts, project_role_events, …). Sin apagar
--        disparadores: cada borrado queda en audit_logs por audit_row_change.
--      - audita PROJECT_DRAFT_DISCARDED (old_data: código, nombre, línea; metadata: cuántas filas se borraron).
--      Errores: 'Sin permiso para descartar este proyecto' (42501), 'Solo se puede descartar un proyecto en borrador' (22023),
--               'El borrador ya tiene trabajo de campo; no se puede descartar' (42501).
-- Idempotente (CREATE OR REPLACE, DROP TRIGGER IF EXISTS). Verificación previa y verificación final.
--
-- Reversa:
--   DROP TRIGGER projects_backoffice_guard_draft ON public.projects_backoffice;
--   DROP FUNCTION private.guard_project_draft();
--   DROP FUNCTION public.discard_project_draft(uuid);
--   (y pasar los borradores que queden a EN_PLANEACION: UPDATE … SET workflow_state = 'EN_PLANEACION' WHERE workflow_state = 'BORRADOR')
-- Pruebas: docker/local-db/tests/102_ops_13_borrador_del_asistente.sql

BEGIN;

-- 0) Verificación previa ---------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  -- Cada tabla que tocan el guard y discard_project_draft, con la propuesta o el script que la crea.
  FOR r IN
    SELECT * FROM (VALUES
      ('public.projects_backoffice',          'prod_03_salvacon_structure'),
      ('public.project_wind_farms',           'prod_03_salvacon_structure'),
      ('public.project_turbines',             'prod_03_salvacon_structure'),
      ('public.project_teams',                'prod_03_salvacon_structure'),
      ('public.project_technicians',          'prod_03_salvacon_structure'),
      ('public.project_team_turbines',        'ops_07_danos_del_proyecto'),
      ('public.repair_damages',               'la normalización (docker/local-db/normalizacion/00_paridad_f5.sql) y ops_07'),
      ('public.repair_process_runs',          'la normalización (docker/local-db/normalizacion/00_paridad_f5.sql)'),
      ('public.repair_material_usage',        'la normalización (docker/local-db/normalizacion/00_paridad_f5.sql)'),
      ('public.repair_photos',                'la normalización (docker/local-db/normalizacion/00_paridad_f5.sql)'),
      ('public.repair_damage_signoffs',       'la normalización (docker/local-db/normalizacion/30_tablas_nuevas.sql)'),
      ('public.repair_damage_photos',         'la normalización (docker/local-db/normalizacion/30_tablas_nuevas.sql)'),
      ('public.repair_blade_photos',          'la normalización (docker/local-db/normalizacion/30_tablas_nuevas.sql)'),
      ('public.daily_reports',                'app_02_tablas_que_escribe_la_app'),
      ('public.photos',                       'app_02_tablas_que_escribe_la_app'),
      ('public.process_runs',                 'app_02_tablas_que_escribe_la_app'),
      ('public.repair_material_consumptions', 'app_02_tablas_que_escribe_la_app'),
      ('public.damage_day_progress',          'app_04_avance_diario_de_danos'),
      ('public.repair_damage_tools',          'app_07_herramientas_usadas'),
      ('public.repair_damage_tool_kits',      'app_08_kits_de_herramientas'),
      ('public.repair_damage_zones',          'app_09_zonas_de_un_dano'),
      ('public.hse_submissions',              'hse_06_registros_hse_de_la_app'),
      ('public.audit_logs',                   'la migración 20261124020000_audit_logs')
    ) AS t(tbl, origin)
  LOOP
    IF to_regclass(r.tbl) IS NULL THEN
      RAISE EXCEPTION 'ops_13: falta la tabla % (viene de %); aplícala antes', r.tbl, r.origin;
    END IF;
  END LOOP;

  IF to_regprocedure('private.has_permission(text,text)') IS NULL OR to_regprocedure('private.project_scope_all()') IS NULL
     OR to_regprocedure('private.my_project_lines()') IS NULL OR to_regprocedure('private.my_collaborator_id()') IS NULL
     OR to_regprocedure('private.my_team_project_ids()') IS NULL OR to_regprocedure('private.my_client_company_ids()') IS NULL
     OR to_regprocedure('private.visible_project_ids()') IS NULL OR to_regprocedure('private.actor_identity(uuid)') IS NULL THEN
    RAISE EXCEPTION 'ops_13: faltan funciones de permisos o de alcance (base_01, per_*)';
  END IF;
  IF to_regprocedure('private.guard_commercial_approval()') IS NULL THEN
    RAISE EXCEPTION 'ops_13: falta ops_05 (private.guard_commercial_approval)';
  END IF;
  IF to_regprocedure('private.guard_project_turbine()') IS NULL THEN
    RAISE EXCEPTION 'ops_13: faltan ops_09/ops_11 (private.guard_project_turbine)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'projects_backoffice'
                                             AND policyname = 'projects_backoffice_admin_write') THEN
    RAISE EXCEPTION 'ops_13: falta la política projects_backoffice_admin_write (su USING es el alcance de escritura)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects_backoffice WHERE workflow_state = 'BORRADOR') THEN
    RAISE NOTICE 'ops_13: ya hay % borradores', (SELECT count(*) FROM public.projects_backoffice WHERE workflow_state = 'BORRADOR');
  END IF;
  IF to_regprocedure('public.discard_project_draft(uuid)') IS NOT NULL THEN
    RAISE NOTICE 'ops_13 ya aplicada: se vuelve a correr';
  END IF;
END $$;

-- 1) Guard del borrador ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_project_draft()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  IF OLD.workflow_state IS NOT DISTINCT FROM 'BORRADOR' THEN
    IF NEW.workflow_state IS DISTINCT FROM 'BORRADOR' AND NEW.workflow_state IS DISTINCT FROM 'EN_PLANEACION' THEN
      RAISE EXCEPTION 'Un borrador solo puede terminarse (pasar a planeación) o descartarse' USING ERRCODE = '22023';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'El estatus de un borrador no cambia: termínalo o descártalo' USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.workflow_state IS NOT DISTINCT FROM 'BORRADOR' THEN
    RAISE EXCEPTION 'Un proyecto que ya salió de borrador no vuelve a borrador' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS projects_backoffice_guard_draft ON public.projects_backoffice;
CREATE TRIGGER projects_backoffice_guard_draft
  BEFORE UPDATE OF workflow_state, status ON public.projects_backoffice
  FOR EACH ROW EXECUTE FUNCTION private.guard_project_draft();

-- 2) Descartar borrador ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.discard_project_draft(p_project uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v public.projects_backoffice%ROWTYPE;
  v_found boolean;
  v_me uuid;
  v_damages uuid[];
  v_n_turbines int; v_n_teams int; v_n_technicians int;
BEGIN
  IF NOT coalesce((SELECT private.has_permission('projects', 'write')), false) THEN
    RAISE EXCEPTION 'Sin permiso para descartar este proyecto' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v FROM public.projects_backoffice p WHERE p.id = p_project FOR UPDATE;
  v_found := FOUND;
  v_me := (SELECT private.my_collaborator_id());

  -- Alcance de escritura: el USING de projects_backoffice_admin_write sobre esta fila (has_permission write ya se revisó).
  -- coalesce: un NULL (sin responsables, sin cliente) cuenta como «no», igual que en la política.
  IF NOT v_found OR NOT coalesce(
       ((SELECT private.has_permission('projects', 'read'))
        AND ((SELECT private.project_scope_all()) OR v.service_line IN (SELECT unnest(private.my_project_lines()))))
       OR v_me = v.planner_id OR v_me = v.supervisor_id OR v_me = v.coordinator_id
       OR v.id IN (SELECT private.my_team_project_ids())
       OR v.client_id IN (SELECT private.my_client_company_ids())
       OR v.id IN (SELECT private.visible_project_ids()),
       false) THEN
    RAISE EXCEPTION 'Sin permiso para descartar este proyecto' USING ERRCODE = '42501';
  END IF;

  IF v.workflow_state IS DISTINCT FROM 'BORRADOR' THEN
    RAISE EXCEPTION 'Solo se puede descartar un proyecto en borrador' USING ERRCODE = '22023';
  END IF;

  -- Candado de los daños del proyecto antes de listar y revisar el trabajo de campo: un alta de campo que apunta a uno de
  -- ellos (su llave toma KEY SHARE del daño) espera a este descarte y luego falla por la llave, en vez de entrar entre la
  -- revisión y el borrado y caer en cascada sin aviso. Daños nuevos no entran: necesitan el candado del proyecto (arriba).
  PERFORM 1 FROM public.repair_damages d WHERE d.project_id = p_project FOR UPDATE;

  SELECT coalesce(array_agg(d.id), '{}'::uuid[]) INTO v_damages FROM public.repair_damages d WHERE d.project_id = p_project;

  IF EXISTS (SELECT 1 FROM public.damage_day_progress x WHERE x.project_id = p_project OR x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.repair_process_runs x WHERE x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.repair_photos x WHERE x.project_id = p_project OR x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.daily_reports x WHERE x.project_id = p_project)
     OR EXISTS (SELECT 1 FROM public.photos x WHERE x.project_id = p_project OR x.damage_id = ANY (v_damages))
     -- también: sin cascada, impedirían el borrado
     OR EXISTS (SELECT 1 FROM public.process_runs x WHERE x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.repair_material_consumptions x WHERE x.project_id = p_project OR x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.repair_blade_photos x WHERE x.project_id = p_project OR x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.hse_submissions x WHERE x.project_id = p_project)
     -- lo que solo crea la app de campo en un daño (criterio de ops_11); una herramienta sin marcar no cuenta
     OR EXISTS (SELECT 1 FROM public.repair_damage_zones x WHERE x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.repair_damage_tool_kits x WHERE x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.repair_damage_tools x WHERE x.damage_id = ANY (v_damages) AND x.is_used)
     OR EXISTS (SELECT 1 FROM public.repair_damage_signoffs x WHERE x.damage_id = ANY (v_damages))
     OR EXISTS (SELECT 1 FROM public.repair_material_usage x WHERE x.damage_id = ANY (v_damages)) THEN
    RAISE EXCEPTION 'El borrador ya tiene trabajo de campo; no se puede descartar' USING ERRCODE = '42501';
  END IF;

  -- Hijos de daños sin cascada (zonas y kits ya se descartaron arriba: no hay; herramientas solo sin marcar);
  -- repair_damage_sections y project_damage_photos (fotos del paso 5) caen en cascada con el daño
  DELETE FROM public.repair_damage_tools x WHERE x.damage_id = ANY (v_damages);
  DELETE FROM public.repair_damage_photos x WHERE x.damage_id = ANY (v_damages);
  DELETE FROM public.repair_damages x WHERE x.project_id = p_project;

  DELETE FROM public.project_technicians x WHERE x.project_id = p_project;
  GET DIAGNOSTICS v_n_technicians = ROW_COUNT;
  DELETE FROM public.project_team_turbines x WHERE x.project_id = p_project;
  DELETE FROM public.project_teams x WHERE x.project_id = p_project;
  GET DIAGNOSTICS v_n_teams = ROW_COUNT;
  DELETE FROM public.project_turbines x WHERE x.project_id = p_project;
  GET DIAGNOSTICS v_n_turbines = ROW_COUNT;
  DELETE FROM public.project_wind_farms x WHERE x.project_id = p_project;
  DELETE FROM public.projects_backoffice x WHERE x.id = p_project;

  INSERT INTO public.audit_logs (user_id, user_role, action, table_name, record_id, old_data, new_data, metadata)
  SELECT auth.uid(), a.role, 'PROJECT_DRAFT_DISCARDED', 'public.projects_backoffice', p_project::text,
         jsonb_build_object('code', v.code, 'name', v.name, 'service_line', v.service_line, 'workflow_state', v.workflow_state),
         NULL,
         jsonb_strip_nulls(jsonb_build_object(
           'actor_email', coalesce((SELECT auth.jwt() ->> 'email'), a.email),
           'damages', cardinality(v_damages), 'turbines', v_n_turbines, 'teams', v_n_teams, 'technicians', v_n_technicians,
           'txid', txid_current()))
    FROM (SELECT 1) AS one LEFT JOIN private.actor_identity(auth.uid()) AS a ON true;
END $$;

-- 3) Dueño y permisos de ejecución ------------------------------------------------------------------------------------------------
ALTER FUNCTION private.guard_project_draft() OWNER TO postgres;
ALTER FUNCTION public.discard_project_draft(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.guard_project_draft() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.discard_project_draft(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.discard_project_draft(uuid) TO authenticated;

-- 4) Verificación final -----------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.projects_backoffice'::regclass AND NOT tgisinternal
                   AND tgname = 'projects_backoffice_guard_draft' AND tgenabled = 'O'),
         'V1 falta el disparador projects_backoffice_guard_draft';
  ASSERT (SELECT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] FROM pg_proc p
           WHERE p.oid = 'public.discard_project_draft(uuid)'::regprocedure),
         'V2 discard_project_draft sin SECURITY DEFINER o sin search_path vacío';
  ASSERT has_function_privilege('authenticated', 'public.discard_project_draft(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.discard_project_draft(uuid)', 'EXECUTE'),
         'V3 permisos de discard_project_draft';
  ASSERT NOT has_function_privilege('authenticated', 'private.guard_project_draft()', 'EXECUTE'),
         'V4 authenticated ejecuta una función privada';
END $$;

COMMIT;
