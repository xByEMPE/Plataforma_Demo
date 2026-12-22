import { describe, expect, it, vi, beforeEach } from 'vitest'

import writeExcelFile from 'write-excel-file/browser'
import {
  DETAIL_COLUMNS,
  TOTAL_COLUMNS,
  detailRow,
  exportConsumptionExcel,
  exportWorkbook,
  fetchConsumptions,
  formatIsoDate,
  totalsByMaterial,
} from './materialConsumption'

vi.mock('write-excel-file/browser', () => {
  const toFile = vi.fn().mockResolvedValue(undefined)
  const writeExcelFile = vi.fn(() => ({ toFile }))
  writeExcelFile.toFile = toFile
  return { default: writeExcelFile }
})

// exportConsumptionExcel consulta con el cliente de la app: se delega a un cliente falso por prueba.
const clientRef = vi.hoisted(() => ({ current: null }))
vi.mock('@/lib/supabase', () => ({
  supabase: { from: (...args) => clientRef.current.from(...args) },
}))

const row = (over = {}) => ({
  id: 'r1',
  recorded_on: '2026-03-05',
  iso_year: 2026,
  iso_week: 10,
  project_id: 'p1',
  project_code: 'PE-0001-26',
  team_name: 'Equipo demo',
  repairer: 'Ana',
  wind_farm: 'LA MESA',
  turbine: 'T01',
  damage_id: 'D-1',
  damage_type: 'Grieta',
  report_no: 'R-1',
  material_code: 'MAT-027',
  material_name: 'Resina',
  blade_category: 'A',
  quantity: 0.4,
  unit: 'kg',
  lot_serial: 'L1',
  comment: 'ok',
  ...over,
})

function fakeSupabase(pages) {
  const calls = { eq: [], ilike: [], gte: [], lte: [], range: [], order: [] }
  let i = 0
  const q = {}
  q.select = vi.fn(() => q)
  q.order = vi.fn((...a) => { calls.order.push(a); return q })
  q.eq = vi.fn((...a) => { calls.eq.push(a); return q })
  q.ilike = vi.fn((...a) => { calls.ilike.push(a); return q })
  q.gte = vi.fn((...a) => { calls.gte.push(a); return q })
  q.lte = vi.fn((...a) => { calls.lte.push(a); return q })
  q.range = vi.fn((...a) => {
    calls.range.push(a)
    return Promise.resolve({ data: pages[i++] ?? [], error: null })
  })
  const client = { from: vi.fn(() => q) }
  return { client, calls, q }
}

describe('totalsByMaterial', () => {
  it('sums exactly', () => {
    const rows = [
      row({ material_code: 'MAT-027', quantity: '0.0104', damage_id: 'D-1', report_no: 'R-1' }),
      row({ material_code: 'MAT-027', quantity: 0.4, damage_id: 'D-2', report_no: 'R-2' }),
      row({ material_code: 'MAT-021', material_name: 'Fibra', unit: 'm', quantity: 1 }),
    ]
    expect(totalsByMaterial(rows)).toEqual([
      { materialCode: 'MAT-021', materialName: 'Fibra', unit: 'm', total: '1', repairs: 1 },
      { materialCode: 'MAT-027', materialName: 'Resina', unit: 'kg', total: '0.4104', repairs: 2 },
    ])
  })

  it('keeps separate totals per (code, unit) and orders by code then unit', () => {
    const rows = [
      row({ material_code: 'MAT-027', unit: 'lts', quantity: 1, report_no: 'R-1', damage_id: 'D-1' }),
      row({ material_code: 'MAT-027', unit: 'galones', quantity: 2, report_no: 'R-2', damage_id: 'D-2' }),
      row({ material_code: 'MAT-027', unit: 'lts', quantity: 0.5, report_no: 'R-3', damage_id: 'D-3' }),
    ]
    expect(totalsByMaterial(rows)).toEqual([
      { materialCode: 'MAT-027', materialName: 'Resina', unit: 'galones', total: '2', repairs: 1 },
      { materialCode: 'MAT-027', materialName: 'Resina', unit: 'lts', total: '1.5', repairs: 2 },
    ])
  })

  it('counts a repair once by damage_id and keys rows without damage by report/site', () => {
    const rows = [
      row({ quantity: 1 }),
      row({ quantity: 1 }),
      row({ damage_id: null, report_no: 'X', quantity: 1 }),
      row({ damage_id: null, report_no: 'X', turbine: 'T02', quantity: 1 }),
    ]
    expect(totalsByMaterial(rows)[0].repairs).toBe(3)
  })
})

describe('formatIsoDate', () => {
  it('formats ISO dates as dd/mm/yyyy and passes through other values', () => {
    expect(formatIsoDate('2026-03-05')).toBe('05/03/2026')
    expect(formatIsoDate('2026-03-05T10:00:00Z')).toBe('05/03/2026')
    expect(formatIsoDate(null)).toBe('')
    expect(formatIsoDate('n/a')).toBe('n/a')
  })
})

