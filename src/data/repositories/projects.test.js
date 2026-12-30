import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getProjectsRepository } from './projectsRepository';
import { isProjectLocked } from './projectLifecycle';

// Cliente falso encadenable: registra cada llamada y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {}, rpc: vi.fn(), remove: vi.fn(), buckets: [] }));
vi.mock('@/lib/supabase', () => {
  const builder = (table) => {
    const call = { table, ops: [] };
    state.calls.push(call);
    const chain = new Proxy({}, {
      get: (_, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => {
            const r = state.responses[table];
            const out = typeof r === 'function' ? r(call) : r;
            return Promise.resolve(out ?? { data: [], count: 0, error: null }).then(resolve, reject);
          };
        }
        return (...args) => {
          call.ops.push([prop, ...args]);
          return chain;
        };
      },
    });
    return chain;
  };
  return { supabase: { from: builder, rpc: (...a) => state.rpc(...a), storage: { from: (b) => { state.buckets.push(b); return { remove: (...a) => state.remove(...a) }; } } } };
});

const repo = getProjectsRepository();
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);

const row = (over = {}) => ({
  id: '11111111-1111-4111-8111-111111111111', code: 'PE-162-26', name: 'Servicio de Supervisión P.E. PER I', status: 'programado',
  start_date: '2026-11-03', end_date: null, actual_end_date: null, commercial_approved_at: null, return_reason: null,
  turbines_planned_norm: 12, turbines_involved: null,
  client: { name: 'Eólica del Golfo' }, farm: { name: 'P.E. Sierra Norte', turbine_count: 32 },
  service: { name: 'Reparación de palas', category: 'Servicios de palas' },
  technicians: [
    { is_active: true, collaborator: { id: 'c1', full_name: 'Daniel Cruz' } },
    { is_active: false, collaborator: { id: 'c2', full_name: 'Persona Inactiva' } },
  ],
  ...over,
});

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.rpc.mockReset();
  state.remove.mockReset();
  state.buckets.length = 0;
});

describe('listProjects', () => {
  it('filtra por los estados del grupo, ordena y aplica el rango de la página', async () => {
    state.responses.projects_backoffice = { data: [row()], count: 59, error: null };
    const res = await repo.listProjects({ group: 'concluidos', page: 3, pageSize: 25 });
    const call = callsOf('projects_backoffice')[0];
    expect(opsOf(call, 'in')[0]).toEqual(['in', 'status', ['finalizado', 'cancelado', 'rechazado']]);
    expect(opsOf(call, 'range')[0]).toEqual(['range', 50, 74]);
    expect(opsOf(call, 'order').length).toBeGreaterThan(0);
    expect(res.total).toBe(59);
  });

  it('mapea la fila: línea, ciclo de vida, técnicos activos y WTG', async () => {
    state.responses.projects_backoffice = { data: [row()], count: 1, error: null };
    const { rows } = await repo.listProjects({ group: 'planeados' });
    expect(rows[0]).toMatchObject({
      code: 'PE-162-26', parkName: 'P.E. Sierra Norte', clientName: 'Eólica del Golfo', line: 'Palas', wtg: 12, isLegacy: false,
      lifecycle: { id: 'aprobado', group: 'planeados' },
    });
    expect(rows[0].technicians).toEqual([{ id: 'c1', name: 'Daniel Cruz' }]);
  });

  it('un proyecto con todos los campos nulos produce un ProjectRow completo con "—"', async () => {
    state.responses.projects_backoffice = {
      data: [{ id: 'x', code: null, name: null, status: null, client: null, farm: null, service: null, technicians: null }],
      count: 1, error: null,
    };
    const { rows } = await repo.listProjects({ group: 'concluidos' });
    expect(rows[0]).toMatchObject({
      code: '—', name: '—', parkName: '—', clientName: '—', line: 'Mantenimiento', wtg: null, technicians: [], isLegacy: true,
    });
  });

  it('un error de la base se propaga con su mensaje', async () => {
    state.responses.projects_backoffice = { data: null, count: null, error: { message: 'permission denied for table projects_backoffice' } };
    await expect(repo.listProjects({ group: 'activos' })).rejects.toThrow(/permission denied/);
  });

  it('awaitingCommercial: solo los que esperan aprobación comercial y no están aprobados', async () => {
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'planeados', awaitingCommercial: true });
    const call = callsOf('projects_backoffice')[0];
    expect(opsOf(call, 'in').find((o) => o[1] === 'workflow_state')[2]).toEqual(['POR_APROBAR_COMERCIAL', 'EN_PLANEACION']);
    expect(opsOf(call, 'is')[0]).toEqual(['is', 'commercial_approved_at', null]);
    // Solo un proyecto devuelto por comercial (EN_PLANEACION con motivo) sale de la cola hasta que el planner lo corrige;
    // un POR_APROBAR_COMERCIAL sigue en la cola aunque return_reason traiga un motivo viejo (pausa/cancelación).
    expect(opsOf(call, 'or')).toContainEqual([
      'or',
      'workflow_state.eq.POR_APROBAR_COMERCIAL,and(workflow_state.eq.EN_PLANEACION,or(return_reason.is.null,return_reason.eq.))',
    ]);
    expect(opsOf(call, 'or')).not.toContainEqual(['or', 'return_reason.is.null,return_reason.eq.']);
  });

  it('cliente (UUID válido) filtra por client_id; un valor que no es UUID se ignora', async () => {
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    const CLIENT = '11111111-1111-4111-8111-111111111111';
    await repo.listProjects({ group: 'activos', clientId: CLIENT });
    await repo.listProjects({ group: 'activos', clientId: "x'; drop table projects" });
    const [withClient, bad] = callsOf('projects_backoffice');
    expect(opsOf(withClient, 'eq')).toContainEqual(['eq', 'client_id', CLIENT]);
    expect(opsOf(bad, 'eq').find((o) => o[1] === 'client_id')).toBeUndefined();
  });

  it('año filtra por fecha de inicio dentro de ese año; un año inválido se ignora', async () => {
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'concluidos', year: '2024' });
    await repo.listProjects({ group: 'concluidos', year: 'abc' });
    await repo.listProjects({ group: 'concluidos', year: 99999 });
    const [ok, nan, huge] = callsOf('projects_backoffice');
    expect(opsOf(ok, 'gte')).toContainEqual(['gte', 'start_date', '2024-01-01']);
    expect(opsOf(ok, 'lte')).toContainEqual(['lte', 'start_date', '2024-12-31']);
    for (const c of [nan, huge]) expect(opsOf(c, 'gte').find((o) => o[1] === 'start_date')).toBeUndefined();
  });

  it('listProjectClients: clientes con proyectos, sin repetir y por nombre', async () => {
    state.responses.projects_backoffice = {
      data: [
        { client_id: 'b', client: { name: 'Viento del Norte' } },
        { client_id: 'a', client: [{ name: 'Eólica del Golfo' }] },
        { client_id: 'b', client: { name: 'Viento del Norte' } },
        { client_id: 'c', client: null },
      ],
      error: null,
    };
    expect(await repo.listProjectClients()).toEqual([{ id: 'a', name: 'Eólica del Golfo' }, { id: 'b', name: 'Viento del Norte' }]);
  });

  it('sin awaitingCommercial no filtra por flujo ni por aprobación', async () => {
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'planeados' });
    const call = callsOf('projects_backoffice')[0];
    expect(opsOf(call, 'in').find((o) => o[1] === 'workflow_state')).toBeUndefined();
    expect(opsOf(call, 'is')).toHaveLength(0);
    expect(opsOf(call, 'or')).toHaveLength(0);
  });

  // La línea sale de projects_backoffice.service_line (PALAS | MANTENIMIENTO); solo si viene vacía se usa el servicio.
  it('línea Palas filtra por service_line y, si falta, por los servicios de palas', async () => {
    state.responses.services = { data: [{ id: 's1' }, { id: 's2' }], error: null };
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'activos', line: 'Palas' });
    const call = callsOf('projects_backoffice')[0];
    expect(opsOf(call, 'or')[0][1]).toBe('service_line.eq.PALAS,and(service_line.is.null,service_id.in.(s1,s2))');
    expect(opsOf(call, 'in').find((o) => o[1] === 'service_id')).toBeUndefined();
  });

  it('línea Mantenimiento: service_line MANTENIMIENTO o, si falta, sin servicio o con servicio que no es de palas', async () => {
    state.responses.services = { data: [{ id: 's1' }], error: null };
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'activos', line: 'Mantenimiento' });
    const orArg = opsOf(callsOf('projects_backoffice')[0], 'or')[0][1];
    expect(orArg).toBe('service_line.eq.MANTENIMIENTO,and(service_line.is.null,or(service_id.is.null,service_id.not.in.(s1)))');
  });

  it('sin servicios de palas legibles (cliente) la línea se filtra solo por service_line', async () => {
    state.responses.services = { data: [], error: null };
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'activos', line: 'Palas' });
    await repo.listProjects({ group: 'activos', line: 'Mantenimiento' });
    const [palas, mtto] = callsOf('projects_backoffice');
    expect(opsOf(palas, 'or')[0][1]).toBe('service_line.eq.PALAS');
    expect(opsOf(mtto, 'or')[0][1]).toBe('service_line.eq.MANTENIMIENTO,service_line.is.null');
  });

  it('la lista pide service_line y la fila de un cliente sin servicio legible sale con su línea', async () => {
    state.responses.projects_backoffice = {
      data: [row({ service: null, service_line: 'PALAS' }), row({ id: 'm', service_line: 'MANTENIMIENTO' }), row({ id: 'n', service_line: null })],
      count: 3, error: null,
    };
    const { rows } = await repo.listProjects({ group: 'activos' });
    expect(opsOf(callsOf('projects_backoffice')[0], 'select')[0][1]).toMatch(/\bservice_line\b/);
    // service_line manda sobre la categoría del servicio; vacía → la categoría
    expect(rows.map((r) => r.line)).toEqual(['Palas', 'Mantenimiento', 'Palas']);
    expect(rows[0].serviceName).toBe('—');
  });

  it('búsqueda: escapa , ( ) % * y busca en código, nombre y parque', async () => {
    state.responses.wind_farms = { data: [{ id: 'f1' }], error: null };
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'activos', search: 'x)or(y,%Sierra*' });
    const farm = callsOf('wind_farms')[0];
    expect(opsOf(farm, 'ilike')[0]).toEqual(['ilike', 'name', '*x or y Sierra*']);
    const orArg = opsOf(callsOf('projects_backoffice')[0], 'or')[0][1];
    expect(orArg).toBe('code.ilike.*x or y Sierra*,name.ilike.*x or y Sierra*,wind_farm_id.in.(f1)');
    expect(orArg).not.toMatch(/\)or\(/);
  });

  it('búsqueda vacía o solo de símbolos no agrega filtro', async () => {
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'activos', search: '  ,,()  ' });
    expect(opsOf(callsOf('projects_backoffice')[0], 'or')).toHaveLength(0);
    expect(callsOf('wind_farms')).toHaveLength(0);
  });

  it('ownerEmail: sin colaborador coincidente devuelve vacío sin consultar proyectos', async () => {
    state.responses.collaborators = { data: [], error: null };
    const res = await repo.listProjects({ group: 'activos', ownerEmail: 'nadie@x.com' });
    expect(res).toEqual({ rows: [], total: 0 });
    expect(callsOf('projects_backoffice')).toHaveLength(0);
  });

  it('ownerEmail: busca al colaborador por su correo de trabajo (rh_05: ya no existe collaborator_emails)', async () => {
    state.responses.collaborators = { data: [], error: null };
    await repo.listProjects({ group: 'activos', ownerEmail: 'yo_100%@x.com' });
    expect(callsOf('collaborator_emails')).toHaveLength(0);
    const ilike = opsOf(callsOf('collaborators')[0], 'ilike')[0];
    expect(ilike).toEqual(['ilike', 'work_email', 'yo\\_100\\%@x.com']); // comodines escapados: coincidencia exacta
  });

  it('ownerEmail: restringe a los proyectos donde participa el colaborador', async () => {
    state.responses.collaborators = { data: [{ id: 'c1' }], error: null };
    state.responses.project_technicians = { data: [{ project_id: 'p1' }, { project_id: 'p1' }, { project_id: 'p2' }], error: null };
    state.responses.projects_backoffice = { data: [], count: 0, error: null };
    await repo.listProjects({ group: 'activos', ownerEmail: 'yo@x.com' });
    const ids = opsOf(callsOf('projects_backoffice')[0], 'in').find((o) => o[1] === 'id')[2];
    expect(ids.sort()).toEqual(['p1', 'p2']);
  });
});

