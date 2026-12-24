import React, { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { tx } from '@/i18n/tx';
import BentoCard from '@/components/ui/BentoCard';
import { paramLabel, paramLabelEs } from '@/pages/operations/review/parameterLabels';
import { parseCorrection } from '@/pages/operations/review/parseCorrection';
import { BTN_SECONDARY, INPUT } from '@/lib/classes';
import { useFieldError } from './useFieldError';
import QuantityRow from './QuantityRow';

const show = (v) => (typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v ?? ''));

// Valor editable: vacío = sin dato (null); lo demás se valida con el tipo del valor que trajo el borrador (como la corrección de Calidad).
// Los sí/no y lo que no es escalar se muestran sin editar: la base los acepta pero el técnico no los captura.
const ValueField = ({ value: item, valueType, readOnly, onChange, onError }) => {
  const original = useRef(item.value).current;
  const [text, setText] = useState(show(item.value));
  const [error, setError] = useState('');
  const { id, report } = useFieldError(onError);
  const label = paramLabel(item.key, paramLabelEs(item.key));
  const edit = (raw) => {
    setText(raw);
    const parsed = raw.trim() === '' ? { value: null } : parseCorrection(raw, original, valueType);
    setError(parsed.error ?? '');
    report(parsed.error ?? null);
    if (!parsed.error) onChange({ ...item, value: parsed.value });
  };
  if (typeof item.value === 'boolean') {
    return <li className="text-sm"><span className="font-medium">{label}</span>: {item.value ? tx('Sí') : tx('No')}</li>;
  }
  if (item.value !== null && typeof item.value === 'object') {
    // La base solo acepta escalares al guardar; lo que no lo sea se muestra tal cual y se conserva sin campo.
    return <li className="text-sm"><span className="font-medium">{label}</span>: {JSON.stringify(item.value)}</li>;
  }
  return (
    <li className="text-sm">
      <label htmlFor={id} className="font-medium">{label}</label>
      <div className="mt-1 flex items-center gap-2">
        <input id={id} value={text} disabled={readOnly} aria-invalid={error ? 'true' : undefined} onChange={(e) => edit(e.target.value)} className={`${INPUT} h-9 w-48`} />
        {item.unit ? <span className="text-xs text-ink-muted">{item.unit}</span> : null}
      </div>
      {error ? <p role="alert" className="text-xs text-error-text">{error}</p> : null}
    </li>
  );
};

const PhotoTile = ({ photo, readOnly, photoUrl, onToggle }) => {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.resolve(photoUrl(photo.storage_path)).then((u) => { if (live) setUrl(u ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [photo.storage_path, photoUrl]);
  const out = photo.excluded === true;
  return (
    <li className="space-y-1">
      <div className={`flex aspect-square items-center justify-center overflow-hidden rounded border border-line-subtle bg-surface-card ${out ? 'opacity-40' : ''}`}>
        {url ? <img src={url} alt={photo.type_name ?? ''} loading="lazy" className="h-full w-full object-cover" /> : <ImageOff size={20} aria-hidden="true" className="text-ink-muted" />}
      </div>
      <p className="text-xs text-ink-muted">{photo.type_name}{out ? ` · ${tx('Fuera del informe')}` : ''}</p>
      {readOnly ? null : (
        <button type="button" onClick={onToggle} className={`${BTN_SECONDARY} h-8 px-2 text-xs sm:h-8`}>
          {out ? tx('Volver a incluir') : tx('Quitar del informe')}
        </button>
      )}
    </li>
  );
};

/** Un proceso del borrador: fecha, valores, materiales del paso y fotos. `onChange` recibe el proceso nuevo. */
const ProcessCard = ({ process, valueTypes = {}, readOnly, photoUrl, onChange, onError }) => {
  const dateField = useFieldError(onError);
  const set = (patch) => onChange({ ...process, ...patch });
  const setAt = (list, i, item) => list.map((x, j) => (j === i ? item : x));
  return (
    <BentoCard flat>
      <article aria-label={process.name} className="space-y-3">
        <h3 className="font-bold">{process.name}</h3>
        <div>
          <label htmlFor={dateField.id} className="text-sm font-medium">{tx('Fecha del proceso')}</label>
          <input id={dateField.id} type="date" value={process.date ?? ''} disabled={readOnly} onChange={(e) => set({ date: e.target.value || null })} className={`${INPUT} mt-1 h-9 w-48`} />
        </div>
        {process.values.length > 0 ? (
          <div>
            <h4 className="text-sm font-bold">{tx('Valores capturados')}</h4>
            <ul className="space-y-2">
              {process.values.map((v, i) => (
                <ValueField key={v.key} value={v} valueType={valueTypes[v.key]} readOnly={readOnly} onError={onError} onChange={(nv) => set({ values: setAt(process.values, i, nv) })} />
              ))}
            </ul>
          </div>
        ) : null}
        {process.materials.length > 0 ? (
          <div>
            <h4 className="text-sm font-bold">{tx('Materiales del paso')}</h4>
            <ul className="space-y-2">
              {process.materials.map((m, i) => (
                <QuantityRow key={`${m.material_id}|${m.lot ?? ''}|${i}`} item={m} readOnly={readOnly} onError={onError}
                  onChange={(nm) => set({ materials: setAt(process.materials, i, nm) })}
                  onRemove={() => set({ materials: process.materials.filter((_, j) => j !== i) })} />
              ))}
            </ul>
          </div>
        ) : null}
        {process.photos.length > 0 ? (
          <div>
            <h4 className="text-sm font-bold">{tx('Fotos del proceso')}</h4>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {process.photos.map((p, i) => (
                <PhotoTile key={p.photo_id} photo={p} readOnly={readOnly} photoUrl={photoUrl}
                  onToggle={() => set({ photos: setAt(process.photos, i, { ...p, excluded: p.excluded !== true }) })} />
              ))}
            </ul>
          </div>
        ) : null}
      </article>
    </BentoCard>
  );
};

export default ProcessCard;
