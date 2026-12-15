import { describe, expect, it, vi, beforeEach } from 'vitest'

import writeExcelFile from 'write-excel-file/browser'
import {
  DETAIL_COLUMNS,
  TOTAL_COLUMNS,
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

const row = (over = {}) => ({
  id: 'r1',
  source: 'app',
  project_id: 'p1',
  started_on: '2026-03-01',
  finished_on: '2026-03-05',
  repairer: 'Ana',
  wind_farm: 'LA MESA',
  turbine: 'T01',
  damage_code: 'D-1',
  damage_type: 'Grieta',
  report_no: 'R-1',
  material_code: 'MAT-027',
  material_name: 'Resina',
  blade_category: 'A',
  quantity: 0.4,
  unit: 'kg',
  lot_serial: 'L1',
  comment: 'ok',
  recorded_at: '2026-03-05T10:00:00Z',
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
      row({ material_code: 'MAT-027', quantity: '0.0104', damage_code: 'D-1', report_no: 'R-1' }),
      row({ material_code: 'MAT-027', quantity: 0.4, damage_code: 'D-2', report_no: 'R-2' }),
      row({ material_code: 'MAT-021', material_name: 'Fibra', unit: 'm', quantity: 1 }),
    ]
    expect(totalsByMaterial(rows)).toEqual([
      { materialCode: 'MAT-021', materialName: 'Fibra', unit: 'm', total: '1', repairs: 1 },
      { materialCode: 'MAT-027', materialName: 'Resina', unit: 'kg', total: '0.4104', repairs: 2 },
    ])
  })

  it('keeps separate totals per (code, unit) and orders by code then unit', () => {
    const rows = [
      row({ material_code: 'MAT-027', unit: 'lts', quantity: 1, report_no: 'R-1' }),
      row({ material_code: 'MAT-027', unit: 'galones', quantity: 2, report_no: 'R-2' }),
      row({ material_code: 'MAT-027', unit: 'lts', quantity: 0.5, report_no: 'R-3' }),
    ]
    expect(totalsByMaterial(rows)).toEqual([
      { materialCode: 'MAT-027', materialName: 'Resina', unit: 'galones', total: '2', repairs: 1 },
      { materialCode: 'MAT-027', materialName: 'Resina', unit: 'lts', total: '1.5', repairs: 2 },
    ])
  })

  it('counts a repair once and keys excel rows (null damage_code) by report/dates/site', () => {
    const rows = [
      row({ quantity: 1 }),
      row({ quantity: 1 }),
      row({ damage_code: null, report_no: 'X', quantity: 1 }),
      row({ damage_code: null, report_no: 'X', turbine: 'T02', quantity: 1 }),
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
    expect(calls.gte).toEqual([['finished_on', '2026-01-01']])
    expect(calls.lte).toEqual([['finished_on', '2026-02-01']])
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
    expect(start.value.getDate()).toBe(1)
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
