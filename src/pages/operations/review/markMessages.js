import { tx } from '@/i18n/tx';

// Textos de la marca de fotos por repetir. `result` es lo que devuelven `reject` y `markPhotos` del repositorio.

const partial = ({ marked, missing }) => tx('Se marcaron {{marked}} de {{total}} fotos; las demás ya no están activas en este proceso.', { marked, total: marked + missing });
const noneActive = () => tx('Las que elegiste ya no están activas en este proceso.');
const superseded = () => tx('El proceso cambió después de ese rechazo: se reenvió o se volvió a revisar.');

/** Toast de un rechazo guardado; dice también si alguna foto elegida no se marcó. */
export const rejectNote = (result) => {
  const title = tx('Proceso rechazado');
  if (result?.outcome === 'superseded') return { title, description: `${tx('No se marcó ninguna foto')}. ${superseded()}` };
  if (!result?.missing) return { title };
  return { title, description: result.marked ? partial(result) : `${tx('No se marcó ninguna foto')}. ${noneActive()}` };
};

/** Toast de «Reintentar» cuando terminó (el aviso se quita). `chosen`: cuántas fotos se habían elegido. */
export const retryNote = (result, chosen) => {
  if (result.outcome === 'notSaved') return { variant: 'destructive', title: tx('El rechazo no se guardó'), description: tx('El proceso sigue por revisar: vuelve a rechazarlo.') };
  if (result.outcome === 'superseded') return { title: tx('No se marcó ninguna foto'), description: superseded() };
  if (!chosen) return { title: tx('Marcas anteriores quitadas') };
  if (!result.marked) return { title: tx('No se marcó ninguna foto'), description: noneActive() };
  return { title: tx('Fotos marcadas para repetir'), ...(result.missing ? { description: partial(result) } : {}) };
};

/** Qué quedó pendiente y para qué sirve «Reintentar». */
export const pendingText = ({ unconfirmed, photoIds }) => {
  if (unconfirmed) return { what: tx('No se pudo confirmar si el rechazo se guardó.'), hint: tx('Reintenta para comprobarlo y marcar las fotos.') };
  if (photoIds.length) return { what: tx('El proceso se rechazó, pero no se marcaron las fotos.'), hint: tx('Reintenta para que el técnico sepa cuáles repetir.') };
  return { what: tx('El proceso se rechazó, pero puede que queden fotos marcadas de un rechazo anterior.'), hint: tx('Reintenta para quitarlas.') };
};
