import { dateLocale } from '@/i18n/tx';

// Mediciones LPS guardadas en `turbines.lps_data` (jsonb libre de la plataforma anterior) convertidas en filas para el
// visor. La clave `ficticio` marca datos de prueba y no se muestra.

const HIDDEN = new Set(['ficticio']);
const DASH = '—';

const labelOf = (key) => {
  const text = String(key).replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : String(key);
};

const valueOf = (value, locale) => {
  if (value === null || value === undefined) return DASH;
  if (typeof value === 'number') return value.toLocaleString(locale);
  if (typeof value === 'object') return JSON.stringify(value, null, 1);
  return String(value);
};

/**
 * Filas del visor LPS: una por clave de `lps_data`, sin `ficticio`. Etiqueta = clave con `_` → espacio y primera letra
 * mayúscula; números con el formato del idioma; objetos y arreglos como JSON legible.
 * @param {unknown} lpsData
 * @param {string} [locale] por defecto el del idioma activo
 * @returns {Array<{ key: string, label: string, value: string }>}
 */
export const lpsEntries = (lpsData, locale = dateLocale()) => {
  if (!lpsData || typeof lpsData !== 'object' || Array.isArray(lpsData)) return [];
  return Object.entries(lpsData)
    .filter(([key]) => !HIDDEN.has(key))
    .map(([key, value]) => ({ key, label: labelOf(key), value: valueOf(value, locale) }));
};
