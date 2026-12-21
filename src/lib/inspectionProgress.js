// Avance de las inspecciones de la plataforma anterior (tabla `projects`, dron y LPS). Reglas heredadas de la
// antigua página Progreso General: una turbina de dron está hecha con sus 12 secciones capturadas o con el reporte
// aprobado; una de LPS, si está Completado/Aprobado o tiene datos LPS guardados.

/** Secciones que debe tener una turbina de dron para contar como inspeccionada (3 palas × 4 caras). */
export const REQUIRED_SECTIONS = 12;

const APPROVED = 'Aprobado';
const LPS_DONE = ['Completado', APPROVED];

const hasData = (value) => Boolean(value) && typeof value === 'object' && Object.keys(value).length > 0;

/**
 * Turbina de dron inspeccionada: 12 secciones o más, o reporte aprobado.
 * @param {{completed_sections?: number}|null|undefined} row fila de la rpc get_project_progress
 * @param {string|null|undefined} status estado de la turbina
 */
export const inspectionTurbineDone = (row, status) => Number(row?.completed_sections ?? 0) >= REQUIRED_SECTIONS || status === APPROVED;

/** Turbina LPS inspeccionada: Completado, Aprobado o con datos LPS no vacíos. */
export const lpsTurbineDone = (turbine) => LPS_DONE.includes(turbine?.status) || hasData(turbine?.lps_data);

/**
 * Estado de una turbina de dron para el mapa: hecha, en progreso (alguna sección) o pendiente.
 * @returns {'done'|'progress'|'pending'}
 */
export const inspectionTurbineState = (turbine, row) => {
  if (inspectionTurbineDone(row, turbine?.status)) return 'done';
  return Number(row?.completed_sections ?? 0) > 0 ? 'progress' : 'pending';
};

/**
 * Avance de un proyecto de inspección: turbinas hechas sobre el mayor entre el conteo del proyecto y las turbinas
 * registradas. Sin total → null (la celda dice «Sin avance registrado»).
 * @param {{ turbines?: Array, progressRows?: Array<{turbine_id: string, completed_sections: number}>, turbineCount?: number|null, type?: 'LPS'|'Dron' }} args
 * @returns {{done: number, total: number, pct: number}|null}
 */
export const inspectionProgress = ({ turbines, progressRows, turbineCount, type = 'Dron' }) => {
  const list = turbines ?? [];
  const total = Math.max(Number(turbineCount) || 0, list.length);
  if (total === 0) return null;
  const rowById = new Map((progressRows ?? []).map((r) => [r.turbine_id, r]));
  const done = list.filter((t) => (type === 'LPS' ? lpsTurbineDone(t) : inspectionTurbineDone(rowById.get(t.id), t.status))).length;
  return { done, total, pct: Math.round((done / total) * 100) };
};

/**
 * Grupo de la lista de Proyectos para un estado (texto libre) de la plataforma anterior.
 * @param {string|null|undefined} status
 * @returns {'activos'|'planeados'|'concluidos'}
 */
export const legacyGroup = (status) => {
  const s = status ?? '';
  if (/complet|finaliz|cerrad|conclu/i.test(s)) return 'concluidos';
  if (/planea|program|pendiente/i.test(s)) return 'planeados';
  return 'activos';
};
