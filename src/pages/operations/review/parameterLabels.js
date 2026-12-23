import { tx } from '@/i18n/tx';

// Etiquetas cortas por `parameter_code` (las descripciones de la base son notas técnicas, no textos para la pantalla).
const LABELS = {
  cw_max: () => tx('Extensión máx. en cuerda (CW)'),
  sw_max: () => tx('Extensión máx. en envergadura (SW)'),
  descripcion_capas: () => tx('Secuencia de capas'),
  numero_capas: () => tx('Número de capas'),
  espesor_nucleo: () => tx('Espesor del núcleo'),
  extraccion_max_cw: () => tx('Extracción máx. en cuerda'),
  extraccion_min_sw: () => tx('Extracción mín. en envergadura'),
  nucleo_cw: () => tx('Núcleo en cuerda'),
  nucleo_sw: () => tx('Núcleo en envergadura'),
  profundidad: () => tx('Profundidad'),
  temp_curado: () => tx('Temp. de curado'),
  temp_fin_curado: () => tx('Temp. al final del curado'),
  temp_inicio_curado: () => tx('Temp. al inicio del curado'),
  temp_media_curado: () => tx('Temp. media del curado'),
  vacio: () => tx('Vacío'),
};

/** Etiqueta corta del parámetro; si el código no está en el mapa, cae en la descripción (o el código). */
export const paramLabel = (key, fallback) => (LABELS[key] ? LABELS[key]() : fallback || key);
