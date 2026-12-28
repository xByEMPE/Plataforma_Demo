/** Paleta de las insignias de equipo (solo tokens del Design System), por posición del equipo. */
export const TEAM_COLORS = Object.freeze([
  'border-brand/40 bg-brand/15 text-brand',
  'border-info/40 bg-info/15 text-info',
  'border-status-done/40 bg-status-done/15 text-status-done',
  'border-role-dev/40 bg-role-dev/15 text-role-dev',
  'border-status-progress/40 bg-status-progress/15 text-status-progress',
  'border-status-alert/40 bg-status-alert/15 text-status-alert',
]);

/** Clases de la insignia del equipo en la posición `index` (da la vuelta si hay más de 6). */
export const teamColor = (index) => TEAM_COLORS[index % TEAM_COLORS.length];

/** Tipo propio con el que viaja el id del técnico mientras se arrastra su nombre. */
export const DRAG_MIME = 'application/x-tecnico';

/** `onDragStart` de una fila o ficha: lleva el id del técnico . */
export const startDrag = (event, id) => {
  event.dataTransfer.setData(DRAG_MIME, id);
  event.dataTransfer.effectAllowed = 'move';
};

/** Id del técnico que se soltó, o '' si lo soltado no es un técnico. */
export const droppedId = (event) => event.dataTransfer.getData(DRAG_MIME) || '';

/** ¿Lo que se arrastra es un técnico de esta pantalla (y no archivos o texto ajeno)? */
export const isTechnicianDrag = (event) => Array.from(event.dataTransfer?.types ?? []).includes(DRAG_MIME);
