import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { FOCUS_RING } from '@/lib/classes';
import { fmtDateTime, joinParts } from './reviewFormat';

// Los grupos salen en el orden de su primera herramienta (la lista ya viene en el orden del catálogo).
const byCategory = (tools) => {
  const groups = new Map();
  tools.forEach((t) => groups.set(t.category, [...(groups.get(t.category) ?? []), t]));
  return [...groups.entries()];
};

const toolText = (t) => joinParts(
  t.name ?? tx('Herramienta {{id}}', { id: t.id }),
  t.brandModel,
  t.serialNumber && `${tx('Serie')}: ${t.serialNumber}`,
  !t.isActive && tx('Dada de baja'),
);

/** Lista plegable, cerrada al inicio, con el conteo a la vista. */
const ToolList = ({ title, tools }) => (
  <details className="group rounded-md border border-line-subtle">
    <summary className={`flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-2 font-medium ${FOCUS_RING}`}>
      <span>{title}</span>
      <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-ink-muted transition-transform group-open:rotate-180" />
    </summary>
    <div className="space-y-3 border-t border-line-subtle p-3">
      {byCategory(tools).map(([category, items]) => {
        const label = category ?? tx('Fuera del catálogo');
        return (
          <div key={label}>
            <h4 className="text-xs font-bold text-ink-muted">{label}</h4>
            <ul aria-label={label} className="list-disc space-y-0.5 break-words pl-5">
              {items.map((t) => <li key={t.id}>{toolText(t)}</li>)}
            </ul>
          </div>
        );
      })}
    </div>
  </details>
);

const Kit = ({ kit, timeZone }) => (
  kit ? (
    <div>
      <p className="font-medium">{joinParts(tx('Kit {{codigo}}', { codigo: kit.code }), kit.includesOptional && tx('incluye opcionales'))}</p>
      <p className="text-ink-muted">
        {joinParts(kit.confirmedBy ? tx('Confirmado por {{nombre}}', { nombre: kit.confirmedBy }) : tx('Confirmado'), fmtDateTime(kit.confirmedAt, timeZone))}
      </p>
    </div>
  ) : <p className="text-ink-muted">{tx('Sin kit confirmado')}</p>
);

/** Herramientas del daño. Si su lectura falla, el aviso queda aquí y la revisión sigue. */
const DamageTools = ({ tools: { failed, kit, used, unused }, timeZone }) => {
  useTranslation();
  let body;
  if (failed) body = <p role="alert" className="text-error-text">{tx('No se pudieron cargar las herramientas.')}</p>;
  else if (!kit && used.length === 0 && unused.length === 0) body = <p className="text-ink-muted">{tx('Sin herramientas registradas')}</p>;
  else {
    body = (
      <>
        <Kit kit={kit} timeZone={timeZone} />
        {used.length === 0
          ? <p className="text-ink-muted">{tx('Ninguna herramienta marcada como usada')}</p>
          : <ToolList title={used.length === 1 ? tx('1 herramienta') : tx('{{n}} herramientas', { n: used.length })} tools={used} />}
        {unused.length > 0 ? <ToolList title={tx('No usadas ({{n}})', { n: unused.length })} tools={unused} /> : null}
      </>
    );
  }
  return (
    <section aria-labelledby="herramientas-dano" className="space-y-2 text-sm">
      <h3 id="herramientas-dano" className="font-bold">{tx('Herramientas usadas')}</h3>
      {body}
    </section>
  );
};

export default DamageTools;
