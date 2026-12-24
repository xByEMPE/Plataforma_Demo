import { paramLabelEs } from '@/pages/operations/review/parameterLabels';

// Modelo del PDF del informe de reparación PRO-002 a partir de la foto fija (`snapshot`) de una versión
// (`private.build_repair_report_snapshot`, format_version 1). Puro: decide qué secciones van, en qué orden y con qué
// textos; todo lo vacío se omite. El PDF va siempre en español (no pasa por tx()).

export const FORMAT_CODE = 'VND-F01-COP-OPE-PRO-002';
const REPORT_TIME_ZONE = 'America/Mexico_City'; // la misma zona por omisión que usa la base para la fecha de cada proceso
const PHOTOS_TITLE = 'EVIDENCIA FOTOGRÁFICA Y DESCRIPCIÓN DE LA ACTIVIDAD';

// Texto fijo del formato (pág. 3 del ejemplo), tal cual.
export const DISCLAIMER_PARAGRAPHS = [
  'Todos los datos, las imágenes, los informes, las recomendaciones y resto de información elaborada por Vindgroup, son medio de información de profesionales del sector eólico, con capacidades específicas y debidamente instruidos para interpretar esta información. Es responsabilidad del cliente, asegurarse de que la persona que interpreta los datos de este informe está debidamente capacitada.',
  'La metodología empleada para la realización del trabajo de reparación es mediante técnicas de Rope Access o a través de canastilla.',
  'La clave para un correcto seguimiento del estado de las palas es la realización periódica y sistemática (siempre según la misma metodología) de reparación conforme a los requerimientos del fabricante, que permitan realizar la reparación de los daños y mitigar la evolución de los daños atendidos. Con este fin, es imprescindible realizar la reparación completa de la superficie dañada de la pala.',
];

// --- formato de valores ---------------------------------------------------------------------------------------------

const isPresent = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const isNA = (v) => !isPresent(v) || String(v).trim().toUpperCase() === 'NA';

const fmtNumber = (n) => Number(n).toLocaleString('es-MX', { maximumFractionDigits: 3, useGrouping: false });

const fmtValue = (v) => {
  if (!isPresent(v)) return null;
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'number') return fmtNumber(v);
  return String(v).trim();
};

const withUnit = (v, unit) => {
  const text = fmtValue(v);
  if (text === null) return null;
  return isPresent(unit) ? `${text} ${String(unit).trim()}` : text;
};

/** 'AAAA-MM-DD' (o con hora) → 'dd/mm/aaaa'; lo que no sea fecha queda igual. */
const fmtDate = (value) => {
  if (!isPresent(value)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value);
};

/** Fecha de un instante en la zona del informe: { text: 'dd/mm/aaaa', year }. */
const versionDate = (iso) => {
  const d = new Date(iso);
  if (!isPresent(iso) || Number.isNaN(d.getTime())) return { text: '', year: new Date().getFullYear() };
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { text: `${parts.day}/${parts.month}/${parts.year}`, year: Number(parts.year) };
};

const upper = (s) => String(s ?? '').toLocaleUpperCase('es-MX');
const row = (label, value) => (isPresent(value) ? { label, value: String(value) } : null);
const rows = (...list) => list.filter(Boolean);
const lotOf = (lot) => (isNA(lot) ? null : String(lot).trim());

// --- secciones ------------------------------------------------------------------------------------------------------

const buildHeader = (s) => {
  const report = s.report || {};
  const code = report.code || (isPresent(s.damage?.repair_number) ? `A-${String(s.damage.repair_number).trim()}` : '');
  const versionNo = Number(report.version_no) || 0;
  const date = versionDate(report.generated_at);
  return {
    system: 'SISTEMA DE GESTIÓN INTEGRAL',
    title: 'Reporte de Reparación de Pala',
    formatCode: FORMAT_CODE,
    code,
    versionNo,
    codeLabel: `Código: ${code}`,
    versionLabel: `Versión: ${String(versionNo).padStart(4, '0')}`,
    updatedLabel: `Actualización: ${date.text}`,
    footer: `Vindgroup © ${date.year}`,
    fileName: `Informe_${code.replace(/[^\w.-]+/g, '_')}_v${versionNo}.pdf`,
  };
};

