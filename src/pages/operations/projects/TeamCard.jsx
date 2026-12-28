import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_SECONDARY, INPUT } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { droppedId, isTechnicianDrag, startDrag } from './teamDrag';
import { teamColor } from './teamColors';

const damagesNote = (n) =>
  n === 1 ? tx('Tiene 1 daño asignado; no se puede quitar todavía.') : tx('Tiene {{n}} daños asignados; no se puede quitar todavía.', { n });
const countLabel = (n) => (n === 1 ? tx('1 técnico') : tx('{{n}} técnicos', { n }));

/**
 * Tarjeta de un equipo: zona para soltar el nombre de un técnico (arrastrado desde la lista o desde otra tarjeta),
 * con sus fichas (cada una se quita con «✕»), «Editar» para renombrarlo y «Quitar» (bloqueado si tiene daños).
 */
const TeamCard = ({ team, index, label, members, damages, turbines = [], turbineOwner = () => null, onTurbines = () => {}, onAssign, onUnassign, onRename, onRemove }) => {
  useTranslation();
  const [over, setOver] = useState(false);
  const [picking, setPicking] = useState(false);
  const chosen = team.turbineIds ?? [];
  const chosenNames = turbines.filter((t) => chosen.includes(t.id)).map((t) => t.name);
  const toggleTurbine = (id, on) => onTurbines(team.key, on ? [...chosen, id] : chosen.filter((x) => x !== id));
  const [editing, setEditing] = useState(false);
  const inputRef = useRef(null);
  const rootRef = useRef(null);
  const editRef = useRef(null);
  const startName = useRef('');
  const pendingFocus = useRef(null);
  const noteId = `wz-team-damages-${index + 1}`;

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  // Un elemento enfocado que desaparece deja el foco en el cuerpo: tras quitar una ficha pasa a la siguiente (o a «Editar»).
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    const chip = [...(rootRef.current?.querySelectorAll('[data-chip]') ?? [])].find((el) => el.dataset.chip === target);
    (chip?.querySelector('button') ?? editRef.current)?.focus();
  }, [members]);

  const unassign = (id) => {
    const at = members.findIndex((m) => m.id === id);
    pendingFocus.current = members[at + 1]?.id ?? 'edit';
    onUnassign(id);
  };
  const toggleEditing = () => {
    if (!editing) startName.current = team.name;
    setEditing((on) => !on);
  };
  const leaveEditing = (discard) => {
    if (discard) onRename(team.key, startName.current);
    setEditing(false);
    editRef.current?.focus();
  };
  const onDrop = (e) => {
    e.preventDefault();
    setOver(false);
    const id = droppedId(e);
    if (id) onAssign(id, team.key);
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- zona para soltar; la alternativa con teclado es «Mover a»
    <div
      ref={rootRef}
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
            onKeyDown={(e) => {
              if (e.key === 'Enter') leaveEditing(false);
              if (e.key === 'Escape') leaveEditing(true);
            }}
            onBlur={() => setEditing(false)}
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
              data-chip={m.id}
              draggable
              onDragStart={(e) => startDrag(e, m.id)}
              className="flex cursor-grab items-center gap-1 rounded-md border border-line-subtle bg-surface-panel py-1 pl-1 pr-1.5 text-sm text-ink"
            >
              <GripVertical size={14} aria-hidden="true" className="text-ink-muted" />
              {m.label}
              <button
                type="button"
                onClick={() => unassign(m.id)}
                aria-label={tx('Quitar a {{nombre}} del proyecto', { nombre: m.name })}
                className="rounded p-0.5 text-ink-muted hover:text-ink"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-ink">{tx('Aerogeneradores ({{n}})', { n: chosen.length })}</p>
        {chosenNames.length > 0 ? <p className="text-xs text-ink-muted">{chosenNames.join(', ')}</p> : null}
        {turbines.length > 0 ? (
          <button
            type="button"
            onClick={() => setPicking((on) => !on)}
            aria-expanded={picking}
            aria-controls={picking ? `wz-team-turbines-${index + 1}` : undefined}
            aria-label={tx('Elegir aerogeneradores de {{nombre}}', { nombre: label })}
            className={cn(BTN_SECONDARY, 'self-start')}
          >
            {tx('Elegir aerogeneradores')}
          </button>
        ) : null}
        {picking ? (
          <fieldset id={`wz-team-turbines-${index + 1}`} className="flex flex-wrap gap-x-4 gap-y-1 rounded-md border border-line-subtle p-2">
            <legend className="px-1 text-xs text-ink-muted">{tx('Aerogeneradores de {{nombre}}', { nombre: label })}</legend>
            {turbines.map((t) => {
              const owner = turbineOwner(t.id);
              return (
                <label key={t.id} className="flex items-center gap-1.5 text-sm text-ink">
                  <input type="checkbox" checked={chosen.includes(t.id)} onChange={(e) => toggleTurbine(t.id, e.target.checked)} />
                  {owner ? `${t.name} ${tx('({{equipo}})', { equipo: owner })}` : t.name}
                </label>
              );
            })}
          </fieldset>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          ref={editRef}
          onMouseDown={(e) => editing && e.preventDefault()} // no le quita el foco al campo antes de «Listo»
          onClick={toggleEditing}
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
