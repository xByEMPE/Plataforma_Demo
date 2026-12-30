import { supabase } from '@/lib/supabase';
import { objectName } from '@/lib/photoPath';

// Repositorio del informe de reparación PRO-002 (técnico, coordinador/planner, Calidad y cliente). Solo datos: sin textos de UI.
// La base es la autoridad: RLS decide qué ve cada rol (el cliente solo versiones ACEPTADAS, sin borrador ni observaciones)
// y las funciones cal_07 validan cada paso. Aquí solo se clasifica para la pantalla.

const BUCKET = 'field-photos';
const SIGNED_URL_SECONDS = 3600;
const PAGE_SIZE = 1000; // PostgREST corta cada respuesta en max_rows (1000)
const IN_CHUNK = 200; // máximo de ids por `.in()` para no pasar el largo de la URL

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

const rpc = async (fn, args) => {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Error al guardar en la base de datos');
};

// Daño con los mismos embeds que `repairReviewRepository` (aerogenerador, tipo, proyecto); `turbine` cae al nombre heredado.
const DAMAGE_SELECT = `id, status, blade_position, is_archived, legacy_turbine_name, repair_number,
  turbine:wind_turbines(name),
  damage_type:repair_damage_types(name),
  project:projects_backoffice(code)`;

const turbineName = (d) => d.turbine?.name ?? d.legacy_turbine_name ?? null;
const uniq = (list) => [...new Set(list.filter(Boolean))];
const byKey = (rows, key) => new Map(rows.map((r) => [r[key], r]));
const chunks = (ids) => Array.from({ length: Math.ceil(ids.length / IN_CHUNK) }, (_, i) => ids.slice(i * IN_CHUNK, (i + 1) * IN_CHUNK));

// Todas las filas por páginas de 1000. `build(from, to)` arma la consulta con orden estable.
const fetchAll = async (build) => {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = unwrap(await build(from, from + PAGE_SIZE - 1)) ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
};

// `.in()` por tandas de ids, cada tanda paginada con el orden dado.
const fetchIn = async (table, select, column, ids, orderBy) => {
  const out = [];
  for (const part of chunks(uniq(ids))) {
    out.push(...(await fetchAll((from, to) => {
      let q = supabase.from(table).select(select).in(column, part);
      orderBy.forEach((o) => { q = q.order(o); });
      return q.range(from, to);
    })));
  }
  return out;
};

const lastVersionByReport = (versions) => {
  const last = new Map();
  versions.forEach((v) => {
    const prev = last.get(v.report_id);
    if (!prev || v.version_no > prev.version_no) last.set(v.report_id, v);
  });
  return last;
};

const IN_REVIEW = ['ENVIADO_A_REVISION', 'REVISION_COORDINADOR'];
const IN_QUALITY = ['ENVIADO_A_CALIDAD', 'REVISION_CALIDAD'];

const blankToNull = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

// Sin número de reparación el folio <código>/A-<n> no se puede armar: start_repair_report lo rechazaría.
const stepOf = ({ ready, hasNumber, report, last, draft }) => {
  if (!report) return !ready ? 'procesos' : hasNumber ? 'listo' : 'sin_numero';
  if (!last) return 'borrador';
  if (last.status === 'ACEPTADO') return 'aceptado';
  if (IN_REVIEW.includes(last.status)) return 'en_revision';
  if (IN_QUALITY.includes(last.status)) return 'en_calidad';
  // RECHAZADO: quien tiene el borrador manda (sin borrador se asume el técnico)
  return (draft?.holder ?? 'tecnico') === 'coordinador' ? 'en_calidad' : 'devuelto';
};

// Equipos donde el usuario actual es técnico activo, como claves `proyecto|equipo` (misma regla que `private.is_repair_team_member`:
// el informe es del equipo del daño, no de todo el equipo del proyecto).
const teamKey = (projectId, teamId) => `${projectId}|${teamId}`;
const myTeams = async () => {
  const { data } = await supabase.auth.getUser();
  const uid = data?.user?.id;
  if (!uid) return [];
  return fetchAll((from, to) =>
    supabase
      .from('project_technicians')
      .select('project_id, team_id, collaborator:collaborators!inner(user_id)')
      .eq('is_active', true)
      .not('team_id', 'is', null)
      .eq('collaborator.user_id', uid)
      .order('project_id')
      .range(from, to),
  );
};

