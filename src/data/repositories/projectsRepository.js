import { supabase } from '@/lib/supabase';
import {
  DB_LINE, GROUP_STATUSES, PALAS_CATEGORY, escapeSearch, isLegacyCode, isProjectLocked, lifecycleOf, projectLine, serviceLine,
} from './projectLifecycle';
// Jornada de un proyecto que aún no la tiene (la misma inicial del asistente) y el valor de field_app encendida.
import { DEFAULT_DAILY_MINUTES, DEFAULT_WEEKDAYS, FIELD_APP_ON } from './projectWorkday';

// Repositorio de Proyectos sobre `projects_backoffice` (en Docker: el gateway local, no la nube).
// Las pantallas solo conocen estas funciones; cambiar de fuente no las toca.
// Seguridad de datos: de `collaborators` solo se piden id y nombre (nunca CURP, NSS, RFC ni contacto).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DASH = '—';
/** Rol por puesto que hace técnico a un colaborador (en pantalla se llama «Técnico»). */
const TECHNICIAN_ROLE_KEY = 'repairer';

const AWAITING_COMMERCIAL = ['POR_APROBAR_COMERCIAL', 'EN_PLANEACION'];
const PERSON = 'id, full_name';
const LIST_SELECT = `
  id, code, name, status, workflow_state, start_date, end_date, actual_end_date, commercial_approved_at, return_reason,
  turbines_planned_norm, turbines_involved, service_line,
  client:companies!projects_backoffice_client_id_fkey(name),
  farm:wind_farms!projects_backoffice_wind_farm_id_fkey(name, turbine_count),
  service:services!projects_backoffice_service_id_fkey(name, category),
  technicians:project_technicians(is_active, collaborator:collaborators(${PERSON}))`;
const DETAIL_SELECT = `
  id, code, name, status, workflow_state, start_date, end_date, actual_start_date, actual_end_date, planning_approved_at,
  commercial_approved_at, return_reason, turbines_planned_norm, turbines_involved, service_line,
  client:companies!projects_backoffice_client_id_fkey(name),
  farm:wind_farms!projects_backoffice_wind_farm_id_fkey(name, turbine_count, city, ...mx_states(state:name), wtg_model, manufacturer),
  service:services!projects_backoffice_service_id_fkey(name, category),
  supervisor:collaborators!projects_backoffice_supervisor_id_fkey(${PERSON}),
  planner:collaborators!projects_backoffice_planner_id_fkey(${PERSON}),
  coordinator:collaborators!projects_backoffice_coordinator_id_fkey(${PERSON}),
  technicians:project_technicians(is_active, team:project_teams(id, name, sort_order, is_active), collaborator:collaborators(${PERSON}))`;
// Proyecto como borrador del asistente (modo edición): ids, más el nombre, el cliente y el texto de WTG guardados
// (se conservan al guardar si no cambia lo que los origina).
const DRAFT_SELECT = `
  id, code, name, client_id, status, service_id, wind_farm_id, start_date, end_date, turbines_planned, turbines_planned_norm,
  turbines_involved, supervisor_id, planner_id, coordinator_id, workflow_state, return_reason,
  field_app, daily_work_minutes, work_weekdays,
  technicians:project_technicians(collaborator_id, is_active, team_id)`;
// Proyectos con la app de campo (reportes diarios pendientes): columnas mínimas y tamaño del tramo.
const FIELD_SELECT = `
  id, code, name, start_date, end_date, work_weekdays, time_zone,
  farm:wind_farms!projects_backoffice_wind_farm_id_fkey(name)`;
const FIELD_PAGE = 200;
const DAMAGE_PHOTOS_BUCKET = 'damage-photos';
const DISCARD_PHOTO_LIMIT = 5000;
const STORAGE_REMOVE_CHUNK = 100;
const NOT_FOUND = 'No encontramos este proyecto.';

// Códigos con los que la base avisa que una función aún no existe (PGRST202 en PostgREST v12; 42883 en Postgres).
const MISSING_FUNCTION = ['PGRST202', '42883'];

const unwrap = ({ data, error, count }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return { data, count };
};

const person = (p) => (p?.id ? { id: p.id, name: p.full_name ?? DASH } : null);

const toRow = (r) => ({
  id: r.id,
  code: r.code ?? DASH,
  name: r.name ?? DASH,
  parkName: r.farm?.name ?? DASH,
  wtg: r.turbines_planned_norm ?? r.turbines_involved ?? r.farm?.turbine_count ?? null,
  clientName: r.client?.name ?? DASH,
  serviceName: r.service?.name ?? DASH,
  line: projectLine(r.service_line, r.service?.category),
  lifecycle: lifecycleOf({ status: r.status, code: r.code, commercialApprovedAt: r.commercial_approved_at, workflowState: r.workflow_state }),
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  actualEndDate: r.actual_end_date ?? null,
  returnReason: r.return_reason ?? null,
  isLegacy: isLegacyCode(r.code),
  technicians: (r.technicians ?? [])
    .filter((t) => t?.is_active !== false && t?.collaborator?.id)
    .map((t) => ({ id: t.collaborator.id, name: t.collaborator.full_name ?? DASH })),
});

// Columnas que el asistente captura (alta y edición). Nunca incluye código, estado ni aprobaciones. Nombre, cliente y
// WTG solo se escriben si vienen en el borrador: en edición el asistente los omite cuando no cambió lo que los origina,
// y la base conserva los suyos (nombres propios de legados, cliente distinto al del parque, WTG como texto libre).
const editableColumns = (draft) => ({
  ...(draft.name !== undefined && { name: draft.name }),
  ...(draft.clientId !== undefined && { client_id: draft.clientId ?? null }),
  wind_farm_id: draft.windFarmId ?? null,
  service_id: draft.serviceId ?? null,
  ...(draft.serviceLine && { service_line: DB_LINE[draft.serviceLine] }),
  supervisor_id: draft.supervisorId ?? null,
  planner_id: draft.plannerId ?? null,
  coordinator_id: draft.coordinatorId ?? null,
  start_date: draft.startDate ?? null,
  end_date: draft.endDate ?? null,
  // La base guarda los WTG planeados como texto (`turbines_planned`) y un trigger calcula `turbines_planned_norm`.
  ...(draft.turbines !== undefined && { turbines_planned: draft.turbines != null ? String(draft.turbines) : null }),
  // Lo que pide la app de campo: jornada (con sus totales por semana), zona horaria y la casilla de la app.
  ...(draft.dailyWorkMinutes !== undefined && { daily_work_minutes: draft.dailyWorkMinutes }),
  ...(draft.workWeekdays !== undefined && { work_weekdays: draft.workWeekdays }),
  ...(draft.workDaysPerWeek !== undefined && { work_days_per_week: draft.workDaysPerWeek }),
  ...(draft.workHoursPerWeek !== undefined && { work_hours_per_week: draft.workHoursPerWeek }),
  ...(draft.timeZone !== undefined && { time_zone: draft.timeZone }),
  ...(draft.fieldApp !== undefined && { field_app: draft.fieldApp }),
});

