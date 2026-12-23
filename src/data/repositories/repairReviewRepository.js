import { supabase } from '@/lib/supabase';

// Repositorio de la revisión de reparaciones (Calidad, coordinador, planner de palas). Solo datos: sin textos de UI.
// La base es la autoridad (RLS, guard_process_run_review y las funciones cal_05); `releasable` es solo una ayuda para la pantalla.

const BUCKET = 'field-photos';
const SIGNED_URL_SECONDS = 3600;
const PAGE_SIZE = 1000; // PostgREST corta cada respuesta en max_rows (1000)

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

const rpc = async (fn, args) => {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Error al guardar en la base de datos');
};

const DAMAGE_SELECT = `id, status, blade_position, is_archived, legacy_turbine_name,
  turbine:wind_turbines(name),
  location:repair_locations(code),
  damage_type:repair_damage_types(name),
  project:projects_backoffice(code, name, client:companies!projects_backoffice_client_id_fkey(name))`;

// Misma regla que `client_released_damages` (per_11): nombre del aerogenerador o, en datos heredados, el nombre legado.
const turbineName = (d) => d.turbine?.name ?? d.legacy_turbine_name ?? null;

// «Liberado» como `private.repair_released` + la vista del cliente: daño finalizado, no archivado y con firma calidad.
// No se consulta la alternativa «informe ACEPTADO» (no es barata desde aquí); la base sigue siendo la autoridad.
const isReleased = (d, hasSignoff) => d.status === 'finalizado' && !d.is_archived && hasSignoff;

const uniq = (list) => [...new Set(list.filter(Boolean))];
const byId = (rows, key) => new Map(rows.map((r) => [r[key], r]));

const damageHeader = (d) => ({
  projectCode: d.project?.code ?? null,
  turbine: turbineName(d),
  blade: d.blade_position ?? null,
  location: d.location?.code ?? null,
  damageType: d.damage_type?.name ?? null,
});

const fetchIn = async (table, select, column, ids) =>
  ids.length ? unwrap(await supabase.from(table).select(select).in(column, ids)) ?? [] : [];

const fetchCollaborators = async (ids) =>
  byId(await fetchIn('collaborators', 'id, full_name', 'id', ids), 'id');

const signUrl = async (path) => {
  try {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    return error ? null : (data?.signedUrl ?? null);
  } catch {
    return null;
  }
};

/**
 * Corrección por (corrida, clave): `oldValue` es el de la PRIMERA (el valor original de la app), quién y cuándo de la última, y
 * `newValue` el que dejó la última. `rows` ya viene de la base; se ordena aquí por fecha.
 */
const correctionsByKey = (rows, names) => {
  const out = new Map();
  [...rows]
    .sort((a, b) => String(a.corrected_at).localeCompare(String(b.corrected_at)))
    .forEach((c) => {
      const key = `${c.run_id}:${c.param_key}`;
      const first = out.get(key);
      out.set(key, {
        oldValue: first ? first.oldValue : (c.old_value ?? null),
        newValue: c.new_value ?? null,
        by: names.get(c.corrected_by)?.full_name ?? c.corrected_by,
        at: c.corrected_at,
      });
    });
  return out;
};

// La marca «Corregido por Calidad» solo vale mientras el valor siga siendo el que dejó Calidad (la app pudo reenviarlo después).
const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const currentCorrection = (c, value) => (c && sameJson(c.newValue, value) ? { oldValue: c.oldValue, by: c.by, at: c.at } : null);

// Orden del catálogo (repair_processes.sort_order) y, a igualdad o sin dato, por id del proceso.
const byCatalogOrder = (a, b) => {
  const sa = a.process?.sort_order ?? Number.MAX_SAFE_INTEGER;
  const sb = b.process?.sort_order ?? Number.MAX_SAFE_INTEGER;
  return sa - sb || a.process_id - b.process_id;
};

const sumMaterials = (rows) => {
  const acc = new Map();
  rows.forEach((r) => {
    // Se agrupa por material (el código puede faltar) y unidad: unidades distintas no se suman.
    const key = `${r.material_id}|${r.unit}`;
    const prev = acc.get(key) ?? { code: r.material?.code ?? null, name: r.material?.name ?? r.material?.code ?? null, unit: r.unit, quantity: 0 };
    prev.quantity += Number(r.quantity);
    acc.set(key, prev);
  });
  return [...acc.values()];
};

