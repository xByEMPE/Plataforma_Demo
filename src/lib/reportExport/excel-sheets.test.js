import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { buildDailyExport, buildWeeklyExport, hhmmss } from './exportModel';
import { dailySheets, weeklySheets } from './excelSheets';

const TZ = 'America/Mexico_City';
const sheet = {
  code: 'PE-0004-26', name: 'Reparación Parque Norte', clientName: 'Cliente SA', clientContactName: 'Ana Pérez',
  parkName: 'Parque Norte', serviceName: 'Reparación de palas', category: 'Pala', accessMethod: 'Cuerda',
  toolsOwnership: 'Vindgroup', supervisorName: 'Luis Soto', timeZone: TZ, progress: { done: 0, total: 64 },
};

const person = (id, name, isLeader = false) => ({ id, name, position: 'Técnico', role: 'AYUDANTE', isLeader });
const seg = (seq, kind, startedAt, endedAt, extra = {}) => ({
  seq, kind, activity: null, standbyReason: null, startedAt, endedAt, minutes: 0, bucket: 'ORDINARIA', turbine: null, ...extra,
});

// Un día de 30 min de traslado y 4 h de trabajo (+ los tramos extra que se pidan).
const dayReport = ({ date, teamId, teamName, crew, extra = [], status = 'CLOSED', totals = { travel: 30, work: 240, overtime: 0 } }) => ({
  id: `r-${teamId}-${date}`, date, status, technicianCount: crew.length, projectCode: 'PE-0004-26', projectName: sheet.name,
  timeZone: TZ, teamName, teamId, totals, crew, milestones: [], photos: [], signature: null,
  segments: [
    seg(1, 'TRASLADO', `${date}T14:00:00Z`, `${date}T14:30:00Z`, { turbine: 'T1' }),
    seg(2, 'TRABAJO', `${date}T14:30:00Z`, `${date}T18:30:00Z`, { activity: 'Reparar', turbine: 'T1' }),
    ...extra,
  ],
});

const daily = (opts) => buildDailyExport({ report: dayReport(opts), sheet });
const X = person('x', 'Xavier Díaz', true);
const Y = person('y', 'Yolanda Paz');
const Z = person('z', 'Zeta Gómez');

const week = {
  project: { code: 'PE-0004-26', name: sheet.name, timeZone: TZ }, weekStart: '2026-12-07', weekEnd: '2026-12-13',
  state: 'FIRMADA', status: { signed: true, signerName: 'Cliente Firmante', signedAt: '2026-12-14T18:00:00Z' }, teams: [],
};
const weekly = (dailies) => weeklySheets(buildWeeklyExport({ week, dailies, sheet }));

const cells = (sheets) => sheets.flatMap((s) => s.rows.flat());
const noBadCell = (sheets) => cells(sheets).forEach((c) => {
  if (typeof c === 'number') expect(Number.isFinite(c)).toBe(true);
  else if (typeof c === 'string') expect(c).not.toMatch(/undefined|NaN/);
  else expect(c).toBeNull();
});
const rowOf = (s, first) => s.rows.find((r) => r[0] === first);
const rowsAfter = (s, title, count) => { const i = s.rows.findIndex((r) => r[0] === title); return s.rows.slice(i + 1, i + 1 + count); };
const minutes = (text) => { const [h, m] = text.split(':').map(Number); return h * 60 + m; };
const totalRow = (s) => s.rows.find((r) => r[3] === 'Total:');
const grandRow = (s) => s.rows.find((r) => r[3] === 'Total Gral:' || r[3] === 'Grand total:');
const members = (s, count) => rowsAfter(s, 'Nombre completo', count);