const failOn = ({ error }, fallback) => {
  if (error) throw new Error(error.message || fallback);
};

/** Fecha local de hoy como 'AAAA-MM-DD' (no la de UTC, que de noche ya es mañana). */
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Agrupa ids por el equipo que les toca (`teamOf(id)`), para un update por equipo. */
const byTeam = (ids, teamOf) => {
  const groups = new Map();
  ids.forEach((id) => {
    const team = teamOf(id);
    groups.set(team, [...(groups.get(team) ?? []), id]);
  });
  return [...groups];
};

/** Todas las filas de técnicos del proyecto (activas e inactivas). */
const readTechnicians = async (projectId) =>
  unwrap(await supabase.from('project_technicians').select('collaborator_id, is_active, team_id').eq('project_id', projectId)).data;

/**
 * Solo las bajas: desactiva a los técnicos activos que ya no están en `wanted`. Va antes de guardar el proyecto para que
 * liberen su lugar (un choque de fechas con otro proyecto se evalúa contra lo vigente).
 */
const removeTechnicians = async (projectId, wanted) => {
  const want = new Set(wanted ?? []);
  const rows = (await readTechnicians(projectId)) ?? [];
  const off = rows.filter((t) => t.is_active !== false && !want.has(t.collaborator_id)).map((t) => t.collaborator_id);
  if (off.length > 0) {
    failOn(
      await supabase.from('project_technicians').update({ is_active: false, end_date: todayLocal() }).eq('project_id', projectId).in('collaborator_id', off),
      'No se pudo actualizar el equipo',
    );
  }
  // Lo leído, ya con las bajas aplicadas: `syncTechnicians` parte de ahí (no vuelve a leer).
  return rows.map((t) => (off.includes(t.collaborator_id) ? { ...t, is_active: false } : t));
};

/**
 * Deja los técnicos del proyecto como `wanted`, comparando contra TODAS sus filas (`data`, ya con las bajas de
 * `removeTechnicians`): los que estuvieron y vuelven se reactivan sin fecha de salida (como el reemplazo autorizado de
 * la base, apply_personnel_replacement) y los nuevos se insertan con fecha de inicio de hoy.
 * Nunca se borran filas. `teams` ({ colaborador: equipo|null }) fija el equipo de los nuevos y reactivados (sin entrada
 * → sin equipo) y cambia el de los activos que lo traen distinto; un activo sin entrada conserva el suyo.
 */
const syncTechnicians = async (projectId, wanted, teams = {}, droppedTeams = new Set(), data) => {
  const active = new Set();
  const known = new Set();
  const currentTeam = new Map();
  (data ?? []).forEach((t) => {
    known.add(t.collaborator_id);
    currentTeam.set(t.collaborator_id, t.team_id ?? null);
    if (t.is_active !== false) active.add(t.collaborator_id);
  });
  const teamOf = (id) => teams[id] ?? null;
  const want = new Set(wanted ?? []);
  const back = [...want].filter((id) => known.has(id) && !active.has(id));
  const added = [...want].filter((id) => !known.has(id));
  // Un activo sin entrada que estaba en un equipo desactivado queda sin equipo.
  const moved = [...want].filter(
    (id) =>
      active.has(id) &&
      (Object.hasOwn(teams, id) ? teamOf(id) !== currentTeam.get(id) : droppedTeams.has(currentTeam.get(id))),
  );
  const update = (patch, ids) =>
    supabase.from('project_technicians').update(patch).eq('project_id', projectId).in('collaborator_id', ids);
  const msg = 'No se pudo actualizar el equipo';
  for (const [teamId, ids] of byTeam(back, teamOf)) {
    failOn(await update({ is_active: true, end_date: null, team_id: teamId }, ids), msg);
  }
  for (const [teamId, ids] of byTeam(moved, teamOf)) failOn(await update({ team_id: teamId }, ids), msg);
  if (added.length > 0) {
    const startDate = todayLocal();
    const rows = added.map((id) => ({ project_id: projectId, collaborator_id: id, team_id: teamOf(id), start_date: startDate }));
    failOn(await supabase.from('project_technicians').insert(rows), msg);
  }
};

const PAGE = 1000;
const normTeamName = (name) => String(name ?? '').trim().toLowerCase();
const TEAM_WITH_DAMAGES = 'No se puede quitar un equipo que tiene daños asignados: el informe PRO-002 dejaría de mostrarlos.';

/**
 * Daños no archivados por equipo (`team_id` → n) de los equipos dados: una sola consulta, paginada de 1000 en 1000.
 * Solo es informativo para la pantalla (el bloqueo real lo hace `planTeams`).
 */
const damagesByTeam = async (teamIds) => {
  const counts = new Map();
  if (teamIds.length === 0) return counts;
  for (let from = 0; ; from += PAGE) {
    const { data } = unwrap(
      await supabase.from('repair_damages').select('team_id').in('team_id', teamIds).eq('is_archived', false).order('id').range(from, from + PAGE - 1),
    );
    (data ?? []).forEach((d) => counts.set(d.team_id, (counts.get(d.team_id) ?? 0) + 1));
    if ((data ?? []).length < PAGE) return counts;
  }
};

/**
 * Aerogeneradores del parque del proyecto con daños no quitados o capturas de campo, estén o no en `project_turbines`
 * (RPC project_locked_turbines, ops_11: las mismas tablas que revisa la base al quitar uno). La pantalla los muestra
 * elegidos y sin poder quitarlos. En bases sin ops_11, solo los daños no quitados del proyecto (paginada de 1000 en 1000).
 * Solo es informativa: la base rechaza quitar uno con daños o capturas, o dejarlos fuera del proyecto.
 */