const listMyDamages = async () => {
  const teams = await myTeams();
  if (!teams.length) return [];
  const mine = new Set(teams.map((t) => teamKey(t.project_id, t.team_id)));
  const teamIds = uniq(teams.map((t) => t.team_id));

  // Por equipo (un daño sin equipo no es de nadie); el par proyecto|equipo se vuelve a comprobar abajo.
  const damages = [];
  for (const part of chunks(teamIds)) {
    damages.push(...(await fetchAll((from, to) =>
      supabase
        .from('repair_damages')
        .select(`${DAMAGE_SELECT}, project_id, team_id, runs:process_runs(status)`)
        .in('team_id', part)
        .eq('is_archived', false)
        .order('id')
        .range(from, to),
    )).filter((d) => mine.has(teamKey(d.project_id, d.team_id))));
  }
  if (!damages.length) return [];

  const damageIds = damages.map((d) => d.id);
  const reports = await fetchIn('service_reports', 'id, repair_damage_id', 'repair_damage_id', damageIds, ['id']);
  const reportIds = reports.map((r) => r.id);
  const [versions, drafts] = await Promise.all([
    fetchIn('service_report_versions', 'report_id, version_no, status', 'report_id', reportIds, ['report_id', 'version_no']),
    fetchIn('service_report_drafts', 'report_id, holder, return_reason', 'report_id', reportIds, ['report_id']),
  ]);
  const reportOf = byKey(reports, 'repair_damage_id');
  const draftOf = byKey(drafts, 'report_id');
  const lastOf = lastVersionByReport(versions);

  return damages.map((d) => {
    const runs = (d.runs ?? []).filter((r) => r.status !== 'NO_REALIZADO');
    const ready = d.status === 'finalizado' && !d.is_archived && runs.length > 0 && runs.every((r) => r.status === 'APROBADO');
    const report = reportOf.get(d.id) ?? null;
    const draft = report ? draftOf.get(report.id) : null;
    const repairNumber = blankToNull(d.repair_number);
    const step = stepOf({ ready, hasNumber: Boolean(repairNumber), report, last: report ? lastOf.get(report.id) : null, draft });
    return {
      damageId: d.id,
      repairNumber,
      projectCode: d.project?.code ?? null,
      turbine: turbineName(d),
      blade: d.blade_position ?? null,
      damageType: d.damage_type?.name ?? null,
      status: d.status,
      reportId: report?.id ?? null,
      step,
      returnReason: step === 'devuelto' ? (draft?.return_reason ?? null) : null,
    };
  });
};

// `scope`: 'coordinador' (su cola y lo que Calidad le devolvió) o 'calidad' (solo su cola). La pantalla lo saca de los permisos.
// El técnico sale del snapshot de la versión (nombre congelado): `created_by` puede ser el coordinador y Calidad no lee `staff_members`.
const VERSION_SELECT = 'report_id, version_no, status, created_at, technician_name:snapshot->technician->>name';

