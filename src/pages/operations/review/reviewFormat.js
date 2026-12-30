import { dateLocale, tx } from '@/i18n/tx';
import { zonedDateTime } from '@/lib/workHours';

const round = (v, factor) => (typeof v === 'number' ? String(Math.round(v * factor) / factor) : String(v ?? '—'));

// Se redondea para mostrar (evita 0.30000000000000004); los textos pasan tal cual.
export const show = (v) => round(v, 1000);

/** Cantidad de material: hasta 4 decimales, los que admite la app (numeric(12,4)). */
export const showQuantity = (v) => round(v, 10000);

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Fecha y hora en la zona del proyecto (sin zona, Ciudad de México): «30 dic 2026, 08:02». */
export const fmtDateTime = (iso, timeZone) => {
  if (!iso) return '—';
  const { date, time } = zonedDateTime(iso, timeZone);
  return `${fmtDate(`${date}T12:00:00`)}, ${time}`;
};

/** Partes con texto unidas con « · » (las vacías no dejan hueco). */
export const joinParts = (...parts) => parts.filter(Boolean).join(' · ');

/** Numera los textos repetidos («Lijado», «Lijado (2)») para que cada botón tenga un nombre distinto. */
export const numberRepeats = (labels) => {
  const seen = new Map();
  return labels.map((label) => {
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    return n === 1 ? label : `${label} (${n})`;
  });
};

/** Nombre de cada foto por su tipo; el mismo en la tarjeta y en el diálogo de rechazo. */
export const photoLabels = (photos) => numberRepeats(photos.map((p) => p.typeName ?? tx('Foto')));