const buildCover = (s) => ({
  id: 'cover',
  title: 'REPORTE DE REPARACIÓN DE PALA',
  rows: rows(
    row('PARQUE EÓLICO:', s.project?.wind_farm_name),
    row('AEROGENERADOR:', s.turbine?.name),
    row('PALA:', s.blade?.position),
    row('NÚMERO DE REPORTE:', s.damage?.repair_number),
  ),
});

const buildInfoTable = (s) => {
  const t = s.turbine || {};
  const b = s.blade || {};
  return {
    id: 'infoTable',
    title: 'TABLA DE INFORMACIÓN',
    rows: rows(
      row('Cliente:', s.project?.client_name),
      row('Empresa que realiza el servicio:', 'Vind Group'),
      row('Nombre del proyecto:', s.project?.name),
      row('Número de aerogenerador:', t.name),
      row('Altura:', withUnit(t.tower_height_m, 'm')),
      row('Modelo de aerogenerador:', t.model),
      row('Componente:', isPresent(b.position) ? `Pala ${b.position}` : 'Pala'),
      row('Número de serie:', isPresent(b.serial_number) ? b.serial_number : s.damage?.blade_serial),
      row('Longitud:', withUnit(b.length_m, 'm')),
      row('Fabricante del componente:', b.manufacturer),
      row('Modelo de pala:', b.model),
      row('Tipo de servicio:', 'Reparación de palas'),
      row('Fecha de inspección:', fmtDate(s.damage?.inspection_date)),
      row('Responsable del informe:', s.technician?.name),
      row('Firma:', 'Electrónica'),
    ),
  };
};

const mark = (on) => (on ? 'X' : '');

const buildDamageInfo = (s) => {
  const d = s.damage || {};
  const shell = d.shell_side === 'LW' || d.shell_side === 'WW'
    ? { suction: mark(d.shell_side === 'LW'), pressure: mark(d.shell_side === 'WW') } : null;
  const edge = d.edge_side === 'LE' || d.edge_side === 'TE'
    ? { leading: mark(d.edge_side === 'LE'), trailing: mark(d.edge_side === 'TE') } : null;
  const sw = fmtValue(d.length_mm);
  const cw = fmtValue(d.width_mm);
  let dims = null;
  if (sw && cw) dims = `${sw} x ${cw} mm`;
  else if (sw) dims = `SW ${sw} mm`;
  else if (cw) dims = `CW ${cw} mm`;
  const positionRows = rows(
    row('Radio de inicio (mm):', fmtValue(d.radius_start_mm)),
    row('Radio de fin (mm):', fmtValue(d.radius_end_mm)),
    row('Dimensiones del daño (SW-largo x CW-ancho):', dims),
  );
  const sev = Number(d.severity);
  const severity = isPresent(d.severity) && Number.isInteger(sev) && sev >= 1 && sev <= 5 ? sev : null;
  const section = {
    id: 'damageInfo',
    title: 'INFORMACIÓN GENERAL DE LA REPARACIÓN',
    subtitle: 'INFORMACIÓN GENERAL DEL DAÑO',
    rows: rows(
      row('No. de reparación:', fmtValue(d.repair_number)),
      row('Serie:', isPresent(d.blade_serial) ? d.blade_serial : s.blade?.serial_number),
      row('Tipo de reparación:', d.repair_type),
      row('Tipo de daño:', d.damage_type),
      row('Humedad relativa (%):', fmtValue(d.relative_humidity)),
      row('Temp. ambiente (°C):', fmtValue(d.ambient_temperature)),
      // `depth` es texto (depth_mm o el texto del legado, que puede traer su unidad): «mm» solo si es un número
      row('Profundidad:', /^\s*-?\d+(?:[.,]\d+)?\s*$/.test(String(d.depth ?? '')) ? withUnit(d.depth, 'mm') : fmtValue(d.depth)),
    ),
    severity,
    position: shell || edge || positionRows.length
      ? { title: 'POSICIÓN DEL DAÑO', shell, edge, rows: positionRows } : null,
  };
  return section.rows.length || severity || section.position ? section : null;
};

const buildTools = (s) => {
  const groups = [];
  for (const tool of s.tools || []) {
    const category = isPresent(tool.category) ? tool.category : 'Otros';
    let group = groups.find((g) => g.category === category);
    if (!group) groups.push((group = { category, tools: [] }));
    group.tools.push({ id: tool.id, name: tool.name, mark: mark(tool.used === true) });
  }
  return groups.length ? { id: 'tools', title: 'HERRAMIENTAS Y ÚTILES IMPLEMENTADOS', groups } : null;
};

