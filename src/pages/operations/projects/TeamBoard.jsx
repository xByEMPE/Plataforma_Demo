import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_SECONDARY } from '@/lib/classes';
import { newTeamKey, nextTeamName } from './projectWizardLogic';
import TeamCard from './TeamCard';
import TechnicianPool from './TechnicianPool';
import { teamColor } from './teamColors';

/**
 * Técnicos que se pueden poner en un equipo: los que son técnicos y, aunque ya no lo sean, los que están en el proyecto.
 * Un id guardado que no viene en `people` (colaborador inactivo) se lista con un nombre genérico.
 */
const buildRoster = (people, technicianIds) => {
  const selected = new Set(technicianIds);
  const known = new Set(people.map((p) => p.id));
  const listed = people
    .filter((p) => p.isTechnician || selected.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, label: p.isTechnician ? p.name : `${p.name} ${tx('(no es técnico)')}` }));
  const missing = technicianIds
    .filter((id) => !known.has(id))
    .map((id) => ({ id, name: tx('Colaborador inactivo'), label: tx('Colaborador inactivo') }));
  return [...listed, ...missing];
};

const unassignedNote = (n) =>
  n === 1
    ? tx('1 técnico del proyecto sin equipo · Arrastra cada nombre a su equipo')
    : tx('{{n}} técnicos del proyecto sin equipo · Arrastra cada nombre a su equipo', { n });

/**
 * Paso 4, equipos y técnicos en dos paneles: a la izquierda los equipos (tarjetas donde se suelta el nombre de un técnico),
 * a la derecha los técnicos (arrastrables). Estar en el proyecto = estar en un equipo:
 * asignar pone al técnico en `technicianIds` y su equipo en `technicianTeams`; quitarlo lo saca de ambos.
 * `damageCounts` (id de equipo → daños, leído de la base) bloquea «Quitar» en esos equipos.
 * `turbines` son los del parque: «Elegir aerogeneradores» solo ofrece los elegidos para el proyecto (`draft.turbineIds`).
 */
