// Etiquetas (en español; se traducen con tx() al mostrarlas) y formatos del reporte semanal.
import { tx, dateLocale } from '@/i18n/tx';
import { weekNumberOf } from '@/lib/isoWeek';
import { DEFAULT_TIME_ZONE } from '@/data/repositories/projectWorkday';

export const WEEK_STATE_LABEL = Object.freeze({
  FIRMADA: 'Firmada', EN_CURSO: 'En curso', FALTAN_DIARIOS: 'Faltan diarios', LISTA: 'Lista para firma',
});
export const GAP_LABEL = Object.freeze({ FALTA: 'Falta', ABIERTO: 'Abierto', INCOMPLETO: 'Incompleto', SIN_FIRMA: 'Sin firma' });

const utcDate = (key) => {
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const monthShort = (d) => d.toLocaleDateString(dateLocale(), { month: 'short', timeZone: 'UTC' }).replace('.', '');

/** Lunes 'YYYY-MM-DD' → '21–27 dic' (mismo mes) o '28 dic – 3 ene' (cruza de mes); lunes a domingo, en UTC. */
export const weekRangeLabel = (weekStart) => {
  const start = utcDate(weekStart);
  const end = new Date(start.getTime() + 6 * 24 * 3600 * 1000);
  return start.getUTCMonth() === end.getUTCMonth()
    ? `${start.getUTCDate()}–${end.getUTCDate()} ${monthShort(end)}`
    : `${start.getUTCDate()} ${monthShort(start)} – ${end.getUTCDate()} ${monthShort(end)}`;
};

/** «Semana 52 · 21–27 dic». */
export const weekTitle = (weekStart) => `${tx('Semana {{n}}', { n: weekNumberOf(weekStart) })} · ${weekRangeLabel(weekStart)}`;

/** Conceptos de horas del reporte (clave de `totals`, etiqueta en español): los mismos en la semana y por técnico. */
export const HOUR_CONCEPTS = Object.freeze([
  ['ordinary', 'Ordinarias'], ['overtime', 'Extras'], ['standby', 'Standby'],
  ['offworkdayStandby', 'Standby fuera de jornada'], ['nonComputable', 'No computable'], ['total', 'Total'],
]);

const dayMonthIn = (date, timeZone) =>
  new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'short', timeZone }).format(date);

/** Día y mes abreviado de un instante (timestamptz) en la zona del proyecto; zona vacía o inválida → la de por defecto; sin fecha válida → '—'. */
export const shortDateIn = (timestamp, timeZone) => {
  const date = timestamp ? new Date(timestamp) : null;
  if (!date || Number.isNaN(date.getTime())) return '—';
  try {
    return dayMonthIn(date, timeZone || DEFAULT_TIME_ZONE);
  } catch {
    return dayMonthIn(date, DEFAULT_TIME_ZONE);
  }
};