describe('dailySheets', () => {
  const crew1 = [X];
  const crew3 = [X, Y, Z];

  it('con un solo integrante: una hoja con el nombre del equipo, ficha, cronología y totales, sin bloque por integrante', () => {
    const sheets = dailySheets(daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: crew1 }));
    expect(sheets).toHaveLength(1);
    expect(sheets[0].name).toBe('Equipo A');
    const rows = sheets[0].rows;
    expect(rows[0]).toEqual(['BITÁCORA OPERATIVA']);
    expect(rows[1]).toEqual(['Reporte diario', '08/12/2026']);
    expect(rowOf(sheets[0], 'Nombre del proyecto')).toEqual(['Nombre del proyecto', 'Reparación Parque Norte']);
    expect(rowOf(sheets[0], 'Equipo')).toEqual(['Equipo', 'Equipo A']);
    expect(rowOf(sheets[0], 'Hora inicio')).toEqual([
      'Hora inicio', 'Hora fin', 'Actividades realizadas', 'WTG', 'Tiempo traslado', 'Hrs. efectivas trabajadas', 'Hrs. extra',
    ]);
    const [travel, work] = rowsAfter(sheets[0], 'Hora inicio', 2);
    expect(travel).toEqual(['08:00:00', '08:30:00', 'Traslado', 'T1', '00:30:00', null, null]);
    expect(work).toEqual(['08:30:00', '12:30:00', 'Reparar', 'T1', null, '04:00:00', null]);
    expect(totalRow(sheets[0])).toEqual(['# técnicos', 'Técnicos: Xavier Díaz', null, 'Total:', '00:30:00', '04:00:00', '00:00:00']);
    expect(grandRow(sheets[0])).toEqual([1, null, null, 'Total Gral:', '00:30:00', '04:00:00', '00:00:00']);
    expect(rowOf(sheets[0], 'Horas por técnico')).toBeUndefined();
    noBadCell(sheets);
  });

  it('con 3 integrantes: Total Gral. = Total × 3 y el bloque por integrante suma el Total Gral.', () => {
    const [s] = dailySheets(daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: crew3 }));
    expect(totalRow(s)).toEqual(['# técnicos', 'Técnicos: Xavier Díaz, Yolanda Paz, Zeta Gómez', null, 'Total:', '00:30:00', '04:00:00', '00:00:00']);
    expect(grandRow(s)).toEqual([3, null, null, 'Total Gral:', '01:30:00', '12:00:00', '00:00:00']);
    expect(rowOf(s, '# técnicos')).toEqual(['# técnicos', 3]);
    expect(rowOf(s, 'Horas por técnico')).toEqual(['Horas por técnico']);
    expect(rowOf(s, 'Nombre completo')).toEqual(['Nombre completo', 'Traslados', 'Trabajo efectivo', 'Tiempo extra', 'Total']);
    const members = rowsAfter(s, 'Nombre completo', 3);
    expect(members.map((r) => r[0])).toEqual(['Xavier Díaz', 'Yolanda Paz', 'Zeta Gómez']);
    members.forEach((r) => expect(r.slice(1)).toEqual(['00:30:00', '04:00:00', '00:00:00', '04:30:00']));
    const grand = grandRow(s);
    [4, 5].forEach((col) => expect(members.reduce((sum, r) => sum + minutes(r[col - 3]), 0)).toBe(minutes(grand[col])));
  });

  it('reporte abierto: cronología con horas, totales «—», marca «Reporte abierto» y nunca NaN', () => {
    const sheets = dailySheets(daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: crew3, status: 'OPEN', totals: null }));
    const [s] = sheets;
    expect(rowOf(s, 'Reporte abierto')).toEqual(['Reporte abierto']);
    expect(rowOf(s, 'Sin totales')).toBeUndefined();
    expect(totalRow(s).slice(3)).toEqual(['Total:', '—', '—', '—']);
    expect(grandRow(s).slice(3)).toEqual(['Total Gral:', '—', '—', '—']);
    expect(rowsAfter(s, 'Nombre completo', 1)[0].slice(1)).toEqual(['—', '—', '—', '—']);
    noBadCell(sheets);
  });

  it('reporte incompleto: marca «Reporte incompleto» y no «Reporte abierto»; cerrado sin totales: «Sin totales»', () => {
    const [inc] = dailySheets(daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: crew3, status: 'INCOMPLETE', totals: null }));
    expect(rowOf(inc, 'Reporte incompleto')).toEqual(['Reporte incompleto']);
    expect(rowOf(inc, 'Reporte abierto')).toBeUndefined();
    expect(totalRow(inc).slice(3)).toEqual(['Total:', '—', '—', '—']);
    const [none] = dailySheets(daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: crew3, totals: null }));
    expect(rowOf(none, 'Sin totales')).toEqual(['Sin totales']);
  });

  it('día cruzado: imprime las mismas HH:MM:SS que el PDF diario y el semanal da esas cifras al minuto', () => {
    const at = (hms) => `2026-12-23T${hms}-06:00`;
    const sample = {
      ...dayReport({ date: '2026-12-23', teamId: 'A', teamName: 'Equipo A', crew: crew3, totals: { travel: 44, work: 551, overtime: 55 } }),
      segments: [
        seg(1, 'TRASLADO', at('08:18:39'), at('08:23:25')),
        seg(2, 'TRASLADO', at('08:23:25'), at('08:43:17'), { turbine: '206' }),
        seg(3, 'TRABAJO', at('08:43:17'), at('17:54:39'), { activity: 'Reparación', turbine: '206' }),
        seg(4, 'TRABAJO', at('17:54:39'), at('18:49:25'), { activity: 'Reparación', turbine: '206', bucket: 'HORAS_EXTRAS' }),
        seg(5, 'TRASLADO', at('18:49:25'), at('19:04:35')),
        seg(6, 'TRASLADO', at('19:04:35'), at('19:08:29')),
      ],
    };
    const model = buildDailyExport({ report: sample, sheet });
    const [s] = dailySheets(model);
    expect(hhmmss(model.grandTotals.travelSec)).toBe('02:11:06');
    expect(grandRow(s)).toEqual([3, null, null, 'Total Gral:', '02:11:06', '27:34:06', '02:44:18']);
    // Pie del dueño: dos renglones con las mismas celdas que el PDF diario
    expect(totalRow(s)).toEqual(['# técnicos', 'Técnicos: Xavier Díaz, Yolanda Paz, Zeta Gómez', null, 'Total:', '00:43:42', '09:11:22', '00:54:46']);
    members(s, 3).forEach((r) => expect(r.slice(1, 4)).toEqual(['00:43:42', '09:11:22', '00:54:46']));
    const [row] = buildWeeklyExport({ week, dailies: [model], sheet }).teams[0].rows;
    expect([row.travelMin, row.workMin, row.overtimeMin]).toEqual([131, 1654, 164]);
    [[row.travelMin, model.grandTotals.travelSec], [row.workMin, model.grandTotals.workSec], [row.overtimeMin, model.grandTotals.overtimeSec]]
      .forEach(([min, sec]) => expect(min).toBe(Math.round(sec / 60)));
    expect(rowsAfter(weekly([model])[0], 'Fecha', 1)[0].slice(3, 6)).toEqual(['02:11', '27:34', '02:44']);
  });

  it('el nombre de la hoja es válido aunque el equipo tenga caracteres prohibidos o sea larguísimo', () => {
    const [s] = dailySheets(daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo: Norte/Sur [A] con un nombre larguísimo de más de treinta y un caracteres', crew: crew1 }));
    expect(s.name.length).toBeLessThanOrEqual(31);
    expect(s.name).not.toMatch(/[[\]:*?/\\]/);
  });

  it('en inglés los rótulos salen traducidos', async () => {
    await act(async () => { await i18n.changeLanguage('en'); });
    try {
      const [s] = dailySheets(daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: crew3 }));
      expect(s.rows[0]).toEqual(['OPERATIONS LOG']);
      expect(rowOf(s, 'Start time')).toBeDefined();
      expect(grandRow(s)).toBeDefined();
      expect(totalRow(s)[1]).toBe('Technicians: Xavier Díaz, Yolanda Paz, Zeta Gómez');
      expect(rowOf(s, 'Hours per technician')).toBeDefined();
      expect(rowOf(s, 'Full name')).toEqual(['Full name', 'Travel', 'Effective work', 'Overtime', 'Total']);
      noBadCell([s]);
    } finally {
      await act(async () => { await i18n.changeLanguage('es'); });
    }
  });
});

