import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getProjectDamagesRepository } from './projectDamagesRepository';

const state = vi.hoisted(() => ({ calls: [], responses: {}, rpc: vi.fn(), upload: vi.fn(), remove: vi.fn(), download: vi.fn(), signMany: vi.fn() }));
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
            return Promise.resolve(out ?? { data: [], error: null }).then(resolve, reject);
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
  return {
    supabase: {
      from: builder,
      rpc: (...a) => state.rpc(...a),
      storage: {
        from: (bucket) => ({
          upload: (...a) => state.upload(bucket, ...a),
          remove: (...a) => state.remove(bucket, ...a),
          download: (...a) => state.download(bucket, ...a),
          createSignedUrls: (...a) => state.signMany(bucket, ...a),
          createSignedUrl: async (path) => ({ data: { signedUrl: `https://x/${path}` }, error: null }),
        }),
      },
    },
  };
});

const repo = getProjectDamagesRepository();
const ok = (data) => ({ data, error: null });

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: null, error: null });
  state.upload.mockReset();
  state.upload.mockResolvedValue({ data: {}, error: null });
  state.remove.mockReset();
  state.remove.mockResolvedValue({ data: [], error: null });
  state.download.mockReset();
});

describe('listDamages', () => {
  it('excluye legados y archivados, cuenta fotos, detecta trabajo de campo y ordena por número', async () => {
    state.responses.repair_damages = ok([
      { id: 'a', repair_number: '10', created_at: '2026-01-02', is_archived: false },
      { id: 'b', repair_number: '2', created_at: '2026-01-03', is_archived: false, turbine: { name: 'WTG 1' } },
      { id: 'c', repair_number: '3', created_at: '2026-01-01', is_archived: false, legacy_source: 'x' },
      { id: 'd', repair_number: '4', created_at: '2026-01-01', is_archived: true },
      { id: 'e', repair_number: '5', created_at: '2026-01-01', is_archived: false, legacy_id: '9' },
    ]);
    state.responses.process_runs = ok([{ damage_id: 'b' }]);
    state.responses.project_damage_photos = ok([{ damage_id: 'a' }, { damage_id: 'a' }]);
    const list = await repo.listDamages('p1');
    expect(list.map((d) => d.id)).toEqual(['b', 'a']);
    expect(list[0]).toMatchObject({ hasFieldWork: true, photoCount: 0, turbineName: 'WTG 1' });
    expect(list[1]).toMatchObject({ hasFieldWork: false, photoCount: 2 });
    const q = state.calls.find((c) => c.table === 'repair_damages');
    expect(q.ops).toContainEqual(['eq', 'is_archived', false]);
    expect(q.ops).toContainEqual(['is', 'legacy_source', null]);
    // el filtro defensivo solo sirve si las columnas se piden
    const select = q.ops.find(([op]) => op === 'select')[1];
    ['is_archived', 'legacy_source', 'legacy_id'].forEach((col) => expect(select).toContain(col));
  });
});

describe('createDamages', () => {
  it('llama la RPC con p_items en snake_case', async () => {
    state.rpc.mockResolvedValue({ data: ['d1'], error: null });
    const ids = await repo.createDamages('p1', [{ turbineId: 't', bladePosition: 'A', lengthMm: 5, sourceFindingId: 'f' }]);
    expect(ids).toEqual(['d1']);
    expect(state.rpc).toHaveBeenCalledWith('create_project_damages', {
      p_project: 'p1',
      p_items: [{ turbine_id: 't', blade_position: 'A', length_mm: 5, source_finding_id: 'f' }],
    });
  });
  it('propaga el mensaje de la base', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'Ya importado' } });
    await expect(repo.createDamages('p1', [])).rejects.toThrow('Ya importado');
  });
});

