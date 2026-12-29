import { supabase } from '@/lib/supabase';

// Repositorio de los daños del proyecto (pestaña «Daños»). Solo datos: sin textos de UI.
// La base es la autoridad (RLS y funciones ops_07 validan permisos y reglas); aquí se arma la forma que usa la pantalla.
// Los ítems de `createDamages` y los parches de `updateDamage` van en camelCase del front y se pasan a snake_case para la RPC.

const BUCKET = 'damage-photos';
const IMAGES_BUCKET = 'images';
const SIGNED_URL_SECONDS = 3600;
const PAGE_SIZE = 1000;
const IN_CHUNK = 200;

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Error al guardar en la base de datos');
  return data;
};

const uniq = (list) => [...new Set(list.filter(Boolean))];
const chunks = (ids) => Array.from({ length: Math.ceil(ids.length / IN_CHUNK) }, (_, i) => ids.slice(i * IN_CHUNK, (i + 1) * IN_CHUNK));

const fetchAll = async (build) => {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = unwrap(await build(from, from + PAGE_SIZE - 1)) ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
};

const fetchIn = async (table, select, column, ids, extra = (q) => q) => {
  const out = [];
  for (const part of chunks(uniq(ids))) {
    out.push(...(await fetchAll((from, to) => extra(supabase.from(table).select(select).in(column, part)).range(from, to))));
  }
  return out;
};

// camelCase del front → llaves de la RPC.
const ITEM_KEYS = {
  turbineId: 'turbine_id',
  bladePosition: 'blade_position',
  locationId: 'location_id',
  damageTypeId: 'damage_type_id',
  severity: 'severity',
  lengthMm: 'length_mm',
  widthMm: 'width_mm',
  radiusStartMm: 'radius_start_mm',
  radiusEndMm: 'radius_end_mm',
  teamId: 'team_id',
  sourceFindingId: 'source_finding_id',
};

const toRpcItem = (item) => {
  const out = {};
  Object.entries(ITEM_KEYS).forEach(([camel, snake]) => {
    if (item[camel] !== undefined) out[snake] = item[camel];
  });
  return out;
};

const numericRepair = (n) => (/^\d+$/.test(String(n ?? '').trim()) ? Number(n) : Infinity);

const extensionOf = (file) => {
  const fromName = /\.([a-z0-9]{1,5})$/i.exec(file?.name ?? '')?.[1];
  if (fromName) return fromName.toLowerCase();
  const fromMime = /^image\/([a-z0-9]+)/i.exec(file?.type ?? '')?.[1];
  if (fromMime) return fromMime === 'jpeg' ? 'jpg' : fromMime.toLowerCase();
  return 'jpg';
};

const FINDING_SELECT = `id, severity, attributes, type,
  capture:captures!inner(id, storage_path, section,
    blade:blades!inner(position,
      turbine:turbines!inner(id, turbine_name, wind_turbine_id, blade_length, project_id)))`;

async function uploadPhoto(projectId, damageId, file, { source = 'captura', captureId = null } = {}) {
  const path = `${projectId}/${damageId}/${crypto.randomUUID()}.${extensionOf(file)}`;
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file?.type || undefined, upsert: false });
  if (upErr) throw new Error(upErr.message || 'No se pudo subir la foto');
  try {
    const id = await rpc('register_damage_photo', { p_damage: damageId, p_path: path, p_source: source, p_capture: captureId });
    return { id, path };
  } catch (err) {
    await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
    throw err;
  }
}

