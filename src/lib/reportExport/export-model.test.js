import { describe, it, expect, afterEach } from 'vitest';
import { act } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { hhmm, hhmmss, safeFileName, sheetName, buildDailyExport, buildWeeklyExport } from './exportModel';
import { EXPORT_TEXTS } from './exportTexts';

const TZ = 'America/Mexico_City'; // UTC-6 en diciembre
const at = (hms) => `2026-12-23T${hms}-06:00`;

const sheet = {
  code: 'PE-0004-26', name: 'Reparación Parque Norte', clientName: 'Cliente SA', clientContactName: 'Ana Pérez',
  parkName: 'Parque Norte', serviceName: 'Reparación de palas', category: 'Pala', accessMethod: 'Cuerda',
  toolsOwnership: 'Vindgroup', supervisorName: 'Luis Soto', timeZone: TZ, progress: { done: 0, total: 64, worked: 2 },
};

const seg = (seq, kind, from, to, extra = {}) => ({
  seq, kind, activity: null, standbyReason: null, startedAt: at(from), endedAt: at(to), minutes: 0, bucket: 'ORDINARIA', turbine: null, ...extra,
});

const crew3 = [
  { id: 'a', name: 'Carlos Ruiz', position: 'Técnico', role: 'PRINCIPAL', isLeader: false },
  { id: 'b', name: 'Beto Lima', position: 'Técnico', role: 'AYUDANTE', isLeader: true },
  { id: 'c', name: 'Dora Vela', position: 'Técnico', role: 'AYUDANTE', isLeader: false },
];

// Caso del ejemplo entregado: 3 técnicos.
const sampleReport = () => ({
  id: 'r1', date: '2026-12-23', status: 'CLOSED', technicianCount: 3, projectCode: 'PE-0004-26', projectName: 'Reparación Parque Norte',
  timeZone: TZ, teamName: 'Equipo A', teamId: 't-a', totals: { travel: 44, work: 551, overtime: 55 },
  crew: crew3,
  milestones: [{ id: 'm1', code: 'LLEGADA_TORRE', at: at('08:43:17'), standbyReason: null, turbine: '206' }],
  segments: [
    seg(1, 'TRASLADO', '08:18:39', '08:23:25'),
    seg(2, 'TRASLADO', '08:23:25', '08:43:17', { turbine: '206' }),
    seg(3, 'TRABAJO', '08:43:17', '17:54:39', { activity: 'Reparación de borde de ataque', turbine: '206', bucket: 'ORDINARIA' }),
    seg(4, 'TRABAJO', '17:54:39', '18:49:25', { activity: 'Reparación de borde de ataque', turbine: '206', bucket: 'HORAS_EXTRAS' }),
    seg(5, 'TRASLADO', '18:49:25', '19:04:35'),
    seg(6, 'TRASLADO', '19:04:35', '19:08:29'),
  ],
  photos: [
    { id: 'p1', url: 'https://x/p1.jpg', watermark: null, milestone: 'LLEGADA_TORRE', at: at('08:43:17') },
    { id: 'p2', url: null, watermark: null, milestone: null, comment: 'Detalle de la grieta', at: at('09:00:00') },
    { id: 'p3', url: 'https://x/p3.jpg', watermark: null, milestone: null, at: at('09:10:00') },
  ],
  signature: { name: 'Marta Gil', role: 'ENCARGADO_PARQUE', at: '2026-12-24T02:00:00+00:00', unsyncedItems: 0, url: 'https://x/sig.png' },
});

const noNaN = (value, path = 'modelo') => {
  if (typeof value === 'number') expect(Number.isNaN(value), `${path} es NaN`).toBe(false);
  else if (typeof value === 'string') expect(value, `${path} contiene undefined/NaN`).not.toMatch(/undefined|NaN/);
  else if (Array.isArray(value)) value.forEach((v, i) => noNaN(v, `${path}[${i}]`));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => noNaN(v, `${path}.${k}`));
};

describe('formatos de hora', () => {
  it('hhmm y hhmmss pasan de 24 horas y usan «—» sin dato', () => {
    expect(hhmm(6601)).toBe('110:01');
    expect(hhmm(0)).toBe('00:00');
    expect(hhmm(null)).toBe('—');
    expect(hhmm(Number.NaN)).toBe('—');
    expect(hhmmss(99246)).toBe('27:34:06');
    expect(hhmmss(2622)).toBe('00:43:42');
    expect(hhmmss(null)).toBe('—');
    expect(hhmmss(undefined)).toBe('—');
  });
});