describe('acciones', () => {
  it('permisos, assignTeam y archive', async () => {
    state.rpc.mockResolvedValueOnce({ data: { can_manage: true, can_read: true }, error: null });
    await expect(repo.getPermissions('p1')).resolves.toEqual({ canManage: true, canRead: true });
    state.rpc.mockResolvedValueOnce({ data: { can_manage: false, can_read: false }, error: null });
    await expect(repo.getPermissions('p1')).resolves.toEqual({ canManage: false, canRead: false });
    state.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(repo.getPermissions('p1')).resolves.toEqual({ canManage: false, canRead: false });
    state.rpc.mockResolvedValueOnce({ data: 2, error: null });
    await expect(repo.assignTeam(['a', 'b'], null)).resolves.toBe(2);
    expect(state.rpc).toHaveBeenLastCalledWith('assign_damages_team', { p_damages: ['a', 'b'], p_team: null });
    await repo.archiveDamage('a');
    expect(state.rpc).toHaveBeenLastCalledWith('archive_project_damage', { p_damage: 'a' });
  });
});

describe('uploadPhoto', () => {
  const file = { name: 'foto.PNG', type: 'image/png' };
  it('sube y registra', async () => {
    state.rpc.mockResolvedValue({ data: 'ph1', error: null });
    const r = await repo.uploadPhoto('p1', 'd1', file);
    expect(r.id).toBe('ph1');
    expect(r.path).toMatch(/^p1\/d1\/[0-9a-f-]{36}\.png$/);
    expect(state.upload.mock.calls[0][0]).toBe('damage-photos');
    expect(state.rpc).toHaveBeenCalledWith('register_damage_photo', { p_damage: 'd1', p_path: r.path, p_source: 'captura', p_capture: null });
  });
  it('borra el archivo si el registro falla', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'Sin permiso' } });
    await expect(repo.uploadPhoto('p1', 'd1', file)).rejects.toThrow('Sin permiso');
    const path = state.upload.mock.calls[0][1];
    expect(state.remove).toHaveBeenCalledWith('damage-photos', [path]);
  });
});

describe('removePhoto', () => {
  it('desactiva la fila por RPC y luego borra el archivo', async () => {
    state.rpc.mockResolvedValue({ data: 'p1/d1/a.jpg', error: null });
    await repo.removePhoto('ph1');
    expect(state.rpc).toHaveBeenCalledWith('remove_damage_photo', { p_photo: 'ph1' });
    expect(state.remove).toHaveBeenCalledWith('damage-photos', ['p1/d1/a.jpg']);
  });
  it('no lanza si el borrado del archivo falla', async () => {
    state.rpc.mockResolvedValue({ data: 'p1/d1/a.jpg', error: null });
    state.remove.mockRejectedValue(new Error('boom'));
    await expect(repo.removePhoto('ph1')).resolves.toBeUndefined();
  });
  it('lanza si la RPC falla y no toca el archivo', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'Sin permiso' } });
    await expect(repo.removePhoto('ph1')).rejects.toThrow('Sin permiso');
    expect(state.remove).not.toHaveBeenCalled();
  });
});

describe('copyInspectionPhoto', () => {
  it('devuelve false sin lanzar si la imagen no está disponible', async () => {
    state.download.mockResolvedValue({ data: null, error: { message: 'Bucket not found' } });
    await expect(repo.copyInspectionPhoto('p1', 'd1', 'a/b.jpg')).resolves.toBe(false);
    state.download.mockRejectedValue(new Error('boom'));
    await expect(repo.copyInspectionPhoto('p1', 'd1', 'a/b.jpg')).resolves.toBe(false);
  });
});

describe('copyInspectionPhoto (éxito)', () => {
  it('descarga de images y sube con source inspeccion y la captura', async () => {
    state.download.mockResolvedValue({ data: new Blob(['x'], { type: 'image/jpeg' }), error: null });
    state.rpc.mockResolvedValue({ data: 'ph1', error: null });
    const { copyInspectionPhoto } = repo;
    await expect(copyInspectionPhoto('p1', 'd1', 'a/b.jpg', 'c1')).resolves.toBe(true);
    expect(state.download).toHaveBeenCalledWith('images', 'a/b.jpg');
    expect(state.upload.mock.calls[0][0]).toBe('damage-photos');
    expect(state.rpc).toHaveBeenCalledWith('register_damage_photo', expect.objectContaining({ p_source: 'inspeccion', p_capture: 'c1' }));
  });
});