const processValues = (p) =>
  (p.values || [])
    .map((v) => ({ label: paramLabelEs(v.key), value: withUnit(v.value, v.unit) }))
    .filter((v) => v.value !== null);

const processMaterials = (p) =>
  (p.materials || [])
    .filter((m) => isPresent(m.name) && isPresent(m.quantity))
    .map((m) => ({ name: m.name, quantity: withUnit(m.quantity, m.unit), lot: lotOf(m.lot) }));

const processPhotos = (p) =>
  (p.photos || [])
    .map((ph, i) => ({ ph, i }))
    .sort((a, b) => (Number(a.ph.type_sort) || 0) - (Number(b.ph.type_sort) || 0) || a.i - b.i)
    .map(({ ph }) => ({ caption: ph.type_name || '', storagePath: ph.storage_path || null }));

const buildProcess = (p) => {
  const values = processValues(p);
  const materials = processMaterials(p);
  const photos = processPhotos(p);
  if (!values.length && !materials.length && !photos.length) return null;
  return {
    id: `process-${p.process_id}`,
    kind: 'process',
    title: upper(p.name || p.code),
    date: fmtDate(p.date),
    values,
    materialsTitle: materials.length ? 'MATERIALES Y CONSUMIBLES UTILIZADOS' : null,
    materials,
    showLot: materials.some((m) => m.lot !== null),
    photosTitle: photos.length ? PHOTOS_TITLE : null,
    photos,
  };
};

const sortedProcesses = (s) =>
  (s.processes || [])
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (Number(a.p.sort_order) || 0) - (Number(b.p.sort_order) || 0) || a.i - b.i)
    .map(({ p }) => p);

const consumableQuantity = (c) => withUnit(c.quantity, c.unit);

const buildConsumables = (s) => {
  const list = (s.consumables || []).filter((c) => isPresent(c.name) && isPresent(c.quantity));
  if (!list.length) return null;
  const na = (v) => (isNA(v) ? 'NA' : String(v).trim());
  return {
    id: 'consumables',
    title: 'LISTA DE LOS CONSUMIBLES UTILIZADOS EN LA REPARACIÓN',
    columns: ['CONSUMIBLES', 'NUMERO DE SERIE', 'NUMERO DE LOTE', 'FECHA DE CADUCIDAD', 'CANTIDAD UTILIZADA'],
    rows: list.map((c) => [c.name, na(c.serial), na(c.lot), isNA(c.expiry) ? 'NA' : fmtDate(c.expiry), consumableQuantity(c)]),
  };
};

const signer = (role, name, position, signed) => ({
  role,
  signature: signed ? 'Electrónica' : 'Pendiente',
  name: isPresent(name) ? String(name).trim() : null,
  position,
});

const buildSignatures = (s, { coordinatorName, clientSignerName }) => ({
  id: 'signatures',
  title: 'FIRMAS DEL REPORTE',
  signers: [
    signer('Responsable de la reparación:', s.technician?.name, 'Técnico en reparación de palas', true),
    signer('Responsable de la revisión del informe:', coordinatorName, 'Coordinador de palas', isPresent(coordinatorName)),
    signer('Responsable de la validación por parte del cliente:', clientSignerName, 'Validación del cliente', isPresent(clientSignerName)),
  ],
});

const buildContents = (sections) => ({
  id: 'contents',
  title: 'ÍNDICE',
  entries: sections.flatMap((sec) => {
    if (sec.id === 'cover') return [];
    const entries = [{ key: sec.id, title: sec.title }];
    if (sec.id === 'damageInfo' && sec.position) entries.push({ key: 'damageInfo:position', title: sec.position.title });
    if (sec.kind === 'process' && sec.photos.length) entries.push({ key: `${sec.id}:photos`, title: sec.photosTitle });
    return entries;
  }),
});

/**
 * @param {object} snapshot  foto fija de la versión
 * @param {{ coordinatorName?: string|null, clientSignerName?: string|null }} opts
 * @returns {{ header: object, sections: Array<{ id: string, title: string }> }}
 */
export const buildRepairReportModel = (snapshot, { coordinatorName = null, clientSignerName = null } = {}) => {
  const s = snapshot || {};
  const body = [
    buildCover(s),
    { id: 'disclaimer', title: 'LIMITACIÓN DE RESPONSABILIDADES', paragraphs: DISCLAIMER_PARAGRAPHS },
    buildInfoTable(s),
    buildDamageInfo(s),
    buildTools(s),
    ...sortedProcesses(s).map(buildProcess),
    buildConsumables(s),
    buildSignatures(s, { coordinatorName, clientSignerName }),
  ].filter(Boolean);
  const [cover, ...rest] = body;
  return { header: buildHeader(s), sections: [cover, buildContents(body), ...rest] };
};

