import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/lib/classes';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/** Imagen con enlace firmado; sin enlace, o si no carga (enlace vencido, sin red), muestra `fallback`. */
export const RemoteImage = ({ src, alt, fallback, onFail, ...props }) => {
  const [failedSrc, setFailedSrc] = useState(null); // por enlace: uno nuevo (al recargar) se vuelve a intentar
  if (!src || failedSrc === src) return fallback;
  return <img src={src} alt={alt} onError={() => { setFailedSrc(src); onFail?.(src); }} {...props} />;
};

export const PhotoMissing = ({ className }) => (
  <div className={cn('flex w-full items-center justify-center rounded-md border border-line-subtle p-2 text-center text-xs text-ink-muted', className)}>{tx('Foto no disponible')}</div>
);

/**
 * Miniatura cuadrada que se abre en grande y recupera el foco al cerrar. Llena el ancho de su contenedor.
 * @param {{ src: string|null, alt: string, description?: string }} props `description` va bajo el título de la foto grande.
 */
const ZoomablePhoto = ({ src, alt, description }) => {
  useTranslation();
  const [open, setOpen] = useState(false);
  const [failedSrc, setFailedSrc] = useState(null);
  const thumbnail = useRef(null);
  return (
    <>
      {!src || failedSrc === src ? <PhotoMissing className="aspect-square" /> : ( // sin imagen tampoco hay nada que ampliar
        <button ref={thumbnail} type="button" className={`block w-full rounded-md ${FOCUS_RING}`} onClick={() => setOpen(true)} aria-label={tx('Ampliar foto: {{foto}}', { foto: alt })}>
          <RemoteImage src={src} alt={alt} fallback={null} onFail={setFailedSrc} loading="lazy" className="aspect-square w-full rounded-md object-cover" />
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <DialogContent
            className="max-h-[95vh] w-[calc(100%-1rem)] max-w-4xl overflow-y-auto"
            onCloseAutoFocus={(e) => { e.preventDefault(); thumbnail.current?.focus(); }}
          >
            <DialogTitle className="break-words pr-6">{alt}</DialogTitle>
            <DialogDescription className="whitespace-pre-line break-words">{description || alt}</DialogDescription>
            <RemoteImage src={src} alt={alt} fallback={<PhotoMissing className="min-h-40" />} className="mx-auto max-h-[75vh] w-auto max-w-full rounded-md object-contain" />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
};

export default ZoomablePhoto;