describe('nombres de archivo y de hoja', () => {
  it('safeFileName quita los caracteres prohibidos', () => {
    const name = safeFileName('Reporte diario PE-0004-26 2026-12-23 Equipo: A/B');
    expect(name).not.toMatch(/[\\/:*?"<>|]/);
    expect(name).toContain('Equipo');
    expect(safeFileName('  "a"?  ')).toBe('a');
  });

  it('sheetName ≤ 31, sin [ ] : * ? / \\ y único dentro del libro', () => {
    const name = sheetName('Equipo/A: «norte» con un nombre larguísimo de más de treinta y un caracteres', new Set());
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[[\]:*?/\\]/);
    const used = new Set();
    expect(sheetName('Equipo 1', used)).toBe('Equipo 1');
    expect(sheetName('Equipo 1', used)).toBe('Equipo 1 (2)');
    expect(sheetName('equipo 1', used)).toBe('equipo 1 (3)');
    expect(sheetName('', used)).not.toBe('');
  });

  it('sheetName conserva el sufijo único aunque el nombre ya mida 31', () => {
    const used = new Set();
    const long = 'x'.repeat(40);
    const first = sheetName(long, used);
    const second = sheetName(long, used);
    expect(first).toHaveLength(31);
    expect(second.length).toBeLessThanOrEqual(31);
    expect(second.endsWith(' (2)')).toBe(true);
    expect(second).not.toBe(first);
  });
});

describe('buildDailyExport · caso del ejemplo (3 técnicos)', () => {
  const model = buildDailyExport({ report: sampleReport(), sheet });

  it('totales del equipo y generales en horas-persona', () => {
    expect(model.totals).toEqual({ travelSec: 2622, workSec: 33082, overtimeSec: 3286 });
    expect(hhmmss(model.totals.travelSec)).toBe('00:43:42');
    expect(hhmmss(model.totals.workSec)).toBe('09:11:22');
    expect(hhmmss(model.totals.overtimeSec)).toBe('00:54:46');
    expect(hhmmss(model.grandTotals.travelSec)).toBe('02:11:06');
    expect(hhmmss(model.grandTotals.workSec)).toBe('27:34:06');
    expect(hhmmss(model.grandTotals.overtimeSec)).toBe('02:44:18');
    expect(model.concepts).toEqual(model.grandTotals);
  });

  it('la cronología funde los dos tramos de TRABAJO en una fila con wtg 206', () => {
    const rows = model.chronology;
    expect(rows).toHaveLength(5);
    const work = rows.find((r) => r.workSec != null && r.workSec > 0);
    expect(work).toMatchObject({ start: '08:43:17', end: '18:49:25', activity: 'Reparación de borde de ataque', wtg: '206', workSec: 33082, overtimeSec: 3286 });
    expect(rows[0]).toMatchObject({ start: '08:18:39', end: '08:23:25', travelSec: 286, workSec: null, overtimeSec: null });
    expect(rows[1]).toMatchObject({ travelSec: 1192, wtg: '206' });
  });

  it('members: 3 filas con 33082 s de trabajo cada una; su suma es grandTotals', () => {
    expect(model.members).toHaveLength(3);
    model.members.forEach((m) => {
      expect(m.workSec).toBe(33082);
      expect(m.totalSec).toBe(2622 + 33082 + 3286);
    });
    expect(model.members.reduce((s, m) => s + m.workSec, 0)).toBe(model.grandTotals.workSec);
    expect(model.members.reduce((s, m) => s + m.travelSec, 0)).toBe(model.grandTotals.travelSec);
    expect(model.members.reduce((s, m) => s + m.overtimeSec, 0)).toBe(model.grandTotals.overtimeSec);
  });

  it('encabezado, operación, ficha, técnicos, fotos y firma', () => {
    expect(model.fileBase).toBe('Reporte diario PE-0004-26 2026-12-23 Equipo A');
    expect(model.date).toBe('23/12/2026');
    expect(model.projectName).toBe('Reparación Parque Norte');
    expect(model.team).toMatchObject({ name: 'Equipo A', leader: 'Beto Lima' });
    expect(model.operation).toEqual({ park: 'Parque Norte', service: 'Reparación de palas', leader: 'Beto Lima', towers: '206' });
    expect(model.technicians).toEqual({ count: 3, names: ['Carlos Ruiz', 'Beto Lima', 'Dora Vela'] });
    expect(model.sheetRows.map(([label]) => label)).toEqual([
      'Nombre del proyecto', 'Cliente', 'Responsable del cliente', 'Fecha de reporte', 'Nombre del parque', 'Tipo de servicio',
      'Torres', 'Categoría', 'Medio de acceso', '% de avance', 'Propiedad de herramientas', 'Jefe de equipo', 'Supervisor',
    ]);
    expect(Object.fromEntries(model.sheetRows)['% de avance']).toBe('0.00% (0 finalizados de 64 asignados; 2 trabajados)');
    expect(model.photos.map((p) => p.caption)).toEqual(['Llegada a torre - 206', 'Detalle de la grieta', 'Foto']);
    expect(model.signature).toEqual({ date: '23/12/2026', signer: 'Marta Gil', url: 'https://x/sig.png' });
    expect(model.flags).toEqual({ open: false, noTotals: false });
    noNaN(model);
  });

  it('omite «% de avance» si no hay avance', () => {
    const m = buildDailyExport({ report: sampleReport(), sheet: { ...sheet, progress: null } });
    expect(m.sheetRows.map(([label]) => label)).not.toContain('% de avance');
  });
});

describe('buildDailyExport · reporte abierto sin totales ni tramos', () => {
  const open = {
    id: 'r2', date: '2026-12-24', status: 'OPEN', technicianCount: 0, projectCode: 'PE-0004-26', projectName: 'P',
    timeZone: null, teamName: null, totals: null, crew: [], milestones: [], segments: [], photos: [], signature: null,
  };
  const model = buildDailyExport({ report: open, sheet: null });

  it('marca open y noTotals y no deja NaN ni undefined', () => {
    expect(model.flags).toEqual({ open: true, noTotals: true });
    expect(hhmmss(model.totals.workSec)).toBe('—');
    expect(hhmmss(model.grandTotals.workSec)).toBe('—');
    expect(model.chronology).toEqual([]);
    expect(model.members).toEqual([]);
    expect(model.signature).toBeNull();
    expect(model.team.leader).toBe('—');
    expect(model.operation.towers).toBe('—');
    noNaN(model);
  });
});

describe('buildDailyExport · inglés', () => {
  afterEach(async () => { await act(async () => { await i18n.changeLanguage('es'); }); });

  it('con una t falsa y con el idioma activo en inglés los textos salen traducidos', async () => {
    const fake = (text, vars) => `EN:${text}`.replace(/\{\{(\w+)\}\}/g, (_, k) => vars?.[k] ?? '');
    const viaFake = buildDailyExport({ report: sampleReport(), sheet, t: fake });
    expect(viaFake.sheetRows[0][0]).toBe(`EN:${EXPORT_TEXTS.SHEET_PROJECT}`);

    await act(async () => { await i18n.changeLanguage('en'); });
    const en = buildDailyExport({ report: sampleReport(), sheet });
    expect(en.sheetRows.map(([label]) => label).slice(0, 3)).toEqual(['Project name', 'Client', 'Client contact']);
    expect(Object.fromEntries(en.sheetRows)['Progress %'])
      .toBe('0.00% (0 finished of 64 assigned; 2 worked)');
    expect(en.photos[0].caption).toBe('Arrival at the tower - 206');
    expect(en.fileBase.startsWith('Daily report PE-0004-26')).toBe(true);
  });
});

describe('buildDailyExport · clasificación de horas como la base (hour_component)', () => {
  const closed = (segments) => ({ ...sampleReport(), crew: [crew3[0]], technicianCount: 1, segments, photos: [] });
  const model = buildDailyExport({
    report: closed([
      seg(1, 'TRASLADO', '08:00:00', '08:10:00', { bucket: 'HORAS_EXTRAS' }), // 600 s: traslado en extra -> extra
      seg(2, 'COMIDA', '08:10:00', '08:30:00'), // 1200 s: en ningún lado
      seg(3, 'TRABAJO', '08:30:00', '08:38:20', { bucket: 'NO_COMPUTABLE', activity: 'X', turbine: '1' }), // 500 s: en ningún lado
      seg(4, 'STANDBY', '08:38:20', '08:43:20', { bucket: 'STANDBY_FUERA_JORNADA', standbyReason: 'CLIMA' }), // 300 s
      seg(5, 'STANDBY', '08:43:20', '08:46:40', { bucket: 'ORDINARIA', standbyReason: 'CLIENTE' }), // 200 s
      seg(6, 'TRASLADO', '08:46:40', '08:56:40', { bucket: 'ORDINARIA' }), // 600 s traslado
    ]),
    sheet,
  });

  it('traslado en extra cuenta como extra; comida y no computable no cuentan', () => {
    expect(model.totals).toEqual({ travelSec: 600, workSec: 0, overtimeSec: 600 });
    expect(model.chronology[0]).toMatchObject({ travelSec: null, overtimeSec: 600 });
    expect(model.chronology[1]).toMatchObject({ travelSec: null, workSec: null, overtimeSec: null });
    expect(model.chronology[2]).toMatchObject({ workSec: 0, overtimeSec: 0 });
    expect(model.chronology.at(-1)).toMatchObject({ travelSec: 600, overtimeSec: null });
  });

  it('el standby fuera de jornada con motivo CLIMA cae en la columna de clima', () => {
    expect(model.standbySec).toEqual({ clientSec: 200, weatherSec: 300, otherSec: 0 });
  });
});

describe('buildDailyExport · reporte abierto con tramos', () => {
  const report = { ...sampleReport(), status: 'OPEN', totals: null };
  const model = buildDailyExport({ report, sheet });

  it('muestra la cronología pero deja las horas nulas («—») y marca las banderas', () => {
    expect(model.chronology.length).toBe(5);
    expect(model.chronology[0].start).toBe('08:18:39');
    expect(model.totals).toEqual({ travelSec: null, workSec: null, overtimeSec: null });
    expect(model.grandTotals.workSec).toBeNull();
    expect(model.concepts.workSec).toBeNull();
    model.members.forEach((m) => expect(m).toMatchObject({ travelSec: null, workSec: null, overtimeSec: null, totalSec: null }));
    expect(model.flags).toEqual({ open: true, noTotals: true });
    noNaN(model);
  });

  it('un reporte cerrado pero sin totales tampoco muestra horas', () => {
    const m = buildDailyExport({ report: { ...sampleReport(), totals: null }, sheet });
    expect(m.grandTotals.workSec).toBeNull();
    expect(m.flags).toEqual({ open: false, noTotals: true });
  });
});

describe('buildDailyExport · avance incompleto', () => {
  it('con datos faltantes imprime 0 y nunca NaN%', () => {
    const value = (progress) => Object.fromEntries(buildDailyExport({ report: sampleReport(), sheet: { ...sheet, progress } }).sheetRows)['% de avance'];
    expect(value({ done: 3 })).toBe('0.00% (3 finalizados de 0 asignados; 0 trabajados)');
    expect(value({ done: 0, total: 0, worked: 0 })).toBe('0.00% (0 finalizados de 0 asignados; 0 trabajados)');
    expect(value({})).not.toMatch(/NaN|undefined/);
    expect(value({ done: 1, total: 4, worked: undefined })).toBe('25.00% (1 finalizados de 4 asignados; 0 trabajados)');
  });
});

// ---------- semanal ----------
const dayReport = ({ date, teamId, teamName, crew, segments }) => ({
  ...sampleReport(), id: `r-${teamId}-${date}`, date, teamId, teamName, totals: { travel: 0, work: 0, overtime: 0 },
  technicianCount: crew.length, crew,
  milestones: [],
  segments: segments ?? [
    { seq: 1, kind: 'TRASLADO', activity: null, standbyReason: null, startedAt: `${date}T14:00:00Z`, endedAt: `${date}T14:30:00Z`, minutes: 30, bucket: 'ORDINARIA', turbine: 'T1' },
    { seq: 2, kind: 'TRABAJO', activity: 'Reparar', standbyReason: null, startedAt: `${date}T14:30:00Z`, endedAt: `${date}T18:30:00Z`, minutes: 240, bucket: 'ORDINARIA', turbine: 'T1' },
  ],
  photos: [],
});
const person = (id, name, isLeader = false) => ({ id, name, position: 'Técnico', role: 'AYUDANTE', isLeader });

describe('buildWeeklyExport', () => {
  const X = person('x', 'Xavier Díaz', true);
  const Y = person('y', 'Yolanda Paz');
  const Z = person('z', 'Zeta Gómez');
  const reports = [
    dayReport({ date: '2026-12-07', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }),
    dayReport({ date: '2026-12-08', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }),
    dayReport({ date: '2026-12-09', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }),
    dayReport({ date: '2026-12-10', teamId: 'A', teamName: 'Equipo A', crew: [Y, Z] }),
    dayReport({ date: '2026-12-11', teamId: 'A', teamName: 'Equipo A', crew: [Y, Z] }),
    dayReport({
      date: '2026-12-08', teamId: 'B', teamName: 'Equipo B', crew: [person('w', 'Wendy Ortiz', true)],
      segments: [
        { seq: 1, kind: 'STANDBY', activity: null, standbyReason: 'MATERIAL', startedAt: '2026-12-08T14:00:00Z', endedAt: '2026-12-08T15:00:00Z', minutes: 60, bucket: 'ORDINARIA', turbine: null },
        { seq: 2, kind: 'STANDBY', activity: null, standbyReason: 'CLIMA', startedAt: '2026-12-08T15:00:00Z', endedAt: '2026-12-08T15:30:00Z', minutes: 30, bucket: 'ORDINARIA', turbine: null },
        { seq: 3, kind: 'STANDBY', activity: null, standbyReason: 'CLIENTE', startedAt: '2026-12-08T15:30:00Z', endedAt: '2026-12-08T15:45:00Z', minutes: 15, bucket: 'ORDINARIA', turbine: null },
      ],
    }),
  ];
  const dailies = reports.map((report) => buildDailyExport({ report, sheet }));
  const week = {
    project: { code: 'PE-0004-26', name: 'Reparación Parque Norte', timeZone: TZ }, weekStart: '2026-12-07', weekEnd: '2026-12-13',
    state: 'FIRMADA', status: { signed: true, signerName: 'Cliente Firmante', signedAt: '2026-12-14T18:00:00Z' }, teams: [],
  };
  const model = buildWeeklyExport({ week, dailies, sheet });
  const teamA = model.teams.find((t) => t.name === 'Equipo A');
  const teamB = model.teams.find((t) => t.name === 'Equipo B');

  it('encabezado, rango, ficha y firma', () => {
    expect(model.fileBase).toBe('Reporte semanal PE-0004-26 2026-12-07');
    expect(model.rangeLabel).toBe('07/12/2026 — 13/12/2026');
    expect(model.sheetRows.map(([label]) => label)).toEqual(['Proyecto', 'Cliente', 'Supervisor', 'Parque', 'Servicio', 'Jefe de equipo']);
    expect(model.signed).toEqual({ signer: 'Cliente Firmante', date: '14/12/2026' });
    expect(model.dailies).toHaveLength(6);
    expect(model.dailies.map((d) => `${d.date}|${d.team.name}`)).toEqual([
      '07/12/2026|Equipo A', '08/12/2026|Equipo A', '08/12/2026|Equipo B', '09/12/2026|Equipo A', '10/12/2026|Equipo A', '11/12/2026|Equipo A',
    ]);
  });

  it('sin firma el modelo trae signed nulo', () => {
    const unsigned = buildWeeklyExport({ week: { ...week, status: { signed: false } }, dailies, sheet });
    expect(unsigned.signed).toBeNull();
  });

  it('equipo A: horas-persona por día y por técnico con sus días', () => {
    expect(teamA.leader).toBe('Xavier Díaz');
    expect(teamA.rows).toHaveLength(5);
    expect(teamA.rows[0]).toMatchObject({ date: '07/12/2026', wtgs: 'T1', technicians: 2, travelMin: 60, workMin: 480, overtimeMin: 0 });
    const x = teamA.members.find((m) => m.name === 'Xavier Díaz');
    const y = teamA.members.find((m) => m.name === 'Yolanda Paz');
    const z = teamA.members.find((m) => m.name === 'Zeta Gómez');
    expect(x.days).toEqual(['07/12/2026', '08/12/2026', '09/12/2026']);
    expect(y.days).toEqual(['10/12/2026', '11/12/2026']);
    expect(z.days).toHaveLength(5);
    expect(x.workMin).toBe(3 * 240);
    expect(y.workMin).toBe(2 * 240);
    const sum = teamA.members.reduce((s, m) => s + m.totalMin, 0);
    expect(sum).toBeCloseTo(teamA.totals.totalMin, 6);
    expect(teamA.totals.totalMin).toBe(5 * 2 * 270);
  });

  it('standby por motivo; MATERIAL/OTRO van a «otros» y activan hasStandbyOther', () => {
    expect(teamB.totals).toMatchObject({ standbyClientMin: 15, standbyWeatherMin: 30, standbyOtherMin: 60 });
    expect(model.hasStandbyOther).toBe(true);
    const noOther = buildWeeklyExport({ week, dailies: dailies.filter((d) => d.team.name === 'Equipo A'), sheet });
    expect(noOther.hasStandbyOther).toBe(false);
    expect(noOther.projectTotals).toBeNull();
  });

  it('projectTotals con 2+ equipos es A + B', () => {
    expect(model.teams).toHaveLength(2);
    ['travelMin', 'workMin', 'overtimeMin', 'standbyClientMin', 'standbyWeatherMin', 'standbyOtherMin', 'totalMin'].forEach((key) => {
      expect(model.projectTotals[key]).toBeCloseTo(teamA.totals[key] + teamB.totals[key], 6);
    });
  });

  it('dos equipos con el mismo nombre siguen separados por id; sin NaN', () => {
    const twin = dayReport({ date: '2026-12-09', teamId: 'C', teamName: 'Equipo A', crew: [person('q', 'Quino Ruiz', true)] });
    const m = buildWeeklyExport({ week, dailies: [...dailies, buildDailyExport({ report: twin, sheet })], sheet });
    expect(m.teams).toHaveLength(3);
    noNaN(model);
    noNaN(m);
  });
  it('redondeo: cada celda es minutos del equipo redondeados × integrantes y los integrantes suman el total del equipo', () => {
    const one = buildDailyExport({ report: sampleReport(), sheet }); // 33082 s = 551.4 min; 3 técnicos
    const m = buildWeeklyExport({ week, dailies: [one], sheet });
    const [team] = m.teams;
    expect(team.rows[0]).toMatchObject({ workMin: 1653, travelMin: 132, overtimeMin: 165 });
    team.members.forEach((p) => expect(p).toMatchObject({ workMin: 551, travelMin: 44, overtimeMin: 55, totalMin: 650 }));
    expect(team.members.reduce((s, p) => s + p.totalMin, 0)).toBe(team.totals.totalMin);
    expect(team.totals).toMatchObject({ workMin: 1653, totalMin: 1950 });
  });

  it('dos personas con el mismo nombre pero distinto id no se mezclan', () => {
    const twinA = { ...person('h1', 'Juan Pérez', true) };
    const twinB = { ...person('h2', 'Juan Pérez') };
    const reports2 = [
      dayReport({ date: '2026-12-07', teamId: 'H', teamName: 'Equipo H', crew: [twinA] }),
      dayReport({ date: '2026-12-08', teamId: 'H', teamName: 'Equipo H', crew: [twinB] }),
    ];
    const m = buildWeeklyExport({ week, dailies: reports2.map((report) => buildDailyExport({ report, sheet })), sheet });
    expect(m.teams[0].members).toHaveLength(2);
    expect(m.teams[0].members.map((p) => p.days.length)).toEqual([1, 1]);
  });

  it('un día abierto (con tramos) muestra «—» en sus horas, suma 0 y cuenta en pendingDays', () => {
    const openDay = { ...dayReport({ date: '2026-12-11', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }), status: 'OPEN', totals: null };
    const ds = [
      buildDailyExport({ report: dayReport({ date: '2026-12-10', teamId: 'A', teamName: 'Equipo A', crew: [X, Z] }), sheet }),
      buildDailyExport({ report: openDay, sheet }),
    ];
    const m = buildWeeklyExport({ week, dailies: ds, sheet });
    const [team] = m.teams;
    expect(team.pendingDays).toBe(1);
    expect(team.rows[1]).toMatchObject({ date: '11/12/2026', travelMin: null, workMin: null, overtimeMin: null, standbyClientMin: null });
    expect(hhmm(team.rows[1].workMin)).toBe('—');
    expect(team.totals.workMin).toBe(480);
    expect(team.members[0].days).toHaveLength(2);
    expect(team.members[0].workMin).toBe(240);
    noNaN(m);
  });

  it('en inglés los encabezados y rótulos pasan por el traductor', async () => {
    await act(async () => { await i18n.changeLanguage('en'); });
    try {
      const en = buildWeeklyExport({ week, dailies: reports.map((report) => buildDailyExport({ report, sheet })), sheet });
      expect(en.sheetRows.map(([label]) => label)).toEqual(['Project', 'Client', 'Supervisor', 'Wind farm', 'Service', 'Team leader']);
      expect(en.fileBase.startsWith('Weekly report PE-0004-26')).toBe(true);
      expect(en.dailies[0].sheetRows[0][0]).toBe('Project name');
    } finally {
      await act(async () => { await i18n.changeLanguage('es'); });
    }
  });
});
