import { tx, dateLocale } from '@/i18n/tx';

// Semanas ISO (lunes a domingo) en hora local. Las fechas viajan como 'YYYY-MM-DD'; nunca se usa toISOString() porque
// la medianoche local puede caer en otro día en UTC.

const pad = (n) => String(n).padStart(2, '0');
const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** 'YYYY-MM-DD' → Date a mediodía local (evita saltos por horario de verano). */
const fromKey = (key) => {
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

/** Lunes de la semana de `date`, como 'YYYY-MM-DD' en hora local. */
export const isoWeekStart = (date) => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toKey(d);
};

/** Lunes de la semana `delta` semanas después (o antes, si es negativo) de `weekStart`. */
export const shiftWeek = (weekStart, delta) => {
  const d = fromKey(weekStart);
  d.setDate(d.getDate() + delta * 7);
  return toKey(d);
};

/** Número de semana ISO: la semana 1 es la que contiene el primer jueves del año. */
const isoWeekNumber = (monday) => {
  const thursday = new Date(monday);
  thursday.setDate(monday.getDate() + 3);
  const jan1 = new Date(thursday.getFullYear(), 0, 1, 12);
  const dayOfYear = Math.round((thursday - jan1) / (24 * 3600 * 1000)) + 1;
  return Math.ceil(dayOfYear / 7);
};

/** Número de semana ISO del lunes `weekStart` ('YYYY-MM-DD'). */
export const weekNumberOf = (weekStart) => isoWeekNumber(fromKey(weekStart));

const monthShort = (d) => d.toLocaleDateString(dateLocale(), { month: 'short' }).replace('.', '');

/** 'Semana 52 · 21–27 dic 2026' (si cruza de mes: '28 dic – 3 ene 2027'). */
export const isoWeekLabel = (weekStart) => {
  const start = fromKey(weekStart);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const range =
    start.getMonth() === end.getMonth()
      ? `${start.getDate()}–${end.getDate()} ${monthShort(end)} ${end.getFullYear()}`
      : `${start.getDate()} ${monthShort(start)} – ${end.getDate()} ${monthShort(end)} ${end.getFullYear()}`;
  return `${tx('Semana {{n}}', { n: isoWeekNumber(start) })} · ${range}`;
};
