import { dateLocale } from '@/i18n/tx';
import { zonedDateTime } from '@/lib/workHours';

// Se redondea para mostrar (evita 0.30000000000000004); los textos pasan tal cual.
export const show = (v) => (typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v ?? '—'));

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Fecha y hora en la zona del proyecto (sin zona, Ciudad de México): «30 dic 2026, 08:02». */
export const fmtDateTime = (iso, timeZone) => {
  if (!iso) return '—';
  const { date, time } = zonedDateTime(iso, timeZone);
  return `${fmtDate(`${date}T12:00:00`)}, ${time}`;
};

/** Partes con texto unidas con « · » (las vacías no dejan hueco). */
export const joinParts = (...parts) => parts.filter(Boolean).join(' · ');