describe('proyectos en borrador (lista y detalle)', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  it('el detalle trae workflowState y su ciclo de vida dice Borrador', async () => {
    state.responses.projects_backoffice = { data: row({ status: 'planificacion', workflow_state: 'BORRADOR' }), error: null };
    const p = await repo.getProject(ID);
    expect(p.workflowState).toBe('BORRADOR');
    expect(p.lifecycle).toMatchObject({ id: 'planeacion', label: 'Borrador', draft: true });
    expect(opsOf(callsOf('projects_backoffice')[0], 'select')[0][1]).toMatch(/workflow_state/);
  });

  it('la lista pide workflow_state y marca el borrador; EN_PLANEACION sigue en Planeación', async () => {
    state.responses.projects_backoffice = {
      data: [row({ id: 'a', status: 'planificacion', workflow_state: 'BORRADOR' }), row({ id: 'b', status: 'planificacion', workflow_state: 'EN_PLANEACION' })],
      count: 2, error: null,
    };
    const { rows } = await repo.listProjects({ group: 'planeados' });
    expect(rows.map((r) => r.lifecycle.label)).toEqual(['Borrador', 'Planeación']);
    expect(opsOf(callsOf('projects_backoffice')[0], 'select')[0][1]).toMatch(/workflow_state/);
  });
});

describe('getProject', () => {
  it("getProject('no-uuid') → null sin llamar a la red", async () => {
    expect(await repo.getProject('no-uuid')).toBeNull();
    expect(await repo.getProject('')).toBeNull();
    expect(await repo.getProject(undefined)).toBeNull();
    expect(state.calls).toHaveLength(0);
  });

  it('un id válido que no existe → null', async () => {
    state.responses.projects_backoffice = { data: null, error: null };
    expect(await repo.getProject('11111111-1111-4111-8111-111111111111')).toBeNull();
  });

  it('devuelve el detalle con parque, equipo y fechas', async () => {
    state.responses.projects_backoffice = {
      data: row({
        farm: { name: 'P.E. Sierra Norte', turbine_count: 32, city: 'San Fernando', state: 'Tamaulipas', wtg_model: 'Vestas V136', manufacturer: 'Vestas' },
        supervisor: { id: 's1', full_name: 'Ricardo Méndez' }, planner: null, coordinator: { id: 'k1', full_name: 'Marco Torres' },
        actual_start_date: '2026-10-27', planning_approved_at: '2026-10-02T00:00:00Z', commercial_approved_at: '2026-10-06T00:00:00Z',
      }),
      error: null,
    };
    const p = await repo.getProject('11111111-1111-4111-8111-111111111111');
    expect(p).toMatchObject({
      code: 'PE-162-26', parkLocation: 'San Fernando, Tamaulipas', model: 'Vestas V136', actualStartDate: '2026-10-27',
      team: { supervisor: { name: 'Ricardo Méndez' }, planner: null, coordinator: { name: 'Marco Torres' } },
    });
    expect(p.technicians).toEqual([{ id: 'c1', name: 'Daniel Cruz', team: null }]);
  });

  it('el detalle pide el equipo de cada técnico y lo mapea (inactivo o ausente → null)', async () => {
    const t = (id, team, is_active = true) => ({ is_active, team, collaborator: { id, full_name: id } });
    state.responses.projects_backoffice = {
      data: row({
        technicians: [
          t('a', { id: 'e1', name: 'Equipo 1', sort_order: 1, is_active: true }),
          t('b', { id: 'e2', name: 'Equipo viejo', sort_order: 2, is_active: false }),
          t('c', null),
          t('d', { id: 'e1', name: 'Equipo 1', sort_order: 1, is_active: true }, false),
        ],
      }),
      error: null,
    };
    const p = await repo.getProject('11111111-1111-4111-8111-111111111111');
    expect(opsOf(callsOf('projects_backoffice')[0], 'select')[0][1]).toMatch(/project_teams\(id, name, sort_order, is_active\)/);
    expect(p.technicians).toEqual([
      { id: 'a', name: 'a', team: { id: 'e1', name: 'Equipo 1', sortOrder: 1 } },
      { id: 'b', name: 'b', team: null },
      { id: 'c', name: 'c', team: null },
    ]);
  });

  it('el detalle pide service_line: un proyecto de palas sin servicio legible (cliente) sale como Palas', async () => {
    state.responses.projects_backoffice = { data: row({ service: null, service_line: 'PALAS', technicians: [] }), error: null };
    const p = await repo.getProject('11111111-1111-4111-8111-111111111111');
    expect(opsOf(callsOf('projects_backoffice')[0], 'select')[0][1]).toMatch(/\bservice_line\b/);
    expect(p.line).toBe('Palas');
  });
});

