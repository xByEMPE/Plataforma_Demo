import { supabase } from '@/lib/supabase';

// Pendientes de recabar del mes (HSE y auxiliar de seguridad). La base decide qué falta (RPC hse_pending_month, con
// hse:read; sin ese permiso responde 42501) y siempre devuelve el mes en curso hasta hoy, sin fechas futuras.
// Los nombres de equipo se repiten entre proyectos: se agrupa por project_id, nunca por nombre.

/**
 * @typedef {{ templateCode: string, kind: 'diario'|'torre'|'mensual', reportDate: string|null, teamName: string,
 *   turbineName: string|null }} HsePendingItem
 * @typedef {{ projectId: string, projectCode: string, projectName: string, total: number, items: HsePendingItem[] }} HsePendingProject
 */

const repository = {
  /**
   * Faltantes del mes en curso agrupados por proyecto, del que más debe al que menos. El RPC los entrega ordenados por
   * código de proyecto; el orden estable conserva ese orden entre proyectos con el mismo total.
   * @returns {Promise<HsePendingProject[]>}
   */
  async listPendingMonth() {
    const { data, error } = await supabase.rpc('hse_pending_month');
    if (error) throw new Error(error.message || 'Error al consultar la base de datos');
    const projects = new Map();
    (data ?? []).forEach((r) => {
      if (!projects.has(r.project_id)) {
        projects.set(r.project_id, { projectId: r.project_id, projectCode: r.project_code, projectName: r.project_name, total: 0, items: [] });
      }
      const project = projects.get(r.project_id);
      project.total += 1;
      project.items.push({
        templateCode: r.template_code,
        kind: r.kind,
        reportDate: r.report_date ?? null,
        teamName: r.team_name,
        turbineName: r.turbine_name ?? null,
      });
    });
    return [...projects.values()].sort((a, b) => b.total - a.total);
  },
};

/** Repositorio de pendientes HSE del mes (`hse_pending_month`). */
export const getHseRepository = () => repository;