afterEach(async () => { await act(async () => { await i18n.changeLanguage('es'); }); });

describe('weeklySheets', () => {
  const relevo = [
    daily({ date: '2026-12-07', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }),
    daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }),
    daily({ date: '2026-12-09', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }),
    daily({ date: '2026-12-10', teamId: 'A', teamName: 'Equipo A', crew: [Y, Z] }),
    daily({ date: '2026-12-11', teamId: 'A', teamName: 'Equipo A', crew: [Y, Z] }),
  ];
  const HEAD = ['Fecha', 'WTGs', 'Técnicos', 'Traslados', 'Trabajo efectivo', 'Tiempo extra', 'Standby por cliente', 'Standby por clima'];

  it('un equipo con relevo: una sola hoja, concentrado, totales y bloque por integrante con sus días', () => {
    const sheets = weekly(relevo);
    expect(sheets.map((s) => s.name)).toEqual(['Equipo A']);
    const [s] = sheets;
    expect(s.rows[0]).toEqual(['VINDGROUP · CONTROL OPERATIVO']);
    expect(s.rows[1]).toEqual(['Reporte semanal · 07/12/2026 — 13/12/2026']);
    expect(rowOf(s, 'Equipo')).toEqual(['Equipo', 'Equipo A']);
    expect(rowOf(s, 'Fecha')).toEqual(HEAD);
    expect(rowsAfter(s, 'Fecha', 1)[0]).toEqual(['07/12/2026', 'T1', 2, '01:00', '08:00', '00:00', '00:00', '00:00']);
    const totals = rowOf(s, 'Totales semanales');
    expect(totals).toEqual(['Totales semanales', null, null, '05:00', '40:00', '00:00', '00:00', '00:00']);
    expect(rowOf(s, 'Horas por técnico')).toEqual(['Horas por técnico']);
    const header = rowOf(s, 'Nombre completo');
    expect(header).toEqual(['Nombre completo', 'Días que estuvo', ...HEAD.slice(3), 'Total']);
    const members = rowsAfter(s, 'Nombre completo', 3);
    expect(members.map((r) => r[0])).toEqual(['Xavier Díaz', 'Yolanda Paz', 'Zeta Gómez']);
    expect(members[0][1]).toBe('07/12, 08/12, 09/12');
    expect(members[1][1]).toBe('10/12, 11/12');
    expect(members[2][1]).toBe('07/12, 08/12, 09/12, 10/12, 11/12');
    expect(members[0].slice(2)).toEqual(['01:30', '12:00', '00:00', '00:00', '00:00', '13:30']);
    // La suma de los integrantes es el total del equipo, columna por columna.
    [2, 3, 4, 5, 6].forEach((col) => {
      expect(members.reduce((sum, r) => sum + minutes(r[col]), 0)).toBe(minutes(totals[col + 1]));
    });
    expect(members.reduce((sum, r) => sum + minutes(r[7]), 0)).toBe(minutes(totals[3]) + minutes(totals[4]) + minutes(totals[5]));
    noBadCell(sheets);
  });

  it('con un solo integrante no hay bloque «Horas por técnico»', () => {
    const sheets = weekly([daily({ date: '2026-12-07', teamId: 'A', teamName: 'Equipo A', crew: [X] })]);
    expect(sheets).toHaveLength(1);
    expect(rowOf(sheets[0], 'Horas por técnico')).toBeUndefined();
    expect(rowOf(sheets[0], 'Nombre completo')).toBeUndefined();
  });

  it('con 2+ equipos: «Concentrado» primero, con el total del proyecto por día, y una hoja por equipo', () => {
    const b = daily({
      date: '2026-12-08', teamId: 'B', teamName: 'Equipo B', crew: [person('w', 'Wendy Ortiz', true)],
    });
    const sheets = weekly([...relevo, b]);
    expect(sheets.map((s) => s.name)).toEqual(['Concentrado', 'Equipo A', 'Equipo B']);
    const [all, , teamB] = sheets;
    expect(rowOf(all, 'Fecha')).toEqual(HEAD);
    const day8 = all.rows.find((r) => r[0] === '08/12/2026');
    expect(day8).toEqual(['08/12/2026', 'T1', 3, '01:30', '12:00', '00:00', '00:00', '00:00']);
    expect(rowOf(all, 'Totales semanales')).toEqual(['Totales semanales', null, null, '05:30', '44:00', '00:00', '00:00', '00:00']);
    expect(rowOf(teamB, 'Horas por técnico')).toBeUndefined();
    noBadCell(sheets);
  });

  it('«Standby otros» aparece solo cuando hay minutos de standby por otros motivos', () => {
    expect(rowOf(weekly(relevo)[0], 'Fecha')).toEqual(HEAD);
    const material = seg(3, 'STANDBY', '2026-12-08T18:30:00Z', '2026-12-08T19:30:00Z', { standbyReason: 'MATERIAL' });
    const withOther = weekly([daily({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: [X, Z], extra: [material] })]);
    const [s] = withOther;
    expect(rowOf(s, 'Fecha')).toEqual([...HEAD, 'Standby otros']);
    expect(rowOf(s, 'Totales semanales')).toEqual(['Totales semanales', null, null, '01:00', '08:00', '00:00', '00:00', '00:00', '02:00']);
    expect(rowOf(s, 'Nombre completo')).toEqual(['Nombre completo', 'Días que estuvo', ...HEAD.slice(3), 'Standby otros', 'Total']);
    // El total del técnico suma todas las columnas de su fila: 00:30 + 04:00 + 01:00 de standby otros
    rowsAfter(s, 'Nombre completo', 2).forEach((r) => expect(r.slice(2)).toEqual(['00:30', '04:00', '00:00', '00:00', '00:00', '01:00', '05:30']));
    noBadCell(withOther);
  });

  it('dos equipos con el mismo nombre dan hojas distintas', () => {
    const twin = daily({ date: '2026-12-09', teamId: 'C', teamName: 'Equipo A', crew: [person('q', 'Quino Ruiz', true)] });
    const sheets = weekly([...relevo, twin]);
    const names = sheets.map((s) => s.name);
    expect(names).toHaveLength(3);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3);
    expect(names).toContain('Equipo A (2)');
  });

  it('un día abierto muestra «—», no suma y deja la nota de días sin totales bajo los totales', () => {
    const open = daily({ date: '2026-12-11', teamId: 'A', teamName: 'Equipo A', crew: [X, Z], status: 'OPEN', totals: null });
    const sheets = weekly([daily({ date: '2026-12-10', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }), open]);
    const [s] = sheets;
    expect(s.rows.find((r) => r[0] === '11/12/2026')).toEqual(['11/12/2026', 'T1', 2, '—', '—', '—', '—', '—']);
    const i = s.rows.findIndex((r) => r[0] === 'Totales semanales');
    expect(s.rows[i + 1]).toEqual(['1 día sin totales']);
    expect(rowOf(s, 'Totales semanales').slice(3, 5)).toEqual(['01:00', '08:00']);
    expect(rowOf(s, 'Nombre completo')).toBeDefined();
    noBadCell(sheets);
  });

  it('varios días pendientes (abiertos, incompletos o sin totales) usan «{{n}} día(s) sin totales»', () => {
    const open = daily({ date: '2026-12-10', teamId: 'A', teamName: 'Equipo A', crew: [X, Z], status: 'OPEN', totals: null });
    const incomplete = daily({ date: '2026-12-11', teamId: 'A', teamName: 'Equipo A', crew: [X, Z], status: 'INCOMPLETE', totals: null });
    const [s] = weekly([open, incomplete]);
    expect(s.rows.some((r) => r[0] === '2 día(s) sin totales')).toBe(true);
    expect(JSON.stringify(s.rows)).not.toContain('reporte abierto');
  });

  it('sin días pendientes no hay nota; sin reportes sale una hoja «Concentrado» con la ficha', () => {
    expect(JSON.stringify(weekly(relevo))).not.toContain('sin totales');
    const empty = weekly([]);
    expect(empty.map((s) => s.name)).toEqual(['Concentrado']);
    noBadCell(empty);
  });

  it('semana sin firmar lleva la marca «Sin firma del cliente»', () => {
    const unsigned = weeklySheets(buildWeeklyExport({ week: { ...week, status: { signed: false } }, dailies: relevo, sheet }));
    expect(rowOf(unsigned[0], 'Sin firma del cliente')).toEqual(['Sin firma del cliente']);
    expect(rowOf(weekly(relevo)[0], 'Sin firma del cliente')).toBeUndefined();
    expect(rowOf(unsigned[0], 'Firma del cliente')).toBeUndefined();
  });

  it('semana firmada muestra «Firma del cliente» con firmante y fecha, después de las filas del proyecto, en cada hoja', () => {
    const b = daily({ date: '2026-12-08', teamId: 'B', teamName: 'Equipo B', crew: [person('w', 'Wendy Ortiz', true)] });
    const sheets = weekly([...relevo, b]);
    sheets.forEach((s) => {
      expect(rowOf(s, 'Firma del cliente')).toEqual(['Firma del cliente', 'Cliente Firmante · 14/12/2026']);
      expect(s.rows.findIndex((r) => r[0] === 'Firma del cliente')).toBeGreaterThan(s.rows.findIndex((r) => r[0] === 'Jefe de equipo'));
    });
  });

  it('en inglés los encabezados y la nota salen traducidos', async () => {
    await act(async () => { await i18n.changeLanguage('en'); });
    const open = daily({ date: '2026-12-11', teamId: 'A', teamName: 'Equipo A', crew: [X, Z], status: 'OPEN', totals: null });
    const sheets = weekly([daily({ date: '2026-12-10', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }), open]);
    const [s] = sheets;
    expect(rowOf(s, 'Date')).toEqual(['Date', 'WTGs', 'Technicians', 'Travel', 'Effective work', 'Overtime', 'Standby by client', 'Standby by weather']);
    expect(rowOf(s, 'Full name')).toEqual(['Full name', 'Days present', 'Travel', 'Effective work', 'Overtime', 'Standby by client', 'Standby by weather', 'Total']);
    expect(rowOf(s, 'Weekly totals')).toBeDefined();
    expect(s.rows.some((r) => r[0] === '1 day without totals')).toBe(true);
    expect(rowOf(s, 'Client signature')).toEqual(['Client signature', 'Cliente Firmante · 14/12/2026']);
    noBadCell(sheets);
  });
});