describe('getProjectProgress', () => {
  it('pide los conteos a la base (project_repair_progress): 3 de 4 → 75%; sin daños → null', async () => {
    state.rpc.mockResolvedValue({ data: [{ project_id: 'a', done: 3, total: 4 }], error: null });
    const res = await repo.getProjectProgress(['a', 'b', 'a']);
    expect(state.rpc).toHaveBeenCalledWith('project_repair_progress', { p_projects: ['a', 'b'] });
    expect(res.a).toEqual({ done: 3, total: 4, unit: 'reparación', pct: 75 });
    expect(res.b).toBeNull();
    expect(callsOf('repair_damages')).toHaveLength(0); // no lee los daños: el avance no los expone (RN-PER-03)
  });

  it('si la base no tiene la función, cuenta los daños como antes', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    state.responses.repair_damages = {
      data: [
        { project_id: 'a', status: 'finalizado' }, { project_id: 'a', status: 'finalizado' }, { project_id: 'a', status: 'finalizado' },
        { project_id: 'a', status: 'en_proceso' },
      ],
      error: null,
    };
    const res = await repo.getProjectProgress(['a', 'b']);
    expect(res.a).toEqual({ done: 3, total: 4, unit: 'reparación', pct: 75 });
    expect(res.b).toBeNull();
  });

  it('cualquier otro error de la base se propaga (la pantalla dice «En desarrollo»)', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } });
    await expect(repo.getProjectProgress(['a'])).rejects.toMatchObject({ code: '42501' });
  });

  it('lista vacía no consulta', async () => {
    expect(await repo.getProjectProgress([])).toEqual({});
    expect(state.calls).toHaveLength(0);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe('countProjects', () => {
  it('devuelve total y rango de años', async () => {
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'select')[0]?.[2]?.head
        ? { data: null, count: 823, error: null }
        : { data: [{ start_date: opsOf(call, 'order')[0][2]?.ascending ? '2021-02-21' : '2026-12-07' }], error: null };
    expect(await repo.countProjects()).toEqual({ total: 823, fromYear: 2021, toYear: 2026 });
  });
});

describe('listCodesForYear', () => {
  it('pide los códigos PE-%-AA del año y descarta los nulos', async () => {
    state.responses.projects_backoffice = { data: [{ code: 'PE-162-26' }, { code: null }, { code: 'PE-160-26' }], error: null };
    expect(await repo.listCodesForYear(2026)).toEqual(['PE-162-26', 'PE-160-26']);
    expect(opsOf(callsOf('projects_backoffice')[0], 'like')[0]).toEqual(['like', 'code', 'PE-%-26']);
  });
});

describe('catálogos del asistente', () => {
  it('listParks entrega parque con cliente y modelo', async () => {
    state.responses.wind_farms = {
      data: [{ id: 'f1', name: 'P.E. Sierra Norte', city: 'San Fernando', state: 'Tamaulipas', turbine_count: 32, wtg_model: 'Vestas V136', client: { id: 'cl1', name: 'Eólica del Golfo' } }],
      error: null,
    };
    expect(await repo.listParks()).toEqual([
      { id: 'f1', name: 'P.E. Sierra Norte', location: 'San Fernando, Tamaulipas', state: 'Tamaulipas', turbineCount: 32, model: 'Vestas V136', clientId: 'cl1', clientName: 'Eólica del Golfo', lat: null, lon: null },
    ]);
  });

  it('listParks selecciona lat y lon y los devuelve', async () => {
    state.responses.wind_farms = {
      data: [{ id: 'f1', name: 'P.E. Sierra Norte', city: 'San Fernando', state: 'Tamaulipas', turbine_count: 32, wtg_model: 'Vestas V136', lat: 19.43, lon: -99.13, client: { id: 'cl1', name: 'Eólica del Golfo' } }],
      error: null,
    };
    const res = await repo.listParks();
    expect(res[0]).toMatchObject({ lat: 19.43, lon: -99.13 });
    expect(opsOf(callsOf('wind_farms')[0], 'select')[0][1]).toMatch(/\blat, lon\b/);
  });

  it('listParkTurbines: del parque, en orden natural (WTG 2 antes que WTG 10)', async () => {
    state.responses.wind_turbines = {
      data: [{ id: 'a', name: 'WTG 10' }, { id: 'b', name: 'WTG 2' }, { id: 'c', name: 'WTG 01' }],
      error: null,
    };
    const PARK = '11111111-1111-4111-8111-111111111111';
    expect(await repo.listParkTurbines(PARK)).toEqual([{ id: 'c', name: 'WTG 01' }, { id: 'b', name: 'WTG 2' }, { id: 'a', name: 'WTG 10' }]);
    expect(opsOf(callsOf('wind_turbines')[0], 'eq')).toEqual([['eq', 'farm_id', PARK]]);
  });

  it('listParkTurbines: id que no es UUID → [] sin consultar', async () => {
    expect(await repo.listParkTurbines('')).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });

  it('listServices agrega la línea derivada de la categoría', async () => {
    state.responses.services = {
      data: [{ id: 's1', name: 'Reparación de palas', category: 'Servicios de palas' }, { id: 's2', name: 'Apoyo a Service', category: 'Mantenimiento' }],
      error: null,
    };
    const res = await repo.listServices();
    expect(res.map((s) => s.line)).toEqual(['Palas', 'Mantenimiento']);
  });

  it('listCollaborators pide solo columnas no sensibles', async () => {
    state.responses.collaborators = { data: [{ id: 'c1', full_name: 'Ana Vega', job_positions: null }], error: null };
    await repo.listCollaborators();
    const select = opsOf(callsOf('collaborators')[0], 'select')[0][1];
    expect(select).toBe('id, full_name, job_positions(job_position_roles(role_key))');
    expect(select).not.toMatch(/curp|nss|rfc|\*|is_technician/i);
  });

  it('es técnico quien tiene un puesto con rol «Técnico» (objeto o lista); sin puesto o con otro rol, no', async () => {
    const pos = (role) => ({ job_position_roles: role ? { role_key: role } : null });
    state.responses.collaborators = {
      data: [
        { id: 'c1', full_name: 'Con rol técnico', job_positions: pos('repairer') },
        { id: 'c2', full_name: 'Relación en lista', job_positions: [{ job_position_roles: [{ role_key: 'repairer' }] }] },
        { id: 'c3', full_name: 'Supervisor', job_positions: pos('supervisor') },
        { id: 'c4', full_name: 'Puesto sin rol', job_positions: pos(null) },
        { id: 'c5', full_name: 'Sin puesto', job_positions: null },
      ],
      error: null,
    };
    const res = await repo.listCollaborators();
    expect(res.map((c) => [c.name, c.isTechnician])).toEqual([
      ['Con rol técnico', true], ['Relación en lista', true], ['Supervisor', false], ['Puesto sin rol', false], ['Sin puesto', false],
    ]);
  });

  it('trae todos los roles del puesto (no solo el primero) y conserva isTechnician', async () => {
    state.responses.collaborators = {
      data: [
        { id: 'c1', full_name: 'Dos roles', job_positions: { job_position_roles: [{ role_key: 'supervisor' }, { role_key: 'repairer' }] } },
        { id: 'c2', full_name: 'Planner', job_positions: [{ job_position_roles: [{ role_key: 'planner_palas' }] }] },
        { id: 'c3', full_name: 'Sin puesto', job_positions: null },
      ],
      error: null,
    };
    const res = await repo.listCollaborators();
    expect(res).toEqual([
      { id: 'c1', name: 'Dos roles', isTechnician: true, roles: ['supervisor', 'repairer'] },
      { id: 'c2', name: 'Planner', isTechnician: false, roles: ['planner_palas'] },
      { id: 'c3', name: 'Sin puesto', isTechnician: false, roles: [] },
    ]);
  });
});

describe('createProject con equipos', () => {
  const draft = {
    code: 'PE-0163-26', name: 'X', clientId: 'cl1', windFarmId: 'f1', serviceId: 's1', supervisorId: 'sup', plannerId: 'pl',
    coordinatorId: null, startDate: '2026-12-01', endDate: '2027-01-15', turbines: 12, technicianIds: ['t1', 't2'],
    teams: [{ key: 'new-1', name: ' Equipo 1 ' }, { key: 'new-2', name: 'Equipo 2' }],
    technicianTeams: { t1: 'new-1', t2: 'new-2' },
  };
  const teamInsert = () => {
    let n = 0;
    return (call) => (opsOf(call, 'insert').length ? { data: { id: `team-${++n}` }, error: null } : { data: [], error: null });
  };

  it('crea los equipos antes de los técnicos y guarda a cada técnico en el suyo', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id' }, error: null };
    state.responses.project_teams = teamInsert();
    state.responses.project_technicians = { data: null, error: null };
    await repo.createProject(draft);
    const inserts = callsOf('project_teams').filter((c) => opsOf(c, 'insert').length).map((c) => opsOf(c, 'insert')[0][1]);
    expect(inserts).toEqual([
      { project_id: 'new-id', name: 'Equipo 1', sort_order: 1, is_active: true },
      { project_id: 'new-id', name: 'Equipo 2', sort_order: 2, is_active: true },
    ]);
    expect(state.calls.indexOf(callsOf('project_teams')[0])).toBeLessThan(state.calls.indexOf(callsOf('project_technicians')[0]));
    const techs = opsOf(callsOf('project_technicians')[0], 'insert')[0][1];
    expect(techs).toEqual([
      { project_id: 'new-id', collaborator_id: 't1', team_id: 'team-1' },
      { project_id: 'new-id', collaborator_id: 't2', team_id: 'team-2' },
    ]);
  });

  it('escribe los aerogeneradores de cada equipo ya con su id creado, antes de los técnicos', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id' }, error: null };
    state.responses.project_teams = teamInsert();
    state.responses.project_technicians = { data: null, error: null };
    await repo.createProject({
      ...draft,
      teams: [{ key: 'new-1', name: 'Equipo 1', turbineIds: ['w1', 'w2'] }, { key: 'new-2', name: 'Equipo 2', turbineIds: [] }],
    });
    const writes = callsOf('project_team_turbines').filter((c) => opsOf(c, 'insert').length);
    expect(writes).toHaveLength(1);
    expect(opsOf(writes[0], 'insert')[0][1]).toEqual([
      { project_id: 'new-id', team_id: 'team-1', turbine_id: 'w1' },
      { project_id: 'new-id', team_id: 'team-1', turbine_id: 'w2' },
    ]);
    expect(state.calls.indexOf(writes[0])).toBeGreaterThan(state.calls.indexOf(callsOf('project_teams')[2]));
    expect(state.calls.indexOf(writes[0])).toBeLessThan(state.calls.indexOf(callsOf('project_technicians')[0]));
  });

  it('un aerogenerador en dos equipos se rechaza antes de crear el proyecto ni los equipos', async () => {
    await expect(
      repo.createProject({
        ...draft,
        teams: [{ key: 'new-1', name: 'A', turbineIds: ['w1'] }, { key: 'new-2', name: 'B', turbineIds: ['w1'] }],
      }),
    ).rejects.toThrow(/dos equipos/);
    expect(callsOf('projects_backoffice')).toHaveLength(0);
    expect(callsOf('project_teams')).toHaveLength(0);
  });

  it('un error al crear equipos se propaga con su mensaje, no guarda técnicos y borra el proyecto', async () => {
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'delete').length ? { data: [{ id: 'new-id' }], error: null } : { data: { id: 'new-id' }, error: null };
    state.responses.project_teams = { data: null, error: { message: 'new row violates row-level security' } };
    await expect(repo.createProject(draft)).rejects.toThrow(/row-level security/);
    expect(callsOf('project_technicians')).toHaveLength(0);
    expect(callsOf('projects_backoffice').filter((c) => opsOf(c, 'delete').length)).toHaveLength(1);
  });
});

describe('createProject', () => {
  const draft = {
    code: 'PE-0163-26', name: 'Reparación · P.E. Sierra Norte', clientId: 'cl1', windFarmId: 'f1', serviceId: 's1',
    supervisorId: 'sup', plannerId: 'pl', coordinatorId: null, startDate: '2026-12-01', endDate: '2027-01-15', turbines: 12,
    technicianIds: ['t1', 't2'],
  };

  it('inserta el proyecto en Planeación (sin código: lo asigna la base) y sus técnicos; devuelve id y código', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id', code: 'PE-0171-26' }, error: null };
    state.responses.project_technicians = { data: null, error: null };
    expect(await repo.createProject(draft)).toEqual({ id: 'new-id', code: 'PE-0171-26' });
    const insert = opsOf(callsOf('projects_backoffice')[0], 'insert')[0][1];
    expect(insert).not.toHaveProperty('code');
    expect(opsOf(callsOf('projects_backoffice')[0], 'select')[0][1]).toBe('id, code');
    expect(insert).toMatchObject({
      status: 'planificacion', workflow_state: 'EN_PLANEACION', client_id: 'cl1', wind_farm_id: 'f1',
      service_id: 's1', supervisor_id: 'sup', planner_id: 'pl', coordinator_id: null, turbines_planned: '12',
    });
    const techs = opsOf(callsOf('project_technicians')[0], 'insert')[0][1];
    expect(techs).toEqual([
      { project_id: 'new-id', collaborator_id: 't1', team_id: null },
      { project_id: 'new-id', collaborator_id: 't2', team_id: null },
    ]);
  });

  it('si el rollback no borra el proyecto, el error lo dice', async () => {
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'delete').length ? { data: [], error: null } : { data: { id: 'new-id' }, error: null };
    state.responses.project_technicians = { data: null, error: { message: 'violates foreign key' } };
    await expect(repo.createProject(draft)).rejects.toThrow(/violates foreign key \(además no se pudo deshacer el proyecto/);
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'delete').length ? { data: null, error: { message: 'rls' } } : { data: { id: 'new-id' }, error: null };
    await expect(repo.createProject(draft)).rejects.toThrow(/además no se pudo deshacer el proyecto: rls/);
  });

  it('si fallan los técnicos, borra el proyecto recién creado y propaga el error', async () => {
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'delete').length ? { data: [{ id: 'new-id' }], error: null } : { data: { id: 'new-id' }, error: null };
    state.responses.project_technicians = { data: null, error: { message: 'violates foreign key' } };
    await expect(repo.createProject(draft)).rejects.toThrow(/foreign key/);
    const deletes = callsOf('projects_backoffice').filter((c) => opsOf(c, 'delete').length);
    expect(deletes).toHaveLength(1);
    expect(opsOf(deletes[0], 'eq')[0]).toEqual(['eq', 'id', 'new-id']);
  });

  it('error al insertar el proyecto se propaga y no toca técnicos', async () => {
    state.responses.projects_backoffice = { data: null, error: { message: 'permission denied' } };
    await expect(repo.createProject(draft)).rejects.toThrow(/permission denied/);
    expect(callsOf('project_technicians')).toHaveLength(0);
  });

  it.each([['Palas', 'PALAS'], ['Mantenimiento', 'MANTENIMIENTO']])('con serviceLine %s guarda service_line %s', async (line, db) => {
    state.responses.projects_backoffice = { data: { id: 'new-id' }, error: null };
    await repo.createProject({ ...draft, technicianIds: [], serviceLine: line });
    const insert = opsOf(callsOf('projects_backoffice')[0], 'insert')[0][1];
    expect(insert.service_line).toBe(db);
  });

  it('sin técnicos no inserta en project_technicians', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id' }, error: null };
    await repo.createProject({ ...draft, technicianIds: [] });
    expect(callsOf('project_technicians')).toHaveLength(0);
  });

  it('con asDraft inserta el proyecto en BORRADOR; sin la opción, en EN_PLANEACION', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id' }, error: null };
    await repo.createProject({ ...draft, technicianIds: [] }, { asDraft: true });
    await repo.createProject({ ...draft, technicianIds: [] });
    await repo.createProject({ ...draft, technicianIds: [] }, { asDraft: false });
    const states = callsOf('projects_backoffice').map((c) => opsOf(c, 'insert')[0][1].workflow_state);
    expect(states).toEqual(['BORRADOR', 'EN_PLANEACION', 'EN_PLANEACION']);
  });
});

