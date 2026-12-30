import React from 'react';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/lib/classes';

// Piezas compartidas por la lista, el detalle y el semanal.

export const TH = 'whitespace-nowrap border-b border-line-subtle px-3 py-2 text-left text-xs font-bold uppercase tracking-wider text-ink-muted';
export const TD = 'border-b border-line-subtle px-3 py-2 text-sm';

export const Pill = ({ children }) => (
  <span className="inline-block rounded-full border border-line-subtle px-2 py-0.5 text-xs font-semibold">{children}</span>
);

/** Tabla con desplazamiento propio: en pantallas angostas se mueve la tabla (también con teclado), no la página. */
export const ScrollTable = ({ label, children }) => (
  <div role="region" aria-label={label} tabIndex={0} className={cn('overflow-x-auto rounded-sm', FOCUS_RING)}>
    <table className="w-full border-collapse">
      <caption className="sr-only">{label}</caption>
      {children}
    </table>
  </div>
);
