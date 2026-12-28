/** Tipo propio con el que viaja el id del técnico mientras se arrastra su nombre. */
export const DRAG_MIME = 'application/x-tecnico';

/** `onDragStart` de una fila o ficha: lleva solo el id del técnico, con el tipo propio (no se escribe en campos de texto). */
export const startDrag = (event, id) => {
  event.dataTransfer.setData(DRAG_MIME, id);
  event.dataTransfer.effectAllowed = 'move';
};

/** Id del técnico que se soltó, o '' si lo soltado no es un técnico. */
export const droppedId = (event) => event.dataTransfer.getData(DRAG_MIME) || '';

/** ¿Lo que se arrastra es un técnico de esta pantalla (y no archivos o texto ajeno)? */
export const isTechnicianDrag = (event) => Array.from(event.dataTransfer?.types ?? []).includes(DRAG_MIME);
