// Equivalencias para importar hallazgos de la inspección con dron como daños del proyecto. Módulo puro: sin red ni UI.

const BLADES = ['A', 'B', 'C'];
const SECTION_SIDE = { LE: 'LE', TE: 'TE', PS: 'WW', SS: 'LW' };

export const normalizeName = (s) => String(s ?? '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toUpperCase();

// Tipo del catálogo: nombre completo y, si no, el texto después de « - »; contra alias y nombres, sin acentos ni mayúsculas.
export function matchDamageType(name, catalogs) {
  const full = normalizeName(name);
  if (!full) return null;
  const candidates = [full];
  const parts = String(name).split(' - ');
  if (parts.length > 1) candidates.push(normalizeName(parts.slice(1).join(' - ')));
  const aliases = catalogs?.aliases ?? [];
  const types = catalogs?.types ?? [];
  for (const c of candidates) {
    const alias = aliases.find((a) => normalizeName(a.alias) === c);
    if (alias) return alias.damageTypeId;
    const type = types.find((t) => normalizeName(t.name) === c);
    if (type) return type.id;
  }
  return null;
}

const digitsOf = (s) => String(s ?? '').replace(/\D/g, '');

// Aerogenerador del parque: por `wind_turbine_id` o, si falta, por el mismo número (dígitos) en el nombre. Sin empate único → null.
export function matchTurbine(inspectionTurbine, parkTurbines) {
  const turbines = parkTurbines ?? [];
  const linked = inspectionTurbine?.windTurbineId;
  if (linked && turbines.some((t) => t.id === linked)) return linked;
  const digits = digitsOf(inspectionTurbine?.name);
  if (!digits) return null;
  const n = Number(digits);
  const hits = turbines.filter((t) => digitsOf(t.name) && Number(digitsOf(t.name)) === n);
  return hits.length === 1 ? hits[0].id : null;
}

export const sideFromSection = (section) => SECTION_SIDE[section] ?? null;

export function zoneFromRadius(radiusMm, bladeLengthM) {
  const r = Number(radiusMm);
  const len = Number(bladeLengthM) * 1000;
  if (radiusMm == null || radiusMm === '' || bladeLengthM == null || bladeLengthM === '' || !Number.isFinite(r) || !Number.isFinite(len) || len <= 0) return null;
  const ratio = r / len;
  if (ratio < 1 / 3) return 'root';
  if (ratio < 2 / 3) return 'mid';
  return 'tip';
}

const num = (...values) => {
  for (const v of values) {
    if (v == null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
};

// Radio en mm. `radius_mm` ya viene en mm; `radius`/`radio` pueden venir en metros (≤ 1.5 × largo de pala, o ≤ 200 sin largo) o en mm.
// Radio ≤ 0 o mayor que la pala → null (la persona elige la zona).
function radiusFromAttributes(attrs, bladeLengthM) {
  const bladeM = num(bladeLengthM);
  const bladeMm = bladeM != null ? bladeM * 1000 : null;
  let mm = num(attrs.radius_mm);
  if (mm == null) {
    const raw = num(attrs.radius, attrs.radio);
    if (raw == null) return null;
    const limitM = bladeM != null ? bladeM * 1.5 : 200;
    mm = raw <= limitM ? raw * 1000 : raw;
  }
  if (mm <= 0 || (bladeMm != null && mm > bladeMm)) return null;
  return mm;
}

// Convierte un hallazgo en un borrador de daño. `item` queda en camelCase del front (el repositorio lo pasa a snake_case).
// `missing` lista lo que la persona debe elegir: tipo, aerogenerador, zona, pala o categoría.
export function findingToDraft(finding, catalogs, parkTurbines, teams) {
  const attrs = finding?.attributes ?? {};
  const missing = [];

  const damageTypeId = matchDamageType(attrs.damage_type, catalogs);
  if (!damageTypeId) missing.push('tipo');

  const turbineId = matchTurbine(finding?.inspectionTurbine, parkTurbines);
  if (!turbineId) missing.push('aerogenerador');

  const lengthMm = num(attrs.length_mm, attrs.length);
  const widthMm = num(attrs.width_mm, attrs.width);
  const radiusStartMm = radiusFromAttributes(attrs, finding?.inspectionTurbine?.bladeLengthM);
  const radiusEndMm = radiusStartMm != null && lengthMm != null ? radiusStartMm + lengthMm : null;

  const zone = zoneFromRadius(radiusStartMm, finding?.inspectionTurbine?.bladeLengthM);
  const side = sideFromSection(finding?.section);
  const location = zone && side ? (catalogs?.locations ?? []).find((l) => l.zone === zone && l.side === side) : null;
  if (!location) missing.push('zona');
  const bladePosition = BLADES.includes(finding?.bladePosition) ? finding.bladePosition : null;
  if (!bladePosition) missing.push('pala');

  const team = turbineId ? (teams ?? []).find((t) => (t.turbineIds ?? []).includes(turbineId)) : null;
  // Categoría 1–5 (la base no acepta otra); si no, la persona la elige.
  const rawSeverity = num(finding?.severity);
  const severity = Number.isInteger(rawSeverity) && rawSeverity >= 1 && rawSeverity <= 5 ? rawSeverity : null;
  if (severity == null) missing.push('categoria');

  return {
    item: {
      turbineId,
      bladePosition,
      locationId: location?.id ?? null,
      damageTypeId,
      severity,
      lengthMm,
      widthMm,
      radiusStartMm,
      radiusEndMm,
      teamId: team?.id ?? null,
      sourceFindingId: finding?.id ?? null,
    },
    missing,
  };
}
