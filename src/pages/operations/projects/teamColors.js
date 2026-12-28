/**
 * Paleta de las insignias de equipo (solo tokens del Design System), por posición del equipo. Evita los tonos que ya
 * significan un estado (verde = hecho, ámbar = alerta, rojo = error).
 */
export const TEAM_COLORS = Object.freeze([
  'border-brand/40 bg-brand/15 text-brand',
  'border-info/40 bg-info/15 text-info',
  'border-role-dev/40 bg-role-dev/15 text-role-dev',
  'border-area-rh/40 bg-area-rh/15 text-area-rh',
  'border-area-comercial/40 bg-area-comercial/15 text-area-comercial',
  'border-area-qhse/40 bg-area-qhse/15 text-area-qhse',
]);

/** Clases de la insignia del equipo en la posición `index` (da la vuelta si hay más de 6). */
export const teamColor = (index) => TEAM_COLORS[index % TEAM_COLORS.length];
