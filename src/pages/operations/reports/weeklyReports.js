import { tx } from '@/i18n/tx';

// Lógica del semanal: fechas 'YYYY-MM-DD' (sin hora ni zona) y sumas en minutos.

const addDays = (date, n) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Lunes (YYYY-MM-DD) de la semana de una fecha. */
export const weekStart = (date) => addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));

/** El rango ampliado a semanas completas, de lunes a domingo. */
export const fullWeeks = ({ from, to }) => ({ from: weekStart(from), to: addDays(weekStart(to), 6) });

/** Últimos 30 días contando hoy, con el día del navegador (no el de UTC). */
export const defaultRange = (now = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  const to = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { from: addDays(to, -29), to };
};

// Al teclear el año, el campo de fecha pasa por valores como 0202: no se consulta hasta que está completo.
const isFullDate = (date) => /^[12]\d{3}-\d{2}-\d{2}$/.test(date);
export const isValidRange = ({ from, to }) => isFullDate(from) && isFullDate(to) && from <= to;

const SUM_KEYS = ['ordinary', 'overtime', 'standby', 'offworkdayStandby', 'nonComputable', 'total'];

export const buildTeam = ({ teamId, teamName, reports }, start) => {
  const byDate = new Map(reports.map((r) => [r.date, r]));
  const closed = reports.filter((r) => r.totals);
  return {
    teamId,
    teamName,
    days: Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((date) => ({ date, report: byDate.get(date) ?? null })),
    totals: Object.fromEntries(SUM_KEYS.map((key) => [key, closed.reduce((sum, r) => sum + r.totals[key], 0)])),
    plannedMinutes: reports.reduce((sum, r) => sum + r.plannedMinutes, 0),
    pending: reports.length - closed.length, // reportes que aún no tienen totales
  };
};

const text = (value) => String(value ?? '');

/** Semanas por proyecto (la firma es por proyecto y semana), con una tabla por equipo dentro. La más reciente primero. */
export const buildWeeks = (reports, weeks) => {
  const statusOf = new Map(weeks.map((w) => [`${w.projectId}|${w.weekStart}`, w]));
  const groups = new Map();
  reports.forEach((r) => {
    const start = weekStart(r.date);
    const key = `${r.projectId}|${start}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key, projectId: r.projectId, projectCode: r.projectCode, projectName: r.projectName, weekStart: start,
        status: statusOf.get(key) ?? null, teams: new Map(),
      });
    }
    const { teams } = groups.get(key);
    if (!teams.has(r.teamId)) teams.set(r.teamId, { teamId: r.teamId, teamName: r.teamName, reports: [] });
    teams.get(r.teamId).reports.push(r);
  });
  return [...groups.values()]
    .map((g) => ({
      ...g,
      teams: [...g.teams.values()].map((t) => buildTeam(t, g.weekStart)).sort((a, b) => text(a.teamName).localeCompare(text(b.teamName))),
    }))
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart) || text(a.projectCode).localeCompare(text(b.projectCode)));
};

/** Estado de la firma del cliente según `weekly_report_status`. */
export const signoffLabel = (status) => {
  if (!status) return tx('Sin estado de firma');
  if (status.signed) return status.signerName ? tx('Firmado por {{nombre}}', { nombre: status.signerName }) : tx('Firmado');
  if (status.readyToSign) return tx('Lista para la firma del cliente');
  if (status.openDailies > 0) return status.openDailies === 1 ? tx('1 diario abierto') : tx('{{n}} diarios abiertos', { n: status.openDailies });
  if (status.missingSignatures > 0) {
    return status.missingSignatures === 1 ? tx('Falta 1 firma de un diario') : tx('Faltan {{n}} firmas de diarios', { n: status.missingSignatures });
  }
  return tx('La semana aún no termina'); // todo firmado, pero la base solo deja firmar semanas terminadas
};
