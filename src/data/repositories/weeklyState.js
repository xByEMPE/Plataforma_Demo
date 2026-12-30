// Lógica pura de la semana del reporte semanal: estado, faltantes y reparto por técnico.
// Las fechas son 'YYYY-MM-DD' y la aritmética va en UTC (addDays de dailyPending).

import { addDays, gapsInRange } from './dailyPending';

export const WEEK_STATE = { SIGNED: 'FIRMADA', RUNNING: 'EN_CURSO', MISSING: 'FALTAN_DIARIOS', READY: 'LISTA' };

const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);

/** ¿El rango del equipo [mobilizedOn, demobilizedOn] toca la semana [weekStart, weekEnd]? */
const touchesWeek = (team, weekStart, weekEnd) =>
  (!team.mobilizedOn || team.mobilizedOn <= weekEnd) && (!team.demobilizedOn || team.demobilizedOn >= weekStart);

/**
 * Equipos de la semana: los ACTIVOS cuyo rango [mobilizedOn, demobilizedOn] toca la semana, más cualquier equipo
 * (activo o no) con un reporte en ella. Conserva el orden de `teams`.
 */
export function weekTeams({ teams, reports, weekStart }) {
  const weekEnd = addDays(weekStart, 6);
  const reported = new Set(reports.filter((r) => r.date >= weekStart && r.date <= weekEnd).map((r) => r.teamId));
  return teams.filter((team) => (team.isActive && touchesWeek(team, weekStart, weekEnd)) || reported.has(team.id));
}

/**
 * Faltantes de la semana por equipo (solo equipos con faltantes). Un reporte CLOSED con
 * `signed === false` es SIN_FIRMA; OPEN e INCOMPLETE no miran la firma.
 */
export function weekGaps({ project, teams, reports, holidays, weekStart }) {
  const weekEnd = addDays(weekStart, 6);
  const weekReports = reports.filter((r) => r.date >= weekStart && r.date <= weekEnd);
  const result = [];
  for (const team of weekTeams({ teams, reports: weekReports, weekStart })) {
    const teamReports = weekReports.filter((r) => r.teamId === team.id);
    const days = gapsInRange({ project, team, reports: teamReports, holidays, from: weekStart, to: weekEnd });
    for (const r of teamReports) {
      const unsigned = r.status === 'CLOSED' && r.signed === false;
      if (unsigned && inRange(r.date, project.startDate, project.endDate) && inRange(r.date, team.mobilizedOn, team.demobilizedOn)) {
        days.push({ date: r.date, kind: 'SIN_FIRMA' });
      }
    }
    days.sort((a, b) => a.date.localeCompare(b.date));
    if (days.length) result.push({ teamId: team.id, teamName: team.name, days });
  }
  return result;
}

/**
 * Estado de la semana. `null` cuando terminó, no hay `status` (ningún diario) y no hay faltantes:
 * esa semana no se lista.
 */
export function weekStateOf({ status, gaps, weekStart, today }) {
  if (status?.signed) return WEEK_STATE.SIGNED;
  if (addDays(weekStart, 6) > today) return WEEK_STATE.RUNNING;
  if (!status && gaps.length === 0) return null;
  if (gaps.length > 0 || !status.readyToSign) return WEEK_STATE.MISSING;
  return WEEK_STATE.READY;
}

const MINUTE_KEYS = ['ordinary', 'overtime', 'standby', 'offworkdayStandby', 'nonComputable', 'total'];

/**
 * Minutos y días por persona. A cada persona de la cuadrilla de un día se le suman los minutos
 * del reporte de ese día (sin dividir). Agrupa por `collaboratorId`; el nombre es el de su día más reciente.
 */
export function technicianBreakdown(reports) {
  const people = new Map();
  for (const report of reports) {
    for (const member of report.crew ?? []) {
      let person = people.get(member.collaboratorId);
      if (!person) {
        person = { name: member.name, lastDate: report.date, days: new Set(), minutes: Object.fromEntries(MINUTE_KEYS.map((k) => [k, 0])) };
        people.set(member.collaboratorId, person);
      }
      if (report.date >= person.lastDate) {
        person.name = member.name;
        person.lastDate = report.date;
      }
      if (person.days.has(report.date)) continue;
      person.days.add(report.date);
      for (const key of MINUTE_KEYS) person.minutes[key] += report.totals?.[key] ?? 0;
    }
  }
  return [...people.values()]
    .map((p) => ({ name: p.name, days: [...p.days].sort(), minutes: p.minutes }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Lunes de cada semana que toca el rango [from, to], descendente. */
export function weeksBetween(from, to) {
  const weekday = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weeks = [];
  for (let monday = addDays(from, -weekday(from)); monday <= to; monday = addDays(monday, 7)) weeks.push(monday);
  return weeks.reverse();
}
