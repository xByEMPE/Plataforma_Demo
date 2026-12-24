import React from 'react';
import { tx } from '@/i18n/tx';
import BentoCard from '@/components/ui/BentoCard';

// Categorías en el orden en que aparecen en el catálogo (ya viene por sort_order); sin categoría → «Otras».
const groupByCategory = (tools) => {
  const groups = new Map();
  tools.forEach((t) => {
    const key = t.category ?? '';
    groups.set(key, [...(groups.get(key) ?? []), t]);
  });
  return [...groups.entries()].map(([category, items]) => ({ category: category || tx('Otras'), items }));
};

/** Herramientas usadas, por categoría, con casilla (las activas del catálogo). */
const ToolsSection = ({ tools, selected, readOnly, onChange }) => {
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].sort((a, b) => a - b));
  return (
    <BentoCard flat>
      <section aria-label={tx('Herramientas')} className="space-y-3">
        <h3 className="font-bold">{tx('Herramientas')}</h3>
        {groupByCategory(tools).map((g) => (
          <fieldset key={g.category} className="space-y-1">
            <legend className="text-sm font-semibold">{g.category}</legend>
            {g.items.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={selected.includes(t.id)} disabled={readOnly} onChange={() => toggle(t.id)} />
                {t.name}
              </label>
            ))}
          </fieldset>
        ))}
      </section>
    </BentoCard>
  );
};

export default ToolsSection;
