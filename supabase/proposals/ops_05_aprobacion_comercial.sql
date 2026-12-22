-- ops_05_aprobacion_comercial.sql  (propuesta; solo Docker, avances-norm-db)
-- Etapa 1b de correcciones del portal (spec docs/superpowers/specs/2026-12-21-portal-correcciones-etapa1b-design.md):
-- Comercial aprueba y rechaza de verdad desde el servidor, con aviso al planner cuando devuelve un proyecto.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- public.decide_commercial_approval(p_project, p_approve, p_reason) RETURNS void, SECURITY DEFINER.
--   «En la cola» = status IN ('planificacion','programado') AND commercial_approved_at IS NULL
--                  AND (workflow_state = 'POR_APROBAR_COMERCIAL'
--                       OR (workflow_state = 'EN_PLANEACION' AND coalesce(btrim(return_reason),'') = '')).
--                  return_reason también guarda motivos de pausa/cancelación: solo EN_PLANEACION + motivo (devuelto por
--                  comercial) queda fuera. Mismo criterio que la cola del front (projectsRepository.listAwaitingCommercial).
--   Guard private.guard_commercial_approval (BEFORE INSERT OR UPDATE): por la API (authenticated) solo quien tiene
--   projects:approve_commercial cambia commercial_approved_at o pone workflow_state = 'APROBADO' (42501
--   'Solo Comercial puede aprobar comercialmente'); el RPC (SECURITY DEFINER) pasa.
--   Aprobar:  workflow_state = 'APROBADO', commercial_approved_at = now().
--   Rechazar: motivo de 5+ caracteres (tras btrim); workflow_state = 'EN_PLANEACION', return_reason = motivo; aviso al usuario
--             del planner (collaborators.user_id de planner_id; sin cuenta no hay aviso) con enlace a la edición del proyecto.
--   Errores: 'Sin permiso para aprobar comercialmente' (42501, sin projects:approve_commercial),
--            'El proyecto no está esperando aprobación comercial' y 'El motivo del rechazo debe tener al menos 5 caracteres' (P0001).
-- El proyecto se bloquea con SELECT … FOR UPDATE antes de validar la cola: dos llamadas simultáneas no pasan ambas
-- (la segunda espera, ve el proyecto ya decidido y falla; un doble clic no manda dos avisos).
-- Idempotente: CREATE OR REPLACE y DROP TRIGGER IF EXISTS.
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

  -- return_reason también guarda motivos de pausa/cancelación/rechazo: solo la devolución de comercial (EN_PLANEACION con
  -- motivo) saca de la cola; un POR_APROBAR_COMERCIAL con un motivo viejo sigue esperando.
  IF NOT FOUND
     OR v_project.status IS NULL OR v_project.status NOT IN ('planificacion', 'programado')
     OR v_project.commercial_approved_at IS NOT NULL
     OR NOT (v_project.workflow_state IS NOT DISTINCT FROM 'POR_APROBAR_COMERCIAL'
             OR (v_project.workflow_state IS NOT DISTINCT FROM 'EN_PLANEACION'
                 AND coalesce(btrim(v_project.return_reason), '') = '')) THEN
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

-- Solo Comercial aprueba: la política projects_backoffice_admin_write (projects:write) y el GRANT UPDATE de la tabla dejarían
-- a cualquier planner poner workflow_state = 'APROBADO' o sellar commercial_approved_at con un PATCH directo. Este guard lo
-- impide para quien llega por la API (current_user = 'authenticated', mismo patrón que private.guard_technician_access); el RPC
-- de arriba es SECURITY DEFINER (corre como su dueño), así que pasa. Lo demás (limpiar return_reason, editar columnas, reenviar
-- a POR_APROBAR_COMERCIAL) sigue igual.
CREATE OR REPLACE FUNCTION private.guard_commercial_approval()
RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF current_user <> 'authenticated' THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    IF (NEW.commercial_approved_at IS NOT NULL OR NEW.workflow_state = 'APROBADO')
       AND NOT (SELECT private.has_permission('projects', 'approve_commercial')) THEN
      RAISE EXCEPTION 'Solo Comercial puede aprobar comercialmente' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.commercial_approved_at IS DISTINCT FROM OLD.commercial_approved_at
      OR (NEW.workflow_state = 'APROBADO' AND OLD.workflow_state IS DISTINCT FROM 'APROBADO'))
     AND NOT (SELECT private.has_permission('projects', 'approve_commercial')) THEN
    RAISE EXCEPTION 'Solo Comercial puede aprobar comercialmente' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION private.guard_commercial_approval() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS projects_backoffice_guard_commercial_approval ON public.projects_backoffice;
CREATE TRIGGER projects_backoffice_guard_commercial_approval
  BEFORE INSERT OR UPDATE ON public.projects_backoffice
  FOR EACH ROW EXECUTE FUNCTION private.guard_commercial_approval();

COMMIT;

-- Reversa (solo Docker):
--   DROP TRIGGER projects_backoffice_guard_commercial_approval ON public.projects_backoffice;
--   DROP FUNCTION private.guard_commercial_approval();
--   DROP FUNCTION public.decide_commercial_approval(uuid, boolean, text);
