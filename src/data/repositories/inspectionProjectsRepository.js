import { supabase } from '@/lib/supabase';
import { inspectionProgress, legacyGroup } from '@/lib/inspectionProgress';
import { projectsSource } from '@/pages/shared/data/projects';

// Inspecciones con dron y LPS de la plataforma anterior (tabla vieja `projects` y sus `turbines`). La RLS de esas
// tablas decide qué ve cada cuenta. Viven aparte de `projects_backoffice`: no tienen detalle en Proyectos.

const DASH = '—';
const PROJECT_SELECT = 'id, name, client, wind_farm, status, turbine_count, project_type, created_at';
const DRON_TURBINES = 'id, turbine_name, status, model, coordinates, inspection_date, id_image_path';
const LPS_TURBINES = 'id, turbine_name, status, coordinates, inspection_date, lps_data';

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

const yearOf = (value) => {
  const y = value ? new Date(value).getFullYear() : NaN;
  return Number.isFinite(y) ? y : null;
};

const toInspectionRow = (p) => ({
  id: p.id,
  kind: 'inspeccion',
  type: p.project_type === 'LPS' ? 'LPS' : 'Dron',
  name: p.name ?? DASH,
  clientName: p.client || DASH,
  parkName: p.wind_farm || DASH,
  wtg: p.turbine_count ?? null,
  status: p.status ?? null,
  group: legacyGroup(p.status),
  createdYear: yearOf(p.created_at),
});

/**
 * Proyectos de inspección de la plataforma anterior, del más reciente al más antiguo.
 * `client`: el cliente los lee de la vista `client_inspections` (sin columnas del personal), no de `projects`.
 * @param {{ client?: boolean }} [options]
 * @returns {Promise<Array<{ id: string, kind: 'inspeccion', type: 'LPS'|'Dron', name: string, clientName: string, parkName: string, wtg: number|null, status: string|null, group: 'activos'|'planeados'|'concluidos', createdYear: number|null }>>}
 */
export const listInspectionProjects = async ({ client = false } = {}) => {
  const data = unwrap(
    await supabase.from(projectsSource(client)).select(PROJECT_SELECT).order('created_at', { ascending: false }),
  );
  return (data ?? []).map(toInspectionRow);
};

/**
 * Turbinas de un proyecto de inspección y, si es de dron, sus secciones capturadas (rpc get_project_progress).
 * `approvedOnly` (cliente): solo las turbinas con reporte Aprobado, como en la antigua Progreso General.
 * @param {{ id: string, type: 'LPS'|'Dron' }} project
 * @param {{ approvedOnly?: boolean }} [options]
 * @returns {Promise<{ turbines: Array, progressRows: Array }>}
 */
export const getInspectionTurbines = async (project, { approvedOnly = false } = {}) => {
  const isLps = project.type === 'LPS';
  const data = unwrap(
    await supabase
      .from('turbines')
      .select(isLps ? LPS_TURBINES : DRON_TURBINES)
      .eq('project_id', project.id)
      .order('turbine_name', { ascending: true }),
  );
  const turbines = (data ?? []).filter((t) => !approvedOnly || t.status === 'Aprobado');
  if (isLps) return { turbines, progressRows: [] };
  const progressRows = unwrap(await supabase.rpc('get_project_progress', { p_project_id: project.id })) ?? [];
  return { turbines, progressRows };
};

/**
 * Avance de un proyecto de inspección (turbinas hechas sobre el total), o null si no hay total.
 * @param {{ id: string, type: 'LPS'|'Dron', wtg?: number|null }} project
 * @param {{ approvedOnly?: boolean }} [options]
 * @returns {Promise<{done: number, total: number, pct: number}|null>}
 */
export const getInspectionProgress = async (project, options = {}) => {
  const { turbines, progressRows } = await getInspectionTurbines(project, options);
  return inspectionProgress({ turbines, progressRows, turbineCount: project.wtg, type: project.type });
};
