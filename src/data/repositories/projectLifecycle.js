// Lógica pura de proyectos: estado real de la BD → ciclo de vida del spec, línea de servicio y búsqueda segura.

// Estados reales de projects_backoffice.status agrupados como en la lista de Proyectos.
export const GROUP_STATUSES = Object.freeze({
  activos: ['en_ejecucion', 'pausado'],
  planeados: ['planificacion', 'programado'],
  concluidos: ['finalizado', 'cancelado', 'rechazado'],
});

/** Un proyecto concluido (finalizado, cancelado o rechazado) ya no se edita. */
export const isProjectLocked = (status) => GROUP_STATUSES.concluidos.includes(status);

const PROJECT_CODE = /^PE-\d+-\d{2}$/;

/** Los códigos que no tienen el formato PE-N-AA vienen del sistema anterior (Salvacon) y se marcan LEGADO. */
export const isLegacyCode = (code) => !PROJECT_CODE.test(String(code ?? ''));

/**
 * Línea de servicio según la categoría del servicio. Solo «Servicios de palas» es Palas; el resto (Mantenimiento,
 * verticales, supervisión) y los proyectos sin servicio cuentan como Mantenimiento. Se ajusta aquí en un solo lugar.
 */
export const PALAS_CATEGORY = 'Servicios de palas';
export const serviceLine = (category) => (category === PALAS_CATEGORY ? 'Palas' : 'Mantenimiento');

/** Valores de `projects_backoffice.service_line` (CHECK de la base) → línea en pantalla. */
const LINE_BY_DB = { PALAS: 'Palas', MANTENIMIENTO: 'Mantenimiento' };
export const DB_LINE = { Palas: 'PALAS', Mantenimiento: 'MANTENIMIENTO' };

/**
 * Línea de un proyecto: la de la base (`service_line`), que no depende de poder leer el servicio (el cliente no lee el
 * catálogo completo). Sin `service_line` → la categoría del servicio, como antes.
 */
export const projectLine = (dbLine, category) => LINE_BY_DB[dbLine] ?? serviceLine(category);

/**
 * Ciclo de vida de un proyecto a partir de su estado real.
 * @param {{ status?: string|null, code?: string|null, commercialApprovedAt?: string|null, workflowState?: string|null }} [row]
 * @returns {{ id: string, label: string, group: 'activos'|'planeados'|'concluidos', pill: string, aside?: 'pausado'|'rechazado'|'cancelado', draft?: boolean }}
 *   `id` es el paso del LifecycleStepper (o 'legado'/'ninguno'); `pill` es el estado visual de StatusPill.
 */
export const lifecycleOf = (row) => {
  const { status, code, commercialApprovedAt, workflowState } = row ?? {};
  switch (status) {
    case 'planificacion':
      if (workflowState === 'BORRADOR') return { id: 'planeacion', label: 'Borrador', group: 'planeados', pill: 'pending', draft: true };
      return commercialApprovedAt
        ? { id: 'aprobado', label: 'Aprobado comercial', group: 'planeados', pill: 'alert' }
        : { id: 'planeacion', label: 'Planeación', group: 'planeados', pill: 'planning' };
    case 'programado':
      return { id: 'aprobado', label: 'Programado', group: 'planeados', pill: 'alert' };
    case 'en_ejecucion':
      return { id: 'ejecucion', label: 'En ejecución', group: 'activos', pill: 'progress' };
    case 'pausado':
      return { id: 'ejecucion', label: 'Pausado', group: 'activos', pill: 'pending', aside: 'pausado' };
    case 'finalizado':
      return isLegacyCode(code)
        ? { id: 'legado', label: 'Cerrado', group: 'concluidos', pill: 'pending' }
        : { id: 'concluido', label: 'Concluido', group: 'concluidos', pill: 'done' };
    case 'cancelado':
      return { id: 'ninguno', label: 'Cancelado', group: 'concluidos', pill: 'cancelled', aside: 'cancelado' };
    case 'rechazado':
      return { id: 'ninguno', label: 'Rechazado', group: 'concluidos', pill: 'cancelled', aside: 'rechazado' };
    default:
      return { id: 'ninguno', label: 'Concluido', group: 'concluidos', pill: 'pending' };
  }
};

/**
 * Deja un término de búsqueda seguro para el filtro `or(...)` de PostgREST: quita `, ( ) % * \` (separadores,
 * comodines y escapes), colapsa espacios y recorta. Cualquier valor que no sea texto → ''.
 */
export const escapeSearch = (term) =>
  typeof term === 'string' ? term.replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').trim() : '';