describe('finishDraft y discardDraft', () => {
  it('finishDraft pasa a EN_PLANEACION solo donde sigue en BORRADOR', async () => {
    state.responses.projects_backoffice = { data: [], error: null };
    await expect(repo.finishDraft('p-1')).resolves.toBeUndefined();
    const call = callsOf('projects_backoffice')[0];
    expect(opsOf(call, 'update')[0][1]).toEqual({ workflow_state: 'EN_PLANEACION' });
    expect(opsOf(call, 'eq')).toEqual([['eq', 'id', 'p-1'], ['eq', 'workflow_state', 'BORRADOR']]);
  });

  it('finishDraft propaga el error de la base', async () => {
    state.responses.projects_backoffice = { data: null, error: { message: 'rls' } };
    await expect(repo.finishDraft('p-1')).rejects.toThrow('rls');
  });

  it('discardDraft llama la RPC y, tras el éxito, borra del bucket damage-photos las rutas leídas antes', async () => {
    const order = [];
    state.responses.project_damage_photos = () => {
      order.push('leer');
      return { data: [{ storage_path: 'p-1/d-1/a.jpg' }, { storage_path: 'p-1/d-2/b.jpg' }], error: null };
    };
    state.rpc.mockImplementation(async () => { order.push('rpc'); return { data: null, error: null }; });
    state.remove.mockImplementation(async () => { order.push('borrar'); return { data: [], error: null }; });
    await repo.discardDraft('p-1');
    expect(state.rpc).toHaveBeenCalledWith('discard_project_draft', { p_project: 'p-1' });
    expect(opsOf(callsOf('project_damage_photos')[0], 'eq')[0]).toEqual(['eq', 'project_id', 'p-1']);
    expect(state.buckets).toEqual(['damage-photos']);
    expect(state.remove).toHaveBeenCalledWith(['p-1/d-1/a.jpg', 'p-1/d-2/b.jpg']);
    expect(order).toEqual(['leer', 'rpc', 'borrar']);
  });

  it('si la RPC falla se propaga el error y no se borra ningún archivo', async () => {
    state.responses.project_damage_photos = { data: [{ storage_path: 'p-1/d-1/a.jpg' }], error: null };
    state.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'El borrador ya tiene trabajo de campo' } });
    await expect(repo.discardDraft('p-1')).rejects.toThrow('El borrador ya tiene trabajo de campo');
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('un fallo al borrar archivos tras descartar no es un error; sin fotos no toca Storage', async () => {
    state.responses.project_damage_photos = { data: [{ storage_path: 'p-1/d-1/a.jpg' }], error: null };
    state.rpc.mockResolvedValue({ data: null, error: null });
    state.remove.mockRejectedValue(new Error('storage caído'));
    await expect(repo.discardDraft('p-1')).resolves.toBeUndefined();
    state.remove.mockReset();
    state.responses.project_damage_photos = { data: [], error: null };
    await repo.discardDraft('p-2');
    expect(state.remove).not.toHaveBeenCalled();
  });
});

describe('isProjectLocked', () => {
  it('finalizado, cancelado y rechazado están bloqueados; el resto no', () => {
    ['finalizado', 'cancelado', 'rechazado'].forEach((s) => expect(isProjectLocked(s)).toBe(true));
    ['planificacion', 'programado', 'en_ejecucion', 'pausado', null, undefined].forEach((s) => expect(isProjectLocked(s)).toBe(false));
  });
});

describe('getProjectDraft', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  // Sin aerogeneradores bloqueados (project_locked_turbines vacía) salvo que la prueba diga otra cosa.
  beforeEach(() => state.rpc.mockResolvedValue({ data: [], error: null }));

  it('id no UUID → null sin consultar', async () => {
    expect(await repo.getProjectDraft('no-uuid')).toBeNull();
    expect(state.calls).toHaveLength(0);
  });

  it('proyecto inexistente → null', async () => {
    state.responses.projects_backoffice = { data: null, error: null };
    expect(await repo.getProjectDraft(ID)).toBeNull();
  });

  it('devuelve el proyecto como borrador del asistente, con técnicos activos, código y estado', async () => {
    state.responses.projects_backoffice = {
      data: {
        id: ID, code: 'PE-0163-26', name: 'Supervisión Salvacon', client_id: 'cl1', status: 'programado', service_id: 's1', wind_farm_id: 'f1',
        start_date: '2026-12-01', end_date: '2027-01-15', turbines_planned: '12', turbines_planned_norm: 12, turbines_involved: null,
        supervisor_id: 'sup', planner_id: 'pl', coordinator_id: null, workflow_state: 'EN_PLANEACION', return_reason: 'Falta firma',
        technicians: [
          { collaborator_id: 't1', is_active: true, team_id: 'team-1' },
          { collaborator_id: 't2', is_active: false, team_id: 'team-2' },
          { collaborator_id: 't3', is_active: null, team_id: null },
        ],
      },
      error: null,
    };
    state.responses.project_teams = { data: [{ id: 'team-1', name: 'Equipo A' }, { id: 'team-9', name: 'Equipo B' }], error: null };
    expect(await repo.getProjectDraft(ID)).toEqual({
      step: 'service', serviceId: 's1', parkId: 'f1', startDate: '2026-12-01', endDate: '2027-01-15',
      turbineIds: [], dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5], fieldApp: false, lockedTurbineIds: [],
      supervisorId: 'sup', plannerId: 'pl', coordinatorId: '', technicianIds: ['t1', 't3'], technicianTeams: { t1: 'team-1', t3: null },
      teams: [{ key: 'team-1', id: 'team-1', name: 'Equipo A', damageCount: 0, turbineIds: [] }, { key: 'team-9', id: 'team-9', name: 'Equipo B', damageCount: 0, turbineIds: [] }],
      status: 'programado', code: 'PE-0163-26',
      name: 'Supervisión Salvacon', clientId: 'cl1', turbinesPlanned: '12', returnReason: 'Falta firma', workflowState: 'EN_PLANEACION',
    });
    const select = opsOf(callsOf('projects_backoffice')[0], 'select')[0][1];
    ['name', 'client_id', 'turbines_planned,', 'workflow_state', 'return_reason', 'team_id'].forEach((col) => expect(select).toContain(col));
    const teamsCall = callsOf('project_teams')[0];
    expect(opsOf(teamsCall, 'eq')).toEqual([['eq', 'project_id', ID], ['eq', 'is_active', true]]);
    expect(opsOf(teamsCall, 'order')[0][1]).toBe('sort_order');
  });

  it('un técnico apuntando a un equipo que no está activo queda sin equipo', async () => {
    state.responses.projects_backoffice = {
      data: { id: ID, code: 'X', status: 'programado', technicians: [{ collaborator_id: 't1', is_active: true, team_id: 'viejo' }, { collaborator_id: 't2', is_active: true, team_id: 'team-1' }] },
      error: null,
    };
    state.responses.project_teams = { data: [{ id: 'team-1', name: 'A' }], error: null };
    expect((await repo.getProjectDraft(ID)).technicianTeams).toEqual({ t1: null, t2: 'team-1' });
  });

  it('cada equipo trae cuántos daños no archivados tiene (una consulta agrupada en el cliente, paginada)', async () => {
    state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [] }, error: null };
    state.responses.project_teams = { data: [{ id: 'team-1', name: 'A' }, { id: 'team-2', name: 'B' }, { id: 'team-3', name: 'C' }], error: null };
    // Primera página llena (1000 daños de team-1) → pide la siguiente; la segunda trae 3 más y termina.
    state.responses.repair_damages = (call) => {
      const [, from] = opsOf(call, 'range')[0];
      return from === 0
        ? { data: Array.from({ length: 1000 }, () => ({ team_id: 'team-1' })), error: null }
        : { data: [{ team_id: 'team-2' }, { team_id: 'team-2' }, { team_id: 'team-1' }], error: null };
    };
    const { teams } = await repo.getProjectDraft(ID);
    expect(teams.map((t) => [t.id, t.damageCount])).toEqual([['team-1', 1001], ['team-2', 2], ['team-3', 0]]);
    const calls = callsOf('repair_damages');
    expect(calls).toHaveLength(2);
    expect(opsOf(calls[0], 'in')).toEqual([['in', 'team_id', ['team-1', 'team-2', 'team-3']]]);
    expect(opsOf(calls[0], 'eq')).toContainEqual(['eq', 'is_archived', false]);
    expect(opsOf(calls[0], 'range')[0]).toEqual(['range', 0, 999]);
    expect(opsOf(calls[1], 'range')[0]).toEqual(['range', 1000, 1999]);
  });

  it('cada equipo trae los ids de sus aerogeneradores', async () => {
    state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [] }, error: null };
    state.responses.project_teams = { data: [{ id: 'team-1', name: 'A' }, { id: 'team-2', name: 'B' }], error: null };
    state.responses.project_team_turbines = { data: [{ team_id: 'team-1', turbine_id: 'w1' }, { team_id: 'team-1', turbine_id: 'w3' }], error: null };
    const { teams } = await repo.getProjectDraft(ID);
    expect(teams.map((t) => [t.id, t.turbineIds])).toEqual([['team-1', ['w1', 'w3']], ['team-2', []]]);
    expect(opsOf(callsOf('project_team_turbines')[0], 'eq')).toEqual([['eq', 'project_id', ID]]);
  });

  it('sin equipos activos no consulta los daños', async () => {
    state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [] }, error: null };
    await repo.getProjectDraft(ID);
    expect(callsOf('repair_damages')).toHaveLength(0);
  });

  it('conserva el texto original de turbines_planned aunque no sea un número', async () => {
    state.responses.projects_backoffice = {
      data: { id: ID, code: 'PE-0001-21', status: 'programado', turbines_planned: 'WTG 03, 07 y 12', turbines_planned_norm: null, turbines_involved: 3 },
      error: null,
    };
    const out = await repo.getProjectDraft(ID);
    expect(out).toMatchObject({ turbinesPlanned: 'WTG 03, 07 y 12' });
    expect(out).not.toHaveProperty('turbines');
  });

  it('campos nulos quedan vacíos (no "null")', async () => {
    state.responses.projects_backoffice = { data: { id: ID, code: null, status: 'planificacion', technicians: null }, error: null };
    expect(await repo.getProjectDraft(ID)).toMatchObject({
      serviceId: '', parkId: '', startDate: '', turbineIds: [], dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5], fieldApp: false, technicianIds: [], technicianTeams: {}, teams: [], code: '—', name: '', clientId: '',
      turbinesPlanned: '', returnReason: null, workflowState: null,
    });
  });
});

describe('listProjectTeams', () => {
  const ID = '11111111-1111-4111-8111-111111111111';

  it('equipos activos del proyecto, por sort_order, con id y nombre', async () => {
    state.responses.project_teams = { data: [{ id: 'team-1', name: 'Equipo demo' }, { id: 'team-2', name: 'Equipo norte' }], error: null };
    expect(await repo.listProjectTeams(ID)).toEqual([{ id: 'team-1', name: 'Equipo demo' }, { id: 'team-2', name: 'Equipo norte' }]);
    const call = callsOf('project_teams')[0];
    expect(opsOf(call, 'select')[0][1]).toBe('id, name');
    expect(opsOf(call, 'eq')).toEqual([['eq', 'project_id', ID], ['eq', 'is_active', true]]);
    expect(opsOf(call, 'order')[0]).toEqual(['order', 'sort_order']);
  });

  it('id no UUID → lista vacía sin consultar', async () => {
    expect(await repo.listProjectTeams('no-uuid')).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });

  it('un error de la base se propaga', async () => {
    state.responses.project_teams = { data: null, error: { message: 'permission denied' } };
    await expect(repo.listProjectTeams(ID)).rejects.toThrow(/permission denied/);
  });
});