describe('signCapturePaths', () => {
  it('firma por lotes de 200 en el bucket images y devuelve {ruta: url}', async () => {
    state.signMany.mockImplementation(async (_b, paths) => ({ data: paths.map((p) => ({ path: p, signedUrl: `https://s/${p}`, error: null })), error: null }));
    const paths = Array.from({ length: 250 }, (_, i) => `p${i}.jpg`);
    const out = await repo.signCapturePaths([...paths, 'p0.jpg', null]);
    expect(state.signMany).toHaveBeenCalledTimes(2);
    expect(state.signMany.mock.calls[0][0]).toBe('images');
    expect(state.signMany.mock.calls[0][1]).toHaveLength(200);
    expect(state.signMany.mock.calls[0][2]).toBe(3600);
    expect(Object.keys(out)).toHaveLength(250);
    expect(out['p3.jpg']).toBe('https://s/p3.jpg');
  });

  it('ignora las rutas sin URL y nunca lanza', async () => {
    state.signMany.mockResolvedValueOnce({ data: [{ path: 'a', signedUrl: null, error: 'x' }, { path: 'b', signedUrl: 'u', error: null }], error: null });
    await expect(repo.signCapturePaths(['a', 'b'])).resolves.toEqual({ b: 'u' });
    state.signMany.mockRejectedValueOnce(new Error('boom'));
    await expect(repo.signCapturePaths(['a'])).resolves.toEqual({});
    state.signMany.mockResolvedValueOnce({ data: null, error: { message: 'no' } });
    await expect(repo.signCapturePaths(['a'])).resolves.toEqual({});
  });
});

describe('getCatalogs', () => {
  it('arma equipos con sus aerogeneradores y ordena natural', async () => {
    state.responses.projects_backoffice = ok([{ wind_farm_id: 'farm' }]);
    state.responses.wind_turbines = ok([{ id: 'w10', name: 'WTG 10' }, { id: 'w2', name: 'WTG 2' }]);
    state.responses.project_teams = ok([{ id: 'e1', name: 'Equipo 1' }, { id: 'e2', name: 'Equipo 2' }]);
    state.responses.project_team_turbines = ok([{ team_id: 'e1', turbine_id: 'w2' }, { team_id: 'e1', turbine_id: 'w10' }]);
    state.responses.repair_damage_types = ok([{ id: 't', name: 'X', family_code: 'f' }]);
    state.responses.repair_damage_type_aliases = ok([{ alias: 'a', damage_type_id: 't' }]);
    const c = await repo.getCatalogs('p1');
    expect(c.parkId).toBe('farm');
    expect(c.turbines.map((t) => t.name)).toEqual(['WTG 2', 'WTG 10']);
    expect(c.teams).toEqual([{ id: 'e1', name: 'Equipo 1', turbineIds: ['w2', 'w10'] }, { id: 'e2', name: 'Equipo 2', turbineIds: [] }]);
    expect(c.types).toEqual([{ id: 't', name: 'X', familyCode: 'f' }]);
    expect(c.aliases).toEqual([{ alias: 'a', damageTypeId: 't' }]);
  });
});

