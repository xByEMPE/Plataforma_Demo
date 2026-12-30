import { tx } from '@/i18n/tx';

// Códigos que guarda la base (restricciones CHECK de daily_reports y sus tablas) y su texto en pantalla.
export const STATUS_LABEL = { OPEN: 'Abierto', CLOSED: 'Cerrado', INCOMPLETE: 'Incompleto' };
export const ROLE_LABEL = { PRINCIPAL: 'Principal', AYUDANTE: 'Ayudante', INTEGRANTE: 'Integrante' };
export const SIGNER_LABEL = { TECNICO_LIDER: 'Técnico líder', ENCARGADO_PARQUE: 'Encargado del parque' };
export const MILESTONE_LABEL = {
  LLEGADA_PARQUE: 'Llegada al parque', LLEGADA_SUBESTACION: 'Llegada a subestación', LLEGADA_TORRE: 'Llegada a torre',
  FIN_TRABAJO_WTG: 'Fin de trabajo en WTG', REGRESO_SUBESTACION: 'Regreso a subestación', SALIDA_PARQUE: 'Salida del parque',
  INICIO_STANDBY: 'Inicio de standby', FIN_STANDBY: 'Fin de standby', INICIO_COMIDA: 'Inicio de comida', FIN_COMIDA: 'Fin de comida',
};
export const KIND_LABEL = { TRASLADO: 'Traslado', TRABAJO: 'Trabajo', STANDBY: 'Standby', COMIDA: 'Comida' };
export const BUCKET_LABEL = {
  ORDINARIA: 'Ordinaria', HORAS_EXTRAS: 'Horas extras', STANDBY_FUERA_JORNADA: 'Standby fuera de jornada', NO_COMPUTABLE: 'No computable',
};
export const REASON_LABEL = { CLIMA: 'Clima', CLIENTE: 'Cliente', MATERIAL: 'Material', OTRO: 'Otro' };

export const DASH = '—';

/** Texto de un código; uno que no está en el catálogo se muestra tal cual. */
export const labelOf = (labels, code) => (labels[code] ? tx(labels[code]) : (code ?? DASH));

/** Bolsa del tramo. La vista la deja nula cuando un ajuste hace que el tramo cruce el fin de la jornada (parte en cada bolsa). */
export const bucketLabel = ({ bucket, kind }) => {
  if (bucket) return labelOf(BUCKET_LABEL, bucket);
  return kind === 'STANDBY' ? tx('Ordinaria y standby fuera de jornada') : tx('Ordinaria y extra');
};