describe('decideCommercialApproval', () => {
  it('rechazar llama al RPC con el proyecto, la decisión y el motivo', async () => {
    state.rpc.mockResolvedValue({ data: null, error: null });
    await repo.decideCommercialApproval('id', false, 'Falta firma');
    expect(state.rpc).toHaveBeenCalledWith('decide_commercial_approval', { p_project: 'id', p_approve: false, p_reason: 'Falta firma' });
  });

  it('aprobar manda el motivo vacío como null', async () => {
    state.rpc.mockResolvedValue({ data: null, error: null });
    await repo.decideCommercialApproval('id', true);
    expect(state.rpc).toHaveBeenCalledWith('decide_commercial_approval', { p_project: 'id', p_approve: true, p_reason: null });
  });

  it('un error del RPC rechaza con su mensaje', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'El proyecto no está esperando aprobación comercial' } });
    await expect(repo.decideCommercialApproval('id', true)).rejects.toThrow('El proyecto no está esperando aprobación comercial');
  });
});

describe('listBusyTechnicians', () => {
  it('llama a la RPC y arma un registro por técnico con su primer choque', async () => {
    state.rpc.mockResolvedValue({
      data: [
        { collaborator_id: 'c1', project_code: 'PE-0001-26', start_date: '2027-03-01', end_date: '2027-03-31' },
        { collaborator_id: 'c1', project_code: 'PE-0002-26', start_date: '2027-04-01', end_date: '2027-04-10' },
        { collaborator_id: 'c2', project_code: 'PE-0003-26', start_date: '2027-03-05', end_date: '2027-03-06' },
      ],
      error: null,
    });
    const busy = await repo.listBusyTechnicians('p-1', '2027-03-01', '2027-03-31');
    expect(state.rpc).toHaveBeenCalledWith('technicians_busy', { p_project: 'p-1', p_start: '2027-03-01', p_end: '2027-03-31' });
    expect(busy).toEqual({
      c1: { code: 'PE-0001-26', start: '2027-03-01', end: '2027-03-31' },
      c2: { code: 'PE-0003-26', start: '2027-03-05', end: '2027-03-06' },
    });
  });

  it('proyecto nuevo (null) se manda como p_project null', async () => {
    state.rpc.mockResolvedValue({ data: [], error: null });
    await repo.listBusyTechnicians(null, '2027-03-01', '2027-03-31');
    expect(state.rpc).toHaveBeenCalledWith('technicians_busy', { p_project: null, p_start: '2027-03-01', p_end: '2027-03-31' });
  });

  it('sin alguna fecha no llama a la RPC y devuelve {}', async () => {
    expect(await repo.listBusyTechnicians('p-1', '', '2027-03-31')).toEqual({});
    expect(await repo.listBusyTechnicians('p-1', '2027-03-01', null)).toEqual({});
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('un error de la RPC se propaga', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } });
    await expect(repo.listBusyTechnicians(null, '2027-03-01', '2027-03-31')).rejects.toThrow();
  });
});

