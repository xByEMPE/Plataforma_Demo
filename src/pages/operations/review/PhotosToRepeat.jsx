import React, { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { PhotoMissing, RemoteImage } from '@/components/photos/ZoomablePhoto';
import { BTN_SECONDARY } from '@/lib/classes';
import { joinParts, photoLabels } from './reviewFormat';

/**
 * Casillas para elegir qué fotos del proceso debe repetir el técnico (opcional). Va dentro del diálogo de rechazo.
 * @param {{ photos: { id: string, typeName: string|null, url: string|null }[], selected: string[], onChange: (ids: string[]) => void }} props
 */
export const PhotosToRepeat = ({ photos, selected, onChange }) => {
  useTranslation();
  const id = useId();
  const labels = photoLabels(photos);
  const toggle = (photoId, checked) => onChange(photos.map((p) => p.id).filter((p) => (p === photoId ? checked : selected.includes(p))));
  return (
    <fieldset aria-describedby={`${id}-ayuda`} className="min-w-0 space-y-2">
      <legend className="text-sm font-bold">{tx('Fotos que hay que repetir (opcional)')}</legend>
      <p id={`${id}-ayuda`} className="text-sm text-ink-muted">{tx('El técnico repetirá solo las que marques. Si no marcas ninguna, podrá cambiar cualquiera.')}</p>
      <p role="status" className="text-sm font-semibold">{tx('{{n}} de {{total}} fotos elegidas', { n: selected.length, total: photos.length })}</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {photos.map((p, i) => (
          <li key={p.id} className="min-w-0">
            <label className="block h-full cursor-pointer space-y-2 rounded-md border border-line-subtle bg-surface-card p-2 hover:border-line-medium">
              <RemoteImage src={p.url} alt="" loading="lazy" className="aspect-square w-full rounded-md object-cover" fallback={<PhotoMissing className="aspect-square" />} />
              <span className="flex items-start gap-2 text-sm">
                <input type="checkbox" aria-labelledby={`${id}-${p.id}`} checked={selected.includes(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-brand" />
                <span id={`${id}-${p.id}`} className="min-w-0 break-words">{labels[i]}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
};

/** Aviso fijo: el rechazo se guardó, pero no la marca de las fotos. Recibe el foco al salir, porque el botón «Rechazar» ya no está. */
export const UnmarkedPhotosAlert = ({ run, zone, photoIds, busy, onRetry, onClose }) => {
  useTranslation();
  const box = useRef(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'center' });
  }, []);
  return (
    <div ref={box} role="alert" tabIndex={-1} className="mb-4 space-y-2 rounded-lg border border-error-border bg-error-bg p-4 text-sm text-error-text focus:outline-none">
      <p className="font-semibold">{joinParts(run?.processName, zone)}</p>
      <p>
        {photoIds.length > 0
          ? tx('El proceso se rechazó, pero no se marcaron las fotos. Reintenta para que el técnico sepa cuáles repetir.')
          : tx('El proceso se rechazó, pero puede que queden fotos marcadas de un rechazo anterior. Reintenta para quitarlas.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onRetry} className={BTN_SECONDARY}>{tx('Reintentar')}</button>
        <button type="button" disabled={busy} onClick={onClose} className={BTN_SECONDARY}>{tx('Cerrar')}</button>
      </div>
    </div>
  );
};