const listForReview = async (scope = 'coordinador') => {
  const isCoord = scope === 'coordinador';
  const waitingStatus = isCoord ? 'ENVIADO_A_REVISION' : 'ENVIADO_A_CALIDAD';
  // Solo informes de reparación: inspección y mantenimiento comparten la tabla y los estados.
  const waiting = await fetchAll((from, to) =>
    supabase
      .from('service_report_versions')
      .select(`${VERSION_SELECT}, report:service_reports!inner(report_type)`)
      .eq('report.report_type', 'reparacion')
      .in('status', [waitingStatus])
      .order('report_id')
      .order('version_no')
      .range(from, to),
  );
  const items = waiting.map((v) => ({ v, step: isCoord ? 'coordinador' : 'calidad', at: v.created_at }));

  if (isCoord) {
    // Borradores que Calidad devolvió al coordinador: la última versión sigue RECHAZADA; la fecha es la de la devolución (el borrador).
    const held = await fetchAll((from, to) =>
      supabase.from('service_report_drafts').select('report_id, updated_at').eq('holder', 'coordinador').order('report_id').range(from, to),
    );
    const heldAt = byKey(held, 'report_id');
    const versions = await fetchIn('service_report_versions', VERSION_SELECT, 'report_id', held.map((h) => h.report_id), ['report_id', 'version_no']);
    [...lastVersionByReport(versions).values()]
      .filter((v) => v.status === 'RECHAZADO')
      .forEach((v) => items.push({ v, step: 'devuelto_a_coordinador', at: heldAt.get(v.report_id)?.updated_at ?? v.created_at }));
  }
  if (!items.length) return [];

  const reports = await fetchIn('service_reports', 'id, repair_damage_id, folio', 'id', items.map((i) => i.v.report_id), ['id']);
  const damages = await fetchIn('repair_damages', DAMAGE_SELECT, 'id', reports.map((r) => r.repair_damage_id), ['id']);
  const reportMap = byKey(reports, 'id');
  const damageMap = byKey(damages, 'id');

  return items
    .map(({ v, step, at }) => {
      const report = reportMap.get(v.report_id);
      const d = damageMap.get(report?.repair_damage_id);
      return {
        reportId: v.report_id,
        versionNo: v.version_no,
        step,
        folio: report?.folio ?? null,
        projectCode: d?.project?.code ?? null,
        turbine: d ? turbineName(d) : null,
        damageType: d?.damage_type?.name ?? null,
        technician: v.technician_name ?? null,
        submittedAt: at ?? null,
      };
    })
    .sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));
};

const getReport = async (reportId) => {
  const [reportRows, draftRows, versionRows, observationRows] = await Promise.all([
    supabase.from('service_reports').select('id, project_id, repair_damage_id, report_type, folio').eq('id', reportId).then(unwrap),
    supabase.from('service_report_drafts').select('report_id, holder, content, return_reason, updated_at').eq('report_id', reportId).then(unwrap),
    supabase
      .from('service_report_versions')
      .select('version_no, status, snapshot, coordinator_name, client_signer_name, client_signed_at, created_at, released_at')
      .eq('report_id', reportId)
      .order('version_no')
      .then(unwrap),
    supabase.from('service_report_observations').select('version_no, comment, raised_at').eq('report_id', reportId).order('raised_at').then(unwrap),
  ]);
  const report = (reportRows ?? [])[0];
  if (!report) throw new Error('No se encontró el informe');
  if (report.report_type !== 'reparacion') throw new Error('No es un informe de reparación');
  const draft = (draftRows ?? [])[0];
  return {
    report: { id: report.id, projectId: report.project_id, damageId: report.repair_damage_id, reportType: report.report_type, folio: report.folio },
    draft: draft ? { holder: draft.holder, content: draft.content, returnReason: draft.return_reason ?? null, updatedAt: draft.updated_at } : null,
    versions: (versionRows ?? []).map((v) => ({
      versionNo: v.version_no,
      status: v.status,
      snapshot: v.snapshot ?? null,
      coordinatorName: v.coordinator_name ?? null,
      clientSignerName: v.client_signer_name ?? null,
      clientSignedAt: v.client_signed_at ?? null,
      createdAt: v.created_at,
      releasedAt: v.released_at ?? null,
    })),
    observations: (observationRows ?? []).map((o) => ({ versionNo: o.version_no, comment: o.comment, raisedAt: o.raised_at })),
  };
};

