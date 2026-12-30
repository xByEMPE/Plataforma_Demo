import { describe, expect, it } from 'vitest';
import { WEEK_STATE, technicianBreakdown, weekGaps, weekStateOf, weekTeams, weeksBetween } from './weeklyState';

const WEEK = '2026-12-21';
const project = { startDate: '2026-12-01', endDate: '2027-01-31', workWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/Mexico_City' };
const team = (extra = {}) => ({ id: 't1', name: 'Cuadrilla A', isActive: true, mobilizedOn: null, demobilizedOn: null, ...extra });
const rep = (date, status = 'CLOSED', extra = {}) => ({ teamId: 't1', date, status, signed: true, ...extra });
const gaps = (extra = {}) => weekGaps({ project, teams: [team()], reports: [], holidays: [], weekStart: WEEK, ...extra });

describe('weekGaps', () => {
  it('un día laborable sin reporte es FALTA', () => {
    const reports = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'].map((d) => rep(d));
    expect(gaps({ reports })).toEqual([
      { teamId: 't1', teamName: 'Cuadrilla A', days: [{ date: '2026-12-25', kind: 'FALTA' }] },
    ]);
  });

  it('un reporte cerrado sin firma es SIN_FIRMA', () => {
    const reports = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((d) =>
      rep(d, 'CLOSED', { signed: d !== '2026-12-23' }),
    );
    expect(gaps({ reports })[0].days).toEqual([{ date: '2026-12-23', kind: 'SIN_FIRMA' }]);
  });

  it('OPEN e INCOMPLETE no miran la firma', () => {
    const reports = [
      rep('2026-12-21', 'OPEN', { signed: false }),
      rep('2026-12-22', 'INCOMPLETE', { signed: true }),
      ...['2026-12-23', '2026-12-24', '2026-12-25'].map((d) => rep(d)),
    ];
    expect(gaps({ reports })[0].days).toEqual([
      { date: '2026-12-21', kind: 'ABIERTO' },
      { date: '2026-12-22', kind: 'INCOMPLETO' },
    ]);
  });

  it('todo cerrado y firmado no deja faltantes', () => {
    const reports = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((d) => rep(d));
    expect(gaps({ reports })).toEqual([]);
  });

  it('un equipo inactivo con un reporte en la semana aparece', () => {
    const result = gaps({ teams: [team({ isActive: false })], reports: [rep('2026-12-22', 'OPEN')] });
    expect(result).toHaveLength(1);
    expect(result[0].days).toContainEqual({ date: '2026-12-22', kind: 'ABIERTO' });
  });

  it('un equipo activo movilizado después de la semana no aparece', () => {
    expect(gaps({ teams: [team({ mobilizedOn: '2026-12-28' })] })).toEqual([]);
  });

  it('un equipo inactivo sin reportes no aparece', () => {
    expect(gaps({ teams: [team({ isActive: false })] })).toEqual([]);
  });

  it('los festivos no son esperados', () => {
    const result = gaps({ holidays: ['2026-12-25'] });
    expect(result[0].days.map((d) => d.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']);
  });
});

describe('weekTeams', () => {
  const list = (teams, reports = []) => weekTeams({ teams, reports, weekStart: WEEK }).map((t) => t.id);

  it('un equipo activo cuyo rango toca la semana aparece sin reportes', () => {
    expect(list([team(), team({ id: 't2', mobilizedOn: '2026-12-23' })])).toEqual(['t1', 't2']);
  });
  it('un equipo activo movilizado después o desmovilizado antes de la semana no aparece', () => {
    expect(list([team({ mobilizedOn: '2026-12-28' }), team({ id: 't2', demobilizedOn: '2026-12-20' })])).toEqual([]);
  });
  it('un equipo inactivo aparece solo si tiene un reporte en la semana', () => {
    expect(list([team({ isActive: false })])).toEqual([]);
    expect(list([team({ isActive: false })], [rep('2026-12-22')])).toEqual(['t1']);
    expect(list([team({ isActive: false })], [rep('2026-12-29')])).toEqual([]);
  });
});

describe('weekStateOf', () => {
  const base = { status: { signed: false, readyToSign: true }, gaps: [], weekStart: WEEK, today: '2026-12-30' };

  it('firmada gana aunque haya faltantes', () => {
    expect(weekStateOf({ ...base, status: { signed: true }, gaps: [{}] })).toBe(WEEK_STATE.SIGNED);
  });
  it('semana sin terminar es EN_CURSO', () => {
    expect(weekStateOf({ ...base, weekStart: '2026-12-28' })).toBe(WEEK_STATE.RUNNING);
  });
  it('lista según la base pero con un faltante: FALTAN_DIARIOS', () => {
    expect(weekStateOf({ ...base, gaps: [{ teamId: 't1' }] })).toBe(WEEK_STATE.MISSING);
  });
  it('la base no la da por lista: FALTAN_DIARIOS', () => {
    expect(weekStateOf({ ...base, status: { signed: false, readyToSign: false } })).toBe(WEEK_STATE.MISSING);
  });
  it('lista sin faltantes es LISTA', () => {
    expect(weekStateOf(base)).toBe(WEEK_STATE.READY);
  });
  it('terminada sin fila y con faltantes: FALTAN_DIARIOS', () => {
    expect(weekStateOf({ ...base, status: null, gaps: [{}] })).toBe(WEEK_STATE.MISSING);
  });
  it('terminada sin fila y sin faltantes: null', () => {
    expect(weekStateOf({ ...base, status: null })).toBeNull();
  });
  it('weekEnd igual a hoy cuenta como terminada', () => {
    expect(weekStateOf({ ...base, weekStart: '2026-12-24', today: '2026-12-30' })).toBe(WEEK_STATE.READY);
  });
});

describe('technicianBreakdown', () => {
  const totals = (total) => ({ travel: 30, work: total - 30, standby: 0, ordinary: total, overtime: 0, offworkdayStandby: 0, nonComputable: 0, total });
  const crewA = [{ collaboratorId: 'a', name: 'Ana' }];
  const crewB = [{ collaboratorId: 'b', name: 'Beto' }];

  it('reparte por relevo con los minutos del reporte', () => {
    const reports = [
      ...['2026-12-21', '2026-12-22', '2026-12-23'].map((date) => ({ date, totals: totals(570), crew: crewA })),
      ...['2026-12-24', '2026-12-25'].map((date) => ({ date, totals: totals(570), crew: crewB })),
    ];
    const rows = technicianBreakdown(reports);
    expect(rows.map((r) => r.name)).toEqual(['Ana', 'Beto']);
    expect(rows[0].days).toHaveLength(3);
    expect(rows[0].minutes.total).toBe(1710);
    expect(rows[0].minutes.ordinary).toBe(1710);
    expect(rows[1].days).toHaveLength(2);
    expect(rows[1].minutes.total).toBe(1140);
  });

  it('mismo collaboratorId con otro nombre: una fila con el nombre más reciente', () => {
    const rows = technicianBreakdown([
      { date: '2026-12-22', totals: totals(60), crew: [{ collaboratorId: 'a', name: 'Ana P.' }] },
      { date: '2026-12-21', totals: totals(60), crew: [{ collaboratorId: 'a', name: 'Ana' }] },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Ana P.');
    expect(rows[0].days).toEqual(['2026-12-21', '2026-12-22']);
  });

  it('un reporte sin totals suma el día y 0 minutos', () => {
    const rows = technicianBreakdown([{ date: '2026-12-21', totals: null, crew: crewA }]);
    expect(rows[0].days).toEqual(['2026-12-21']);
    expect(rows[0].minutes).toEqual({ ordinary: 0, overtime: 0, standby: 0, offworkdayStandby: 0, nonComputable: 0, total: 0 });
  });
});

describe('weeksBetween', () => {
  it('lunes de cada semana que toca el rango, descendente', () => {
    expect(weeksBetween('2026-12-09', '2026-12-30')).toEqual(['2026-12-28', '2026-12-21', '2026-12-14', '2026-12-07']);
  });
});