describe('updateProject', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const draft = {
    name: 'Reparación · P.E. Sierra Norte', clientId: 'cl1', windFarmId: 'f1', serviceId: 's1', supervisorId: 'sup', plannerId: 'pl',
    coordinatorId: null, startDate: '2026-12-01', endDate: '2027-01-15', turbines: 12, technicianIds: ['b', 'c'],
  };
  // projects_backoffice: la lectura del estado devuelve `status`; el update devuelve la fila guardada.
  const project = (status = 'programado') => (call) =>
    opsOf(call, 'update').length ? { data: [{ id: ID }], error: null } : { data: { id: ID, status }, error: null };
  const technicians = (rows) => (call) =>
    opsOf(call, 'update').length || opsOf(call, 'insert').length ? { data: null, error: null } : { data: rows, error: null };
  const updateOf = () => callsOf('projects_backoffice').find((c) => opsOf(c, 'update').length);

  it('updateProject no toca aprobaciones ni código', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([]);
    await repo.updateProject(ID, draft);
    const payload = opsOf(updateOf(), 'update')[0][1];
    expect(payload).toEqual({
      name: 'Reparación · P.E. Sierra Norte', client_id: 'cl1', wind_farm_id: 'f1', service_id: 's1', supervisor_id: 'sup', planner_id: 'pl',
      coordinator_id: null, start_date: '2026-12-01', end_date: '2027-01-15', turbines_planned: '12',
    });
    ['code', 'status', 'workflow_state', 'commercial_approved_at', 'planning_approved_at'].forEach((k) => expect(payload).not.toHaveProperty(k));
    expect(opsOf(updateOf(), 'eq')).toContainEqual(['eq', 'id', ID]);
  });

  it('sin nombre, cliente ni WTG en el borrador no los escribe (se conservan los de la base)', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([]);
    const { name, clientId, turbines, ...onlyDates } = draft; // eslint-disable-line no-unused-vars
    await repo.updateProject(ID, { ...onlyDates, startDate: '2026-12-05' });
    const payload = opsOf(updateOf(), 'update')[0][1];
    ['name', 'client_id', 'turbines_planned'].forEach((k) => expect(payload).not.toHaveProperty(k));
    expect(payload).toMatchObject({ start_date: '2026-12-05', wind_farm_id: 'f1', service_id: 's1' });
  });

  it('guardar un proyecto devuelto por comercial (EN_PLANEACION con motivo) limpia el motivo: vuelve a la cola', async () => {
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'update').length
        ? { data: [{ id: ID }], error: null }
        : { data: { id: ID, status: 'planificacion', workflow_state: 'EN_PLANEACION', return_reason: 'Falta firma' }, error: null };
    state.responses.project_technicians = technicians([]);
    await repo.updateProject(ID, draft);
    expect(opsOf(updateOf(), 'update')[0][1]).toMatchObject({ return_reason: null });
    expect(opsOf(callsOf('projects_backoffice')[0], 'select')[0][1]).toMatch(/workflow_state/);
  });

  it('un proyecto APROBADO (o sin motivo) no escribe return_reason', async () => {
    for (const read of [
      { id: ID, status: 'programado', workflow_state: 'APROBADO', return_reason: 'Motivo viejo' },
      { id: ID, status: 'planificacion', workflow_state: 'EN_PLANEACION', return_reason: '' },
    ]) {
      state.calls.length = 0;
      state.responses.projects_backoffice = (call) => (opsOf(call, 'update').length ? { data: [{ id: ID }], error: null } : { data: read, error: null });
      state.responses.project_technicians = technicians([]);
      await repo.updateProject(ID, draft);
      expect(opsOf(updateOf(), 'update')[0][1]).not.toHaveProperty('return_reason');
    }
  });

  it('sin serviceLine en el borrador no escribe service_line', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([]);
    await repo.updateProject(ID, draft);
    expect(opsOf(updateOf(), 'update')[0][1]).not.toHaveProperty('service_line');
  });

  it('updateProject desactiva técnicos quitados e inserta los nuevos', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([{ collaborator_id: 'a', is_active: true }, { collaborator_id: 'b', is_active: true }]);
    await repo.updateProject(ID, draft);
    const writes = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length);
    const off = writes.find((c) => opsOf(c, 'update')[0]?.[1]?.is_active === false);
    expect(opsOf(off, 'eq')).toContainEqual(['eq', 'project_id', ID]);
    expect(opsOf(off, 'in')).toContainEqual(['in', 'collaborator_id', ['a']]);
    const ins = writes.find((c) => opsOf(c, 'insert').length);
    expect(opsOf(ins, 'insert')[0][1]).toEqual([
      { project_id: ID, collaborator_id: 'c', team_id: null, start_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    ]);
    expect(writes.find((c) => opsOf(c, 'update')[0]?.[1]?.is_active === true)).toBeUndefined(); // b intacto
    expect(writes).toHaveLength(2);
  });

  it('el orden de escritura es bajas de técnicos → update del proyecto → altas de técnicos', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([{ collaborator_id: 'a', is_active: true }, { collaborator_id: 'b', is_active: true }]);
    await repo.updateProject(ID, draft);
    const at = (pred) => state.calls.findIndex(pred);
    const off = at((c) => c.table === 'project_technicians' && opsOf(c, 'update')[0]?.[1]?.is_active === false);
    const proj = at((c) => c.table === 'projects_backoffice' && opsOf(c, 'update').length > 0);
    const ins = at((c) => c.table === 'project_technicians' && opsOf(c, 'insert').length > 0);
    expect(off).toBeGreaterThanOrEqual(0);
    expect(off).toBeLessThan(proj);
    expect(proj).toBeLessThan(ins);
  });

  it('updateProject reactiva a un técnico que estuvo en el proyecto y limpia su fecha de salida', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([{ collaborator_id: 'b', is_active: true }, { collaborator_id: 'c', is_active: false }]);
    await repo.updateProject(ID, draft);
    const writes = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length);
    expect(writes).toHaveLength(1);
    expect(opsOf(writes[0], 'update')[0][1]).toEqual({ is_active: true, end_date: null, team_id: null });
    expect(opsOf(writes[0], 'in')).toContainEqual(['in', 'collaborator_id', ['c']]);
  });

  it('el técnico nuevo entra con fecha de inicio de hoy (local) y su equipo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 21, 23, 30));
    try {
      state.responses.projects_backoffice = project();
      state.responses.project_technicians = technicians([{ collaborator_id: 'b', is_active: true, team_id: null }]);
      await repo.updateProject(ID, { ...draft, technicianTeams: { c: 'team-2' } });
      const ins = callsOf('project_technicians').find((c) => opsOf(c, 'insert').length);
      expect(opsOf(ins, 'insert')[0][1]).toEqual([{ project_id: ID, collaborator_id: 'c', team_id: 'team-2', start_date: '2026-12-21' }]);
      expect(opsOf(callsOf('project_technicians')[0], 'select')[0][1]).toContain('team_id');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reactivar a un técnico le pone el equipo elegido', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([{ collaborator_id: 'b', is_active: true }, { collaborator_id: 'c', is_active: false, team_id: 'team-1' }]);
    await repo.updateProject(ID, { ...draft, technicianTeams: { c: 'team-2' } });
    const writes = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length);
    expect(writes).toHaveLength(1);
    expect(opsOf(writes[0], 'update')[0][1]).toEqual({ is_active: true, end_date: null, team_id: 'team-2' });
  });

  it('cambiar de equipo a un técnico activo actualiza solo su team_id', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([
      { collaborator_id: 'b', is_active: true, team_id: 'team-1' },
      { collaborator_id: 'c', is_active: true, team_id: null },
    ]);
    await repo.updateProject(ID, { ...draft, technicianTeams: { b: 'team-2', c: null } });
    const writes = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length);
    expect(writes).toHaveLength(1);
    expect(opsOf(writes[0], 'update')[0][1]).toEqual({ team_id: 'team-2' });
    expect(opsOf(writes[0], 'eq')).toContainEqual(['eq', 'project_id', ID]);
    expect(opsOf(writes[0], 'in')).toContainEqual(['in', 'collaborator_id', ['b']]);
  });

  it('un técnico activo sin equipo en el borrador conserva el suyo', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = technicians([
      { collaborator_id: 'b', is_active: true, team_id: 'team-1' },
      { collaborator_id: 'c', is_active: true, team_id: 'team-1' },
    ]);
    await repo.updateProject(ID, draft);
    const writes = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length);
    expect(writes).toHaveLength(0);
  });

  it('un proyecto en ejecución se guarda con sus cambios de técnicos (no se bloquea)', async () => {
    state.responses.projects_backoffice = project('en_ejecucion');
    state.responses.project_technicians = technicians([{ collaborator_id: 'a', is_active: true }]);
    await repo.updateProject(ID, draft);
    expect(updateOf()).toBeDefined();
    expect(opsOf(updateOf(), 'not')).toContainEqual(['not', 'status', 'in', '(finalizado,cancelado,rechazado)']);
    expect(opsOf(updateOf(), 'or')).toEqual([]);
    const writes = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length);
    expect(writes).toHaveLength(2); // a sale; b y c entran
  });

  it('al quitar a un técnico le pone como fecha de salida el día local (como apply_personnel_replacement)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 23:30 hora local: en UTC ya puede ser el día siguiente; la fecha debe ser la local.
    vi.setSystemTime(new Date(2026, 11, 21, 23, 30));
    try {
      state.responses.projects_backoffice = project();
      state.responses.project_technicians = technicians([{ collaborator_id: 'a', is_active: true }, { collaborator_id: 'b', is_active: true }]);
      await repo.updateProject(ID, draft);
      const off = callsOf('project_technicians').find((c) => opsOf(c, 'update')[0]?.[1]?.is_active === false);
      expect(opsOf(off, 'update')[0][1]).toEqual({ is_active: false, end_date: '2026-12-21' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('updateProject rechaza un proyecto finalizado', async () => {
    state.responses.projects_backoffice = project('finalizado');
    await expect(repo.updateProject(ID, draft)).rejects.toThrow('Proyecto concluido: no se puede editar');
    expect(updateOf()).toBeUndefined();
    expect(callsOf('project_technicians')).toHaveLength(0);
  });

  it('el update solo aplica si el proyecto sigue sin concluir; si no guarda ninguna fila, falla', async () => {
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'update').length ? { data: [], error: null } : { data: { id: ID, status: 'programado' }, error: null };
    await expect(repo.updateProject(ID, draft)).rejects.toThrow(/No se pudo guardar/);
    // Sin `or`: PostgREST local rechaza `or=` en un PATCH. Se usa el estado leído.
    expect(opsOf(updateOf(), 'not')).toContainEqual(['not', 'status', 'in', '(finalizado,cancelado,rechazado)']);
    expect(opsOf(updateOf(), 'or')).toEqual([]);
    expect(callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length)).toHaveLength(0);
  });

  it('un proyecto sin estado (status null) se puede guardar: el filtro de concluidos no lo excluye', async () => {
    state.responses.projects_backoffice = project(null);
    state.responses.project_technicians = technicians([]);
    await repo.updateProject(ID, draft);
    // `not status in (…)` deja fuera los NULL en SQL: con estado null el filtro es `status is null`.
    expect(opsOf(updateOf(), 'not')).toEqual([]);
    expect(opsOf(updateOf(), 'is')).toContainEqual(['is', 'status', null]);
    expect(opsOf(updateOf(), 'or')).toEqual([]);
  });

  it('proyecto inexistente o id inválido se rechaza sin actualizar', async () => {
    state.responses.projects_backoffice = { data: null, error: null };
    await expect(repo.updateProject(ID, draft)).rejects.toThrow(/No encontramos este proyecto/);
    await expect(repo.updateProject('no-uuid', draft)).rejects.toThrow(/No encontramos este proyecto/);
    expect(updateOf()).toBeUndefined();
  });

  describe('equipos del proyecto', () => {
    const existing = [
      { id: 'team-1', name: 'Equipo 1', sort_order: 1 },
      { id: 'team-2', name: 'Equipo 2', sort_order: 2 },
    ];
    const setup = (teamRows = existing, techRows = []) => {
      let n = 0;
      state.responses.projects_backoffice = project();
      state.responses.project_technicians = technicians(techRows);
      state.responses.project_teams = (call) =>
        opsOf(call, 'insert').length
          ? { data: { id: `created-${++n}` }, error: null }
          : opsOf(call, 'update').length ? { data: null, error: null } : { data: teamRows, error: null };
    };
    const teamWrites = () => callsOf('project_teams').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length || opsOf(c, 'delete').length);
    const sameTeams = [{ key: 'team-1', id: 'team-1', name: 'Equipo 1' }, { key: 'team-2', id: 'team-2', name: 'Equipo 2' }];

    it('un equipo nuevo se inserta con nombre recortado y el técnico se guarda con el id devuelto', async () => {
      setup();
      await repo.updateProject(ID, {
        ...draft,
        teams: [...sameTeams, { key: 'new-1', name: ' Equipo 3 ' }],
        technicianTeams: { b: 'team-1', c: 'new-1' },
      });
      const writes = teamWrites();
      expect(writes).toHaveLength(1);
      expect(opsOf(writes[0], 'insert')[0][1]).toEqual({ project_id: ID, name: 'Equipo 3', sort_order: 3, is_active: true });
      const ins = callsOf('project_technicians').filter((c) => opsOf(c, 'insert').length);
      expect(opsOf(ins[ins.length - 1], 'insert')[0][1]).toEqual(
        expect.arrayContaining([expect.objectContaining({ collaborator_id: 'c', team_id: 'created-1' })]),
      );
    });

    it('renombrar un equipo existente actualiza solo ese', async () => {
      setup();
      await repo.updateProject(ID, { ...draft, teams: [sameTeams[0], { key: 'team-2', id: 'team-2', name: 'Equipo norte' }], technicianTeams: {} });
      const writes = teamWrites();
      expect(writes).toHaveLength(1);
      expect(opsOf(writes[0], 'update')[0][1]).toEqual({ name: 'Equipo norte' });
      expect(opsOf(writes[0], 'eq')).toContainEqual(['eq', 'id', 'team-2']);
    });

    it('quitar un equipo lo desactiva (nunca lo borra) y sus técnicos quedan sin equipo', async () => {
      setup(existing, [{ collaborator_id: 'b', is_active: true, team_id: 'team-2' }, { collaborator_id: 'c', is_active: true, team_id: 'team-1' }]);
      await repo.updateProject(ID, { ...draft, teams: [sameTeams[0]], technicianTeams: { b: null } });
      const writes = teamWrites();
      expect(writes).toHaveLength(1);
      expect(opsOf(writes[0], 'update')[0][1]).toEqual({ is_active: false });
      expect(opsOf(writes[0], 'in')).toContainEqual(['in', 'id', ['team-2']]);
      expect(writes.some((c) => opsOf(c, 'delete').length)).toBe(false);
      const tech = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length);
      expect(opsOf(tech[0], 'update')[0][1]).toEqual({ team_id: null });
      expect(opsOf(tech[0], 'in')).toContainEqual(['in', 'collaborator_id', ['b']]);
    });

    it('un técnico sin entrada en el borrador que estaba en el equipo quitado queda sin equipo', async () => {
      setup(existing, [{ collaborator_id: 'b', is_active: true, team_id: 'team-2' }, { collaborator_id: 'c', is_active: true, team_id: 'team-1' }]);
      await repo.updateProject(ID, { ...draft, teams: [sameTeams[0]], technicianTeams: {} });
      const tech = callsOf('project_technicians').filter((c) => opsOf(c, 'update').length);
      expect(tech).toHaveLength(1);
      expect(opsOf(tech[0], 'update')[0][1]).toEqual({ team_id: null });
      expect(opsOf(tech[0], 'in')).toContainEqual(['in', 'collaborator_id', ['b']]);
    });

    it('sin cambios en los equipos no escribe en project_teams', async () => {
      setup(existing, [{ collaborator_id: 'b', is_active: true, team_id: 'team-1' }, { collaborator_id: 'c', is_active: true, team_id: 'team-2' }]);
      await repo.updateProject(ID, { ...draft, teams: sameTeams, technicianTeams: { b: 'team-1', c: 'team-2' } });
      expect(teamWrites()).toHaveLength(0);
      expect(callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length)).toHaveLength(0);
    });

    it('un equipo nuevo va después del mayor sort_order existente (equipos viejos con 99)', async () => {
      setup([{ id: 'team-1', name: 'Equipo 1', sort_order: 99 }]);
      await repo.updateProject(ID, { ...draft, teams: [sameTeams[0], { key: 'new-1', name: 'Equipo 2' }, { key: 'new-2', name: 'Equipo 3' }], technicianTeams: {} });
      const ins = teamWrites().map((c) => opsOf(c, 'insert')[0][1].sort_order);
      expect(ins).toEqual([100, 101]);
      expect(teamWrites()).toHaveLength(2);
    });

    it('quitar uno del medio y agregar otro no empata sort_order ni reescribe los existentes', async () => {
      setup([{ id: 'team-1', name: 'A', sort_order: 1 }, { id: 'team-2', name: 'B', sort_order: 2 }, { id: 'team-3', name: 'C', sort_order: 3 }]);
      await repo.updateProject(ID, {
        ...draft,
        teams: [{ key: 'team-1', id: 'team-1', name: 'A' }, { key: 'team-3', id: 'team-3', name: 'C' }, { key: 'new-1', name: 'D' }],
        technicianTeams: {},
      });
      const writes = teamWrites();
      const insert = writes.find((c) => opsOf(c, 'insert').length);
      expect(opsOf(insert, 'insert')[0][1].sort_order).toBe(4);
      expect(writes.filter((c) => opsOf(c, 'update').some((o) => 'sort_order' in o[1]))).toHaveLength(0);
    });

    it('intercambiar dos equipos reescribe sort_order en ambos', async () => {
      setup();
      await repo.updateProject(ID, { ...draft, teams: [sameTeams[1], sameTeams[0]], technicianTeams: {} });
      const patches = teamWrites().map((c) => [opsOf(c, 'eq')[0][2], opsOf(c, 'update')[0][1]]);
      expect(patches).toEqual([['team-2', { sort_order: 1 }], ['team-1', { sort_order: 2 }]]);
    });

    it('lee los equipos con created_at como desempate', async () => {
      setup();
      await repo.updateProject(ID, { ...draft, teams: sameTeams, technicianTeams: {} });
      expect(opsOf(callsOf('project_teams')[0], 'order').map((o) => o[1])).toEqual(['sort_order', 'created_at']);
    });

    it('quitar un equipo con daños asignados se rechaza antes de escribir nada', async () => {
      setup(existing, [{ collaborator_id: 'b', is_active: true, team_id: 'team-2' }]);
      state.responses.repair_damages = { data: null, count: 2, error: null };
      await expect(repo.updateProject(ID, { ...draft, teams: [sameTeams[0]], technicianTeams: { b: 'team-1' } })).rejects.toThrow(
        /No se puede quitar un equipo que tiene daños asignados/,
      );
      const check = callsOf('repair_damages')[0];
      expect(opsOf(check, 'select')[0]).toEqual(['select', 'id', { count: 'exact', head: true }]);
      expect(opsOf(check, 'in')).toEqual([['in', 'team_id', ['team-2']]]);
      expect(opsOf(check, 'eq')).toContainEqual(['eq', 'is_archived', false]);
      expect(updateOf()).toBeUndefined();
      expect(teamWrites()).toHaveLength(0);
      expect(callsOf('project_technicians')).toHaveLength(0);
    });

    it('sin equipos quitados no cuenta daños', async () => {
      setup();
      await repo.updateProject(ID, { ...draft, teams: sameTeams, technicianTeams: {} });
      expect(callsOf('repair_damages')).toHaveLength(0);
    });

    it('reintento tras un guardado a medias: el equipo sin id reutiliza el activo con el mismo nombre (no duplica)', async () => {
      setup(existing, [{ collaborator_id: 'b', is_active: true, team_id: 'team-1' }]);
      await repo.updateProject(ID, {
        ...draft,
        teams: [sameTeams[0], { key: 'new-1', name: ' equipo 2 ' }],
        technicianTeams: { b: 'team-1', c: 'new-1' },
      });
      // Sin inserción ni desactivación; solo se ajusta el nombre al escrito.
      const writes = teamWrites();
      expect(writes.some((c) => opsOf(c, 'insert').length)).toBe(false);
      expect(writes.some((c) => opsOf(c, 'update')[0]?.[1]?.is_active === false)).toBe(false);
      expect(callsOf('repair_damages')).toHaveLength(0);
      const ins = callsOf('project_technicians').find((c) => opsOf(c, 'insert').length);
      expect(opsOf(ins, 'insert')[0][1]).toEqual([expect.objectContaining({ collaborator_id: 'c', team_id: 'team-2' })]);
    });

    it('no reutiliza un equipo con el mismo nombre que ya reclama otra entrada', async () => {
      setup([{ id: 'team-1', name: 'Equipo 1', sort_order: 1 }]);
      await repo.updateProject(ID, { ...draft, teams: [sameTeams[0], { key: 'new-1', name: 'Equipo 1' }], technicianTeams: {} });
      const inserts = teamWrites().filter((c) => opsOf(c, 'insert').length);
      expect(inserts).toHaveLength(1);
      expect(opsOf(inserts[0], 'insert')[0][1]).toMatchObject({ name: 'Equipo 1', sort_order: 2 });
    });

    describe('aerogeneradores por equipo', () => {
      const turbineWrites = () => callsOf('project_team_turbines').filter((c) => opsOf(c, 'insert').length || opsOf(c, 'delete').length);
      const withTurbines = (rows, teamRows = existing) => {
        setup(teamRows);
        state.responses.project_team_turbines = (call) =>
          opsOf(call, 'insert').length || opsOf(call, 'delete').length ? { data: null, error: null } : { data: rows, error: null };
      };
      const rows = [{ team_id: 'team-1', turbine_id: 'w1' }, { team_id: 'team-2', turbine_id: 'w2' }];
      const teamsWith = (one, two) => [{ ...sameTeams[0], turbineIds: one }, { ...sameTeams[1], turbineIds: two }];

      it('guardar sin cambios no escribe en project_team_turbines', async () => {
        withTurbines(rows);
        await repo.updateProject(ID, { ...draft, teams: teamsWith(['w1'], ['w2']), technicianTeams: {} });
        expect(turbineWrites()).toHaveLength(0);
      });

      it('inserta y borra solo la diferencia (primero lo que sobra)', async () => {
        withTurbines(rows);
        await repo.updateProject(ID, { ...draft, teams: teamsWith(['w1', 'w3'], []), technicianTeams: {} });
        const writes = turbineWrites();
        expect(writes).toHaveLength(2);
        expect(opsOf(writes[0], 'delete')).toHaveLength(1);
        expect(opsOf(writes[0], 'eq')).toContainEqual(['eq', 'team_id', 'team-2']);
        expect(opsOf(writes[0], 'in')).toContainEqual(['in', 'turbine_id', ['w2']]);
        expect(opsOf(writes[1], 'insert')[0][1]).toEqual([{ project_id: ID, team_id: 'team-1', turbine_id: 'w3' }]);
      });

      it('mover un aerogenerador de equipo borra del origen e inserta en el destino', async () => {
        withTurbines(rows);
        await repo.updateProject(ID, { ...draft, teams: teamsWith([], ['w2', 'w1']), technicianTeams: {} });
        const writes = turbineWrites();
        expect(opsOf(writes[0], 'delete')).toHaveLength(1);
        expect(opsOf(writes[0], 'in')).toContainEqual(['in', 'turbine_id', ['w1']]);
        expect(opsOf(writes[1], 'insert')[0][1]).toEqual([{ project_id: ID, team_id: 'team-2', turbine_id: 'w1' }]);
      });

      it('quitar un equipo borra sus filas explícitamente (se desactiva, la cascada no actúa)', async () => {
        withTurbines(rows);
        await repo.updateProject(ID, { ...draft, teams: [{ ...sameTeams[0], turbineIds: ['w1'] }], technicianTeams: {} });
        const writes = turbineWrites();
        expect(writes).toHaveLength(1);
        expect(opsOf(writes[0], 'eq')).toContainEqual(['eq', 'team_id', 'team-2']);
        expect(opsOf(writes[0], 'in')).toContainEqual(['in', 'turbine_id', ['w2']]);
      });

      it('las filas de un equipo que ya estaba inactivo (de un guardado anterior) también se borran', async () => {
        withTurbines([...rows, { team_id: 'team-viejo', turbine_id: 'w9' }]);
        await repo.updateProject(ID, { ...draft, teams: teamsWith(['w1'], ['w2']), technicianTeams: {} });
        const writes = turbineWrites();
        expect(writes).toHaveLength(1);
        expect(opsOf(writes[0], 'delete')).toHaveLength(1);
        expect(opsOf(writes[0], 'eq')).toContainEqual(['eq', 'team_id', 'team-viejo']);
        expect(opsOf(writes[0], 'in')).toContainEqual(['in', 'turbine_id', ['w9']]);
      });

      it('un equipo nuevo recibe los suyos con el id recién creado', async () => {
        withTurbines([]);
        await repo.updateProject(ID, { ...draft, teams: [...sameTeams, { key: 'new-1', name: 'Equipo 3', turbineIds: ['w5'] }], technicianTeams: {} });
        const writes = turbineWrites();
        expect(opsOf(writes[0], 'insert')[0][1]).toEqual([{ project_id: ID, team_id: 'created-1', turbine_id: 'w5' }]);
      });

      it('un aerogenerador en dos equipos se rechaza sin escribir nada', async () => {
        withTurbines(rows);
        await expect(repo.updateProject(ID, { ...draft, teams: teamsWith(['w1'], ['w1']), technicianTeams: {} })).rejects.toThrow(/dos equipos/);
        expect(turbineWrites()).toHaveLength(0);
        expect(callsOf('projects_backoffice').filter((c) => opsOf(c, 'update').length)).toHaveLength(0);
      });

      it('en el alta no lee project_team_turbines', async () => {
        state.responses.projects_backoffice = { data: { id: 'new-id' }, error: null };
        state.responses.project_technicians = { data: null, error: null };
        let n = 0;
        state.responses.project_teams = (call) => (opsOf(call, 'insert').length ? { data: { id: `team-${++n}` }, error: null } : { data: [], error: null });
        await repo.createProject({ code: 'X', windFarmId: 'f1', serviceId: 's', technicianIds: [], teams: [{ key: 'new-1', name: 'A', turbineIds: ['w1'] }] });
        expect(callsOf('project_team_turbines').filter((c) => opsOf(c, 'select').length)).toHaveLength(0);
      });

      it('un equipo sin turbineIds no se toca', async () => {
        withTurbines(rows);
        await repo.updateProject(ID, { ...draft, teams: sameTeams, technicianTeams: {} });
        expect(turbineWrites()).toHaveLength(0);
      });

      it('un error al guardarlos se propaga con el mensaje de la base', async () => {
        withTurbines([]);
        state.responses.project_team_turbines = (call) =>
          opsOf(call, 'insert').length ? { data: null, error: { message: 'El aerogenerador ya es de otro equipo del proyecto' } } : { data: [], error: null };
        await expect(repo.updateProject(ID, { ...draft, teams: teamsWith(['w1'], []), technicianTeams: {} })).rejects.toThrow(/ya es de otro equipo/);
      });
    });

    it('un error al crear equipos se propaga y no guarda técnicos', async () => {
      setup();
      state.responses.project_teams = (call) =>
        opsOf(call, 'insert').length ? { data: null, error: { message: 'row-level security' } } : { data: existing, error: null };
      await expect(repo.updateProject(ID, { ...draft, teams: [...sameTeams, { key: 'new-1', name: 'Otro' }] })).rejects.toThrow(/row-level security/);
      expect(callsOf('project_technicians').filter((c) => opsOf(c, 'update').length || opsOf(c, 'insert').length)).toHaveLength(0);
    });
  });

  it('un error al guardar técnicos se propaga', async () => {
    state.responses.projects_backoffice = project();
    state.responses.project_technicians = (call) =>
      opsOf(call, 'insert').length ? { data: null, error: { message: 'violates foreign key' } } : { data: [], error: null };
    await expect(repo.updateProject(ID, draft)).rejects.toThrow(/foreign key/);
  });
});