describe('getCatalogs: aerogeneradores del proyecto', () => {
  it('con aerogeneradores en project_turbines ofrece solo esos, con su nombre y orden natural', async () => {
    state.responses.projects_backoffice = ok([{ wind_farm_id: 'farm' }]);
    state.responses.wind_turbines = ok([{ id: 'w1', name: 'WTG 1' }, { id: 'w2', name: 'WTG 2' }, { id: 'w10', name: 'WTG 10' }]);
    state.responses.project_turbines = ok([
      { turbine_id: 'w10', turbine: { id: 'w10', name: 'WTG 10' } },
      { turbine_id: 'w2', turbine: { id: 'w2', name: 'WTG 2' } },
    ]);
    const c = await repo.getCatalogs('p1');
    expect(c.turbines).toEqual([{ id: 'w2', name: 'WTG 2' }, { id: 'w10', name: 'WTG 10' }]);
    expect(c.turbinesSource).toBe('proyecto');
    expect(state.calls.find((x) => x.table === 'project_turbines').ops).toContainEqual(['eq', 'project_id', 'p1']);
  });

  it('sin ninguno en project_turbines (proyecto viejo) ofrece los del parque', async () => {
    state.responses.projects_backoffice = ok([{ wind_farm_id: 'farm' }]);
    state.responses.wind_turbines = ok([{ id: 'w2', name: 'WTG 2' }, { id: 'w1', name: 'WTG 1' }]);
    state.responses.project_turbines = ok([]);
    const c = await repo.getCatalogs('p1');
    expect(c.turbines.map((t) => t.id)).toEqual(['w1', 'w2']);
    expect(c.turbinesSource).toBe('parque');
  });
});

describe('listFindings', () => {
  it('marca los ya importados y arma la forma del hallazgo', async () => {
    state.responses.findings = ok([{
      id: 'f1', severity: '2', attributes: { damage_type: 'x' },
      capture: { id: 'c1', storage_path: 'p.jpg', section: 'PS', blade: { position: 'A', turbine: { id: 'i1', turbine_name: '01', wind_turbine_id: null, blade_length: 45 } } },
    }, {
      id: 'f2', severity: '1', attributes: null,
      capture: { id: 'c2', storage_path: 'q.jpg', section: 'SS', blade: { position: 'B', turbine: { id: 'i1', turbine_name: '01', wind_turbine_id: null, blade_length: 45 } } },
    }]);
    state.responses.repair_damages = ok([{ source_finding_id: 'f2' }]);
    const list = await repo.listFindings('insp', 'p1');
    expect(list.map((f) => f.alreadyImported)).toEqual([false, true]);
    expect(list[0]).toMatchObject({ captureId: 'c1', bladePosition: 'A', inspectionTurbine: { name: '01', bladeLengthM: 45 } });
    expect(state.calls.find((c) => c.table === 'findings').ops).toContainEqual(['eq', 'type', 'damage']);
  });

  it('los ya importados se leen por páginas (más de 1000)', async () => {
    state.responses.findings = ok([{ id: 'f1500', severity: '2', attributes: {}, capture: null }]);
    let page = 0;
    state.responses.repair_damages = () => {
      page += 1;
      if (page === 1) return ok(Array.from({ length: 1000 }, (_, i) => ({ source_finding_id: `f${i}` })));
      return ok([{ source_finding_id: 'f1500' }]);
    };
    const list = await repo.listFindings('insp', 'p1');
    expect(list[0].alreadyImported).toBe(true);
    const ranges = state.calls.filter((c) => c.table === 'repair_damages').map((c) => c.ops.find(([op]) => op === 'range').slice(1));
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
  });
});

describe('listInspections', () => {
  it('sin parque devuelve [] sin consultar', async () => {
    await expect(repo.listInspections(null)).resolves.toEqual([]);
    await expect(repo.listInspections(undefined)).resolves.toEqual([]);
    expect(state.calls).toHaveLength(0);
  });

  it('con parque lista las inspecciones con dron del parque', async () => {
    state.responses.projects = ok([{ id: 'i1', name: 'Inspección 2026', start_date: '2026-04-13T00:00:00+00:00' }]);
    await expect(repo.listInspections('farm')).resolves.toEqual([{ id: 'i1', name: 'Inspección 2026', date: '2026-04-13T00:00:00+00:00' }]);
    expect(state.calls[0].ops).toContainEqual(['eq', 'wind_farm_id', 'farm']);
  });
});
