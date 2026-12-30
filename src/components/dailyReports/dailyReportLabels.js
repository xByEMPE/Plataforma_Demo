// Etiquetas (en español; se traducen con tx() al mostrarlas) y formatos de los reportes diarios.
import { dateLocale } from '@/i18n/tx';
import { DEFAULT_TIME_ZONE } from '@/data/repositories/projectWorkday';

export const STATUS_LABEL = Object.freeze({ OPEN: 'Abierto', CLOSED: 'Cerrado', INCOMPLETE: 'Incompleto' });
export const PENDING_LABEL = Object.freeze({ FALTA: 'Falta', ABIERTO: 'Abierto', INCOMPLETO: 'Incompleto' });
export const ROLE_LABEL = Object.freeze({ PRINCIPAL: 'Principal', AYUDANTE: 'Ayudante', INTEGRANTE: 'Integrante' });
export const MILESTONE_LABEL = Object.freeze({
  LLEGADA_PARQUE: 'Llegada al parque', LLEGADA_SUBESTACION: 'Llegada a subestación', LLEGADA_TORRE: 'Llegada a torre',
  FIN_TRABAJO_WTG: 'Fin de trabajo en WTG', REGRESO_SUBESTACION: 'Regreso a subestación', SALIDA_PARQUE: 'Salida del parque',
  INICIO_STANDBY: 'Inicio de standby', FIN_STANDBY: 'Fin de standby', INICIO_COMIDA: 'Inicio de comida', FIN_COMIDA: 'Fin de comida',
});
export const STANDBY_LABEL = Object.freeze({ CLIMA: 'Clima', CLIENTE: 'Cliente', MATERIAL: 'Material', OTRO: 'Otro' });

/** Partes {weekday, day, month} de una fecha 'YYYY-MM-DD' en el idioma activo, calculadas en UTC; sin puntos ni comas. */
const dateParts = (date, extra) => {
  const [y, m, d] = String(date).split('-').map(Number);
  const parts = new Intl.DateTimeFormat(dateLocale(), { weekday: 'short', day: 'numeric', timeZone: 'UTC', ...extra })
    .formatToParts(new Date(Date.UTC(y, m - 1, d)));
  const pick = (type) => (parts.find((p) => p.type === type)?.value ?? '').replace(/[.,]/g, '').trim();
  return { weekday: pick('weekday'), day: pick('day'), month: pick('month') };
};

/** 'YYYY-MM-DD' → 'lun 28' / 'Mon 28' (día de la semana abreviado y día del mes, en el idioma activo, calculados en UTC). */
export const shortDay = (date) => {
  const { weekday, day } = dateParts(date);
  return `${weekday} ${day}`;
};

/** 'YYYY-MM-DD' → 'lun 28 diciembre' / 'Mon 28 December' (día de la semana, día y mes en el idioma activo, en UTC). */
export const dayHeading = (date) => {
  const { weekday, day, month } = dateParts(date, { month: 'long' });
  return `${weekday} ${day} ${month}`;
};

const hhmmIn = (date, timeZone) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);

/** Instante ISO (normalmente en UTC) → 'HH:mm' en la zona IANA del proyecto; zona inválida → México; sin dato → '—'. */
export const timeIn = (iso, timeZone) => {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return '—';
  try {
    return hhmmIn(date, timeZone || DEFAULT_TIME_ZONE);
  } catch {
    return hhmmIn(date, DEFAULT_TIME_ZONE);
  }
};

/** Minutos → '9.6 h'; sin dato → '—'. */
export const hours = (min) => (min == null || Number.isNaN(Number(min)) ? '—' : `${(Number(min) / 60).toFixed(1)} h`);