// Daños «listos para liberar»: finalizados, no archivados, con al menos un proceso, todos (salvo NO_REALIZADO) APROBADO
// y sin firma calidad. Por páginas con orden estable (sin `.in()` gigante); la regla exacta se aplica aquí.
const listReadyToRelease = async () => {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = unwrap(
      await supabase
        .from('repair_damages')
        .select(`${DAMAGE_SELECT}, runs:process_runs!inner(status, collaborator_id, submitted_at, updated_at), signoffs:repair_damage_signoffs(signer_role)`)
        .eq('status', 'finalizado')
        .eq('is_archived', false)
        .order('id')
        .range(from, from + PAGE_SIZE - 1),
    ) ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows.filter((d) => {
    const runs = (d.runs ?? []).filter((r) => r.status !== 'NO_REALIZADO');
    const signed = (d.signoffs ?? []).some((s) => s.signer_role === 'calidad');
    return d.status === 'finalizado' && !d.is_archived && runs.length > 0 && runs.every((r) => r.status === 'APROBADO') && !signed;
  });
};

const listQueue = async () => {
  // `submitted_at` registra el envío a Calidad; si faltara, se usa `updated_at`.
  const runs = unwrap(
    await supabase.from('process_runs').select('damage_id, collaborator_id, submitted_at, updated_at').eq('status', 'ENVIADO_A_CALIDAD'),
  ) ?? [];
  const ready = await listReadyToRelease();
  if (!runs.length && !ready.length) return [];

  const [damages, collabs] = await Promise.all([
    runs.length ? fetchIn('repair_damages', DAMAGE_SELECT, 'id', uniq(runs.map((r) => r.damage_id))) : [],
    fetchCollaborators(uniq([...runs, ...ready.flatMap((d) => d.runs)].map((r) => r.collaborator_id))),
  ]);
  const damageMap = byId(damages, 'id');

  const groups = new Map();
  runs.forEach((r) => {
    const at = r.submitted_at ?? r.updated_at;
    const g = groups.get(r.damage_id) ?? { pending: 0, last: null, lastAt: '' };
    g.pending += 1;
    if (at >= g.lastAt) {
      g.lastAt = at;
      g.last = r;
    }
    groups.set(r.damage_id, g);
  });

  const item = (d, technicianId, lastSubmittedAt, pending) => ({
    damageId: d.id,
    projectCode: d.project?.code ?? null,
    projectName: d.project?.name ?? null,
    turbine: turbineName(d),
    blade: d.blade_position ?? null,
    location: d.location?.code ?? null,
    damageType: d.damage_type?.name ?? null,
    technician: collabs.get(technicianId)?.full_name ?? null,
    lastSubmittedAt,
    pending,
    readyToRelease: pending === 0,
  });
  const byOldest = (a, b) => String(a.lastSubmittedAt).localeCompare(String(b.lastSubmittedAt));

  const pendingItems = [...groups.entries()]
    .filter(([id]) => damageMap.has(id))
    .map(([id, g]) => item(damageMap.get(id), g.last.collaborator_id, g.lastAt, g.pending))
    .sort(byOldest);

  // Los listos para liberar van después de los pendientes (cada grupo, del más viejo al más nuevo).
  const readyItems = ready
    .map((d) => {
      const last = [...d.runs].sort((a, b) => String(a.submitted_at ?? a.updated_at).localeCompare(String(b.submitted_at ?? b.updated_at))).pop();
      return item(d, last.collaborator_id, last.submitted_at ?? last.updated_at, 0);
    })
    .sort(byOldest);

  return [...pendingItems, ...readyItems];
};