// Cliente: informe de cada daño liberado, con su última versión ACEPTADA (RLS ya oculta borradores y observaciones).
const listClientReports = async (damageIds) => {
  const out = new Map();
  const ids = uniq(damageIds ?? []);
  if (!ids.length) return out;
  const reports = [];
  for (const part of chunks(ids)) {
    reports.push(...(await fetchAll((from, to) =>
      supabase.from('service_reports').select('id, repair_damage_id').eq('report_type', 'reparacion').in('repair_damage_id', part).order('id').range(from, to),
    )));
  }
  if (!reports.length) return out;
  const versions = [];
  for (const part of chunks(reports.map((r) => r.id))) {
    versions.push(...(await fetchAll((from, to) =>
      supabase
        .from('service_report_versions')
        .select('report_id, version_no, snapshot, coordinator_name, client_signer_name, client_signed_at, released_at')
        .eq('status', 'ACEPTADO')
        .in('report_id', part)
        .order('report_id')
        .order('version_no')
        .range(from, to),
    )));
  }
  const lastOf = lastVersionByReport(versions);
  for (const r of reports) {
    const v = lastOf.get(r.id);
    if (!v) continue;
    out.set(r.repair_damage_id, {
      reportId: r.id,
      versionNo: v.version_no,
      snapshot: v.snapshot ?? null,
      coordinatorName: v.coordinator_name ?? null,
      clientSignerName: v.client_signer_name ?? null,
      clientSignedAt: v.client_signed_at ?? null,
      releasedAt: v.released_at ?? null, // fecha de liberación del informe (la del daño es la de finalización)
    });
  }
  return out;
};

const listTools = async () => {
  const rows = await fetchAll((from, to) =>
    supabase.from('tools').select('id, category, name').eq('is_active', true).order('sort_order').order('id').range(from, to),
  );
  return rows.map((t) => ({ id: t.id, category: t.category ?? null, name: t.name }));
};

// Tipo de valor (numeric, integer, text…) de cada parámetro del catálogo, para validar lo que el técnico corrige a mano.
const listParameterTypes = async (keys) => {
  const rows = await fetchIn('repair_parameters', 'parameter_code, value_type', 'parameter_code', keys, ['parameter_code']);
  return Object.fromEntries(rows.map((r) => [r.parameter_code, r.value_type]));
};

const photoUrl = async (storagePath) => {
  try {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(objectName(storagePath), SIGNED_URL_SECONDS);
    return error ? null : (data?.signedUrl ?? null);
  } catch {
    return null;
  }
};

// Fotos de referencia del daño (solo lectura para el técnico del equipo): nunca lanza, devuelve [] si algo falla.
const listDamagePhotos = async (damageId) => {
  try {
    const { data, error } = await supabase
      .from('project_damage_photos')
      .select('id, storage_path')
      .eq('damage_id', damageId)
      .eq('is_active', true)
      .order('created_at')
      .order('id');
    if (error || !Array.isArray(data)) return [];
    const signed = await Promise.all(data.map(async (row) => {
      try {
        const res = await supabase.storage.from('damage-photos').createSignedUrl(row.storage_path, SIGNED_URL_SECONDS);
        return res?.error || !res?.data?.signedUrl ? null : { id: row.id, url: res.data.signedUrl };
      } catch {
        return null;
      }
    }));
    return signed.filter(Boolean);
  } catch {
    return [];
  }
};

const preview = async (reportId) => {
  const { data, error } = await supabase.rpc('preview_repair_report', { p_report: reportId });
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

const startReport = async (damageId) => {
  const { data, error } = await supabase.rpc('start_repair_report', { p_damage: damageId });
  if (error) throw new Error(error.message || 'Error al guardar en la base de datos');
  return data;
};

const submitReport = async (reportId) => {
  const { data, error } = await supabase.rpc('submit_repair_report', { p_report: reportId });
  if (error) throw new Error(error.message || 'Error al guardar en la base de datos');
  return data;
};

const repository = {
  listMyDamages,
  listForReview,
  listClientReports,
  getReport,
  listTools,
  listParameterTypes,
  photoUrl,
  listDamagePhotos,
  preview,
  start: startReport,
  saveDraft: (reportId, content) => rpc('save_repair_report_draft', { p_report: reportId, p_content: content }),
  submit: submitReport,
  review: (reportId, versionNo, approve, reason) =>
    rpc('review_repair_report', { p_report: reportId, p_version: versionNo, p_approve: approve === true, p_reason: reason ?? null }),
  returnToTechnician: (reportId, reason) => rpc('return_repair_report_to_technician', { p_report: reportId, p_reason: reason }),
  sign: (reportId, versionNo) => rpc('sign_repair_report', { p_report: reportId, p_version: versionNo }),
};

export const getRepairReportRepository = () => repository;
