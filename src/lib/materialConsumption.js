import writeXlsxFile from 'write-excel-file/browser'
import { supabase } from '@/lib/supabase'

const VIEW = 'repair_material_consumption_v'
const PAGE_SIZE = 1000
const SCALE = 10000
const DATE_FORMAT = 'dd/mm/yyyy'

// Formato de la hoja CONSUMO_REPARACION de Almacén (orden exacto). Las 14 primeras son las de la hoja; Proyecto y Equipo van
// al final para distinguir proyectos y equipos en un libro de varios proyectos sin mover las columnas de Almacén.
export const DETAIL_COLUMNS = [
  'Fecha',
  'Semana',
  'Año',
  'Reparador',
  'Parque Eólico',
  'Turbina',
  'Tipo de Daño',
  'N° Informe',
  'ID',
  'Consumo Reparacion',
  'Unidad',
  'Descripcion',
  'Comentarios',
  'Lote/Serie',
  'Proyecto',
  'Equipo',
]

export const TOTAL_COLUMNS = ['ID', 'Descripcion', 'Unidad', 'Total consumido', 'Reparaciones']

// [filter key, column, partial match?]. Partial: contains; otherwise exact. Both are case-insensitive.
const TEXT_FILTERS = [
  ['windFarm', 'wind_farm', true],
  ['turbine', 'turbine', false],
  ['repairer', 'repairer', true],
  ['materialCode', 'material_code', false],
  ['bladeCategory', 'blade_category', true],
]

const hasValue = (v) => v !== undefined && v !== null && v !== ''

// Escape LIKE wildcards so user input is matched literally.
const esc = (value) => value.replace(/[\\%_]/g, '\\$&')

function applyFilters(query, filters) {
  let q = query
  if (hasValue(filters.from)) q = q.gte('recorded_on', filters.from)
  if (hasValue(filters.to)) q = q.lte('recorded_on', filters.to)
  if (hasValue(filters.projectId)) q = q.eq('project_id', filters.projectId)
  for (const [key, column, partial] of TEXT_FILTERS) {
    const value = hasValue(filters[key]) ? String(filters[key]).trim() : ''
    if (value === '') continue
    q = q.ilike(column, partial ? `%${esc(value)}%` : esc(value))
  }
  return q
}

export async function fetchConsumptions(supabase, filters = {}) {
  const all = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const query = applyFilters(supabase.from(VIEW).select('*'), filters)
      .order('recorded_on', { ascending: false })
      .order('material_code', { ascending: true })
      .order('id', { ascending: true })
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    const page = data ?? []
    all.push(...page)
    if (page.length < PAGE_SIZE) break
  }
  return all
}

const toUnits = (q) => Math.round(Number(q) * SCALE)

function formatUnits(units) {
  const sign = units < 0 ? '-' : ''
  const abs = Math.abs(units)
  const whole = Math.trunc(abs / SCALE)
  const frac = String(abs % SCALE).padStart(4, '0').replace(/0+$/, '')
  return `${sign}${whole}${frac ? `.${frac}` : ''}`
}

// Una reparación es un daño; sin daño, se identifica por informe y sitio.
const repairKey = (r) =>
  r.damage_id ? `d|${r.damage_id}` : ['r', r.report_no, r.wind_farm, r.turbine].join('|')

export function totalsByMaterial(rows) {
  // One totals row per (code, unit): a unit change must not merge quantities of different units.
  const byCode = new Map()
  for (const r of rows) {
    const mapKey = `${r.material_code}\u0000${r.unit ?? ''}`
    let acc = byCode.get(mapKey)
    if (!acc) {
      acc = {
        materialCode: r.material_code,
        materialName: r.material_name,
        unit: r.unit,
        units: 0,
        keys: new Set(),
      }
      byCode.set(mapKey, acc)
    }
    acc.units += toUnits(r.quantity)
    acc.keys.add(repairKey(r))
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  return [...byCode.values()]
    .sort((a, b) => cmp(a.materialCode, b.materialCode) || cmp(a.unit ?? '', b.unit ?? ''))
    .map(({ materialCode, materialName, unit, units, keys }) => ({
      materialCode,
      materialName,
      unit,
      total: formatUnits(units),
      repairs: keys.size,
    }))
}

// 'YYYY-MM-DD' -> local-midnight Date, so the day does not shift with the timezone.
function parseLocalDate(value) {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value))
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

// 'YYYY-MM-DD' -> 'dd/mm/yyyy' for on-screen tables (pure string, no timezone shift). Unparseable values pass through.
export function formatIsoDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (value ?? '')
}

const text = (v) => ({ value: v == null ? '' : String(v), type: String })
const dateCell = (v) => {
  const d = parseLocalDate(v)
  return d ? { value: d, type: Date, format: DATE_FORMAT } : { value: '', type: String }
}
const numberCell = (v) => ({ value: Number(v), type: Number })

const intCell = (v) => (v == null || v === '' ? { value: '', type: String } : numberCell(v))

/** Celdas de un consumo en el orden de DETAIL_COLUMNS. */
export function detailRow(r) {
  return [
    dateCell(r.recorded_on),
    intCell(r.iso_week),
    intCell(r.iso_year),
    text(r.repairer),
    text(r.wind_farm),
    text(r.turbine),
    text(r.damage_type),
    text(r.report_no),
    text(r.material_code),
    numberCell(r.quantity),
    text(r.unit),
    text(r.material_name),
    text(r.comment),
    text(r.lot_serial),
    text(r.project_code),
    // La vista ya da «Sin equipo» cuando el técnico no tiene equipo en el proyecto.
    text(r.team_name),
  ]
}

function totalsRow(t) {
  return [
    text(t.materialCode),
    text(t.materialName),
    text(t.unit),
    numberCell(t.total),
    { value: t.repairs, type: Number },
  ]
}

const pad = (n) => String(n).padStart(2, '0')

function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

async function writeBook(headers, body, fileName) {
  const data = [headers.map((value) => ({ value, type: String, fontWeight: 'bold' })), ...body]
  const columns = headers.map(() => ({ width: 18 }))
  await writeXlsxFile(data, { columns }).toFile(fileName)
}

export async function exportWorkbook({ kind, rows }) {
  const isDetail = kind === 'detalle'
  const headers = isDetail ? DETAIL_COLUMNS : TOTAL_COLUMNS
  const body = isDetail ? rows.map(detailRow) : totalsByMaterial(rows).map(totalsRow)
  await writeBook(headers, body, `consumo-materiales-${kind}-${todayIso()}.xlsx`)
}

/**
 * Consumo de campo del rango [from, to] (fecha local de captura), opcionalmente de un proyecto, en el formato de la hoja
 * CONSUMO_REPARACION. Sin consumos descarga un libro con solo los encabezados.
 * @param {{ from: string, to: string, projectId?: string }} params fechas 'YYYY-MM-DD'
 */
export async function exportConsumptionExcel({ from, to, projectId }) {
  const rows = await fetchConsumptions(supabase, { from, to, projectId })
  await writeBook(DETAIL_COLUMNS, rows.map(detailRow), `consumo-materiales-${from}-a-${to}.xlsx`)
}