describe('fetchConsumptions', () => {
  it('pages past 1000', async () => {
    const mk = (n) => Array.from({ length: n }, () => row())
    const { client, calls } = fakeSupabase([mk(1000), mk(1000), mk(3)])
    const rows = await fetchConsumptions(client, {})
    expect(rows).toHaveLength(2003)
    expect(calls.range).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('applies filters and ignores empty ones', async () => {
    const { client, calls } = fakeSupabase([[]])
    await fetchConsumptions(client, {
      windFarm: 'LA MESA', from: '2026-01-01', to: '2026-02-01',
      turbine: '', repairer: undefined, materialCode: 'MAT-1', bladeCategory: 'A',
    })
    expect(client.from).toHaveBeenCalledWith('repair_material_consumption_v')
    expect(calls.eq).toHaveLength(0)
    expect(calls.ilike).toHaveLength(3)
    expect(calls.ilike).toEqual(expect.arrayContaining([
      ['wind_farm', '%LA MESA%'], ['material_code', 'MAT-1'], ['blade_category', '%A%'],
    ]))
    expect(calls.gte).toEqual([['recorded_on', '2026-01-01']])
    expect(calls.lte).toEqual([['recorded_on', '2026-02-01']])
  })

  it('filters by recorded_on range and project, ordered by recorded_on desc, material_code, id', async () => {
    const { client, calls } = fakeSupabase([[]])
    await fetchConsumptions(client, { from: '2026-12-21', to: '2026-12-27', projectId: 'p1' })
    expect(calls.gte).toContainEqual(['recorded_on', '2026-12-21'])
    expect(calls.lte).toContainEqual(['recorded_on', '2026-12-27'])
    expect(calls.eq).toContainEqual(['project_id', 'p1'])
    expect(calls.order).toEqual([
      ['recorded_on', { ascending: false }],
      ['material_code', { ascending: true }],
      ['id', { ascending: true }],
    ])
  })

  it('matches turbine and material code exactly but case-insensitively, trimming values', async () => {
    const { client, calls } = fakeSupabase([[]])
    await fetchConsumptions(client, { turbine: '  t01 ', materialCode: 'mat-027' })
    expect(calls.ilike).toEqual(expect.arrayContaining([['turbine', 't01'], ['material_code', 'mat-027']]))
    expect(calls.ilike).toHaveLength(2)
  })

  it('matches partial text and escapes LIKE wildcards', async () => {
    const { client, calls } = fakeSupabase([[]])
    await fetchConsumptions(client, { repairer: ' 50%_x ', windFarm: 'a\\b', turbine: '1_%' })
    expect(calls.ilike).toEqual(expect.arrayContaining([
      ['repairer', '%50\\%\\_x%'], ['wind_farm', '%a\\\\b%'], ['turbine', '1\\_\\%'],
    ]))
  })

  it('throws on a supabase error', async () => {
    const { client, q } = fakeSupabase([])
    q.range.mockResolvedValueOnce({ data: null, error: new Error('boom') })
    await expect(fetchConsumptions(client, {})).rejects.toThrow('boom')
  })
})

describe('DETAIL_COLUMNS y detailRow', () => {
  it('encabezados exactos del formato CONSUMO_REPARACION y, al final, Proyecto y Equipo', () => {
    expect(DETAIL_COLUMNS).toEqual([
      'Fecha', 'Semana', 'Año', 'Reparador', 'Parque Eólico', 'Turbina', 'Tipo de Daño', 'N° Informe', 'ID',
      'Consumo Reparacion', 'Unidad', 'Descripcion', 'Comentarios', 'Lote/Serie', 'Proyecto', 'Equipo',
    ])
  })

  it('las 14 columnas de la hoja de Almacén no cambian de lugar', () => {
    expect(DETAIL_COLUMNS.slice(0, 14)).toEqual([
      'Fecha', 'Semana', 'Año', 'Reparador', 'Parque Eólico', 'Turbina', 'Tipo de Daño', 'N° Informe', 'ID',
      'Consumo Reparacion', 'Unidad', 'Descripcion', 'Comentarios', 'Lote/Serie',
    ])
  })

  it('Proyecto es el código del proyecto y Equipo el de la vista («Sin equipo» si no hay)', () => {
    const cells = detailRow(row({ project_code: 'PE-0002-26', team_name: 'Sin equipo' }))
    expect(cells[DETAIL_COLUMNS.indexOf('Proyecto')]).toEqual({ value: 'PE-0002-26', type: String })
    expect(cells[DETAIL_COLUMNS.indexOf('Equipo')]).toEqual({ value: 'Sin equipo', type: String })
  })

  it('detailRow sigue el orden de las columnas', () => {
    const cells = detailRow(row({ recorded_on: '2026-12-31', iso_week: 53, iso_year: 2026, quantity: '1.5' }))
    expect(cells).toHaveLength(DETAIL_COLUMNS.length)
    const [fecha, ...rest] = cells
    expect(fecha.type).toBe(Date)
    expect([fecha.value.getFullYear(), fecha.value.getMonth(), fecha.value.getDate()]).toEqual([2026, 11, 31])
    expect(fecha.format).toBe('dd/mm/yyyy')
    expect(rest.map((c) => c.value)).toEqual([
      53, 2026, 'Ana', 'LA MESA', 'T01', 'Grieta', 'R-1', 'MAT-027', 1.5, 'kg', 'Resina', 'ok', 'L1', 'PE-0001-26', 'Equipo demo',
    ])
    expect(rest[0].type).toBe(Number)
    expect(rest[1].type).toBe(Number)
    expect(rest[8].type).toBe(Number)
  })
})

describe('exportConsumptionExcel', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('consulta el rango y el proyecto y nombra el libro con el rango', async () => {
    const fake = fakeSupabase([[row()]])
    clientRef.current = fake.client
    await exportConsumptionExcel({ from: '2026-12-21', to: '2026-12-27', projectId: 'p1' })
    expect(fake.calls.gte).toContainEqual(['recorded_on', '2026-12-21'])
    expect(fake.calls.lte).toContainEqual(['recorded_on', '2026-12-27'])
    expect(fake.calls.eq).toContainEqual(['project_id', 'p1'])
    const [data] = writeExcelFile.mock.calls[0]
    expect(data).toHaveLength(2)
    expect(writeExcelFile.toFile).toHaveBeenCalledWith('consumo-materiales-2026-12-21-a-2026-12-27.xlsx')
  })

  it('un rango de varias semanas y sin proyecto: todo el rango, todos los proyectos', async () => {
    const fake = fakeSupabase([[row(), row({ project_code: 'PE-0002-26' })]])
    clientRef.current = fake.client
    await exportConsumptionExcel({ from: '2026-12-14', to: '2027-01-03', projectId: undefined })
    expect(fake.calls.gte).toEqual([['recorded_on', '2026-12-14']])
    expect(fake.calls.lte).toEqual([['recorded_on', '2027-01-03']])
    expect(fake.calls.eq).toEqual([])
    const [data] = writeExcelFile.mock.calls[0]
    expect(data.slice(1).map((cells) => cells[DETAIL_COLUMNS.indexOf('Proyecto')].value)).toEqual(['PE-0001-26', 'PE-0002-26'])
    expect(writeExcelFile.toFile).toHaveBeenCalledWith('consumo-materiales-2026-12-14-a-2027-01-03.xlsx')
  })

  it('sin filas escribe solo la fila de encabezados', async () => {
    clientRef.current = fakeSupabase([[]]).client
    await exportConsumptionExcel({ from: '2026-12-21', to: '2026-12-27' })
    const [data] = writeExcelFile.mock.calls[0]
    expect(data).toHaveLength(1)
    expect(data[0].map((c) => c.value)).toEqual(DETAIL_COLUMNS)
  })

  it('un error de la consulta rechaza sin escribir', async () => {
    const fake = fakeSupabase([])
    fake.q.range.mockResolvedValueOnce({ data: null, error: new Error('boom') })
    clientRef.current = fake.client
    await expect(exportConsumptionExcel({ from: '2026-12-21', to: '2026-12-27' })).rejects.toThrow('boom')
    expect(writeExcelFile).not.toHaveBeenCalled()
  })
})

describe('exportWorkbook', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('detail columns', async () => {
    await exportWorkbook({ kind: 'detalle', rows: [row({ quantity: '0.4000' })] })
    const [data] = writeExcelFile.mock.calls[0]
    expect(data[0].map((c) => c.value ?? c)).toEqual(DETAIL_COLUMNS)
    const cells = data[1]
    const qty = cells[DETAIL_COLUMNS.indexOf('Consumo Reparacion')]
    expect(qty.type).toBe(Number)
    expect(qty.value).toBe(0.4)
    const start = cells[0]
    expect(start.type).toBe(Date)
    expect(start.value.getFullYear()).toBe(2026)
    expect(start.value.getMonth()).toBe(2)
    expect(start.value.getDate()).toBe(5)
    expect(start.format).toBe('dd/mm/yyyy')
    expect(cells[DETAIL_COLUMNS.indexOf('ID')].value).toBe('MAT-027')
    expect(writeExcelFile.toFile).toHaveBeenCalledWith(
      expect.stringMatching(/^consumo-materiales-detalle-\d{4}-\d{2}-\d{2}\.xlsx$/),
    )
  })

  it('totals', async () => {
    await exportWorkbook({ kind: 'totales', rows: [row({ quantity: 2 })] })
    const [data] = writeExcelFile.mock.calls[0]
    expect(data[0].map((c) => c.value ?? c)).toEqual(TOTAL_COLUMNS)
    expect(data[1][3].type).toBe(Number)
    expect(data[1][3].value).toBe(2)
    expect(writeExcelFile.toFile).toHaveBeenCalledWith(
      expect.stringMatching(/^consumo-materiales-totales-/),
    )
  })
})
