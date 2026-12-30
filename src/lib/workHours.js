import { DEFAULT_TIME_ZONE } from '@/data/repositories/projectWorkday';

const DASH = '—';

/**
 * Minutos como «h:mm» para los reportes diario y semanal (576 → «9:36», 2940 → «49:00»). Se suma siempre en minutos y se
 * llama solo al mostrar. La Planeación usa otro formato (9.6).
 */
export const hoursMinutes = (minutes) => {
  if (minutes == null) return DASH;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};

const formatter = (timeZone) => new Intl.DateTimeFormat('en-US', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const formatterFor = (timeZone) => {
  try {
    return formatter(timeZone || DEFAULT_TIME_ZONE);
  } catch {
    return formatter(DEFAULT_TIME_ZONE); // zona que el navegador no conoce
  }
};

/** Instante UTC → { date: 'YYYY-MM-DD', time: 'HH:mm' } en la zona del proyecto (sin zona, Ciudad de México). */
export const zonedDateTime = (iso, timeZone) => {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return { date: DASH, time: DASH };
  const p = Object.fromEntries(formatterFor(timeZone).formatToParts(at).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
