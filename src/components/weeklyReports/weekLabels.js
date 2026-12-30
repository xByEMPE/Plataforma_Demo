// Etiquetas (en español; se traducen con tx() al mostrarlas) y formatos del reporte semanal.
import { tx, dateLocale } from '@/i18n/tx';
import { weekNumberOf } from '@/lib/isoWeek';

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
