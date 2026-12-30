import { describe, it, expect } from 'vitest';
import '@/i18n/i18n';
import { buildWeeks, defaultRange, fullWeeks, isValidRange, signoffLabel, weekStart } from './weeklyReports';
import { REAL_WEEK, report } from './testData';

describe('fechas', () => {
  it('weekStart devuelve el lunes', () => {
    expect(weekStart('2026-12-16')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
  });

  it('fullWeeks lleva el rango a semanas completas, también al cruzar de año', () => {
    expect(fullWeeks({ from: '2026-12-16', to: '2026-12-30' })).toEqual({ from: '2026-12-14', to: '2027-01-03' });
    expect(fullWeeks({ from: '2026-12-14', to: '2026-12-20' })).toEqual({ from: '2026-12-14', to: '2026-12-20' });
  });

  it('defaultRange son los últimos 30 días, con el día local', () => {
    expect(defaultRange(new Date(2026, 11, 29, 23, 30))).toEqual({ from: '2026-11-30', to: '2026-12-29' });
  });

  it('isValidRange rechaza vacíos, invertidos y años a medio escribir', () => {
    expect(isValidRange({ from: '2026-12-01', to: '2026-12-01' })).toBe(true);
    expect(isValidRange({ from: '', to: '2026-12-01' })).toBe(false);
    expect(isValidRange({ from: '2026-12-02', to: '2026-12-01' })).toBe(false);
    expect(isValidRange({ from: '0202-12-02', to: '2026-12-01' })).toBe(false);
  });
});

describe('buildWeeks', () => {
  it('suma en minutos la semana real del 14 de diciembre', () => {
    const [week] = buildWeeks(REAL_WEEK, []);
    const [team] = week.teams;
    expect(team.days.map((d) => d.report?.totals.total)).toEqual([576, 576, 696, 516, 576, 360, 360]);
    expect(team.totals).toEqual({ ordinary: 2820, overtime: 780, standby: 120, offworkdayStandby: 60, nonComputable: 60, total: 3660 });
    expect(team.plannedMinutes).toBe(2880);
    expect(team.pending).toBe(0);
  });

  it('siete días de lunes a domingo; sin reporte queda vacío y sin totales no suma pero se cuenta', () => {
    const [week] = buildWeeks([report('a', '2026-12-15'), report('b', '2026-12-17', { status: 'OPEN', totals: null })], []);
    const [team] = week.teams;
    expect(team.days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(team.days.filter((d) => d.report).map((d) => d.report.id)).toEqual(['a', 'b']);
    expect(team.totals.total).toBe(576);
    expect(team.plannedMinutes).toBe(1152);
    expect(team.pending).toBe(1);
  });

  it('agrupa por proyecto y semana, con sus equipos dentro y un solo estado de firma; la más reciente primero', () => {
    const status = { projectId: 'p1', weekStart: '2026-12-14', signed: false, readyToSign: true, openDailies: 0, missingSignatures: 0, signerName: null };
    const weeks = buildWeeks([
      report('a', '2026-12-15'),
      report('b', '2026-12-15', { teamId: 't2', teamName: 'Equipo dos' }),
      report('c', '2026-12-15', { projectId: 'p2', projectCode: 'PE-70-29' }),
      report('d', '2026-12-22'),
    ], [status]);
    expect(weeks.map((w) => [w.projectId, w.weekStart, w.teams.length])).toEqual([
      ['p1', '2026-12-21', 1], ['p1', '2026-12-14', 2], ['p2', '2026-12-14', 1],
    ]);
    expect(weeks[1].status).toBe(status);
    expect(weeks[2].status).toBeNull();
  });
});

describe('signoffLabel', () => {
  const base = { signed: false, readyToSign: false, openDailies: 0, missingSignatures: 0, signerName: null };
  it.each([
    [{ ...base, signed: true, signerName: 'Ana Ruiz' }, 'Firmado por Ana Ruiz'],
    [{ ...base, signed: true }, 'Firmado'],
    [{ ...base, readyToSign: true }, 'Lista para la firma del cliente'],
    [{ ...base, openDailies: 2, missingSignatures: 3 }, '2 diarios abiertos'],
    [{ ...base, openDailies: 1, missingSignatures: 1 }, '1 diario abierto'],
    [{ ...base, missingSignatures: 3 }, 'Faltan 3 firmas de diarios'],
    [{ ...base, missingSignatures: 1 }, 'Falta 1 firma de un diario'],
    [base, 'La semana aún no termina'],
    [null, 'Sin estado de firma'],
  ])('%o → %s', (status, text) => {
    expect(signoffLabel(status)).toBe(text);
  });
});
