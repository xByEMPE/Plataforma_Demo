import { supabase } from '@/lib/supabase';
import { shiftWeek } from '@/lib/isoWeek';

// Control semanal de material (almacén). La vista material_weekly_control (security_invoker, solo con warehouse:read)
// trae team_id y material_id sin nombres ni proyecto: se consultan equipos, proyectos y materiales por lista de ids
// (una vista sin llaves foráneas no admite embebidos de PostgREST) y se unen aquí. Solo proyectos en ejecución o pausados.
// Material por equipo: saldo por equipo (team_material_balance), técnicos, catálogo y entregas (team_material_movements).

const ACTIVE_STATUSES = ['en_ejecucion', 'pausado'];
// Material por equipo: también los proyectos programados, para asignar antes de arrancar.
const BALANCE_STATUSES = ['programado', 'en_ejecucion', 'pausado'];
export const OVERUSE_TITLE = 'Consumo mayor al saldo del equipo';
// max_rows de PostgREST: una consulta que puede pasar de 1000 filas se pide por páginas.
const PAGE_SIZE = 1000;

/**
 * @typedef {{ teamName: string, materialName: string, unit: string|null, received: number, sent: number, consumed: number }} WarehouseRow
 * @typedef {{ projectId: string, projectCode: string, projectName: string, rows: WarehouseRow[] }} WarehouseProject
 * @typedef {{ materialId: string, code: string, name: string, unit: string|null, assigned: number, consumed: number, remaining: number, exceeded: boolean }} TeamBalanceRow
 * @typedef {{ teamId: string, teamName: string, rows: TeamBalanceRow[] }} TeamBalance
 * @typedef {{ projectId: string, projectCode: string, projectName: string, teams: TeamBalance[] }} TeamBalanceProject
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
   * Avisos de sobreconsumo de la semana, sin cuerpos repetidos (el más reciente de cada uno): el trigger
   * notify_material_overuse solo se distingue por su título.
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
    // Guarda de la interfaz: antes de alm_07 un INSERT de varios renglones avisaba una vez por renglón. Vienen del más
    // reciente al más viejo, así que el primero de cada cuerpo es el que se queda.
    const seen = new Set();
    return (data ?? [])
      .filter((n) => (seen.has(n.body) ? false : seen.add(n.body)))
      .map((n) => ({ id: n.id, body: n.body, createdAt: n.created_at }));
  },

  /**
   * Proyectos programados, en ejecución o pausados con todos sus equipos activos (aunque no tengan movimientos) y el
   * saldo de cada material (vista team_material_balance). Un material consumido sin asignar sale con Asignado 0 y
   * excedido: no se filtra. Proyectos por código, equipos por orden y nombre, materiales por código.
   * @returns {Promise<TeamBalanceProject[]>}
   */
  async listTeamBalances() {
    const { data: projectRows, error: projectsError } = await supabase
      .from('projects_backoffice')
      .select('id, code, name, status')
      .in('status', BALANCE_STATUSES);
    if (projectsError) fail(projectsError);
    // El filtro de estado ya viene de la base; esta guarda cubre una respuesta que traiga proyectos de más.
    const projects = (projectRows ?? []).filter((p) => BALANCE_STATUSES.includes(p.status));
    if (!projects.length) return [];
    const projectIds = new Set(projects.map((p) => p.id));

    const { data: teamRows, error: teamsError } = await supabase
      .from('project_teams')
      .select('id, name, project_id, sort_order')
      .in('project_id', [...projectIds])
      .eq('is_active', true);
    if (teamsError) fail(teamsError);
    const teams = (teamRows ?? []).filter((t) => projectIds.has(t.project_id));

    // PostgREST corta cada respuesta en max_rows (1000): se pide por páginas con un orden estable hasta una página corta.
    const balance = [];
    if (teams.length) {
      const teamIds = teams.map((t) => t.id);
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from('team_material_balance')
          .select('team_id, material_id, code, material_name, unit, received, sent, consumed, balance, exceeded')
          .in('team_id', teamIds)
          .order('team_id')
          .order('material_id')
          .range(from, from + PAGE_SIZE - 1);
        if (error) fail(error);
        const page = data ?? [];
        balance.push(...page);
        if (page.length < PAGE_SIZE) break;
      }
    }

    const rowsByTeam = new Map();
    balance.forEach((b) => {
      const assigned = Number(b.received ?? 0) - Number(b.sent ?? 0);
      const consumed = Number(b.consumed ?? 0);
      if (!rowsByTeam.has(b.team_id)) rowsByTeam.set(b.team_id, []);
      rowsByTeam.get(b.team_id).push({
        materialId: b.material_id,
        code: b.code ?? '',
        name: b.material_name ?? b.code ?? '',
        unit: b.unit ?? null,
        assigned,
        consumed,
        remaining: b.balance == null ? assigned - consumed : Number(b.balance),
        exceeded: Boolean(b.exceeded),
      });
    });

    const cmp = (a, b) => String(a).localeCompare(String(b));
    const teamsByProject = new Map();
    teams
      .slice()
      .sort((a, b) => (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || cmp(a.name, b.name))
      .forEach((t) => {
        if (!teamsByProject.has(t.project_id)) teamsByProject.set(t.project_id, []);
        const rows = (rowsByTeam.get(t.id) ?? []).sort((a, b) => cmp(a.code, b.code));
        teamsByProject.get(t.project_id).push({ teamId: t.id, teamName: t.name, rows });
      });

    return projects
      .map((p) => ({ projectId: p.id, projectCode: p.code, projectName: p.name, teams: teamsByProject.get(p.id) ?? [] }))
      .sort((a, b) => cmp(a.projectCode, b.projectCode));
  },

  /**
   * Proyectos programados, en ejecución o pausados (filtro de proyecto del Excel de consumo), por código.
   * @returns {Promise<Array<{ id: string, code: string, name: string }>>}
   */
  async listProjects() {
    const { data, error } = await supabase
      .from('projects_backoffice')
      .select('id, code, name, status')
      .in('status', BALANCE_STATUSES)
      .order('code');
    if (error) fail(error);
    return (data ?? [])
      .filter((p) => BALANCE_STATUSES.includes(p.status))
      .sort((a, b) => String(a.code).localeCompare(String(b.code)))
      .map((p) => ({ id: p.id, code: p.code, name: p.name }));
  },

  /**
   * Técnicos activos del equipo (quienes pueden recibir una asignación), por nombre.
   * @param {string} teamId
   * @returns {Promise<Array<{ collaboratorId: string, fullName: string }>>}
   */
  async listTeamMembers(teamId) {
    const { data, error } = await supabase
      .from('project_technicians')
      .select('collaborator_id, collaborators(full_name)')
      .eq('team_id', teamId)
      .eq('is_active', true);
    if (error) fail(error);
    return (data ?? [])
      .map((r) => ({ collaboratorId: r.collaborator_id, fullName: r.collaborators?.full_name ?? '' }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  },

  /**
   * Materiales activos, no fusionados en otro, con unidad de control (solo esos se entregan, RN-ALM-02), por código. Sin los controlados por pieza
   * (con renglones en `equipment`, EPP con número de serie): la base exige sus piezas y aquí solo se entregan cantidades.
   * @returns {Promise<Array<{ id: string, code: string, name: string, unit: string }>>}
   */
  async listCatalog() {
    // Anti-join de PostgREST por equipment_material_id_fkey: solo materiales sin ninguna pieza en equipment.
    const { data, error } = await supabase
      .from('materials')
      .select('id, code, name, unit, merged_into_id, equipment(id)')
      .eq('is_active', true)
      .is('merged_into_id', null)
      .not('unit', 'is', null)
      .is('equipment', null)
      .order('code');
    if (error) fail(error);
    // Guarda por si la respuesta trae materiales con piezas (embebido no vacío) o fusionados en otro.
    return (data ?? [])
      .filter((m) => !m.equipment?.length && !m.merged_into_id)
      .map((m) => ({ id: m.id, code: m.code, name: m.name, unit: m.unit }));
  },

  /**
   * Entrega material a un equipo con la RPC public.assign_team_material (alm_06): encabezado y renglones en una sola
   * transacción. La base decide el tipo (`asignacion` la primera vez, `adicional` después), pone recorded_by = auth.uid() y
   * numera los renglones 1..n en el orden de `items`. Un error de la base no deja nada guardado y se lanza con su mensaje.
   * @param {{ teamId: string, receivedBy: string, movedOn: string, items: Array<{ materialId: string, quantity: number }> }} input
   * @returns {Promise<void>}
   */
  async assignMaterial({ teamId, receivedBy, movedOn, items }) {
    const { error } = await supabase.rpc('assign_team_material', {
      p_team: teamId,
      p_received_by: receivedBy,
      p_moved_on: movedOn,
      p_items: items.map((it) => ({ material_id: it.materialId, quantity: it.quantity })),
    });
    if (error) fail(error);
  },
};

/** Repositorio del control semanal de material del almacén. */
export const getWarehouseRepository = () => repository;
