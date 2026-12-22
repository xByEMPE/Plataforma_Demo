import { supabase } from '@/lib/supabase';
import { shiftWeek } from '@/lib/isoWeek';

// Control semanal de material (almacén). La vista material_weekly_control (security_invoker, solo con warehouse:read)
// trae team_id y material_id sin nombres ni proyecto: se consultan equipos, proyectos y materiales por lista de ids
// (una vista sin llaves foráneas no admite embebidos de PostgREST) y se unen aquí. Solo proyectos en ejecución o pausados.

const ACTIVE_STATUSES = ['en_ejecucion', 'pausado'];
export const OVERUSE_TITLE = 'Consumo mayor al saldo del equipo';

/**
 * @typedef {{ teamName: string, materialName: string, unit: string|null, received: number, sent: number, consumed: number }} WarehouseRow
 * @typedef {{ projectId: string, projectCode: string, projectName: string, rows: WarehouseRow[] }} WarehouseProject
 */

const fail = (error) => {
  throw new Error(error.message || 'Error al consultar la base de datos');
};
const unique = (list) => [...new Set(list.filter(Boolean))];
const byId = (rows) => new Map((rows ?? []).map((r) => [r.id, r]));
/** Medianoche local del 'YYYY-MM-DD' como instante UTC (las columnas created_at son timestamptz). */
const localMidnightIso = (key) => new Date(`${key}T00:00:00`).toISOString();

const repository = {
  /**
   * Movimientos de la semana (lunes `weekStart`) agrupados por proyecto activo, por código de proyecto.
   * @param {string} weekStart 'YYYY-MM-DD'
   * @returns {Promise<WarehouseProject[]>}
   */
  async listWeek(weekStart) {
    const { data: control, error } = await supabase
      .from('material_weekly_control')
      .select('team_id, material_id, week_start, received, sent, consumed')
      .eq('week_start', weekStart);
    if (error) fail(error);
    if (!control?.length) return [];

    const [teamsRes, materialsRes] = await Promise.all([
      supabase.from('project_teams').select('id, name, project_id').in('id', unique(control.map((r) => r.team_id))),
      supabase.from('materials').select('id, name, code, unit').in('id', unique(control.map((r) => r.material_id))),
    ]);
    if (teamsRes.error) fail(teamsRes.error);
    if (materialsRes.error) fail(materialsRes.error);
    const teams = byId(teamsRes.data);
    const materials = byId(materialsRes.data);

    const { data: projectRows, error: projectsError } = await supabase
      .from('projects_backoffice')
      .select('id, code, name, status')
      .in('id', unique([...teams.values()].map((t) => t.project_id)))
      .in('status', ACTIVE_STATUSES);
    if (projectsError) fail(projectsError);
    const projects = byId(projectRows);

    const grouped = new Map();
    control.forEach((r) => {
      const team = teams.get(r.team_id);
      const project = team ? projects.get(team.project_id) : null;
      // El filtro de estado ya viene de la base; esta guarda cubre una respuesta que traiga proyectos de más.
      if (!project || !ACTIVE_STATUSES.includes(project.status)) return;
      const material = materials.get(r.material_id);
      if (!grouped.has(project.id)) {
        grouped.set(project.id, { projectId: project.id, projectCode: project.code, projectName: project.name, rows: [] });
      }
      grouped.get(project.id).rows.push({
        teamName: team.name,
        materialName: material?.name ?? material?.code ?? '',
        unit: material?.unit ?? null,
        received: Number(r.received ?? 0),
        sent: Number(r.sent ?? 0),
        consumed: Number(r.consumed ?? 0),
      });
    });
    const list = [...grouped.values()].sort((a, b) => String(a.projectCode).localeCompare(String(b.projectCode)));
    list.forEach((p) => p.rows.sort((a, b) => a.teamName.localeCompare(b.teamName) || a.materialName.localeCompare(b.materialName)));
    return list;
  },

  /**
   * Avisos de sobreconsumo de la semana: el trigger notify_material_overuse solo se distingue por su título.
   * @param {string} weekStart 'YYYY-MM-DD'
   * @returns {Promise<Array<{ id: string, body: string, createdAt: string }>>}
   */
  async listOveruse(weekStart) {
    const { data, error } = await supabase
      .from('notifications')
      .select('id, body, created_at')
      .eq('title', OVERUSE_TITLE)
      .gte('created_at', localMidnightIso(weekStart))
      .lt('created_at', localMidnightIso(shiftWeek(weekStart, 1)))
      .order('created_at', { ascending: false });
    if (error) fail(error);
    return (data ?? []).map((n) => ({ id: n.id, body: n.body, createdAt: n.created_at }));
  },
};

/** Repositorio del control semanal de material del almacén. */
export const getWarehouseRepository = () => repository;