const lockedTurbinesOf = async (projectId) => {
  const rpc = await supabase.rpc('project_locked_turbines', { p_project: projectId });
  if (!rpc.error) return new Set((rpc.data ?? []).filter(Boolean));
  if (!MISSING_FUNCTION.includes(rpc.error.code)) throw new Error(rpc.error.message || 'Error al consultar la base de datos');
  const locked = new Set();
  for (let from = 0; ; from += PAGE) {
    const { data } = unwrap(
      await supabase
        .from('repair_damages')
        .select('turbine_id')
        .eq('project_id', projectId)
        .eq('is_archived', false)
        .order('id')
        .range(from, from + PAGE - 1),
    );
    (data ?? []).forEach((d) => d.turbine_id && locked.add(d.turbine_id));
    if ((data ?? []).length < PAGE) return locked;
  }
};

const PROJECT_TURBINES_MSG = 'No se pudo guardar los aerogeneradores del proyecto';

/**
 * Diferencia entre `project_turbines` y `turbineIds`, sin escribir: { added, removed }. `current` = filas ya leídas
 * ([] en el alta: no hace falta leer).
 */
const planProjectTurbines = async (projectId, turbineIds, current = null) => {
  const rows = current ?? unwrap(await supabase.from('project_turbines').select('turbine_id').eq('project_id', projectId)).data ?? [];
  const have = new Set(rows.map((r) => r.turbine_id));
  const want = new Set(turbineIds);
  return { added: [...want].filter((id) => !have.has(id)), removed: [...have].filter((id) => !want.has(id)) };
};

/**
 * Quita de `project_turbines` los aerogeneradores `removed` en UNA sentencia (la base borra también su reparto del
 * paso 4). Si uno tiene daños o capturas la base rechaza toda la sentencia con «No se puede quitar: tiene daños o
 * capturas» (P0001), que llega tal cual. Al editar va antes que cualquier otra escritura: un rechazo no deja nada a medias.
 */
const removeProjectTurbines = async (projectId, removed) => {
  if (removed.length === 0) return;
  failOn(await supabase.from('project_turbines').delete().eq('project_id', projectId).in('turbine_id', removed), PROJECT_TURBINES_MSG);
};

/**
 * Agrega a `project_turbines` los `added`. Va después de guardar el proyecto (la base exige que sean de su parque, ya el
 * nuevo si cambió) y antes que los equipos (el reparto del paso 4 solo acepta aerogeneradores del proyecto).
 */
const addProjectTurbines = async (projectId, added) => {
  if (added.length === 0) return;
  failOn(await supabase.from('project_turbines').insert(added.map((turbineId) => ({ project_id: projectId, turbine_id: turbineId }))), PROJECT_TURBINES_MSG);
};

/**
 * Primera mitad de `syncTeams`, sin escribir nada: lee los equipos activos, resuelve el id de cada entrada de `teams`
 * ({ key, id?, name }) y calcula cuáles se desactivarían. Una entrada sin id (o con un id que ya no está activo) reutiliza
 * el equipo activo con el mismo nombre (sin distinguir mayúsculas ni espacios) que ninguna otra entrada reclama: así un
 * reintento tras un guardado a medias no duplica los equipos ya creados. Rechaza desactivar un equipo con daños
 * asignados (el informe PRO-002 lista los daños por el equipo activo del técnico; se ocultarían).
 */
const planTeams = async (projectId, teams) => {
  const { data } = unwrap(
    await supabase.from('project_teams').select('id, name, sort_order').eq('project_id', projectId).eq('is_active', true).order('sort_order').order('created_at'),
  );
  const current = new Map((data ?? []).map((t) => [t.id, t]));
  const claimed = new Set(teams.filter((t) => t.id && current.has(t.id)).map((t) => t.id));
  const resolved = teams.map((t) => {
    if (t.id && current.has(t.id)) return { ...t, id: t.id };
    const name = normTeamName(t.name);
    const match = name ? [...current.values()].find((c) => !claimed.has(c.id) && normTeamName(c.name) === name) : null;
    if (!match) return { ...t, id: null };
    claimed.add(match.id);
    return { ...t, id: match.id };
  });
  const dropped = [...current.keys()].filter((id) => !claimed.has(id));
  if (dropped.length > 0) {
    const { count } = unwrap(
      await supabase.from('repair_damages').select('id', { count: 'exact', head: true }).in('team_id', dropped).eq('is_archived', false),
    );
    if ((count ?? 0) > 0) throw new Error(TEAM_WITH_DAMAGES);
  }
  // Los nuevos van después del mayor orden existente (puede haber equipos viejos con 99), nunca por su posición.
  const maxSort = Math.max(0, ...(data ?? []).map((t) => t.sort_order ?? 0));
  return { projectId, current, resolved, dropped, maxSort };
};

/**
 * Segunda mitad de `syncTeams`: inserta las entradas sin id, renombra las existentes que cambiaron de nombre (y
 * reordena solo si el orden cambió) y desactiva las que ya no vienen (nunca se borran). Devuelve el mapa clave → id y
 * los ids desactivados.
 */
const applyTeams = async ({ projectId, current, resolved, dropped, maxSort }) => {
  let added = 0;
  const msg = 'No se pudo guardar los equipos';
  const ids = new Map();
  const kept = resolved.filter((t) => t.id);
  const keptIds = new Set(kept.map((t) => t.id));
  // El orden relativo de los existentes cambió respecto al guardado → se reescribe `sort_order`.
  const reordered = kept.map((t) => t.id).join() !== [...current.keys()].filter((id) => keptIds.has(id)).join();
  for (const [index, team] of resolved.entries()) {
    const name = String(team.name ?? '').trim();
    const sortOrder = index + 1;
    if (!team.id) {
      added += 1;
      // Con un reordenamiento real se renumera todo por posición; si no, va tras el mayor existente.
      const newOrder = reordered ? sortOrder : maxSort + added;
      const { data: created } = unwrap(
        await supabase.from('project_teams').insert({ project_id: projectId, name, sort_order: newOrder, is_active: true }).select('id').single(),
      );
      ids.set(team.key, created.id);
      continue;
    }
    ids.set(team.key, team.id);
    const patch = { ...(name !== current.get(team.id).name && { name }), ...(reordered && { sort_order: sortOrder }) };
    if (Object.keys(patch).length > 0) failOn(await supabase.from('project_teams').update(patch).eq('id', team.id), msg);
  }
  if (dropped.length > 0) {
    failOn(await supabase.from('project_teams').update({ is_active: false }).eq('project_id', projectId).in('id', dropped), msg);
  }
  return { ids, dropped: new Set(dropped) };
};

