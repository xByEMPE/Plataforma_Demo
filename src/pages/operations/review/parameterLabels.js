import { tx as translate } from '@/i18n/tx';

// Etiquetas cortas por `parameter_code` (las descripciones de la base son notas técnicas, no textos para la pantalla).
// Cada una recibe con qué traducir: `translate` (pantalla) o `spanish` (el PDF del informe va siempre en español).
// El parámetro se llama `tx` para que la prueba de i18n encuentre cada texto.
const LABELS = {
  cw_max: (tx) => tx('Extensión máx. en cuerda (CW)'),
  sw_max: (tx) => tx('Extensión máx. en envergadura (SW)'),
  descripcion_capas: (tx) => tx('Secuencia de capas'),
  numero_capas: (tx) => tx('Número de capas'),
  espesor_nucleo: (tx) => tx('Espesor del núcleo'),
  extraccion_max_cw: (tx) => tx('Extracción máx. en cuerda'),
  extraccion_min_sw: (tx) => tx('Extracción mín. en envergadura'),
  nucleo_cw: (tx) => tx('Núcleo en cuerda'),
  nucleo_sw: (tx) => tx('Núcleo en envergadura'),
  profundidad: (tx) => tx('Profundidad'),
  temp_curado: (tx) => tx('Temp. de curado'),
  temp_fin_curado: (tx) => tx('Temp. al final del curado'),
  temp_inicio_curado: (tx) => tx('Temp. al inicio del curado'),
  temp_media_curado: (tx) => tx('Temp. media del curado'),
  vacio: (tx) => tx('Vacío'),
};

const spanish = (text) => text;

/** Clave sin etiqueta («zz_libre» → «Zz libre»). */
const humanize = (key) => {
  const text = String(key ?? '').replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
};

/** Etiqueta corta del parámetro; si el código no está en el mapa, cae en la descripción (o el código). */
export const paramLabel = (key, fallback) => (LABELS[key] ? LABELS[key](translate) : fallback || key);

/** La misma etiqueta siempre en español (PDF del informe PRO-002); sin etiqueta, la clave legible. */
export const paramLabelEs = (key, fallback) => (LABELS[key] ? LABELS[key](spanish) : fallback || humanize(key));
