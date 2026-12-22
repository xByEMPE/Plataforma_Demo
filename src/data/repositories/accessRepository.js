import { supabase } from '@/lib/supabase';

// Estatus de acceso de los técnicos a cada proyecto (`project_technicians.access_*`), para el gestor documental.
// La base decide qué transición se permite (trigger private.guard_technician_access, con documents:write) y pone las
// fechas; aquí solo se envía el estatus y, si viene, la nota.
// Seguridad de datos: de `collaborators` solo se pide el nombre.

const DASH = '—';
const ACTIVE_PROJECT_STATUSES = ['programado', 'en_ejecucion'];
const PENDING_SELECT = `
  project_id, collaborator_id, access_status, access_status_note, client_docs_due_on,
  project:projects_backoffice!inner(code, name, status),
  collaborator:collaborators(full_name)`;
const SET_STATUS_ERROR = 'No se pudo cambiar el estatus de acceso';

/**
 * @typedef {'PENDIENTE_DOCUMENTOS'|'ENVIADO_CLIENTE'|'RECHAZADO'} PendingAccessStatus
 * @typedef {{ projectId: string, projectCode: string, projectName: string, collaboratorId: string, fullName: string,
 *   status: PendingAccessStatus, note: string|null, dueOn: string|null, fit: boolean|null }} AccessRow
 */

/**
 * ¿Cumple cada técnico todos sus requisitos? collaborator_id → boolean, a partir de technician_access_fitness
 * (una fila por requisito). Sin filas = sin requisitos = apto. Si la consulta falla → null (no se sabe).
 * @returns {Promise<Map<string, boolean>|null>}
 */
const fitnessOf = async (projectId) => {
  const { data, error } = await supabase.rpc('technician_access_fitness', { p_project: projectId });
  if (error) return null;
  const fit = new Map();
  (data ?? []).forEach((r) => {
    if (!r?.requirement_id) return;
    fit.set(r.collaborator_id, (fit.get(r.collaborator_id) ?? true) && r.met === true);
  });
  return fit;
};

const byProjectThenName = (a, b) => a.projectCode.localeCompare(b.projectCode) || a.fullName.localeCompare(b.fullName, 'es');

const repository = {
  /**
   * Técnicos activos de proyectos programados o en ejecución cuyo acceso no está liberado (sin estatus = pendiente de
   * documentos), con su aptitud. Ordenados por proyecto y nombre.
   * @returns {Promise<AccessRow[]>}
   */
  async listPending() {
    const { data, error } = await supabase
      .from('project_technicians')
      .select(PENDING_SELECT)
      .eq('is_active', true)
      .in('project.status', ACTIVE_PROJECT_STATUSES)
      .or('access_status.is.null,access_status.neq.LIBERADO');
    if (error) throw new Error(error.message || 'Error al consultar la base de datos');
    const rows = data ?? [];
    const projectIds = [...new Set(rows.map((r) => r.project_id))];
    const fitness = new Map(await Promise.all(projectIds.map(async (id) => [id, await fitnessOf(id)])));
    return rows
      .map((r) => {
        const fit = fitness.get(r.project_id);
        return {
          projectId: r.project_id,
          projectCode: r.project?.code ?? DASH,
          projectName: r.project?.name ?? DASH,
          collaboratorId: r.collaborator_id,
          fullName: r.collaborator?.full_name ?? DASH,
          status: r.access_status ?? 'PENDIENTE_DOCUMENTOS',
          note: r.access_status_note ?? null,
          dueOn: r.client_docs_due_on ?? null,
          fit: fit ? (fit.get(r.collaborator_id) ?? true) : null,
        };
      })
      .sort(byProjectThenName);
  },

  /**
   * Cambia el estatus de acceso de un técnico en un proyecto (y la nota, si viene). La base valida la transición.
   * @param {{ projectId: string, collaboratorId: string, status: string, note?: string }} input
   */
  async setStatus({ projectId, collaboratorId, status, note }) {
    const patch = { access_status: status, ...(note !== undefined && { access_status_note: note }) };
    const { data, error } = await supabase
      .from('project_technicians')
      .update(patch)
      .eq('project_id', projectId)
      .eq('collaborator_id', collaboratorId)
      .select('project_id');
    if (error || !data?.length) throw new Error(SET_STATUS_ERROR, error ? { cause: error } : undefined);
  },
};

/** Repositorio del estatus de acceso de técnicos (`project_technicians` + `technician_access_fitness`). */
export const getAccessRepository = () => repository;
