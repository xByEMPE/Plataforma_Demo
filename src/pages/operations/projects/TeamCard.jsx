import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_SECONDARY, INPUT } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { droppedId, isTechnicianDrag, startDrag, teamColor } from './teamColors';

const damagesNote = (n) =>
  n === 1 ? tx('Tiene 1 daño asignado; no se puede quitar todavía.') : tx('Tiene {{n}} daños asignados; no se puede quitar todavía.', { n });
const countLabel = (n) => (n === 1 ? tx('1 técnico') : tx('{{n}} técnicos', { n }));

/**
 * Tarjeta de un equipo: zona para soltar el nombre de un técnico (arrastrado desde la lista o desde otra tarjeta),
 * con sus fichas (cada una se quita con «✕»), «Editar» para renombrarlo y «Quitar» (bloqueado si tiene daños).
 */
const TeamCard = ({ team, index, label, members, damages, onAssign, onUnassign, onRename, onRemove }) => {
  useTranslation();
  const [over, setOver] = useState(false);
  const [editing, setEditing] = useState(false);
  const inputRef = useRef(null);
  const noteId = `wz-team-damages-${index + 1}`;

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const onDrop = (e) => {
    e.preventDefault();
    setOver(false);
    const id = droppedId(e);
    if (id) onAssign(id, team.key);
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- zona para soltar; la alternativa con teclado es «Mover a»
    <div
      role="group"
      aria-label={label}
      data-over={over ? 'true' : undefined}
      onDragOver={(e) => {
        if (!isTechnicianDrag(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
      }}
      onDrop={onDrop}
      className={cn('flex flex-col gap-3 rounded-lg border p-3', over ? 'border-brand bg-brand/10' : 'border-line-subtle bg-surface-card')}
    >
      <div className="flex flex-wrap items-center gap-2">
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            value={team.name}
            onChange={(e) => onRename(team.key, e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setEditing(false)}
            aria-label={tx('Nombre del equipo {{n}}', { n: index + 1 })}
            className={cn(INPUT, 'min-w-0 flex-1')}
          />
        ) : (
          <span title={label} className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-semibold text-ink">{label}</span>
        )}
        <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium', teamColor(index))}>{countLabel(members.length)}</span>
      </div>
      {members.length === 0 ? <p className="text-xs text-ink-muted">{tx('Arrastra un técnico aquí')}</p> : null}
      {members.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {members.map((m) => (
            <li
              key={m.id}
              draggable
              onDragStart={(e) => startDrag(e, m.id)}
              className="flex cursor-grab items-center gap-1 rounded-md border border-line-subtle bg-surface-panel py-1 pl-1 pr-1.5 text-sm text-ink"
            >
              <GripVertical size={14} aria-hidden="true" className="text-ink-muted" />
              {m.label}
              <button
                type="button"
                onClick={() => onUnassign(m.id)}
                aria-label={tx('Quitar a {{nombre}} del proyecto', { nombre: m.name })}
                className="rounded p-0.5 text-ink-muted hover:text-ink"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setEditing((on) => !on)}
          aria-label={editing ? undefined : tx('Editar {{nombre}}', { nombre: label })}
          className={BTN_SECONDARY}
        >
          {editing ? tx('Listo') : tx('Editar')}
        </button>
        <button
          type="button"
          onClick={() => onRemove(team.key)}
          disabled={damages > 0}
          aria-describedby={damages > 0 ? noteId : undefined}
          aria-label={tx('Quitar {{nombre}}', { nombre: label })}
          className={BTN_SECONDARY}
        >
          {tx('Quitar')}
        </button>
      </div>
      {damages > 0 ? (
        <p id={noteId} className="text-xs text-ink-muted">
          {damagesNote(damages)}
        </p>
      ) : null}
    </div>
  );
};

export default TeamCard;
