import { describe, expect, it } from 'vitest';
import { PENDING_WINDOW_DAYS, addDays, computePending, gapsInRange, todayIn } from './dailyPending';

const NOW = new Date('2026-12-30T18:00:00Z'); // miércoles 30-dic

const project = (extra = {}) => ({
  id: 'p1',
  code: 'PE-0012-26',
  name: 'Proyecto',
  parkName: 'Parque',
  startDate: '2026-12-01',
  endDate: '2027-01-31',
  workWeekdays: [1, 2, 3, 4, 5],
  timeZone: 'America/Mexico_City',
  ...extra,
});
const team = (extra = {}) => ({
  id: 't1',
  projectId: 'p1',
  name: 'Cuadrilla A',
  mobilizedOn: null,
  demobilizedOn: null,
  ...extra,
});
const report = (date, status, extra = {}) => ({ projectId: 'p1', teamId: 't1', date, status, ...extra });

const run = ({ projects = [project()], teams = [team()], reports = [], holidays = [], now = NOW } = {}) =>
  computePending({ projects, teams, reports, holidays, now });
const dates = (result) => result[0].teams[0].days.map((d) => d.date);

describe('computePending', () => {
  it('la ventana es de 7 días', () => {
    expect(PENDING_WINDOW_DAYS).toBe(7);
  });

  it('sin reportes marca FALTA en los días laborables de la ventana 23–29', () => {
    const result = run();
    expect(dates(result)).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29']);
    expect(result[0].teams[0].days.every((d) => d.kind === 'FALTA')).toBe(true);
  });

  it('un reporte CLOSED quita el día; OPEN y INCOMPLETE lo marcan', () => {
    const result = run({
      reports: [report('2026-12-29', 'CLOSED'), report('2026-12-28', 'OPEN'), report('2026-12-24', 'INCOMPLETE')],
    });
    const days = result[0].teams[0].days;
    expect(days.map((d) => d.date)).not.toContain('2026-12-29');
    expect(days).toContainEqual({ date: '2026-12-28', kind: 'ABIERTO' });
    expect(days).toContainEqual({ date: '2026-12-24', kind: 'INCOMPLETO' });
  });

  it('con todos los días cerrados no hay pendientes', () => {
    const closed = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29'].map((d) =>
      report(d, 'CLOSED'),
    );
    expect(run({ reports: closed })).toEqual([]);
  });

  it('un feriado no es día esperado', () => {
    const result = run({ holidays: [{ projectId: 'p1', date: '2026-12-25' }] });
    expect(dates(result)).not.toContain('2026-12-25');
  });

  it('respeta las fechas del proyecto', () => {
    expect(dates(run({ projects: [project({ startDate: '2026-12-28' })] }))).toEqual(['2026-12-28', '2026-12-29']);
    expect(dates(run({ projects: [project({ endDate: '2026-12-24' })] }))).toEqual(['2026-12-23', '2026-12-24']);
  });

  it('respeta la movilización y desmovilización del equipo', () => {
    expect(dates(run({ teams: [team({ mobilizedOn: '2026-12-29' })] }))).toEqual(['2026-12-29']);
    expect(dates(run({ teams: [team({ demobilizedOn: '2026-12-23' })] }))).toEqual(['2026-12-23']);
  });

  it('workWeekdays nulo o vacío equivale a lunes a viernes', () => {
    const base = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29'];
    expect(dates(run({ projects: [project({ workWeekdays: null })] }))).toEqual(base);
    expect(dates(run({ projects: [project({ workWeekdays: [] })] }))).toEqual(base);
  });

  it('workWeekdays [6,7] solo espera sábado y domingo', () => {
    expect(dates(run({ projects: [project({ workWeekdays: [6, 7] })] }))).toEqual(['2026-12-26', '2026-12-27']);
  });

  it('un reporte OPEN en sábado (día no esperado) sí aparece como ABIERTO', () => {
    const result = run({ reports: [report('2026-12-26', 'OPEN')] });
    expect(result[0].teams[0].days).toContainEqual({ date: '2026-12-26', kind: 'ABIERTO' });
    expect(dates(result)).not.toContain('2026-12-27');
  });

  it('un reporte INCOMPLETE en feriado aparece como INCOMPLETO', () => {
    const result = run({
      holidays: [{ projectId: 'p1', date: '2026-12-25' }],
      reports: [report('2026-12-25', 'INCOMPLETE')],
    });
    expect(result[0].teams[0].days).toContainEqual({ date: '2026-12-25', kind: 'INCOMPLETO' });
  });

  it('un reporte fuera de ventana o de las fechas del proyecto o equipo se ignora', () => {
    const closedAll = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29'].map((d) =>
      report(d, 'CLOSED'),
    );
    expect(run({ reports: [...closedAll, report('2026-12-22', 'OPEN'), report('2026-12-30', 'OPEN')] })).toEqual([]);
    expect(
      run({
        projects: [project({ startDate: '2026-12-29' })],
        reports: [report('2026-12-26', 'OPEN'), report('2026-12-29', 'CLOSED')],
      }),
    ).toEqual([]);
    expect(
      run({
        teams: [team({ demobilizedOn: '2026-12-23' })],
        reports: [report('2026-12-23', 'CLOSED'), report('2026-12-26', 'OPEN')],
      }),
    ).toEqual([]);
  });

  it('usa el «hoy» de la zona del proyecto cerca de medianoche', () => {
    const now = new Date('2026-12-30T05:30:00Z'); // Hermosillo: 29-dic 22:30
    const result = run({ projects: [project({ timeZone: 'America/Hermosillo' })], now });
    expect(dates(result)).not.toContain('2026-12-29');
    expect(dates(result)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28']);
  });

  it('ordena proyectos por total descendente y luego por código', () => {
    const projects = [
      project({ id: 'pb', code: 'PE-0002-26' }),
      project({ id: 'pa', code: 'PE-0001-26' }),
      project({ id: 'pc', code: 'PE-0003-26' }),
    ];
    const teams = [
      team({ id: 'tb', projectId: 'pb' }),
      team({ id: 'ta', projectId: 'pa' }),
      team({ id: 'tc', projectId: 'pc' }),
    ];
    const reports = [
      { projectId: 'pc', teamId: 'tc', date: '2026-12-29', status: 'CLOSED' },
      { projectId: 'pc', teamId: 'tc', date: '2026-12-28', status: 'CLOSED' },
    ];
    const result = computePending({ projects, teams, reports, holidays: [], now: NOW });
    expect(result.map((p) => p.code)).toEqual(['PE-0001-26', 'PE-0002-26', 'PE-0003-26']);
    expect(result.map((p) => p.total)).toEqual([5, 5, 3]);
  });

  it('total suma los días de todos los equipos y los equipos sin pendientes no aparecen', () => {
    const teams = [team(), team({ id: 't2', name: 'Cuadrilla B' }), team({ id: 't3', name: 'Cuadrilla C' })];
    const reports = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29'].map((d) =>
      report(d, 'CLOSED', { teamId: 't3' }),
    );
    const result = run({ teams, reports });
    expect(result[0].total).toBe(10);
    expect(result[0].teams.map((t) => t.teamId)).toEqual(['t1', 't2']);
    expect(result[0]).toMatchObject({ projectId: 'p1', code: 'PE-0012-26', name: 'Proyecto', parkName: 'Parque' });
  });
});

