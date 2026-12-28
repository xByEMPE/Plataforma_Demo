import React, { useState } from 'react';
import { GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { INPUT } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { startDrag } from './teamDrag';

const PILL = 'rounded-full border px-3 py-1 text-xs font-medium';
const FREE_BADGE = 'border-line-subtle text-ink-muted';
const NO_TEAM_BADGE = 'border-status-alert/40 bg-status-alert/15 text-status-alert';

/**
 * Lista de técnicos del proyecto y de los disponibles: buscador, filtros y una fila arrastrable por persona con su estado
 * (equipo con su color, «Sin equipo» o «Disponible»). `teams`: [{ key, label, color }]. Se asigna arrastrando el nombre a una tarjeta de equipo.
 */
const TechnicianPool = ({ roster, teams, assignedIds, teamOf }) => {
  useTranslation();
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState('all');
  const inProject = new Set(assignedIds);
  const free = roster.filter((p) => !inProject.has(p.id)).length;
  const q = term.trim().toLowerCase();
  const rows = roster.filter(
    (p) => (filter === 'all' || (filter === 'in') === inProject.has(p.id)) && (!q || p.name.toLowerCase().includes(q)),
  );
  const pills = [
    ['all', tx('Todos')],
    ['free', tx('Disponibles ({{n}})', { n: free })],
    ['in', tx('En el proyecto ({{n}})', { n: roster.length - free })],
  ];

  return (
    <section aria-labelledby="wz-pool-title" className="flex flex-col gap-3 rounded-lg border border-line-subtle p-3">
      <h3 id="wz-pool-title" className="text-sm font-semibold text-ink">
        {tx('Técnicos ({{n}})', { n: roster.length })}
      </h3>
      <input
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        aria-label={tx('Buscar técnico por nombre…')}
        placeholder={tx('Buscar técnico por nombre…')}
        className={INPUT}
      />
      <div className="flex flex-wrap gap-2">
        {pills.map(([id, text]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={cn(PILL, filter === id ? 'border-brand/50 bg-brand/15 text-brand' : 'border-line-subtle text-ink-muted hover:text-ink')}
          >
            {text}
          </button>
        ))}
      </div>
      <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto">
        {rows.length === 0 ? <li className="p-2 text-sm text-ink-muted">{tx('Sin técnicos que coincidan.')}</li> : null}
        {rows.map((p) => {
          const team = teams.find((t) => t.key === teamOf(p.id));
          const mine = inProject.has(p.id);
          return (
            <li
              key={p.id}
              draggable
              onDragStart={(e) => startDrag(e, p.id)}
              className="flex cursor-grab flex-col gap-1.5 rounded-md border border-line-subtle bg-surface-card px-2 py-1.5"
            >
              <div className="flex items-start gap-2">
                <GripVertical size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-muted" />
                <span title={p.label} className="min-w-0 flex-1 break-words text-sm text-ink">{p.label}</span>
              </div>
              <div className="flex items-center gap-2 pl-6">
                <span
                  title={team ? team.label : undefined}
                  className={cn('min-w-0 max-w-[10rem] truncate rounded-full border px-2 py-0.5 text-xs', team ? team.color : mine ? NO_TEAM_BADGE : FREE_BADGE)}
                >
                  {team ? team.label : mine ? tx('Sin equipo') : tx('Disponible')}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default TechnicianPool;
