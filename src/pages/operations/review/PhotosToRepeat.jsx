import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { PhotoMissing, RemoteImage } from '@/components/photos/ZoomablePhoto';
import { photoLabels } from './reviewFormat';

/**
 * Casillas para elegir qué fotos del proceso debe repetir el técnico (opcional). Va dentro del diálogo de rechazo.
 * @param {{ photos: { id: string, typeName: string|null, url: string|null }[], selected: string[], onChange: (ids: string[]) => void }} props
 */
const PhotosToRepeat = ({ photos, selected, onChange }) => {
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

export default PhotosToRepeat;