describe('todayIn', () => {
  const now = new Date('2026-12-30T05:30:00Z');
  it('devuelve la fecha en la zona dada', () => {
    expect(todayIn('America/Hermosillo', now)).toBe('2026-12-29');
  });
  it('zona vacía o inválida usa America/Mexico_City', () => {
    expect(todayIn('', now)).toBe('2026-12-29');
    expect(todayIn('No/Existe', now)).toBe('2026-12-29');
    expect(todayIn(null, now)).toBe('2026-12-29');
  });
});

describe('addDays', () => {
  it('suma o resta días en UTC cruzando mes y año', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-12-28', 0)).toBe('2026-12-28');
  });
});

describe('gapsInRange', () => {
  it('sin reportes marca FALTA los días laborables del rango, ascendentes', () => {
    const result = gapsInRange({
      project: project(),
      team: team(),
      reports: [],
      holidays: [],
      from: '2026-12-21',
      to: '2026-12-27',
    });
    expect(result).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((date) => ({ date, kind: 'FALTA' })));
  });

  it('un reporte OPEN cuenta aunque el día no sea esperado y CLOSED lo quita', () => {
    const result = gapsInRange({
      project: project(),
      team: team(),
      reports: [{ date: '2026-12-26', status: 'OPEN' }, { date: '2026-12-21', status: 'CLOSED' }],
      holidays: ['2026-12-22'],
      from: '2026-12-21',
      to: '2026-12-27',
    });
    expect(result.map((d) => d.date)).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']);
    expect(result[3]).toEqual({ date: '2026-12-26', kind: 'ABIERTO' });
  });
});