describe('lo que pide la app: aerogeneradores del proyecto, jornada, zona horaria y field_app', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const base = {
    name: 'X', clientId: 'cl1', windFarmId: 'f1', serviceId: 's1', supervisorId: 'sup', plannerId: 'pl', coordinatorId: null,
    startDate: '2026-12-01', endDate: '2027-01-15', technicianIds: [],
  };
  const app = {
    dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5, 6], workDaysPerWeek: 6, workHoursPerWeek: 57.6, timeZone: 'America/Cancun', fieldApp: 'NUEVA',
  };
  const writes = (table) => callsOf(table).filter((c) => opsOf(c, 'insert').length || opsOf(c, 'delete').length || opsOf(c, 'update').length);
  const at = (c) => state.calls.indexOf(c);

  it('createProject guarda jornada, totales, zona horaria y field_app en sus columnas', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id', code: 'PE-0001-26' }, error: null };
    await repo.createProject({ ...base, ...app });
    expect(opsOf(callsOf('projects_backoffice')[0], 'insert')[0][1]).toMatchObject({
      daily_work_minutes: 576, work_weekdays: [1, 2, 3, 4, 5, 6], work_days_per_week: 6, work_hours_per_week: 57.6,
      time_zone: 'America/Cancun', field_app: 'NUEVA',
    });
    state.calls.length = 0;
    await repo.createProject({ ...base, ...app, fieldApp: null });
    expect(opsOf(callsOf('projects_backoffice')[0], 'insert')[0][1].field_app).toBeNull();
  });

  it('createProject inserta project_turbines (sin leer) antes de los equipos, su reparto y los técnicos', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id', code: 'PE-0001-26' }, error: null };
    let n = 0;
    state.responses.project_teams = (call) => (opsOf(call, 'insert').length ? { data: { id: `team-${++n}` }, error: null } : { data: [], error: null });
    await repo.createProject({
      ...base, technicianIds: ['t1'], technicianTeams: { t1: 'new-1' }, turbineIds: ['w1', 'w2'],
      teams: [{ key: 'new-1', name: 'A', turbineIds: ['w1'] }],
    });
    const pt = callsOf('project_turbines');
    expect(pt).toHaveLength(1);
    expect(opsOf(pt[0], 'insert')[0][1]).toEqual([{ project_id: 'new-id', turbine_id: 'w1' }, { project_id: 'new-id', turbine_id: 'w2' }]);
    expect(at(pt[0])).toBeLessThan(at(callsOf('project_teams')[0]));
    expect(at(pt[0])).toBeLessThan(at(writes('project_team_turbines')[0]));
    expect(at(pt[0])).toBeLessThan(at(callsOf('project_technicians')[0]));
  });

  it('createProject sin turbineIds no toca project_turbines; si fallan, borra el proyecto', async () => {
    state.responses.projects_backoffice = { data: { id: 'new-id', code: 'PE-0001-26' }, error: null };
    await repo.createProject(base);
    expect(callsOf('project_turbines')).toHaveLength(0);
    state.calls.length = 0;
    state.responses.projects_backoffice = (call) =>
      opsOf(call, 'delete').length ? { data: [{ id: 'new-id' }], error: null } : { data: { id: 'new-id', code: 'PE-0001-26' }, error: null };
    state.responses.project_turbines = { data: null, error: { message: 'El aerogenerador no es del parque del proyecto' } };
    await expect(repo.createProject({ ...base, turbineIds: ['w9'] })).rejects.toThrow('El aerogenerador no es del parque del proyecto');
    expect(callsOf('projects_backoffice').filter((c) => opsOf(c, 'delete').length)).toHaveLength(1);
  });

  describe('updateProject', () => {
    const setup = (current = [{ turbine_id: 'w1' }, { turbine_id: 'w2' }]) => {
      state.responses.projects_backoffice = (call) =>
        opsOf(call, 'update').length ? { data: [{ id: ID }], error: null } : { data: { id: ID, status: 'programado' }, error: null };
      state.responses.project_technicians = { data: [], error: null };
      state.responses.project_teams = { data: [], error: null };
      state.responses.project_turbines = (call) =>
        opsOf(call, 'insert').length || opsOf(call, 'delete').length ? { data: null, error: null } : { data: current, error: null };
    };

    it('orden: quitar (primera escritura, una sentencia) → proyecto → agregar → equipos → reparto → técnicos', async () => {
      setup();
      state.responses.project_teams = (call) => (opsOf(call, 'insert').length ? { data: { id: 'team-1' }, error: null } : { data: [], error: null });
      await repo.updateProject(ID, {
        ...base, ...app, turbineIds: ['w2', 'w3'], technicianIds: ['t1'], technicianTeams: { t1: 'new-1' },
        teams: [{ key: 'new-1', name: 'A', turbineIds: ['w3'] }],
      });
      const [del, ins] = writes('project_turbines');
      expect(writes('project_turbines')).toHaveLength(2);
      expect(opsOf(del, 'delete')).toHaveLength(1);
      expect(opsOf(del, 'eq')).toContainEqual(['eq', 'project_id', ID]);
      expect(opsOf(del, 'in')).toContainEqual(['in', 'turbine_id', ['w1']]);
      expect(opsOf(ins, 'insert')[0][1]).toEqual([{ project_id: ID, turbine_id: 'w3' }]);
      const update = callsOf('projects_backoffice').find((c) => opsOf(c, 'update').length);
      expect(opsOf(update, 'update')[0][1]).toMatchObject({ work_weekdays: [1, 2, 3, 4, 5, 6], time_zone: 'America/Cancun', field_app: 'NUEVA' });
      const allWrites = state.calls.filter((c) => ['insert', 'update', 'delete'].some((op) => opsOf(c, op).length));
      expect(allWrites[0]).toBe(del);
      expect(at(del)).toBeLessThan(at(update));
      expect(at(update)).toBeLessThan(at(ins));
      expect(at(ins)).toBeLessThan(at(writes('project_teams')[0]));
      expect(at(writes('project_teams')[0])).toBeLessThan(at(writes('project_team_turbines')[0]));
      expect(at(writes('project_team_turbines')[0])).toBeLessThan(at(writes('project_technicians')[0]));
    });

    it('sin diferencias no escribe en project_turbines; sin turbineIds ni lo lee', async () => {
      setup();
      await repo.updateProject(ID, { ...base, turbineIds: ['w1', 'w2'] });
      expect(writes('project_turbines')).toHaveLength(0);
      state.calls.length = 0;
      await repo.updateProject(ID, base);
      expect(callsOf('project_turbines')).toHaveLength(0);
    });

    it('quitar uno con daños o capturas: la base lo rechaza, su mensaje llega tal cual y no se escribió nada más', async () => {
      setup();
      state.responses.project_turbines = (call) =>
        opsOf(call, 'delete').length
          ? { data: null, error: { code: 'P0001', message: 'No se puede quitar: tiene daños o capturas' } }
          : { data: [{ turbine_id: 'w1' }, { turbine_id: 'w2' }], error: null };
      // Cambio de parque: se quitarían los del parque viejo y se agregarían los del nuevo.
      await expect(
        repo.updateProject(ID, {
          ...base, windFarmId: 'f2', turbineIds: ['v1'], technicianIds: ['t1'], technicianTeams: { t1: 'new-1' },
          teams: [{ key: 'new-1', name: 'A', turbineIds: ['v1'] }],
        }),
      ).rejects.toThrow('No se puede quitar: tiene daños o capturas');
      expect(callsOf('projects_backoffice').filter((c) => opsOf(c, 'update').length)).toHaveLength(0);
      expect(callsOf('project_turbines').filter((c) => opsOf(c, 'insert').length)).toHaveLength(0);
      const otherWrites = state.calls.filter(
        (c) => c.table !== 'project_turbines' && ['insert', 'update', 'delete'].some((op) => opsOf(c, op).length),
      );
      expect(otherWrites).toEqual([]);
    });
  });

  describe('getProjectDraft', () => {
    beforeEach(() => state.rpc.mockResolvedValue({ data: [], error: null }));

    it('trae los aerogeneradores del proyecto, los bloqueados por daños o capturas (de la base), la jornada y field_app', async () => {
      state.responses.projects_backoffice = {
        data: { id: ID, code: 'X', status: 'programado', technicians: [], field_app: 'NUEVA', daily_work_minutes: 480, work_weekdays: [6, 1, 2] },
        error: null,
      };
      state.responses.project_turbines = { data: [{ turbine_id: 'w1' }, { turbine_id: 'w2' }, { turbine_id: 'w3' }], error: null };
      state.rpc.mockResolvedValue({ data: ['w2'], error: null });
      expect(await repo.getProjectDraft(ID)).toMatchObject({
        turbineIds: ['w1', 'w2', 'w3'], lockedTurbineIds: ['w2'], dailyWorkMinutes: 480, workWeekdays: [1, 2, 6], fieldApp: true,
      });
      const select = opsOf(callsOf('projects_backoffice')[0], 'select')[0][1];
      ['field_app', 'daily_work_minutes', 'work_weekdays'].forEach((col) => expect(select).toContain(col));
      expect(opsOf(callsOf('project_turbines')[0], 'eq')).toEqual([['eq', 'project_id', ID]]);
      expect(state.rpc).toHaveBeenCalledWith('project_locked_turbines', { p_project: ID });
      expect(callsOf('repair_damages')).toHaveLength(0);
    });

    it('proyecto viejo sin aerogeneradores del proyecto: los que tienen daños o capturas vienen elegidos y bloqueados', async () => {
      state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [], field_app: null }, error: null };
      state.rpc.mockResolvedValue({ data: ['w4', 'w7'], error: null });
      expect(await repo.getProjectDraft(ID)).toMatchObject({ turbineIds: ['w4', 'w7'], lockedTurbineIds: ['w4', 'w7'] });
    });

    it('bloqueados fuera de project_turbines se suman a los del proyecto, sin repetir', async () => {
      state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [] }, error: null };
      state.responses.project_turbines = { data: [{ turbine_id: 'w1' }, { turbine_id: 'w2' }], error: null };
      state.rpc.mockResolvedValue({ data: ['w2', 'w5'], error: null });
      expect(await repo.getProjectDraft(ID)).toMatchObject({ turbineIds: ['w1', 'w2', 'w5'], lockedTurbineIds: ['w2', 'w5'] });
    });

    it('sin aerogeneradores ni bloqueados: nada elegido; sin jornada usa 576 de lunes a viernes; field_app nulo = apagada', async () => {
      state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [], field_app: null }, error: null };
      expect(await repo.getProjectDraft(ID)).toMatchObject({
        turbineIds: [], lockedTurbineIds: [], dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5], fieldApp: false,
      });
      expect(callsOf('repair_damages')).toHaveLength(0);
    });

    it('si la base no tiene project_locked_turbines, bloquea los daños no quitados de todo el proyecto (paginado)', async () => {
      state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [] }, error: null };
      state.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
      state.responses.repair_damages = { data: [{ turbine_id: 'w2' }, { turbine_id: 'w2' }, { turbine_id: null }], error: null };
      expect(await repo.getProjectDraft(ID)).toMatchObject({ turbineIds: ['w2'], lockedTurbineIds: ['w2'] });
      const damages = callsOf('repair_damages')[0];
      expect(opsOf(damages, 'eq')).toEqual([['eq', 'project_id', ID], ['eq', 'is_archived', false]]);
      expect(opsOf(damages, 'in')).toEqual([]);
      expect(opsOf(damages, 'range')[0]).toEqual(['range', 0, 999]);
    });

    it('otro error de project_locked_turbines se propaga con su mensaje', async () => {
      state.responses.projects_backoffice = { data: { id: ID, code: 'X', status: 'programado', technicians: [] }, error: null };
      state.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Sin permiso para ver este proyecto' } });
      await expect(repo.getProjectDraft(ID)).rejects.toThrow('Sin permiso para ver este proyecto');
    });
  });
});

