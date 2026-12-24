import React from 'react';
import { tx } from '@/i18n/tx';
import BentoCard from '@/components/ui/BentoCard';
import QuantityRow from './QuantityRow';

/** Lista final de consumibles del daño: cantidad editable (> 0) y quitar renglón. */
const ConsumablesSection = ({ consumables, readOnly, onChange, onError }) => (
  <BentoCard flat>
    <section aria-label={tx('Consumibles')} className="space-y-2">
      <h3 className="font-bold">{tx('Consumibles')}</h3>
      {consumables.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin consumibles')}</p> : (
        <ul aria-label={tx('Consumibles')} className="space-y-2">
          {consumables.map((c, i) => (
            <QuantityRow key={`${c.material_id}|${c.lot ?? ''}|${c.serial ?? ''}|${i}`} item={c} readOnly={readOnly} onError={onError}
              onChange={(nc) => onChange(consumables.map((x, j) => (j === i ? nc : x)))}
              onRemove={() => onChange(consumables.filter((_, j) => j !== i))} />
          ))}
        </ul>
      )}
    </section>
  </BentoCard>
);

export default ConsumablesSection;