const TeamBoard = ({ draft, set, people, damageCounts = {}, turbines: parkTurbines = [], busy = {} }) => {
  useTranslation();
  // Solo se reparten los aerogeneradores del proyecto (paso 3); sin `turbineIds` en el borrador, todos los del parque.
  const projectTurbineIds = draft.turbineIds;
  const turbines = useMemo(
    () => (Array.isArray(projectTurbineIds) ? parkTurbines.filter((t) => projectTurbineIds.includes(t.id)) : parkTurbines),
    [parkTurbines, projectTurbineIds],
  );
  const [announcement, setAnnouncement] = useState({ text: '', n: 0 });
  const addRef = useRef(null);
  const teams = draft.teams ?? [];
  const assigned = draft.technicianTeams ?? {};
  const roster = useMemo(() => buildRoster(people, draft.technicianIds), [people, draft.technicianIds]);
  const labeled = teams.map((t, i) => ({ key: t.key, label: (t.name ?? '').trim() ? t.name : tx('Nombre del equipo {{n}}', { n: i + 1 }), color: teamColor(i) }));
  // El contenido cambia de nodo en cada aviso: un texto idéntico seguido se vuelve a leer.
  const say = (text) => setAnnouncement((a) => ({ text, n: a.n + 1 }));
  const teamOf = (id) => (teams.some((t) => t.key === assigned[id]) ? assigned[id] : null);
  const unassigned = draft.technicianIds.filter((id) => !teamOf(id)).length;

  const assign = (id, teamKey) => {
    const person = roster.find((p) => p.id === id);
    const team = labeled.find((t) => t.key === teamKey);
    if (!person || !team) return;
    // Ocupado en otro proyecto y aún fuera de este: no se agrega (la base tampoco lo deja guardar).
    if (busy[id] && !draft.technicianIds.includes(id)) return;
    if (draft.technicianIds.includes(id) && assigned[id] === teamKey) return;
    set((prev) => ({
      technicianIds: prev.technicianIds.includes(id) ? prev.technicianIds : [...prev.technicianIds, id],
      technicianTeams: { ...(prev.technicianTeams ?? {}), [id]: teamKey },
    }));
    say(tx('{{nombre}} agregado a {{equipo}}', { nombre: person.name, equipo: team.label }));
  };
  const unassign = (id) => {
    set((prev) => {
      const { [id]: _released, ...rest } = prev.technicianTeams ?? {};
      return { technicianIds: prev.technicianIds.filter((t) => t !== id), technicianTeams: rest };
    });
    const person = roster.find((p) => p.id === id);
    if (person) say(tx('{{nombre}} quitado del proyecto', { nombre: person.name }));
  };

  const add = () =>
    // Se calcula sobre el borrador más reciente para que un doble clic no repita clave ni nombre.
    set((prev) => {
      const current = prev.teams ?? [];
      const team = { key: newTeamKey(current), name: nextTeamName(current) };
      const next = [...current, team];
      const map = { ...(prev.technicianTeams ?? {}) };
      // Sin equipos todo equipo guardado es obsoleto: el primer equipo recibe a los técnicos del proyecto.
      if (current.length === 0) prev.technicianIds.forEach((id) => (map[id] = team.key));
      return { teams: next, technicianTeams: map };
    });
  // Un aerogenerador es de un solo equipo: quedarse con los de `turbineIds` los quita de los demás.
  const setTurbines = (teamKey, turbineIds) => {
    const team = labeled.find((t) => t.key === teamKey);
    const moved = turbines.find((t) => turbineIds.includes(t.id) && turbineOwner(t.id, teamKey));
    if (team && moved) say(tx('{{aerogenerador}} pasa a {{equipo}}', { aerogenerador: moved.name, equipo: team.label }));
    set((prev) => {
      const taken = new Set(turbineIds);
      return {
        teams: (prev.teams ?? []).map((t) =>
          t.key === teamKey
            ? { ...t, turbineIds }
            : { ...t, turbineIds: (t.turbineIds ?? []).filter((id) => !taken.has(id)) },
        ),
      };
    });
  };
  const turbineOwner = (id, teamKey) => {
    const at = teams.findIndex((t) => t.key !== teamKey && (t.turbineIds ?? []).includes(id));
    return at < 0 ? null : labeled[at].label;
  };
  const rename = (key, name) => set((prev) => ({ teams: (prev.teams ?? []).map((t) => (t.key === key ? { ...t, name } : t)) }));
  const remove = (key) => {
    set((prev) => ({
      teams: (prev.teams ?? []).filter((t) => t.key !== key),
      technicianTeams: Object.fromEntries(Object.entries(prev.technicianTeams ?? {}).map(([id, k]) => [id, k === key ? null : k])),
    }));
    // El botón quitado desaparece: el foco pasa a «+ Nuevo equipo» para no perderse.
    addRef.current?.focus();
  };

  const total = draft.technicianIds.length - unassigned;
  return (
    <div className="flex flex-col gap-3">
      <p role="status" aria-live="polite" className="sr-only">
        <span key={announcement.n}>{announcement.text}</span>
      </p>
      {unassigned > 0 ? (
        <p className="rounded-lg border border-status-alert/40 bg-status-alert/10 px-3 py-2 text-sm text-status-alert">{unassignedNote(unassigned)}</p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="wz-teams-title" className="flex flex-col gap-3 rounded-lg border border-line-subtle p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 id="wz-teams-title" className="text-sm font-semibold text-ink">
              {tx('Equipos ({{n}})', { n: teams.length })}
            </h3>
            <button ref={addRef} type="button" onClick={add} className={BTN_SECONDARY}>
              {tx('+ Nuevo equipo')}
            </button>
          </div>
          <div className="flex flex-col gap-3">
            {teams.map((t, i) => (
              <TeamCard
                key={t.key}
                team={t}
                index={i}
                label={labeled[i].label}
                members={roster.filter((p) => draft.technicianIds.includes(p.id) && assigned[p.id] === t.key)}
                damages={(t.id && damageCounts[t.id]) || 0}
                turbines={turbines}
                turbineOwner={(id) => turbineOwner(id, t.key)}
                onTurbines={setTurbines}
                onAssign={assign}
                onUnassign={unassign}
                onRename={rename}
                onRemove={remove}
              />
            ))}
          </div>
          <p className="text-xs text-ink-muted">{total === 1 ? tx('1 técnico asignado') : tx('{{n}} técnicos asignados', { n: total })}</p>
        </section>
        <TechnicianPool roster={roster} teams={labeled} assignedIds={draft.technicianIds} teamOf={teamOf} busy={busy} />
      </div>
    </div>
  );
};

export default TeamBoard;
