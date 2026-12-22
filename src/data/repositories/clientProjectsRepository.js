import { supabase } from '@/lib/supabase';
import { projectLine } from './projectLifecycle';

// Proyectos y daños liberados del cliente. Lee SOLO las vistas con columnas permitidas (per_11): `client_projects` y
// `client_released_damages`. Nunca `projects_backoffice` ni `repair_damages`, que el cliente ya no puede leer.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DASH = '—';
const PROJECT_COLUMNS = `
  id, code, name, client_name, park_name, park_city, park_state, service_name, service_line,
  start_date, end_date, actual_start_date, actual_end_date, turbines_planned`;
const DAMAGE_COLUMNS = 'id, project_id, turbine_name, blade_position, location_code, damage_type, released_at';

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

/**
 * @typedef {{ id: string, code: string, name: string, clientName: string, parkName: string, parkLocation: string,
 *   serviceName: string, line: 'Palas'|'Mantenimiento', startDate: string|null, endDate: string|null,
 *   actualStartDate: string|null, actualEndDate: string|null, wtg: number|null }} ClientProject
 * @typedef {{ id: string, projectId: string, turbineName: string|null, bladePosition: string|null, locationCode: string|null,
 *   damageType: string|null, releasedAt: string|null }} ReleasedDamage
 */

/** @returns {ClientProject} */
const toProject = (r) => ({
  id: r.id,
  code: r.code ?? DASH,
  name: r.name ?? DASH,
  clientName: r.client_name ?? DASH,
  parkName: r.park_name ?? DASH,
  parkLocation: [r.park_city, r.park_state].filter(Boolean).join(', ') || DASH,
  serviceName: r.service_name ?? DASH,
  line: projectLine(r.service_line, null),
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  actualStartDate: r.actual_start_date ?? null,
  actualEndDate: r.actual_end_date ?? null,
  wtg: r.turbines_planned ?? null,
});

/** @returns {ReleasedDamage} */
const toDamage = (d) => ({
  id: d.id,
  projectId: d.project_id,
  turbineName: d.turbine_name ?? null,
  bladePosition: d.blade_position ?? null,
  locationCode: d.location_code ?? null,
  damageType: d.damage_type ?? null,
  releasedAt: d.released_at ?? null,
});

const repository = {
  /** Proyectos del cliente (la vista ya filtra por su empresa), del más reciente al más antiguo. */
  async listProjects() {
    const data = unwrap(
      await supabase
        .from('client_projects')
        .select(PROJECT_COLUMNS)
        .order('start_date', { ascending: false, nullsFirst: false })
        .order('code', { ascending: true }),
    );
    return (data ?? []).map(toProject);
  },

  /** Un proyecto del cliente; un id que no es UUID o que la vista no le entrega → null. */
  async getProject(id) {
    if (!UUID.test(String(id ?? ''))) return null;
    const data = unwrap(await supabase.from('client_projects').select(PROJECT_COLUMNS).eq('id', id).maybeSingle());
    return data ? toProject(data) : null;
  },

  /** Daños liberados por Calidad que el cliente puede ver (de un proyecto o de todos los suyos), los más recientes primero. */
  async listReleasedDamages({ projectId } = {}) {
    let query = supabase.from('client_released_damages').select(DAMAGE_COLUMNS);
    if (projectId) query = query.eq('project_id', projectId);
    const data = unwrap(await query.order('released_at', { ascending: false }));
    return (data ?? []).map(toDamage);
  },
};

/** Repositorio de proyectos del cliente (vistas `client_projects` y `client_released_damages`). */
export const getClientProjectsRepository = () => repository;
