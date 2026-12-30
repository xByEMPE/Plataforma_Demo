import { supabase } from '@/lib/supabase';
import { objectName } from '@/lib/photoPath';
import { tx } from '@/i18n/tx';

// Repositorio de la revisión de reparaciones (Calidad, coordinador, planner de palas). Solo datos: sin textos de UI.
// La base es la autoridad (RLS, guard_process_run_review y las funciones cal_05).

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
  project:projects_backoffice(code, name, time_zone, client:companies!projects_backoffice_client_id_fkey(name))`;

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
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(objectName(path), SIGNED_URL_SECONDS);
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

// Claves de la app (RepairCatalog.kt) cuyo nombre en `repair_parameters` es otro. Las demás coinciden en minúsculas
// (PROFUNDIDAD → profundidad). Solo sirven para la unidad que se muestra: el tipo decide cómo se guarda una corrección y no cambia.
const UNIT_CODE = {
  EXTRACCION_MAXIMA_CW: 'extraccion_max_cw',
  EXTRACCION_MINIMA_SW: 'extraccion_min_sw',
  TEMPERATURA_CURADO: 'temp_curado',
  INICIO_TEMPERATURA_CURADO: 'temp_inicio_curado',
  TEMPERATURA_MEDIA_CURADO: 'temp_media_curado',
  TEMPERATURA_FIN_CURADO: 'temp_fin_curado',
};
const unitCode = (key) => UNIT_CODE[key] ?? key.toLowerCase();

// Orden del catálogo (repair_processes.sort_order) y, a igualdad o sin dato, por id del proceso.
const byCatalogOrder = (a, b) => {
  const sa = a.process?.sort_order ?? Number.MAX_SAFE_INTEGER;
  const sb = b.process?.sort_order ?? Number.MAX_SAFE_INTEGER;
  return sa - sb || a.process_id - b.process_id;
};

const blankToNull = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

// Total de los materiales con dos o más consumos en la misma unidad (con uno solo, el total ya es el consumo).
const sumMaterials = (rows) => {
  const acc = new Map();
  rows.forEach((r) => {
    // Se agrupa por material (el código puede faltar) y unidad: unidades distintas no se suman.
    const key = `${r.material_id}|${r.unit}`;
    const prev = acc.get(key) ?? { code: r.material?.code ?? null, name: r.material?.name ?? r.material?.code ?? null, unit: r.unit, quantity: 0, count: 0 };
    prev.quantity += Number(r.quantity);
    prev.count += 1;
    acc.set(key, prev);
  });
  return [...acc.values()].filter((t) => t.count > 1).map(({ count, ...total }) => total);
};

const MATERIAL_SELECT = `id, material_id, quantity, unit, lot_serial, comment, photo_storage_path, photo_captured_at, recorded_by, recorded_at, process_id,
  material:materials(code, name),
  process:repair_processes(name, sort_order),
  zone:repair_damage_zones(location:repair_locations(code))`;

// Un consumo por entrada, en el orden de los procesos y luego por hora. `photo` nula = no se tomó; con `url` nula = no se pudo firmar.
const toMaterials = (rows, collabs) => {
  const order = (r) => r.process?.sort_order ?? Number.MAX_SAFE_INTEGER;
  return Promise.all(
    [...rows]
      .sort((a, b) => order(a) - order(b) || String(a.recorded_at).localeCompare(String(b.recorded_at)))
      .map(async (r) => ({
        id: r.id,
        code: r.material?.code ?? null,
        name: r.material?.name ?? null,
        quantity: Number(r.quantity),
        unit: r.unit,
        lot: blankToNull(r.lot_serial),
        comment: blankToNull(r.comment),
        // Nulo = consumo general del daño. El número es el que muestra la app; sin datos si el proceso falta en el catálogo
        process: r.process_id == null ? null : { number: r.process?.sort_order ?? null, name: r.process?.name ?? null },
        zone: r.zone?.location?.code ?? null,
        technician: collabs.get(r.recorded_by)?.full_name ?? null,
        at: r.recorded_at,
        photo: r.photo_storage_path ? { url: await signUrl(r.photo_storage_path), capturedAt: r.photo_captured_at ?? null } : null,
      })),
  );
};

// Kit y herramientas marcadas del daño. Nunca lanza: si algo falla, `failed` y el resto del detalle sigue.
const getDamageTools = async (damageId) => {
  try {
    const [kits, marks] = await Promise.all([
      supabase.from('repair_damage_tool_kits').select('kit_code, includes_optional, confirmed_by, confirmed_at').eq('damage_id', damageId).then(unwrap),
      supabase.from('repair_damage_tools').select('tool_id, is_used').eq('damage_id', damageId).then(unwrap),
    ]);
    const kit = kits?.[0] ?? null;
    const [catalog, collabs] = await Promise.all([
      fetchIn('tools', 'id, category, name, brand_model, serial_number, sort_order, is_active', 'id', uniq((marks ?? []).map((m) => m.tool_id))),
      fetchCollaborators(uniq([kit?.confirmed_by])),
    ]);
    const toolMap = byId(catalog, 'id');
    const order = (m) => toolMap.get(m.tool_id)?.sort_order ?? Number.MAX_SAFE_INTEGER;
    const pick = (isUsed) => (marks ?? [])
      .filter((m) => m.is_used === isUsed)
      .sort((a, b) => order(a) - order(b) || a.tool_id - b.tool_id)
      .map((m) => {
        const t = toolMap.get(m.tool_id); // puede faltar en el catálogo: queda sin nombre ni categoría
        return {
          id: m.tool_id, category: t?.category ?? null, name: t?.name ?? null,
          brandModel: blankToNull(t?.brand_model), serialNumber: blankToNull(t?.serial_number), isActive: t?.is_active !== false,
        };
      });
    return {
      failed: false,
      kit: kit ? {
        code: kit.kit_code, includesOptional: kit.includes_optional === true,
        confirmedBy: collabs.get(kit.confirmed_by)?.full_name ?? null, confirmedAt: kit.confirmed_at,
      } : null,
      used: pick(true),
      unused: pick(false),
    };
  } catch {
    return { failed: true, kit: null, used: [], unused: [] };
  }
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
    const g = groups.get(r.damage_id) ?? { pending: 0, last: null, lastAt: '', since: at };
    g.pending += 1;
    if (at < g.since) g.since = at;
    if (at >= g.lastAt) {
      g.lastAt = at;
      g.last = r;
    }
    groups.set(r.damage_id, g);
  });

  // `pendingSince`: el envío más antiguo que sigue por revisar (nulo si ya no queda ninguno)
  const item = (d, technicianId, lastSubmittedAt, pending, pendingSince = null) => ({
    damageId: d.id,
    projectCode: d.project?.code ?? null,
    projectName: d.project?.name ?? null,
    turbine: turbineName(d),
    blade: d.blade_position ?? null,
    location: d.location?.code ?? null,
    damageType: d.damage_type?.name ?? null,
    technician: collabs.get(technicianId)?.full_name ?? null,
    lastSubmittedAt,
    pendingSince,
    timeZone: d.project?.time_zone ?? null,
    pending,
    readyToRelease: pending === 0,
  });
  const byOldest = (a, b) => String(a.lastSubmittedAt).localeCompare(String(b.lastSubmittedAt));

  const pendingItems = [...groups.entries()]
    .filter(([id]) => damageMap.has(id))
    .map(([id, g]) => item(damageMap.get(id), g.last.collaborator_id, g.lastAt, g.pending, g.since))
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
      .select('id, process_id, zone_id, collaborator_id, status, params, submitted_at, attempt, quality_comment, quality_reviewed_at, process:repair_processes(name, sort_order)')
      .eq('damage_id', damageId),
  ) ?? [];
  const zoneRows = unwrap(
    await supabase.from('repair_damage_zones').select('id, is_active, location:repair_locations(code)').eq('damage_id', damageId),
  ) ?? [];
  const zoneMap = byId(zoneRows, 'id');
  const zoneOf = (r) => (r.zone_id ? { code: zoneMap.get(r.zone_id)?.location?.code ?? null } : null); // nula = daño principal
  // El mismo proceso puede estar en varias zonas: primero el daño principal y luego por zona
  const zoneOrder = (r) => (r.zone_id ? `1${zoneOf(r).code ?? ''}` : '0');
  const runs = allRuns
    .filter((r) => r.status !== 'NO_REALIZADO')
    .sort((a, b) => byCatalogOrder(a, b) || zoneOrder(a).localeCompare(zoneOrder(b)));
  const runIds = runs.map((r) => r.id);
  const keys = uniq(runs.flatMap((r) => Object.keys(r.params ?? {})));

  const [parameters, corrections, photos, materialRows, signoffs, tools] = await Promise.all([
    fetchIn('repair_parameters', 'parameter_code, unit, description, value_type', 'parameter_code', uniq([...keys, ...keys.map(unitCode)])),
    fetchIn('process_run_corrections', 'run_id, param_key, old_value, new_value, corrected_by, corrected_at', 'run_id', runIds),
    supabase.from('photos').select('id, process_id, zone_id, photo_type_id, storage_path, captured_at, quality_rejected, type:repair_photo_types(name, sort_order)').eq('damage_id', damageId).eq('is_active', true).then(unwrap),
    supabase.from('repair_material_consumptions').select(MATERIAL_SELECT).eq('damage_id', damageId).eq('voided', false).then(unwrap),
    supabase.from('repair_damage_signoffs').select('signed_at').eq('damage_id', damageId).eq('signer_role', 'calidad').then(unwrap),
    getDamageTools(damageId),
  ]);
  const [collabs, staffRows] = await Promise.all([
    fetchCollaborators(uniq([...runs.map((r) => r.collaborator_id), ...(materialRows ?? []).map((r) => r.recorded_by)])),
    fetchIn('staff_members', 'user_id, full_name', 'user_id', uniq(corrections.map((c) => c.corrected_by))),
  ]);
  const staff = byId(staffRows, 'user_id');
  const paramMap = byId(parameters, 'parameter_code');
  const correctionMap = correctionsByKey(corrections, staff);

  const typeOrder = (p) => p.type?.sort_order ?? Number.MAX_SAFE_INTEGER;
  const sortedPhotos = [...(photos ?? [])].sort((a, b) => typeOrder(a) - typeOrder(b) || String(a.captured_at).localeCompare(String(b.captured_at)));
  const urls = new Map();
  const [materials] = await Promise.all([
    toMaterials(materialRows ?? [], collabs),
    ...sortedPhotos.map(async (p) => urls.set(p.id, await signUrl(p.storage_path))),
  ]);

  const processes = runs.map((r) => ({
    runId: r.id,
    processId: r.process_id,
    processName: r.process?.name ?? null,
    zone: zoneOf(r),
    status: r.status,
    attempt: r.attempt,
    submittedAt: r.submitted_at ?? null,
    technician: collabs.get(r.collaborator_id)?.full_name ?? null,
    qualityComment: r.quality_comment ?? null,
    reviewedAt: r.quality_reviewed_at ?? null,
    values: Object.entries(r.params ?? {}).map(([key, value]) => ({
      key,
      label: paramMap.get(key)?.description || key,
      unit: paramMap.get(key)?.unit ?? paramMap.get(unitCode(key))?.unit ?? null,
      valueType: paramMap.get(key)?.value_type ?? null, // numeric | integer | text (repair_parameters); null si no está en el catálogo
      value,
      correction: currentCorrection(correctionMap.get(`${r.id}:${key}`), value),
    })),
    photos: sortedPhotos
      .filter((p) => p.process_id === r.process_id && (p.zone_id ?? null) === (r.zone_id ?? null))
      .map((p) => ({ id: p.id, typeName: p.type?.name ?? null, qualityRejected: p.quality_rejected === true, url: urls.get(p.id) ?? null })),
  }));

  const signedAt = signoffs?.[0]?.signed_at ?? null;
  const released = isReleased(damage, Boolean(signedAt));
  const releasedAt = released ? signedAt : null;
  return {
    damage: {
      id: damage.id, ...damageHeader(damage), timeZone: damage.project?.time_zone ?? null, status: damage.status, released, releasedAt,
      hasZones: zoneRows.some((z) => z.is_active) || allRuns.some((r) => r.zone_id),
    },
    processes,
    materials,
    materialTotals: sumMaterials(materialRows ?? []),
    tools,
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

// Un UPDATE que las reglas filtran no da error: se comprueba que cambiaron justo las filas pedidas.
const setPhotoMark = async (ids, value) => {
  if (!ids.length) return;
  const rows = unwrap(await supabase.from('photos').update({ quality_rejected: value }).in('id', ids).eq('is_active', true).select('id')) ?? [];
  if (rows.length !== ids.length) throw new Error(tx('No se actualizaron todas las fotos'));
};

const readRun = async (runId) =>
  (unwrap(await supabase.from('process_runs').select('damage_id, process_id, zone_id, status, attempt, submitted_at, quality_comment, quality_reviewed_at').eq('id', runId)) ?? [])[0] ?? null;

// Qué rechazo es: la app sube el intento y cambia la fecha de envío en cada reenvío, y la base pone la fecha de revisión en cada rechazo.
const reviewOf = (run) => ({ comment: run.quality_comment, attempt: run.attempt, submittedAt: run.submitted_at, reviewedAt: run.quality_reviewed_at });
const sameSubmission = (run, review) => (review.attempt == null || run.attempt === review.attempt) && (review.submittedAt == null || run.submitted_at === review.submittedAt);
const isSameReject = (run, review) => run?.status === 'RECHAZADO' && sameSubmission(run, review)
  && (review.reviewedAt ? run.quality_reviewed_at === review.reviewedAt : run.quality_comment === review.comment);

/**
 * Deja marcadas para repetir (`quality_rejected`) solo `photoIds` entre las fotos activas del proceso y la zona de `runId`. Se puede repetir:
 * solo cambia las que hagan falta. Marca antes de quitar, para que nunca falte una de las pedidas. No toca nada si `review` ya no es el rechazo vigente.
 * @returns {Promise<{ outcome: 'done', marked: number, missing: number } | { outcome: 'superseded' } | { outcome: 'notSaved' }>} `missing`: las
 * elegidas que ya no están activas en esa tarjeta; `notSaved`: el envío sigue por revisar. Si falla, el error lleva en `review` el rechazo exacto que se leyó.
 */
const markPhotos = async (runId, photoIds, review) => {
  const run = await readRun(runId);
  if (!isSameReject(run, review)) {
    const waiting = run?.status === 'ENVIADO_A_CALIDAD' && !review.reviewedAt && review.attempt != null && sameSubmission(run, review);
    return { outcome: waiting ? 'notSaved' : 'superseded' };
  }
  try {
    const card = supabase.from('photos').select('id, quality_rejected').eq('damage_id', run.damage_id).eq('process_id', run.process_id).eq('is_active', true);
    const photos = unwrap(await (run.zone_id ? card.eq('zone_id', run.zone_id) : card.is('zone_id', null))) ?? [];
    const wanted = new Set(photoIds);
    const chosen = photos.filter((p) => wanted.has(p.id));
    await setPhotoMark(chosen.filter((p) => !p.quality_rejected).map((p) => p.id), true);
    await setPhotoMark(photos.filter((p) => p.quality_rejected && !wanted.has(p.id)).map((p) => p.id), false);
    return { outcome: 'done', marked: chosen.length, missing: wanted.size - chosen.length };
  } catch (e) {
    throw Object.assign(new Error(e.message), { review: reviewOf(run) });
  }
};

/**
 * Rechaza y después marca las fotos por repetir: el rechazo reabre un daño finalizado, y antes de eso la base no deja tocar sus fotos.
 * `sent` es el envío que se revisó ({ attempt, submittedAt }): si el rechazo da error, sirve para saber si aun así se guardó (respuesta perdida).
 * Devuelve lo mismo que `markPhotos`. Un error con `rejected: true` se reintenta con `markPhotos(runId, photoIds, error.review)`, no con `reject`:
 * el rechazo se guardó y falló la marca (dos veces) o, con `unconfirmed: true`, no se pudo comprobar si se guardó.
 */
const reject = async (runId, comment, photoIds = [], sent = {}) => {
  const fallback = { ...sent, comment };
  let review = { comment }; // recién confirmado por la base: basta el motivo
  try {
    await rpc('review_process_run', { p_run: runId, p_approve: false, p_comment: comment });
  } catch (e) {
    const run = await readRun(runId).catch(() => {
      throw Object.assign(new Error(e.message), { rejected: true, unconfirmed: true, review: fallback });
    });
    if (!isSameReject(run, fallback)) throw e;
    review = reviewOf(run);
  }
  let failure;
  for (let i = 0; i < 2; i += 1) {
    try {
      return await markPhotos(runId, photoIds, review);
    } catch (e) {
      failure = e;
      review = e.review ?? review;
    }
  }
  throw Object.assign(new Error(failure.message), { rejected: true, unconfirmed: false, review: review.reviewedAt ? review : fallback });
};

const repository = {
  listQueue,
  getDamageReview,
  listArchive,
  approve: (runId) => rpc('review_process_run', { p_run: runId, p_approve: true, p_comment: null }),
  reject,
  markPhotos,
  correctValue: (runId, key, value) => rpc('correct_process_run_value', { p_run: runId, p_key: key, p_value: value }),
};

export const getRepairReviewRepository = () => repository;
