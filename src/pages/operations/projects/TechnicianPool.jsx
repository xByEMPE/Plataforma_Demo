import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_SECONDARY, INPUT } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { startDrag } from './teamColors';

const PILL = 'rounded-full border px-3 py-1 text-xs font-medium';
const FREE_BADGE = 'border-status-done/40 bg-status-done/15 text-status-done';
const NO_TEAM_BADGE = 'border-status-alert/40 bg-status-alert/15 text-status-alert';

/** «Mover a ▾»: alternativa al arrastre (tableta o teclado) para asignar, cambiar de equipo o quitar del proyecto. */
const MoveMenu = ({ person, teams, current, inProject, onMove }) => {
  useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const pick = (teamKey) => {
    setOpen(false);
    onMove(person.id, teamKey);
  };
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((on) => !on)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx('Mover a {{nombre}}', { nombre: person.name })}
        className={cn(BTN_SECONDARY, 'px-2 py-1 text-xs')}
      >
        {tx('Mover a')}
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open ? (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape cierra el menú
        <ul
          role="menu"
          onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
          className="absolute right-0 z-10 mt-1 min-w-40 rounded-lg border border-line-medium bg-surface-panel p-1 shadow-lg"
        >
          {teams.map((t) => (
            <li key={t.key} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => pick(t.key)}
                aria-current={current === t.key ? 'true' : undefined}
                className={cn('w-full rounded px-3 py-1.5 text-left text-sm hover:bg-surface-card', current === t.key ? 'text-brand' : 'text-ink')}
              >
                {t.label}
              </button>
            </li>
          ))}
          {inProject ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => pick(null)}
                className="w-full rounded px-3 py-1.5 text-left text-sm text-error-text hover:bg-surface-card"
              >
                {tx('Quitar del proyecto')}
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
};

/**
 * Lista de técnicos del proyecto y de los disponibles: buscador, filtros y una fila arrastrable por persona con su estado
 * (equipo con su color, «Sin equipo» o «Disponible»). `teams`: [{ key, label, color }]. `onMove(id, teamKey|null)`.
 */
const TechnicianPool = ({ roster, teams, assignedIds, teamOf, onMove }) => {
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
              className="flex cursor-grab items-center gap-2 rounded-md border border-line-subtle bg-surface-card px-2 py-1.5"
            >
              <GripVertical size={14} aria-hidden="true" className="shrink-0 text-ink-muted" />
              <span className="min-w-0 flex-1 truncate text-sm text-ink">{p.label}</span>
              <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-xs', team ? team.color : mine ? NO_TEAM_BADGE : FREE_BADGE)}>
                {team ? team.label : mine ? tx('Sin equipo') : tx('Disponible')}
              </span>
              <MoveMenu person={p} teams={teams} current={team?.key} inProject={mine} onMove={onMove} />
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default TechnicianPool;