export const getProjectDamagesRepository = () => ({
  async getPermissions(projectId) {
    const data = await rpc('my_damage_permissions', { p_project: projectId });
    return { canManage: Boolean(data?.can_manage), canRead: Boolean(data?.can_read) };
  },

  async listDamages(projectId) {
    const rows = await fetchAll((from, to) => supabase
      .from('repair_damages')
      .select(`id, repair_number, turbine_id, blade_position, location_id, damage_type_id, severity, length_mm, width_mm,
        radius_start_mm, radius_end_mm, team_id, status, source_finding_id, created_at, is_archived, legacy_source, legacy_id,
        turbine:wind_turbines(name),
        location:repair_locations(code),
        damage_type:repair_damage_types(name, family_code),
        team:project_teams(name)`)
      .eq('project_id', projectId)
      .eq('is_archived', false)
      .is('legacy_source', null)
      .is('legacy_id', null)
      .order('id')
      .range(from, to));
    // Filtro defensivo además del de la consulta: nunca mostrar legados ni archivados.
    const damages = rows.filter((d) => !d.is_archived && d.legacy_source == null && d.legacy_id == null);
    const ids = damages.map((d) => d.id);
    const runs = await fetchIn('process_runs', 'damage_id', 'damage_id', ids);
    const photos = await fetchIn('project_damage_photos', 'damage_id', 'damage_id', ids, (q) => q.eq('is_active', true));
    const withWork = new Set(runs.map((r) => r.damage_id));
    const photoCount = new Map();
    photos.forEach((p) => photoCount.set(p.damage_id, (photoCount.get(p.damage_id) ?? 0) + 1));
    return damages
      .map((d) => ({
        id: d.id,
        repairNumber: d.repair_number ?? null,
        turbineId: d.turbine_id,
        turbineName: d.turbine?.name ?? null,
        bladePosition: d.blade_position,
        locationId: d.location_id,
        locationCode: d.location?.code ?? null,
        damageTypeId: d.damage_type_id,
        damageTypeName: d.damage_type?.name ?? null,
        familyCode: d.damage_type?.family_code ?? null,
        severity: d.severity,
        lengthMm: d.length_mm,
        widthMm: d.width_mm,
        radiusStartMm: d.radius_start_mm,
        radiusEndMm: d.radius_end_mm,
        teamId: d.team_id,
        teamName: d.team?.name ?? null,
        status: d.status,
        hasFieldWork: withWork.has(d.id),
        photoCount: photoCount.get(d.id) ?? 0,
        sourceFindingId: d.source_finding_id ?? null,
        createdAt: d.created_at,
      }))
      .sort((a, b) => (numericRepair(a.repairNumber) - numericRepair(b.repairNumber))
        || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
  },

  async getCatalogs(projectId) {
    const [backoffice] = unwrap(await supabase.from('projects_backoffice').select('wind_farm_id').eq('id', projectId)) ?? [];
    const farmId = backoffice?.wind_farm_id ?? null;
    const [parkTurbines, projectRows, teams, links, locations, families, types, aliases] = await Promise.all([
      farmId
        ? fetchAll((from, to) => supabase.from('wind_turbines').select('id, name').eq('farm_id', farmId).order('name').range(from, to))
        : Promise.resolve([]),
      // Aerogeneradores elegidos en el paso 3 del asistente (ops_10: los daños solo pueden ser de estos).
      fetchAll((from, to) => supabase.from('project_turbines').select('turbine_id, turbine:wind_turbines(id, name)')
        .eq('project_id', projectId).order('turbine_id').range(from, to)),
      fetchAll((from, to) => supabase.from('project_teams').select('id, name, sort_order').eq('project_id', projectId).eq('is_active', true)
        .order('sort_order').order('name').range(from, to)),
      fetchAll((from, to) => supabase.from('project_team_turbines').select('team_id, turbine_id').eq('project_id', projectId).order('turbine_id').range(from, to)),
      fetchAll((from, to) => supabase.from('repair_locations').select('id, code, zone, side').order('sort_order').range(from, to)),
      fetchAll((from, to) => supabase.from('repair_damage_families').select('code, name').order('sort_order').range(from, to)),
      fetchAll((from, to) => supabase.from('repair_damage_types').select('id, name, family_code').eq('is_active', true).order('name').range(from, to)),
      fetchAll((from, to) => supabase.from('repair_damage_type_aliases').select('alias, damage_type_id').order('alias').range(from, to)),
    ]);
    const natural = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    // Sin aerogeneradores en el proyecto (proyectos viejos) se ofrecen los del parque, como antes.
    const chosen = projectRows.filter((r) => r.turbine?.id).map((r) => ({ id: r.turbine.id, name: r.turbine.name }));
    const fromProject = chosen.length > 0;
    const turbines = fromProject ? chosen : parkTurbines;
    return {
      parkId: farmId, // parque del proyecto: lo usa la importación para listar sus inspecciones
      turbines: turbines.map((t) => ({ id: t.id, name: t.name })).sort(natural),
      turbinesSource: fromProject ? 'proyecto' : 'parque',
      teams: teams.map((t) => ({
        id: t.id,
        name: t.name,
        turbineIds: links.filter((l) => l.team_id === t.id).map((l) => l.turbine_id),
      })),
      locations: locations.map((l) => ({ id: l.id, code: l.code, zone: l.zone, side: l.side })),
      families: families.map((f) => ({ code: f.code, name: f.name })),
      types: types.map((t) => ({ id: t.id, name: t.name, familyCode: t.family_code })),
      aliases: aliases.map((a) => ({ alias: a.alias, damageTypeId: a.damage_type_id })),
    };
  },

  async createDamages(projectId, items) {
    const ids = await rpc('create_project_damages', { p_project: projectId, p_items: items.map(toRpcItem) });
    return ids ?? [];
  },

  async updateDamage(id, patch) {
    await rpc('update_project_damage', { p_damage: id, p_patch: toRpcItem(patch) });
  },

  async assignTeam(ids, teamId) {
    const n = await rpc('assign_damages_team', { p_damages: ids, p_team: teamId ?? null });
    return n ?? 0;
  },

  async archiveDamage(id) {
    await rpc('archive_project_damage', { p_damage: id });
  },

  uploadPhoto,

  // Desactiva la foto (RPC) y luego borra el archivo. Si el borrado del archivo falla no lanza: la fila ya no cuenta.
  async removePhoto(photoId) {
    const path = await rpc('remove_damage_photo', { p_photo: photoId });
    if (!path) return;
    try {
      await supabase.storage.from(BUCKET).remove([path]);
    } catch {
      // el archivo queda huérfano pero sin fila activa
    }
  },

  async listPhotos(damageIds) {
    const rows = await fetchIn('project_damage_photos', 'id, damage_id, storage_path, source, created_at', 'damage_id', damageIds,
      (q) => q.eq('is_active', true).order('created_at').order('id'));
    const out = {};
    // Ojo: se descartan las filas cuya URL firmada falla, así que esta lista puede traer menos que las activas de la
    // base; el tope de 10 lo decide el servidor (register_damage_photo), no este conteo.
    await Promise.all(rows.map(async (r) => {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrl(r.storage_path, SIGNED_URL_SECONDS);
      if (!data?.signedUrl) return;
      (out[r.damage_id] ??= []).push({ id: r.id, url: data.signedUrl, source: r.source, createdAt: r.created_at });
    }));
    Object.values(out).forEach((list) => list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))));
    Object.values(out).flat().forEach((p) => { delete p.createdAt; });
    return out;
  },

  async listInspections(parkId) {
    if (parkId == null || parkId === '') return []; // proyecto sin parque: no hay inspecciones que ofrecer
    const rows = unwrap(await supabase.from('projects').select('id, name, start_date, created_at')
      .eq('wind_farm_id', parkId).eq('project_type', 'DRONE')
      .order('start_date', { ascending: false, nullsFirst: false })) ?? [];
    return rows.map((p) => ({ id: p.id, name: p.name, date: p.start_date ?? null }));
  },

  async listFindings(inspectionId, projectId) {
    const rows = await fetchAll((from, to) => supabase.from('findings').select(FINDING_SELECT)
      .eq('type', 'damage').eq('capture.blade.turbine.project_id', inspectionId).order('id').range(from, to));
    const taken = await fetchAll((from, to) => supabase.from('repair_damages').select('source_finding_id')
      .eq('project_id', projectId).not('source_finding_id', 'is', null).order('id').range(from, to));
    const imported = new Set(taken.map((d) => d.source_finding_id));
    return rows.map((f) => {
      const t = f.capture?.blade?.turbine;
      return {
        id: f.id,
        captureId: f.capture?.id ?? null,
        capturePath: f.capture?.storage_path ?? null,
        section: f.capture?.section ?? null,
        bladePosition: f.capture?.blade?.position ?? null,
        inspectionTurbine: {
          id: t?.id ?? null,
          name: t?.turbine_name ?? null,
          windTurbineId: t?.wind_turbine_id ?? null,
          bladeLengthM: t?.blade_length ?? null,
        },
        severity: f.severity,
        attributes: f.attributes ?? {},
        alreadyImported: imported.has(f.id),
      };
    });
  },

  // Miniaturas de las capturas (bucket `images`, nube). Mejor esfuerzo: nunca lanza; sin URL, la ruta no aparece en el resultado.
  async signCapturePaths(paths) {
    const out = {};
    for (const part of chunks(uniq(paths ?? []))) {
      try {
        const { data, error } = await supabase.storage.from(IMAGES_BUCKET).createSignedUrls(part, SIGNED_URL_SECONDS);
        if (error) continue;
        (data ?? []).forEach((row) => { if (row?.signedUrl && row.path) out[row.path] = row.signedUrl; });
      } catch {
        // sin miniaturas para este lote
      }
    }
    return out;
  },

  // Copia la foto de la captura (nube) al bucket del daño. Nunca lanza: false si no se pudo (p. ej. Docker no tiene `images`).
  async copyInspectionPhoto(projectId, damageId, capturePath, captureId = null) {
    try {
      if (!capturePath) return false;
      const { data: blob, error } = await supabase.storage.from(IMAGES_BUCKET).download(capturePath);
      if (error || !blob) return false;
      const name = capturePath.split('/').pop() || 'captura.jpg';
      const file = blob instanceof Blob && !blob.name ? new File([blob], name, { type: blob.type || undefined }) : blob;
      await uploadPhoto(projectId, damageId, file, { source: 'inspeccion', captureId });
      return true;
    } catch {
      return false;
    }
  },
});