const getDamageReview = async (damageId) => {
  const damage = (unwrap(await supabase.from('repair_damages').select(DAMAGE_SELECT).eq('id', damageId)) ?? [])[0];
  if (!damage) return null;

  const allRuns = unwrap(
    await supabase
      .from('process_runs')
      .select('id, process_id, collaborator_id, status, params, submitted_at, attempt, quality_comment, quality_reviewed_at, process:repair_processes(name, sort_order)')
      .eq('damage_id', damageId),
  ) ?? [];
  const runs = allRuns.filter((r) => r.status !== 'NO_REALIZADO').sort(byCatalogOrder);
  const runIds = runs.map((r) => r.id);
  const keys = uniq(runs.flatMap((r) => Object.keys(r.params ?? {})));

  const [collabs, parameters, corrections, photos, materialRows, signoffs] = await Promise.all([
    fetchCollaborators(uniq(runs.map((r) => r.collaborator_id))),
    fetchIn('repair_parameters', 'parameter_code, unit, description, value_type', 'parameter_code', keys),
    fetchIn('process_run_corrections', 'run_id, param_key, old_value, new_value, corrected_by, corrected_at', 'run_id', runIds),
    supabase.from('photos').select('id, process_id, photo_type_id, storage_path').eq('damage_id', damageId).eq('is_active', true).then(unwrap),
    supabase.from('repair_material_consumptions').select('material_id, quantity, unit, material:materials(code, name)').eq('damage_id', damageId).eq('voided', false).then(unwrap),
    supabase.from('repair_damage_signoffs').select('signed_at').eq('damage_id', damageId).eq('signer_role', 'calidad').then(unwrap),
  ]);
  const staff = byId(await fetchIn('staff_members', 'user_id, full_name', 'user_id', uniq(corrections.map((c) => c.corrected_by))), 'user_id');
  const paramMap = byId(parameters, 'parameter_code');
  const correctionMap = correctionsByKey(corrections, staff);

  const urls = new Map();
  await Promise.all((photos ?? []).map(async (p) => urls.set(p.id, await signUrl(p.storage_path))));

  const processes = runs.map((r) => ({
    runId: r.id,
    processId: r.process_id,
    processName: r.process?.name ?? null,
    status: r.status,
    attempt: r.attempt,
    submittedAt: r.submitted_at ?? null,
    technician: collabs.get(r.collaborator_id)?.full_name ?? null,
    qualityComment: r.quality_comment ?? null,
    reviewedAt: r.quality_reviewed_at ?? null,
    values: Object.entries(r.params ?? {}).map(([key, value]) => ({
      key,
      label: paramMap.get(key)?.description || key,
      unit: paramMap.get(key)?.unit ?? null,
      valueType: paramMap.get(key)?.value_type ?? null, // numeric | integer | text (repair_parameters); null si no está en el catálogo
      value,
      correction: currentCorrection(correctionMap.get(`${r.id}:${key}`), value),
    })),
    photos: (photos ?? [])
      .filter((p) => p.process_id === r.process_id)
      .map((p) => ({ id: p.id, photoTypeId: p.photo_type_id, url: urls.get(p.id) ?? null })),
  }));

  const signedAt = signoffs?.[0]?.signed_at ?? null;
  const released = isReleased(damage, Boolean(signedAt));
  const releasedAt = released ? signedAt : null;
  return {
    damage: { id: damage.id, ...damageHeader(damage), status: damage.status, released, releasedAt },
    processes,
    materials: sumMaterials(materialRows ?? []),
    releasable: !released && damage.status === 'finalizado' && !damage.is_archived && runs.length > 0
      && runs.every((r) => r.status === 'APROBADO'),
  };
};

const listArchive = async () => {
  // Un daño por fila con su firma calidad embebida (sin `.in()` gigante), por páginas con orden estable.
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = unwrap(
      await supabase
        .from('repair_damages')
        .select(`${DAMAGE_SELECT}, signoff:repair_damage_signoffs!inner(signed_at)`)
        .eq('signoff.signer_role', 'calidad')
        .eq('status', 'finalizado')
        .eq('is_archived', false)
        .order('id')
        .range(from, from + PAGE_SIZE - 1),
    ) ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }

  const groups = new Map();
  rows.forEach((d) => {
    const signedAt = [d.signoff].flat()[0]?.signed_at;
    if (!signedAt || !isReleased(d, true)) return;
    const at = new Date(signedAt);
    const client = d.project?.client?.name ?? '';
    const year = at.getFullYear();
    const month = at.getMonth() + 1;
    const key = `${client}|${year}|${month}`;
    const g = groups.get(key) ?? { client, year, month, damages: [] };
    g.damages.push({
      damageId: d.id,
      projectCode: d.project?.code ?? null,
      turbine: turbineName(d),
      blade: d.blade_position ?? null,
      location: d.location?.code ?? null,
      damageType: d.damage_type?.name ?? null,
      releasedAt: signedAt,
    });
    groups.set(key, g);
  });

  return [...groups.values()]
    .map((g) => ({ ...g, damages: g.damages.sort((a, b) => String(b.releasedAt).localeCompare(String(a.releasedAt))) }))
    .sort((a, b) => a.client.localeCompare(b.client) || b.year - a.year || b.month - a.month);
};

const repository = {
  listQueue,
  getDamageReview,
  listArchive,
  approve: (runId) => rpc('review_process_run', { p_run: runId, p_approve: true, p_comment: null }),
  reject: (runId, comment) => rpc('review_process_run', { p_run: runId, p_approve: false, p_comment: comment }),
  correctValue: (runId, key, value) => rpc('correct_process_run_value', { p_run: runId, p_key: key, p_value: value }),
  release: (damageId) => rpc('release_repair_damage', { p_damage: damageId }),
};

export const getRepairReviewRepository = () => repository;
