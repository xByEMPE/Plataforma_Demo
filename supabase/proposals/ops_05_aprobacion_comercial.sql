-- ops_05_aprobacion_comercial.sql  (propuesta; solo Docker, avances-norm-db)
-- Etapa 1b de correcciones del portal (spec docs/superpowers/specs/2026-12-21-portal-correcciones-etapa1b-design.md):
-- Comercial aprueba y rechaza de verdad desde el servidor, con aviso al planner cuando devuelve un proyecto.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- public.decide_commercial_approval(p_project, p_approve, p_reason) RETURNS void, SECURITY DEFINER.
--   «En la cola» = status IN ('planificacion','programado') AND workflow_state IN ('POR_APROBAR_COMERCIAL','EN_PLANEACION')
--                  AND commercial_approved_at IS NULL AND coalesce(btrim(return_reason),'') = ''.
--   Aprobar:  workflow_state = 'APROBADO', commercial_approved_at = now().
--   Rechazar: motivo de 5+ caracteres (tras btrim); workflow_state = 'EN_PLANEACION', return_reason = motivo; aviso al usuario
--             del planner (collaborators.user_id de planner_id; sin cuenta no hay aviso) con enlace a la edición del proyecto.
--   Errores: 'Sin permiso para aprobar comercialmente' (42501, sin projects:approve_commercial),
--            'El proyecto no está esperando aprobación comercial' y 'El motivo del rechazo debe tener al menos 5 caracteres' (P0001).
-- El proyecto se bloquea con SELECT … FOR UPDATE antes de validar la cola: dos llamadas simultáneas no pasan ambas
-- (la segunda espera, ve el proyecto ya decidido y falla; un doble clic no manda dos avisos).
-- Idempotente: CREATE OR REPLACE.
--
-- Pruebas: docker/local-db/tests/79_ops_05_aprobacion_comercial.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.decide_commercial_approval(p_project uuid, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_project public.projects_backoffice%ROWTYPE;
  v_reason text := btrim(p_reason);
  v_planner_user uuid;
BEGIN
  IF NOT (SELECT private.has_permission('projects', 'approve_commercial')) THEN
    RAISE EXCEPTION 'Sin permiso para aprobar comercialmente' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_project FROM public.projects_backoffice WHERE id = p_project FOR UPDATE;

  IF NOT FOUND
     OR v_project.status IS NULL OR v_project.status NOT IN ('planificacion', 'programado')
     OR v_project.workflow_state IS NULL OR v_project.workflow_state NOT IN ('POR_APROBAR_COMERCIAL', 'EN_PLANEACION')
     OR v_project.commercial_approved_at IS NOT NULL
     OR coalesce(btrim(v_project.return_reason), '') <> '' THEN
    RAISE EXCEPTION 'El proyecto no está esperando aprobación comercial';
  END IF;

  IF p_approve THEN
    UPDATE public.projects_backoffice
       SET workflow_state = 'APROBADO', commercial_approved_at = now()
     WHERE id = p_project;
    RETURN;
  END IF;

  IF coalesce(char_length(v_reason), 0) < 5 THEN
    RAISE EXCEPTION 'El motivo del rechazo debe tener al menos 5 caracteres';
  END IF;

  UPDATE public.projects_backoffice
     SET workflow_state = 'EN_PLANEACION', return_reason = v_reason
   WHERE id = p_project;

  SELECT c.user_id INTO v_planner_user FROM public.collaborators c WHERE c.id = v_project.planner_id;
  PERFORM private.notify_user(v_planner_user, 'sistema',
                              'Proyecto devuelto por comercial: ' || coalesce(v_project.code, v_project.name), v_reason,
                              '/operaciones/proyectos/' || v_project.id || '/editar');
END
$$;

REVOKE ALL ON FUNCTION public.decide_commercial_approval(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_commercial_approval(uuid, boolean, text) TO authenticated;

COMMIT;

-- Reversa (solo Docker): DROP FUNCTION public.decide_commercial_approval(uuid, boolean, text);