/** Deja los equipos del proyecto como `teams` (ver `planTeams` y `applyTeams`). */
const syncTeams = async (projectId, teams) => applyTeams(await planTeams(projectId, teams));

/**
 * Deja `project_team_turbines` como piden los equipos (`turbineIds` de cada uno, ya con id real en `ids`): borra lo que
 * sobra y después inserta lo que falta, así un aerogenerador que cambia de equipo no choca con el índice único. Las filas
 * de un equipo que ya no está activo (desactivado en este guardado o antes) se borran aquí (la cascada solo actúa al borrar
 * el equipo). Un equipo activo sin `turbineIds` no se toca.
 * Sin diferencias no escribe nada.
 */
const assertTurbinesNotShared = (teams) => {
  const seen = new Map();
  for (const team of teams) {
    for (const turbineId of Array.isArray(team.turbineIds) ? team.turbineIds : []) {
      if (seen.has(turbineId) && seen.get(turbineId) !== team.key) throw new Error('Un aerogenerador está asignado a dos equipos: deja solo uno.');
      seen.set(turbineId, team.key);
    }
  }
};

const syncTeamTurbines = async (projectId, teams, ids, dropped = new Set(), current = null) => {
  const keyOf = (teamId, turbineId) => `${teamId}|${turbineId}`;
  const wanted = new Map();
  const managed = new Set();
  // Antes de escribir nada: un aerogenerador en dos equipos dejaría los borrados hechos y el alta rechazada.
  assertTurbinesNotShared(teams);
  for (const team of teams) {
    const teamId = ids.get(team.key);
    if (!teamId || !Array.isArray(team.turbineIds)) continue;
    managed.add(teamId);
    for (const turbineId of team.turbineIds) {
      wanted.set(keyOf(teamId, turbineId), { project_id: projectId, team_id: teamId, turbine_id: turbineId });
    }
  }
  // Un equipo recién creado no tiene filas: en el alta no hace falta leer.
  const rows = current ?? unwrap(await supabase.from('project_team_turbines').select('team_id, turbine_id').eq('project_id', projectId)).data ?? [];
  const have = new Set(rows.map((r) => keyOf(r.team_id, r.turbine_id)));
  // Equipos activos tras guardar = los de `ids`. Una fila de cualquier otro equipo (desactivado ahora o antes) sobra.
  const activeIds = new Set(ids.values());
  const removeByTeam = new Map();
  for (const r of rows) {
    const gone = dropped.has(r.team_id) || !activeIds.has(r.team_id)
      || (managed.has(r.team_id) && !wanted.has(keyOf(r.team_id, r.turbine_id)));
    if (gone) removeByTeam.set(r.team_id, [...(removeByTeam.get(r.team_id) ?? []), r.turbine_id]);
  }
  const msg = 'No se pudo guardar los aerogeneradores de los equipos';
  for (const [teamId, turbineIds] of removeByTeam) {
    failOn(await supabase.from('project_team_turbines').delete().eq('team_id', teamId).in('turbine_id', turbineIds), msg);
  }
  const added = [...wanted.entries()].filter(([key]) => !have.has(key)).map(([, row]) => row);
  if (added.length > 0) failOn(await supabase.from('project_team_turbines').insert(added), msg);
};

/** Traduce `technicianTeams` (colaborador → clave local o id) a ids de equipo; una clave desconocida queda sin equipo. */
const teamsByTechnician = (technicianTeams, ids) => {
  const teamId = (key) => {
    if (key == null) return null;
    if (!ids) return key; // borrador sin `teams`: la clave ya es el id
    return ids.get(key) ?? null;
  };
  return Object.fromEntries(Object.entries(technicianTeams ?? {}).map(([id, key]) => [id, teamId(key)]));
};

const joinPlace = (city, state) => [city, state].filter(Boolean).join(', ') || DASH;

// Servicios de la línea Palas (son pocos: se consultan en cada lista para no depender de caché).
const palasServiceIds = async () => {
  const { data } = unwrap(await supabase.from('services').select('id').eq('category', PALAS_CATEGORY));
  return (data ?? []).map((s) => s.id);
};

/**
 * Filtro PostgREST (`or`) de una línea: `service_line` de la base y, solo para los proyectos sin ella, la categoría del
 * servicio (como `projectLine`). Sin servicios de palas legibles (el cliente) queda solo lo de `service_line`.
 */
const lineCondition = (line, palasIds) => {
  const byDb = `service_line.eq.${DB_LINE[line]}`;
  const ids = palasIds.join(',');
  if (line === 'Palas') return palasIds.length > 0 ? `${byDb},and(service_line.is.null,service_id.in.(${ids}))` : byDb;
  return palasIds.length > 0
    ? `${byDb},and(service_line.is.null,or(service_id.is.null,service_id.not.in.(${ids})))`
    : `${byDb},service_line.is.null`;
};

// «Mis proyectos» (reparador/auxiliar): los proyectos donde participa el colaborador con ese correo.
// Las cuentas no están enlazadas con colaboradores, así que se resuelve por el correo de trabajo del colaborador
// (la cuenta de acceso se crea con ese mismo correo).
const projectIdsOfEmail = async (email) => {
  const pattern = String(email ?? '').replace(/[%_\\]/g, '\\$&');
  const { data: matches } = unwrap(await supabase.from('collaborators').select('id').ilike('work_email', pattern).limit(5));
  const collaboratorIds = (matches ?? []).map((c) => c.id);
  if (collaboratorIds.length === 0) return [];
  const { data } = unwrap(
    await supabase.from('project_technicians').select('project_id').in('collaborator_id', collaboratorIds).eq('is_active', true),
  );
  return [...new Set((data ?? []).map((t) => t.project_id))];
};