// --- qué cambió entre dos versiones (meta 4) ------------------------------------------------------------------------

const byKey = (list, keyOf) => {
  const map = new Map();
  for (const item of list || []) map.set(keyOf(item), item);
  return map;
};

const unionKeys = (a, b) => [...new Set([...b.keys(), ...a.keys()])];

const change = (section, label, before, after) => (before === after ? [] : [{ section, label, before, after }]);

const diffMaps = (section, prevMap, nextMap, labelOf, valueOf) =>
  unionKeys(prevMap, nextMap).flatMap((key) => {
    const before = prevMap.has(key) ? valueOf(prevMap.get(key)) : null;
    const after = nextMap.has(key) ? valueOf(nextMap.get(key)) : null;
    return before === after ? [] : [{ section, label: labelOf(nextMap.get(key) ?? prevMap.get(key)), before, after }];
  });

const consumableKey = (c) => `${c.material_id}|${lotOf(c.lot) ?? ''}|${c.unit ?? ''}`;
const withLot = (name, lot) => (lotOf(lot) ? `${name} (lote ${lotOf(lot)})` : name);

const consumableText = (c) =>
  [
    consumableQuantity(c),
    isNA(c.serial) ? null : `serie ${String(c.serial).trim()}`,
    isNA(c.expiry) ? null : `caducidad ${fmtDate(c.expiry)}`,
  ].filter(Boolean).join(' · ');

/**
 * Cambios entre dos fotos fijas del mismo informe, para mostrar qué se corrigió en la versión nueva.
 * @returns {Array<{ section: 'valores'|'materiales'|'consumibles'|'herramientas'|'fotos', label: string, before: string|null, after: string|null }>}
 */
export const diffRepairReportSnapshots = (prev, next) => {
  if (!prev || !next) return [];
  const prevProcs = byKey(prev.processes, (p) => p.process_id);
  const nextProcs = byKey(next.processes, (p) => p.process_id);
  const procIds = unionKeys(prevProcs, nextProcs);
  const procName = (id) => (nextProcs.get(id) ?? prevProcs.get(id))?.name || '';
  const perProcess = (fn) => procIds.flatMap((id) => fn(id, prevProcs.get(id) || {}, nextProcs.get(id) || {}));

  const values = perProcess((id, a, b) => [
    ...change('valores', `${procName(id)} · Fecha`, fmtDate(a.date), fmtDate(b.date)),
    ...diffMaps('valores', byKey(a.values, (v) => v.key), byKey(b.values, (v) => v.key),
      (v) => `${procName(id)} · ${paramLabelEs(v.key)}`, (v) => withUnit(v.value, v.unit)),
  ]);
  const materials = perProcess((id, a, b) =>
    diffMaps('materiales', byKey(a.materials, consumableKey), byKey(b.materials, consumableKey),
      (m) => `${procName(id)} · ${withLot(m.name, m.lot)}`, (m) => withUnit(m.quantity, m.unit)));
  const consumables = diffMaps('consumibles', byKey(prev.consumables, consumableKey), byKey(next.consumables, consumableKey),
    (c) => withLot(c.name, c.lot), consumableText);
  // una herramienta que solo está en una versión (desactivada después) cuenta como sin marcar en la otra
  const prevTools = byKey(prev.tools, (t) => t.id);
  const nextTools = byKey(next.tools, (t) => t.id);
  const toolMark = (t) => (t?.used === true ? 'Marcada' : 'Sin marcar');
  const toolsDiff = unionKeys(prevTools, nextTools).flatMap((id) =>
    change('herramientas', (nextTools.get(id) ?? prevTools.get(id)).name, toolMark(prevTools.get(id)), toolMark(nextTools.get(id))));
  const photos = perProcess((id, a, b) =>
    diffMaps('fotos', byKey(a.photos, (ph) => ph.photo_id), byKey(b.photos, (ph) => ph.photo_id),
      (ph) => `${procName(id)} · ${ph.type_name || 'Foto'}`, () => 'Incluida'));

  return [...values, ...materials, ...consumables, ...toolsDiff, ...photos];
};
