import { tx } from '@/i18n/tx';

// Número con punto o coma decimal («38,5»); nada de unidades ni separadores de miles (la base valida igual, cal_05).
const NUMBER_RE = /^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/;

// «º» (ordinal, la tecla del teclado en español) vale como «°» (grado, el del catálogo)
const comparable = (s) => s.toLowerCase().replaceAll('º', '°');

const withoutUnit = (text, unit) =>
  (comparable(text).endsWith(comparable(unit)) ? text.slice(0, -unit.length).trim() : text);

/**
 * Valida un valor escrito a mano según el tipo del catálogo (`valueType` de repair_parameters) o, si el parámetro no está en el
 * catálogo, según el valor original (número → número). Lo comparten la corrección de Calidad y el borrador del informe PRO-002.
 * Con `unit` (la que se muestra junto al campo) se admite escribirla al final y se quita; otra unidad no se guarda. El valor
 * conserva su tipo: la app manda sus números como texto y así se quedan.
 * Devuelve `{ value }` o `{ error }`.
 */
export const parseCorrection = (raw, original, valueType, unit) => {
  const measured = Boolean(unit) && valueType !== 'text';
  const text = measured ? withoutUnit(raw.trim(), unit) : raw.trim();
  if (!text) return { error: tx('Escribe el nuevo valor.') };
  if (measured && !NUMBER_RE.test(text)) {
    return { error: /^[-+]?[.,]?\d/.test(text) ? tx('Escribe el valor en {{unidad}}, sin otra unidad.', { unidad: unit }) : tx('El valor debe ser numérico.') };
  }
  const numeric = valueType ? valueType === 'numeric' || valueType === 'integer' : typeof original === 'number';
  if (!numeric) return { value: text };
  if (!NUMBER_RE.test(text)) return { error: tx('El valor debe ser numérico.') };
  const n = Number(text.replace(',', '.'));
  if (valueType === 'integer' && !Number.isInteger(n)) return { error: tx('El valor debe ser un número entero.') };
  return { value: n };
};