const repository = {
  /**
   * Página de proyectos de un grupo (activos | planeados | concluidos), con búsqueda, línea y «solo los míos».
   * @returns {Promise<{ rows: ReturnType<typeof toRow>[], total: number }>}
   */
  async listProjects({ group, line, search, clientId, year, page = 1, pageSize = 25, ownerEmail, awaitingCommercial = false } = {}) {
    let ownIds = null;
    if (ownerEmail) {
      ownIds = await projectIdsOfEmail(ownerEmail);
      if (ownIds.length === 0) return { rows: [], total: 0 };
    }

    const lineFilter = DB_LINE[line] ? lineCondition(line, await palasServiceIds()) : null;

    const term = escapeSearch(search);
    let farmIds = [];
    if (term) {
      const { data } = unwrap(await supabase.from('wind_farms').select('id').ilike('name', `*${term}*`).limit(50));
      farmIds = (data ?? []).map((f) => f.id);
    }

    const from = (Math.max(1, page) - 1) * pageSize;
    let query = supabase
      .from('projects_backoffice')
      .select(LIST_SELECT, { count: 'exact' })
      .in('status', GROUP_STATUSES[group] ?? GROUP_STATUSES.concluidos);
    // Cola de aprobación comercial: sin aprobación aplicada y en el flujo que espera esa decisión
    // (los legados por aprobar y los proyectos nuevos que el asistente deja en planeación). Mismo criterio que el RPC
    // decide_commercial_approval (ops_05): return_reason también guarda motivos de pausa/cancelación, así que solo un
    // proyecto devuelto por comercial (EN_PLANEACION con motivo) sale de la cola hasta que el planner lo corrige y guarda
    // (updateProject limpia el motivo); un POR_APROBAR_COMERCIAL con un motivo viejo sigue en la cola.
    // Diferencia aceptada: PostgREST no recorta espacios, así que un motivo de solo espacios ('   ') cuenta aquí como motivo
    // (el proyecto EN_PLANEACION no aparece) mientras que la base lo trata como vacío (btrim). El RPC guarda el motivo de devolución ya recortado.
    if (awaitingCommercial) {
      query = query
        .in('workflow_state', AWAITING_COMMERCIAL)
        .is('commercial_approved_at', null)
        .or('workflow_state.eq.POR_APROBAR_COMERCIAL,and(workflow_state.eq.EN_PLANEACION,or(return_reason.is.null,return_reason.eq.))');
    }
    if (ownIds) query = query.in('id', ownIds);
    if (lineFilter) query = query.or(lineFilter);
    // Cliente (solo un UUID válido) y año de inicio (los proyectos sin fecha de inicio no entran al filtrar por año)
    if (UUID.test(String(clientId ?? ''))) query = query.eq('client_id', clientId);
    const y = Number(year);
    if (Number.isInteger(y) && y >= 1900 && y <= 2100) query = query.gte('start_date', `${y}-01-01`).lte('start_date', `${y}-12-31`);
    if (term) {
      const byPark = farmIds.length > 0 ? `,wind_farm_id.in.(${farmIds.join(',')})` : '';
      query = query.or(`code.ilike.*${term}*,name.ilike.*${term}*${byPark}`);
    }
    const { data, count } = unwrap(
      await query
        .order('start_date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1),
    );
    return { rows: (data ?? []).map(toRow), total: count ?? 0 };
  },

  /** Clientes que tienen proyectos (para el filtro «Cliente»), por nombre. */
  async listProjectClients() {
    const { data } = unwrap(
      await supabase
        .from('projects_backoffice')
        .select('client_id, client:companies!projects_backoffice_client_id_fkey(name)')
        .not('client_id', 'is', null)
        .limit(2000),
    );
    const byId = new Map();
    (data ?? []).forEach((r) => {
      const client = Array.isArray(r.client) ? r.client[0] : r.client;
      if (r.client_id && client?.name && !byId.has(r.client_id)) byId.set(r.client_id, client.name);
    });
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  },

  /** Detalle de un proyecto; un id que no es UUID o no existe → null (sin consultar si el formato es inválido). */
  async getProject(id) {
    if (!UUID.test(String(id ?? ''))) return null;
    const { data } = unwrap(await supabase.from('projects_backoffice').select(DETAIL_SELECT).eq('id', id).maybeSingle());
    if (!data) return null;
    const row = toRow(data);
    // Equipo de cada técnico activo (null si no tiene o su equipo está inactivo), en el mismo orden que `row.technicians`.
    const teamOf = (t) => (t?.team?.id && t.team.is_active !== false ? { id: t.team.id, name: t.team.name ?? DASH, sortOrder: t.team.sort_order ?? 0 } : null);
    const activeRows = (data.technicians ?? []).filter((t) => t?.is_active !== false && t?.collaborator?.id);
    return {
      ...row,
      technicians: row.technicians.map((t, i) => ({ ...t, team: teamOf(activeRows[i]) })),
      status: data.status ?? null,
      parkLocation: joinPlace(data.farm?.city, data.farm?.state),
      model: data.farm?.wtg_model ?? DASH,
      manufacturer: data.farm?.manufacturer ?? DASH,
      actualStartDate: data.actual_start_date ?? null,
      planningApprovedAt: data.planning_approved_at ?? null,
      commercialApprovedAt: data.commercial_approved_at ?? null,
      workflowState: data.workflow_state ?? null,
      team: { supervisor: person(data.supervisor), planner: person(data.planner), coordinator: person(data.coordinator) },
    };
  },

  /**
   * Avance por proyecto = reparaciones concluidas ÷ asignadas (daños `finalizado` sobre el total). Solo hay datos
   * para proyectos de reparación; el resto devuelve null (la pantalla dice «Sin avance registrado»).
   * @returns {Promise<Record<string, {done: number, total: number, unit: 'reparación', pct: number}|null>>}
   */
  async getProjectProgress(ids) {
    const list = [...new Set(ids ?? [])];
    if (list.length === 0) return {};
    const acc = {};
    // Conteos de la base (project_repair_progress, per_07): da el avance también a quien no puede leer los daños
    // (RN-PER-03). En bases sin esa función se cuentan los daños como antes.
    const rpc = await supabase.rpc('project_repair_progress', { p_projects: list });
    if (!rpc.error) {
      (rpc.data ?? []).forEach((r) => { acc[r.project_id] = { done: r.done, total: r.total }; });
    } else if (MISSING_FUNCTION.includes(rpc.error.code)) {
      const { data } = unwrap(await supabase.from('repair_damages').select('project_id, status').in('project_id', list));
      (data ?? []).forEach((d) => {
        const entry = (acc[d.project_id] ??= { done: 0, total: 0 });
        entry.total += 1;
        if (d.status === 'finalizado') entry.done += 1;
      });
    } else {
      throw rpc.error;
    }
    return Object.fromEntries(
      list.map((id) => {
        const e = acc[id];
        return [id, e ? { done: e.done, total: e.total, unit: 'reparación', pct: Math.round((e.done / e.total) * 100) } : null];
      }),
    );
  },

  /** Total de proyectos y rango de años de inicio (para «823 proyectos de 2021 a 2026»). */
  async countProjects() {
    const { count } = unwrap(await supabase.from('projects_backoffice').select('id', { count: 'exact', head: true }));
    const edge = async (ascending) => {
      const { data } = unwrap(
        await supabase.from('projects_backoffice').select('start_date').not('start_date', 'is', null).order('start_date', { ascending }).limit(1),
      );
      return data?.[0]?.start_date ? Number(String(data[0].start_date).slice(0, 4)) : null;
    };
    return { total: count ?? 0, fromYear: await edge(true), toYear: await edge(false) };
  },

  /** Códigos `PE-…-AA` de un año (para sugerir el siguiente código en el asistente). */
  async listCodesForYear(year) {
    const yy = String(year % 100).padStart(2, '0');
    const { data } = unwrap(await supabase.from('projects_backoffice').select('code').like('code', `PE-%-${yy}`).limit(5000));
    return (data ?? []).map((r) => r.code).filter(Boolean);
  },

  /** Parques con su cliente, modelo y estado (el estado fija la zona horaria del proyecto), para el paso 2 del asistente. */
  async listParks() {
    const { data } = unwrap(
      await supabase
        .from('wind_farms')
        .select('id, name, city, ...mx_states(state:name), turbine_count, wtg_model, lat, lon, client:companies!wind_farms_client_id_fkey(id, name)')
        .order('name'),
    );
    return (data ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      location: joinPlace(f.city, f.state),
      state: f.state ?? null,
      turbineCount: f.turbine_count ?? null,
      model: f.wtg_model ?? DASH,
      lat: f.lat ?? null,
      lon: f.lon ?? null,
      clientId: f.client?.id ?? null,
      clientName: f.client?.name ?? DASH,
    }));
  },

  /** Aerogeneradores del parque, en orden natural («WTG 2» antes de «WTG 10»), para repartirlos entre los equipos. */
  async listParkTurbines(parkId) {
    if (!UUID.test(String(parkId ?? ''))) return [];
    const { data } = unwrap(await supabase.from('wind_turbines').select('id, name').eq('farm_id', parkId));
    return (data ?? [])
      .map((t) => ({ id: t.id, name: t.name ?? DASH }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }));
  },

  /** Servicios activos con su línea derivada de la categoría (paso 1 del asistente). */
  async listServices() {
    const { data } = unwrap(await supabase.from('services').select('id, name, category').eq('is_active', true).order('name'));
    return (data ?? []).map((s) => ({ id: s.id, name: s.name, category: s.category ?? null, line: serviceLine(s.category) }));
  },

  /**
   * Colaboradores activos para armar el equipo (solo id, nombre y si es técnico). Es técnico quien tiene un puesto con
   * el rol «Técnico» (`job_position_roles.role_key = 'repairer'`); ya no hay una casilla aparte.
   */
  async listCollaborators() {
    const { data } = unwrap(
      await supabase
        .from('collaborators')
        .select('id, full_name, job_positions(job_position_roles(role_key))')
        .eq('is_active', true)
        .order('full_name'),
    );
    const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
    return (data ?? []).map((c) => {
      const roles = [...new Set(list(c.job_positions).flatMap((p) => list(p?.job_position_roles)).map((r) => r?.role_key).filter(Boolean))];
      return { id: c.id, name: c.full_name ?? DASH, isTechnician: roles.includes(TECHNICIAN_ROLE_KEY), roles };
    });
  },

  /**
   * Crea el proyecto en Planeación (o como borrador con `asDraft`: el asistente de Palas lo deja así hasta «Terminar»)
   * con sus aerogeneradores, equipos y técnicos. El código no se manda: lo asigna la base
   * al insertar (sin repetidos) y se devuelve. Si falla algo después de crearlo, borra el proyecto recién creado para no
   * dejar un proyecto a medias.
   * @returns {Promise<{ id: string, code: string|null }>}
   */
  async createProject(draft, { asDraft = false } = {}) {
    if (Array.isArray(draft.teams)) assertTurbinesNotShared(draft.teams);
    const { data } = unwrap(
      await supabase
        .from('projects_backoffice')
        .insert({ ...editableColumns(draft), status: 'planificacion', workflow_state: asDraft ? 'BORRADOR' : 'EN_PLANEACION' })
        .select('id, code')
        .single(),
    );
    const projectId = data.id;
    const technicianIds = draft.technicianIds ?? [];
    try {
      // Orden que pide la base: aerogeneradores del proyecto → equipos → su reparto → técnicos (con el id de su equipo).
      if (Array.isArray(draft.turbineIds)) await addProjectTurbines(projectId, (await planProjectTurbines(projectId, draft.turbineIds, [])).added);
      const { ids } = Array.isArray(draft.teams) ? await syncTeams(projectId, draft.teams) : { ids: null };
      if (ids) await syncTeamTurbines(projectId, draft.teams, ids, new Set(), []);
      const teamOf = teamsByTechnician(draft.technicianTeams, ids);
      if (technicianIds.length > 0) {
        const { error } = await supabase
          .from('project_technicians')
          .insert(technicianIds.map((collaboratorId) => ({ project_id: projectId, collaborator_id: collaboratorId, team_id: teamOf[collaboratorId] ?? null })));
        if (error) throw new Error(error.message || 'No se pudo asignar el equipo');
      }
    } catch (err) {
      const { data: removed, error } = await supabase.from('projects_backoffice').delete().eq('id', projectId).select('id');
      if (error || !removed?.length) {
        const why = error?.message || 'no se borró ninguna fila';
        throw new Error(`${err.message} (además no se pudo deshacer el proyecto: ${why})`);
      }
      throw err;
    }
    return { id: projectId, code: data.code ?? null };
  },

  /**
   * Termina un borrador: pasa de BORRADOR a EN_PLANEACION. El filtro por BORRADOR lo hace inofensivo si el proyecto ya
   * no lo es (0 filas no es error).
   * @returns {Promise<void>}
   */
  async finishDraft(id) {
    unwrap(await supabase.from('projects_backoffice').update({ workflow_state: 'EN_PLANEACION' }).eq('id', id).eq('workflow_state', 'BORRADOR'));
  },

  /**
   * Descarta un borrador completo (RPC `discard_project_draft`: la base se niega si no es borrador, si no hay permiso o si
   * ya tiene trabajo de campo). Las fotos de daños quedarían huérfanas en Storage: se leen sus rutas ANTES de la RPC y,
   * solo si esta tuvo éxito, se borran los archivos; si el borrado falla no es un error para el usuario.
   * @returns {Promise<void>}
   */
  async discardDraft(id) {
    let paths = [];
    try {
      const { data } = await supabase.from('project_damage_photos').select('storage_path').eq('project_id', id).limit(DISCARD_PHOTO_LIMIT);
      paths = (data ?? []).map((r) => r.storage_path).filter(Boolean);
    } catch {
      // sin rutas: el descarte sigue y los archivos quedan huérfanos
    }
    const { error } = await supabase.rpc('discard_project_draft', { p_project: id });
    if (error) throw new Error(error.message || 'No se pudo descartar el borrador');
    for (let i = 0; i < paths.length; i += STORAGE_REMOVE_CHUNK) {
      try {
        await supabase.storage.from(DAMAGE_PHOTOS_BUCKET).remove(paths.slice(i, i + STORAGE_REMOVE_CHUNK));
      } catch {
        // el borrador ya no existe; un archivo huérfano no es un error del usuario
      }
    }
  },

  /**
   * Proyecto como borrador del asistente (modo edición), con los técnicos activos, su código y su estado.
   * Un id que no es UUID o no existe → null.
   */
  async getProjectDraft(id) {
    if (!UUID.test(String(id ?? ''))) return null;
    const { data } = unwrap(await supabase.from('projects_backoffice').select(DRAFT_SELECT).eq('id', id).maybeSingle());
    if (!data) return null;
    const { data: projectTurbines } = unwrap(await supabase.from('project_turbines').select('turbine_id').eq('project_id', id));
    const locked = await lockedTurbinesOf(id);
    // Los bloqueados van siempre entre los del proyecto: un proyecto viejo sin `project_turbines` los trae elegidos.
    const turbineIds = [...new Set([...(projectTurbines ?? []).map((r) => r.turbine_id).filter(Boolean), ...locked])];
    const activeTechnicians = (data.technicians ?? []).filter((t) => t?.is_active !== false && t?.collaborator_id);
    const { data: teamRows } = unwrap(
      await supabase.from('project_teams').select('id, name').eq('project_id', id).eq('is_active', true).order('sort_order').order('created_at'),
    );
    const activeTeamIds = new Set((teamRows ?? []).map((t) => t.id));
    const damages = await damagesByTeam([...activeTeamIds]);
    const turbinesByTeam = new Map();
    if (activeTeamIds.size > 0) {
      const { data: links } = unwrap(await supabase.from('project_team_turbines').select('team_id, turbine_id').eq('project_id', id));
      (links ?? []).forEach((l) => turbinesByTeam.set(l.team_id, [...(turbinesByTeam.get(l.team_id) ?? []), l.turbine_id]));
    }
    return {
      step: 'service',
      serviceId: data.service_id ?? '',
      parkId: data.wind_farm_id ?? '',
      startDate: data.start_date ?? '',
      endDate: data.end_date ?? '',
      // Aerogeneradores del proyecto (el # de WTG se calcula de ellos) y la jornada (la inicial si aún no tiene).
      turbineIds,
      dailyWorkMinutes: data.daily_work_minutes ?? DEFAULT_DAILY_MINUTES,
      workWeekdays: Array.isArray(data.work_weekdays) ? [...data.work_weekdays].sort((a, b) => a - b) : [...DEFAULT_WEEKDAYS],
      fieldApp: data.field_app === FIELD_APP_ON,
      supervisorId: data.supervisor_id ?? '',
      plannerId: data.planner_id ?? '',
      coordinatorId: data.coordinator_id ?? '',
      technicianIds: activeTechnicians.map((t) => t.collaborator_id),
      // Equipos activos del proyecto (clave = id) y, por técnico activo, la clave de su equipo (null = sin equipo).
      // `damageCount` (daños no archivados del equipo) solo se muestra: no cuenta en la huella ni se guarda.
      teams: (teamRows ?? []).map((t) => ({ key: t.id, id: t.id, name: t.name ?? '', damageCount: damages.get(t.id) ?? 0, turbineIds: turbinesByTeam.get(t.id) ?? [] })),
      technicianTeams: Object.fromEntries(activeTechnicians.map((t) => [t.collaborator_id, activeTeamIds.has(t.team_id) ? t.team_id : null])),
      // Lo guardado, tal cual: el asistente lo conserva si no cambian servicio, parque o WTG.
      name: data.name ?? '',
      clientId: data.client_id ?? '',
      turbinesPlanned: data.turbines_planned ?? '',
      status: data.status ?? null,
      code: data.code ?? DASH,
      // Devuelto por comercial: el asistente muestra el motivo (no forma parte del borrador que se guarda).
      returnReason: data.return_reason ?? null,
      workflowState: data.workflow_state ?? null,
      // Aerogeneradores con daños no quitados o capturas de campo (todos están en `turbineIds`): el paso 3 los muestra
      // elegidos y sin poder quitarlos, y el parque no se puede cambiar (no se guarda).
      lockedTurbineIds: turbineIds.filter((t) => locked.has(t)),
    };
  },

  /**
   * Decisión comercial (RPC decide_commercial_approval): aprobar, o rechazar con motivo (mínimo 5 caracteres; la base
   * lo devuelve a planeación y avisa al planner). Los errores de la base llegan con su mensaje.
   * @returns {Promise<void>}
   */
  async decideCommercialApproval(id, approve, reason) {
    const { error } = await supabase.rpc('decide_commercial_approval', {
      p_project: id,
      p_approve: approve,
      p_reason: reason ?? null,
    });
    if (error) throw new Error(error.message || 'No se pudo guardar la decisión comercial');
  },

  /**
   * Guarda los cambios del asistente en un proyecto existente. Conserva código, estado y aprobaciones (no se envían).
   * Un proyecto concluido no se edita: se rechaza antes de escribir y el update además exige que siga sin concluir.
   * Orden: quitar aerogeneradores → bajas de técnicos → el proyecto → agregar aerogeneradores → equipos → su reparto → altas de técnicos.
   */
  async updateProject(id, draft) {
    if (!UUID.test(String(id ?? ''))) throw new Error(NOT_FOUND);
    const { data: current } = unwrap(
      await supabase.from('projects_backoffice').select('id, status, workflow_state, return_reason').eq('id', id).maybeSingle(),
    );
    if (!current) throw new Error(NOT_FOUND);
    if (isProjectLocked(current.status)) throw new Error('Proyecto concluido: no se puede editar');
    // Un proyecto devuelto por comercial vuelve a la cola de aprobación cuando el planner guarda la corrección.
    // (Cualquier motivo no vacío, como el filtro de la cola en listProjects.)
    const returned = current.workflow_state === 'EN_PLANEACION' && Boolean(current.return_reason);
    // Los equipos se revisan antes de escribir nada: quitar uno con daños se rechaza sin dejar el proyecto a medias.
    if (Array.isArray(draft.teams)) assertTurbinesNotShared(draft.teams);
    const teamPlan = Array.isArray(draft.teams) ? await planTeams(id, draft.teams) : null;
    // Primera escritura: quitar los aerogeneradores que ya no son del proyecto (una sentencia). Si la base lo rechaza
    // (daños o capturas) no se escribió nada más: ni el proyecto, ni los nuevos, ni equipos, ni técnicos.
    const turbinePlan = Array.isArray(draft.turbineIds) ? await planProjectTurbines(id, draft.turbineIds) : null;
    if (turbinePlan) await removeProjectTurbines(id, turbinePlan.removed);
    // Las bajas de técnicos van antes del proyecto (liberan su lugar); las altas, al final: la base rechaza un choque (23P01).
    const technicianRows = await removeTechnicians(id, draft.technicianIds);
    let update = supabase
      .from('projects_backoffice')
      .update({ ...editableColumns(draft), ...(returned && { return_reason: null }) })
      .eq('id', id);
    // Sin `or` (PostgREST local lo rechaza en un PATCH). `status not in (…)` deja fuera los NULL en SQL:
    // con estado leído null el filtro es `is null`; si no, `not in` concluidos.
    update =
      current.status == null
        ? update.is('status', null)
        : update.not('status', 'in', `(${GROUP_STATUSES.concluidos.join(',')})`);
    const { data: saved } = unwrap(await update.select('id'));
    // Sin filas guardadas: la RLS no lo permitió o el proyecto se concluyó mientras se editaba.
    if (!saved?.length) throw new Error('No se pudo guardar el proyecto: sin permiso o ya está concluido.');
    // Los nuevos, ya con el parque guardado y antes que los equipos (su reparto solo acepta aerogeneradores del proyecto).
    if (turbinePlan) await addProjectTurbines(id, turbinePlan.added);
    // También en ejecución: editar cambia técnicos y su equipo sin pasar por el reemplazo de personal.
    const { ids, dropped } = teamPlan ? await applyTeams(teamPlan) : { ids: null, dropped: new Set() };
    if (ids) await syncTeamTurbines(id, draft.teams, ids, dropped);
    await syncTechnicians(id, draft.technicianIds, teamsByTechnician(draft.technicianTeams, ids), dropped, technicianRows);
  },

  /**
   * Técnicos ocupados en otro proyecto vigente con fechas cruzadas con [start, end] (RPC `technicians_busy`).
   * Un registro por técnico (su primer choque): { colaborador: { code, start, end } }. Sin alguna fecha → {}.
   * `projectId` null = proyecto nuevo; el proyecto dado no cuenta contra sí mismo.
   */
  async listBusyTechnicians(projectId, start, end) {
    if (!start || !end) return {};
    const { data } = unwrap(await supabase.rpc('technicians_busy', { p_project: projectId ?? null, p_start: start, p_end: end }));
    const busy = {};
    (data ?? []).forEach((r) => {
      if (!busy[r.collaborator_id]) busy[r.collaborator_id] = { code: r.project_code, start: r.start_date, end: r.end_date };
    });
    return busy;
  },

  /**
   * Proyectos activos con la app de campo encendida (`field_app` no nulo), de una línea o de todas, con lo que necesita el
   * cálculo de reportes diarios pendientes. Recorre TODAS las páginas (tramos de 200). `projectId` con formato inválido → [].
   * @returns {Promise<{ id: string, code: string, name: string, parkName: string, startDate: string|null, endDate: string|null,
   *   workWeekdays: number[]|null, timeZone: string|null }[]>}
   */
  async listActiveFieldProjects({ line, projectId } = {}) {
    if (projectId != null && !UUID.test(String(projectId))) return [];
    const lineFilter = DB_LINE[line] ? lineCondition(line, await palasServiceIds()) : null;
    const rows = [];
    for (let from = 0; ; from += FIELD_PAGE) {
      let query = supabase
        .from('projects_backoffice')
        .select(FIELD_SELECT)
        .in('status', GROUP_STATUSES.activos)
        .not('field_app', 'is', null);
      if (lineFilter) query = query.or(lineFilter);
      if (projectId) query = query.eq('id', projectId);
      const { data } = unwrap(await query.order('code').order('id').range(from, from + FIELD_PAGE - 1));
      rows.push(...(data ?? []));
      if ((data ?? []).length < FIELD_PAGE) break;
    }
    return rows.map((r) => ({
      id: r.id,
      code: r.code ?? DASH,
      name: r.name ?? DASH,
      parkName: r.farm?.name ?? DASH,
      startDate: r.start_date ?? null,
      endDate: r.end_date ?? null,
      workWeekdays: r.work_weekdays ?? null,
      timeZone: r.time_zone ?? null,
    }));
  },

  /** Equipos activos del proyecto (para asignar técnicos al editar), por su orden. Un id que no es UUID → []. */
  async listProjectTeams(projectId) {
    if (!UUID.test(String(projectId ?? ''))) return [];
    const { data } = unwrap(
      await supabase.from('project_teams').select('id, name').eq('project_id', projectId).eq('is_active', true).order('sort_order').order('created_at'),
    );
    return (data ?? []).map((t) => ({ id: t.id, name: t.name ?? DASH }));
  },
};

/** Repositorio de proyectos (fuente: la base de Docker vía el gateway local). */
export const getProjectsRepository = () => repository;
