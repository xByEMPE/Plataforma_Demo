// Valores iniciales de lo que pide la app de campo en un proyecto (un solo lugar: el asistente y el repositorio).

/** Jornada inicial: 576 minutos (9 h 36 min). */
export const DEFAULT_DAILY_MINUTES = 576;
/** Días de trabajo iniciales: lunes a viernes (1 = lunes … 7 = domingo). */
export const DEFAULT_WEEKDAYS = Object.freeze([1, 2, 3, 4, 5]);
/** Zona horaria cuando no se sabe el estado del parque. */
export const DEFAULT_TIME_ZONE = 'America/Mexico_City';
/** Valor de `field_app` con la casilla «Usar en la app de campo» encendida (apagada = nulo). */
export const FIELD_APP_ON = 'NUEVA';
