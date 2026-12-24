import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { tx } from '@/i18n/tx';
import BentoCard from '@/components/ui/BentoCard';
import { parseCorrection } from '@/pages/operations/review/parseCorrection';
import { BTN_ICON_DANGER, INPUT } from '@/lib/classes';
import { useFieldError } from './useFieldError';

const show = (v) => String(typeof v === 'number' ? Math.round(v * 1000) / 1000 : (v ?? ''));

// La cantidad debe ser un número mayor que cero (la base lo exige igual al guardar).
const ConsumableRow = ({ item, readOnly, onChange, onRemove, onError }) => {
  const [text, setText] = useState(show(item.quantity));
  const [error, setError] = useState('');
  const { id, report } = useFieldError(onError);
  const original = useRef(item.quantity).current;
  const edit = (raw) => {
    setText(raw);
    const parsed = parseCorrection(raw, typeof original === 'number' ? original : 0);
    const message = parsed.error ?? (parsed.value > 0 ? '' : tx('La cantidad debe ser mayor que cero.'));
    setError(message);
    report(message || null);
    if (!message) onChange({ ...item, quantity: parsed.value });
  };
  const detail = [item.lot ? `${tx('Lote')} ${item.lot}` : null, item.serial ? `${tx('Serie')} ${item.serial}` : null].filter(Boolean).join(' · ');
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-0 flex-1">{item.name}{detail ? <span className="text-ink-muted">{` · ${detail}`}</span> : null}</span>
      <label htmlFor={id} className="sr-only">{`${tx('Cantidad de')} ${item.name}`}</label>
      <input id={id} value={text} disabled={readOnly} aria-invalid={error ? 'true' : undefined} onChange={(e) => edit(e.target.value)} className={`${INPUT} h-9 w-28`} />
      <span className="w-10 text-xs text-ink-muted">{item.unit}</span>
      {readOnly ? null : (
        <button type="button" aria-label={`${tx('Quitar')} ${item.name}`} onClick={onRemove} className={BTN_ICON_DANGER}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      )}
      {error ? <p role="alert" className="w-full text-xs text-error-text">{error}</p> : null}
    </li>
  );
};

/** Lista final de consumibles del daño: cantidad editable (> 0) y quitar renglón. */
const ConsumablesSection = ({ consumables, readOnly, onChange, onError }) => (
  <BentoCard flat>
    <section aria-label={tx('Consumibles')} className="space-y-2">
      <h3 className="font-bold">{tx('Consumibles')}</h3>
      {consumables.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin consumibles')}</p> : (
        <ul aria-label={tx('Consumibles')} className="space-y-2">
          {consumables.map((c, i) => (
            <ConsumableRow key={`${c.material_id}|${c.lot ?? ''}|${c.serial ?? ''}|${i}`} item={c} readOnly={readOnly} onError={onError}
              onChange={(nc) => onChange(consumables.map((x, j) => (j === i ? nc : x)))}
              onRemove={() => onChange(consumables.filter((_, j) => j !== i))} />
          ))}
        </ul>
      )}
    </section>
  </BentoCard>
);

export default ConsumablesSection;
