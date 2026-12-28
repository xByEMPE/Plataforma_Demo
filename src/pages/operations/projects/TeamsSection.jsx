import React, { useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_SECONDARY, INPUT } from '@/lib/classes';
import { newTeamKey, nextTeamName } from './projectWizardLogic';

const damagesNote = (n) =>
  n === 1 ? tx('Tiene 1 daño asignado; no se puede quitar todavía.') : tx('Tiene {{n}} daños asignados; no se puede quitar todavía.', { n });

/**
 * Equipos del proyecto: «Agregar equipo» crea «Equipo N»; cada nombre se edita en su campo; «Quitar» elimina el equipo y
 * deja sin equipo a sus técnicos. Con un solo equipo, los técnicos marcados sin equipo se asignan solos a él.
 * Un equipo guardado con daños asignados (`damageCounts`: id → n, leído de la base) no se puede quitar: el informe
 * PRO-002 dejaría de mostrar esos daños hasta que exista la reasignación.
 */
const TeamsSection = ({ draft, set, damageCounts = {} }) => {
  useTranslation();
  const teams = draft.teams ?? [];
  const addRef = useRef(null);

  const add = () => {
    // Se calcula sobre el borrador más reciente para que un doble clic no repita clave ni nombre.
    set((prev) => {
      const current = prev.teams ?? [];
      const team = { key: newTeamKey(current), name: nextTeamName(current) };
      const next = [...current, team];
      const assigned = { ...(prev.technicianTeams ?? {}) };
      if (next.length === 1) prev.technicianIds.forEach((id) => (assigned[id] = assigned[id] ?? team.key));
      return { teams: next, technicianTeams: assigned };
    });
  };
  const rename = (key, name) => set((prev) => ({ teams: (prev.teams ?? []).map((t) => (t.key === key ? { ...t, name } : t)) }));
  const remove = (key) => {
    set((prev) => ({
      teams: (prev.teams ?? []).filter((t) => t.key !== key),
      technicianTeams: Object.fromEntries(Object.entries(prev.technicianTeams ?? {}).map(([id, k]) => [id, k === key ? null : k])),
    }));
    // El botón quitado desaparece: el foco pasa a «Agregar equipo» para no perderse.
    addRef.current?.focus();
  };

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-ink">
        {tx('Equipos')} <span className="text-xs font-normal text-ink-muted">({teams.length})</span>
      </legend>
      <ul className="flex flex-col gap-2">
        {teams.map((t, i) => {
          const n = i + 1;
          const damages = (t.id && damageCounts[t.id]) || 0;
          const noteId = `wz-team-damages-${n}`;
          const label = (t.name ?? '').trim() ? t.name : tx('Nombre del equipo {{n}}', { n });
          return (
            <li key={t.key} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={t.name}
                  onChange={(e) => rename(t.key, e.target.value)}
                  aria-label={tx('Nombre del equipo {{n}}', { n })}
                  className={INPUT}
                />
                <button
                  type="button"
                  onClick={() => remove(t.key)}
                  disabled={damages > 0}
                  aria-describedby={damages > 0 ? noteId : undefined}
                  aria-label={tx('Quitar {{nombre}}', { nombre: label })}
                  className={`${BTN_SECONDARY} shrink-0`}
                >
                  <X size={14} aria-hidden="true" />
                  {tx('Quitar')}
                </button>
              </div>
              {damages > 0 ? (
                <p id={noteId} className="text-xs text-ink-muted">
                  {damagesNote(damages)}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div>
        <button ref={addRef} type="button" onClick={add} className={BTN_SECONDARY}>
          <Plus size={14} aria-hidden="true" />
          {tx('Agregar equipo')}
        </button>
      </div>
    </fieldset>
  );
};

export default TeamsSection;
