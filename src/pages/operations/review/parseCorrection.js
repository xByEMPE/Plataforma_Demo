import { tx } from '@/i18n/tx';

// Número con punto o coma decimal («38,5»); nada de unidades ni separadores de miles (la base valida igual, cal_05).
const NUMBER_RE = /^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/;

/**
 * Valida un valor escrito a mano según el tipo del catálogo (`valueType` de repair_parameters) o, si el parámetro no está en el
 * catálogo, según el valor original (número → número). Lo comparten la corrección de Calidad y el borrador del informe PRO-002.
 * Devuelve `{ value }` o `{ error }`.
 */
export const parseCorrection = (raw, original, valueType) => {
  const text = raw.trim();
  if (!text) return { error: tx('Escribe el nuevo valor.') };
  const numeric = valueType ? valueType === 'numeric' || valueType === 'integer' : typeof original === 'number';
  if (!numeric) return { value: text };
  if (!NUMBER_RE.test(text)) return { error: tx('El valor debe ser numérico.') };
  const n = Number(text.replace(',', '.'));
  if (valueType === 'integer' && !Number.isInteger(n)) return { error: tx('El valor debe ser un número entero.') };
  return { value: n };
};