describe('listActiveFieldProjects', () => {
  const PID = '11111111-1111-4111-8111-111111111111';
  const field = (i) => ({
    id: `p${i}`, code: `PE-${i}-26`, name: `Proyecto ${i}`, start_date: '2026-11-03', end_date: null,
    work_weekdays: [1, 2, 3], time_zone: 'America/Hermosillo', farm: { name: 'P.E. Sierra' },
  });

  it('pide field_app no nulo y los estados activos, y mapea la fila', async () => {
    state.responses.services = { data: [{ id: 's1' }], error: null };
    state.responses.projects_backoffice = { data: [field(1)], error: null };
    const rows = await repo.listActiveFieldProjects({ line: 'Palas' });
    expect(rows).toEqual([{
      id: 'p1', code: 'PE-1-26', name: 'Proyecto 1', parkName: 'P.E. Sierra', startDate: '2026-11-03', endDate: null,
      workWeekdays: [1, 2, 3], timeZone: 'America/Hermosillo',
    }]);
    const call = callsOf('projects_backoffice')[0];
    expect(opsOf(call, 'in')[0]).toEqual(['in', 'status', ['en_ejecucion', 'pausado']]);
    expect(opsOf(call, 'not')[0]).toEqual(['not', 'field_app', 'is', null]);
    expect(opsOf(call, 'or')[0][1]).toContain('service_line.eq.');
  });

  it('con 200 filas en el primer tramo pide un segundo tramo y concatena', async () => {
    state.responses.services = { data: [], error: null };
    state.responses.projects_backoffice = (call) => {
      const [, from] = opsOf(call, 'range')[0];
      return { data: from === 0 ? Array.from({ length: 200 }, (_, i) => field(i)) : [field(200)], error: null };
    };
    const rows = await repo.listActiveFieldProjects({ line: 'Mantenimiento' });
    expect(rows).toHaveLength(201);
    const ranges = callsOf('projects_backoffice').map((c) => opsOf(c, 'range')[0]);
    expect(ranges).toEqual([['range', 0, 199], ['range', 200, 399]]);
  });

  it('con projectId válido añade eq por id; uno inválido devuelve [] sin consultar', async () => {
    state.responses.projects_backoffice = { data: [], error: null };
    await repo.listActiveFieldProjects({ projectId: PID });
    expect(opsOf(callsOf('projects_backoffice')[0], 'eq')).toContainEqual(['eq', 'id', PID]);
    state.calls.length = 0;
    expect(await repo.listActiveFieldProjects({ projectId: 'x' })).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });

  it('un error de la base rechaza con su mensaje', async () => {
    state.responses.projects_backoffice = { data: null, error: { message: 'sin permiso' } };
    await expect(repo.listActiveFieldProjects({})).rejects.toThrow('sin permiso');
  });
});
