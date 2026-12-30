// Piezas del concentrado semanal que comparten el PDF y el Excel: columnas de horas, etiqueta día/mes y el concentrado
// del proyecto por fecha (suma de los equipos). Puro; sin librerías de documento.
import { EXPORT_TEXTS as T } from './exportTexts';

const DASH = '—';
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/** Columnas de horas del concentrado: [clave en el modelo, texto del encabezado]. «Standby otros» solo si hay minutos. */
export const hourColumns = (hasStandbyOther) => [
  ['travelMin', T.WEEKLY_COL_TRAVEL],
  ['workMin', T.WEEKLY_COL_WORK],
  ['overtimeMin', T.WEEKLY_COL_OVERTIME],
  ['standbyClientMin', T.WEEKLY_COL_STANDBY_CLIENT],
  ['standbyWeatherMin', T.WEEKLY_COL_STANDBY_WEATHER],
  ...(hasStandbyOther ? [['standbyOtherMin', T.WEEKLY_COL_STANDBY_OTHER]] : []),
];

/** 'DD/MM/YYYY' → 'DD/MM'. */
export const dayMonth = (date) => String(date).slice(0, 5);

/** Nota de días sin horas: «1 día sin totales» o «{{n}} día(s) sin totales». */
export const pendingDaysText = (n, t) => (n === 1 ? t(T.PENDING_DAY_ONE) : t(T.PENDING_DAYS, { n }));

const sortKey = (date) => date.split('/').reverse().join('');

/** Suma de las celdas de los equipos por fecha (un día sin horas en un equipo no suma; sin horas en ninguno queda null). */
export const projectRows = (teams, columns) => {
  const byDate = new Map();
  for (const team of teams) {
    for (const r of team.rows) {
      const acc = byDate.get(r.date) ?? { date: r.date, wtgs: [], technicians: 0, ...Object.fromEntries(columns.map(([key]) => [key, null])) };
      byDate.set(r.date, acc);
      if (r.wtgs !== DASH) acc.wtgs.push(...String(r.wtgs).split(', '));
      acc.technicians += r.technicians;
      for (const [key] of columns) if (isNum(r[key])) acc[key] = (acc[key] ?? 0) + r[key];
    }
  }
  return [...byDate.values()]
    .sort((a, b) => sortKey(a.date).localeCompare(sortKey(b.date)))
    .map((r) => ({ ...r, wtgs: [...new Set(r.wtgs)].join(', ') || DASH }));
};