describe('writeExcel', () => {
  it('importa la librería al llamarse y le entrega las hojas con su nombre y el archivo', async () => {
    const toFile = vi.fn().mockResolvedValue(undefined);
    const writeXlsxFile = vi.fn(() => ({ toFile }));
    vi.resetModules();
    vi.doMock('write-excel-file/browser', () => ({ default: writeXlsxFile }));
    const { writeExcel } = await import('./writeExcel');
    await writeExcel([
      { name: 'Equipo A', rows: [['Título'], ['Fecha', 'Horas'], ['07/12/2026', '08:00'], ['Cantidad', 3, null]], bold: [0, 1] },
      { name: 'Equipo B', rows: [['x']] },
    ], 'Reporte semanal PE-0004-26 2026-12-07');
    expect(writeXlsxFile).toHaveBeenCalledTimes(1);
    const [book] = writeXlsxFile.mock.calls[0];
    expect(book.map((s) => s.sheet)).toEqual(['Equipo A', 'Equipo B']);
    expect(book[0].data[0][0]).toMatchObject({ value: 'Título', type: String, fontWeight: 'bold' });
    expect(book[0].data[2][1]).toMatchObject({ value: '08:00', type: String });
    expect(book[0].data[2][1].fontWeight).toBeUndefined();
    expect(book[0].data[3][1]).toMatchObject({ value: 3, type: Number });
    expect(book[0].data[3][2]).toBeNull();
    expect(book[0].columns).toHaveLength(3);
    expect(toFile).toHaveBeenCalledWith('Reporte semanal PE-0004-26 2026-12-07.xlsx');
    vi.doUnmock('write-excel-file/browser');
  });
});
