// Cálculo puro de reportes diarios pendientes: «equipo × día esperado» menos los reportes cerrados.
// Las fechas son cadenas YYYY-MM-DD y la aritmética va en UTC; nunca se interpreta una cadena con la zona local.

import { DEFAULT_TIME_ZONE, DEFAULT_WEEKDAYS } from './projectWorkday';

/** Cuántos días hacia atrás (sin contar hoy) se revisan. */
export const PENDING_WINDOW_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

const parseDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const formatDate = (ms) => new Date(ms).toISOString().slice(0, 10);
/** 'YYYY-MM-DD' más `n` días (`n` puede ser negativo); aritmética en UTC, nunca con la zona local. */
export const addDays = (iso, n) => formatDate(parseDate(iso) + n * DAY_MS);
/** Día de la semana ISO: 1 = lunes … 7 = domingo. */
const isoWeekday = (iso) => ((new Date(parseDate(iso)).getUTCDay() + 6) % 7) + 1;

const formatToday = (timeZone, now) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** Fecha de hoy (YYYY-MM-DD) en la zona dada; zona vacía o inválida usa la zona por defecto. */
export function todayIn(timeZone, now) {
  try {
    return formatToday(timeZone || DEFAULT_TIME_ZONE, now);
  } catch {
    return formatToday(DEFAULT_TIME_ZONE, now);
  }
}

const KIND_BY_STATUS = { OPEN: 'ABIERTO', INCOMPLETE: 'INCOMPLETO' };

const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);

/**
 * Faltantes de un equipo en el rango [from, to] (ambos inclusive), ascendentes.
 * `reports`: { date, status }[] de ese equipo; `holidays`: string[] de fechas.
 */
export function gapsInRange({ project, team, reports, holidays, from, to }) {
  const weekdays = project.workWeekdays?.length ? project.workWeekdays : DEFAULT_WEEKDAYS;
  const holidayDates = new Set(holidays);
  const reportsByDate = new Map(reports.map((r) => [r.date, r.status]));
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (!inRange(date, project.startDate, project.endDate)) continue;
    if (!inRange(date, team.mobilizedOn, team.demobilizedOn)) continue;
    const status = reportsByDate.get(date);
    if (status === 'CLOSED') continue;
    if (status) {
      days.push({ date, kind: KIND_BY_STATUS[status] ?? 'INCOMPLETO' });
      continue;
    }
    const expected = weekdays.includes(isoWeekday(date)) && !holidayDates.has(date);
    if (expected) days.push({ date, kind: 'FALTA' });
  }
  return days;
}

/**
 * Pendientes por proyecto y equipo. Un día sin reporte es FALTA solo si era esperado;
 * un reporte abierto o incompleto es pendiente aunque el día no fuera esperado.
 */
export function computePending({ projects, teams, reports, holidays, now }) {
  const result = [];
  for (const project of projects) {
    const today = todayIn(project.timeZone, now);
    const from = addDays(today, -PENDING_WINDOW_DAYS);
    const to = addDays(today, -1);
    const holidayDates = holidays.filter((h) => h.projectId === project.id).map((h) => h.date);
    const pendingTeams = [];
    for (const team of teams.filter((t) => t.projectId === project.id)) {
      const teamReports = reports.filter((r) => r.projectId === project.id && r.teamId === team.id);
      const days = gapsInRange({ project, team, reports: teamReports, holidays: holidayDates, from, to });
      if (days.length) pendingTeams.push({ teamId: team.id, teamName: team.name, days });
    }
    if (!pendingTeams.length) continue;
    result.push({
      projectId: project.id,
      code: project.code,
      name: project.name,
      parkName: project.parkName,
      total: pendingTeams.reduce((sum, t) => sum + t.days.length, 0),
      teams: pendingTeams,
    });
  }
  return result.sort((a, b) => b.total - a.total || String(a.code).localeCompare(String(b.code)));
}
