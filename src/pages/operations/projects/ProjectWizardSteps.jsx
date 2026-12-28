import React, { useMemo, useState } from 'react';
import { Wrench, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { INPUT } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { avanceUnit, validateStep } from './projectWizardLogic';
import TeamsSection from './TeamsSection';

const Field = ({ id, label, children, hint }) => (
  <div className="flex flex-col gap-1.5">
    <label htmlFor={id} className="text-sm font-medium text-ink">
      {label}
    </label>
    {children}
    {hint ? <p className="text-xs text-ink-muted">{hint}</p> : null}
  </div>
);

const Select = ({ id, value, onChange, children }) => (
  <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={INPUT}>
    {children}
  </select>
);

const LINES = [
  { id: 'Palas', icon: Zap, label: 'Palas', desc: 'Inspección y reparación' },
  { id: 'Mantenimiento', icon: Wrench, label: 'Mantenimiento', desc: 'Preventivo y correctivo' },
];

/** Paso 1: el servicio fija la línea (la categoría del servicio decide cuál existe). */
export const ServiceStep = ({ draft, set, services, service }) => {
  useTranslation();
  const line = service?.line;
  return (
    <div className="flex flex-col gap-5">
      <Field id="wz-service" label={tx('Servicio')}>
        <Select id="wz-service" value={draft.serviceId} onChange={(v) => set({ serviceId: v })}>
          <option value="">{tx('Elige un servicio')}</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-ink">{tx('Línea')}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {LINES.map(({ id, icon: Icon, label, desc }) => {
            const on = line === id;
            return (
              <label
                key={id}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-lg border p-3',
                  on ? 'border-brand/50 bg-brand/10' : 'border-line-subtle',
                  !on && 'opacity-50',
                )}
              >
                <input type="radio" name="wz-line" checked={on} disabled={!on} onChange={() => {}} className="mt-1" />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Icon size={16} aria-hidden="true" />
                    {tx(label)}
                  </span>
                  <span className="text-xs text-ink-muted">{tx(desc)}</span>
                </span>
              </label>
            );
          })}
        </div>
        {line ? <p className="text-xs text-ink-muted">{tx('Este servicio solo existe en la línea {{linea}}.', { linea: tx(line) })}</p> : null}
      </fieldset>
    </div>
  );
};

const coordsLabel = ({ lat, lon }) =>
  lat == null || lon == null ? tx('Sin coordenadas en el catálogo') : `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}`;

/** Paso 2: el parque autollena ubicación, cliente, modelo y encargado (este último aún no existe en la base). */
export const LocationStep = ({ draft, set, parks, park }) => {
  useTranslation();
  const rows = [
    ['Ubicación', park?.location],
    ['Cliente', park?.clientName],
    ['Coordenadas', park ? coordsLabel(park) : null],
    ['Modelo de máquina', park?.model],
    ['Encargado del parque', null],
  ];
  // Solo se llena el # de WTG si está vacío: nunca pisa lo que el usuario ya escribió.
  const onPark = (id) => {
    const picked = parks.find((p) => p.id === id);
    const empty = draft.turbines === '' || draft.turbines == null;
    set(empty && picked?.turbineCount ? { parkId: id, turbines: String(picked.turbineCount) } : { parkId: id });
  };
  return (
    <div className="flex flex-col gap-5">
      <Field id="wz-park" label={tx('Parque')}>
        <Select id="wz-park" value={draft.parkId} onChange={onPark}>
          <option value="">{tx('Elige un parque')}</option>
          {parks.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <div role="group" aria-label={tx('Datos del parque')} className="rounded-lg border border-line-subtle bg-surface-card p-4">
        <dl className="grid gap-3 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{tx(k)}</dt>
              <dd className="text-sm text-ink">{park && v ? v : '—'}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
};

/** Paso 3: fechas, # de WTG asignados y la unidad con la que se mide el avance. */
export const DatesStep = ({ draft, set, park, service, invalid }) => {
  useTranslation();
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="wz-start" label={tx('Fecha de inicio')}>
          <input id="wz-start" type="date" value={draft.startDate} onChange={(e) => set({ startDate: e.target.value })} className={INPUT} />
        </Field>
        <Field id="wz-end" label={tx('Fecha de fin')}>
          <input id="wz-end" type="date" value={draft.endDate} onChange={(e) => set({ endDate: e.target.value })} className={INPUT} />
        </Field>
      </div>
      <Field
        id="wz-wtg"
        label={tx('Aerogeneradores asignados')}
        hint={park?.turbineCount != null ? tx('El parque tiene {{n}} aerogeneradores.', { n: park.turbineCount }) : undefined}
      >
        <input
          id="wz-wtg"
          type="number"
          min={1}
          max={park?.turbineCount ?? undefined}
          inputMode="numeric"
          value={draft.turbines}
          onChange={(e) => set({ turbines: e.target.value })}
          className={INPUT}
        />
      </Field>
      <p className="text-sm text-ink-muted">{tx('El avance se mide por {{unidad}}.', { unidad: tx(avanceUnit(service)) })}</p>
      {invalid.length > 0 ? (
        <ul role="alert" className="rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
          {invalid.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

/**
 * Paso 4: supervisor, planner de la línea y coordinador (cada menú solo lista a quien tiene ese rol), equipos del
 * proyecto y técnicos con su equipo. Los errores del paso se muestran aquí mismo (los de otros pasos los pinta la página).
 */
export const TeamStep = ({ draft, set, people, line }) => {
  useTranslation();
  const [filter, setFilter] = useState('');
  const teams = draft.teams ?? [];
  const errors = useMemo(() => validateStep('team', draft), [draft]);
  const technicians = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return people.filter((p) => p.isTechnician && (!term || p.name.toLowerCase().includes(term)));
  }, [people, filter]);
  // Con un solo equipo, quien se marca queda en él; al desmarcar se suelta su equipo.
  const toggle = (id) =>
    set((prev) => {
      const on = prev.technicianIds.includes(id);
      const only = (prev.teams ?? []).length === 1 ? prev.teams[0].key : null;
      const { [id]: _released, ...rest } = prev.technicianTeams ?? {};
      return {
        technicianIds: on ? prev.technicianIds.filter((t) => t !== id) : [...prev.technicianIds, id],
        technicianTeams: on || !only ? rest : { ...rest, [id]: only },
      };
    });
  const setTeam = (id, teamKey) => set({ technicianTeams: { ...(draft.technicianTeams ?? {}), [id]: teamKey || null } });
  const personSelect = (id, label, field, role, optional = false) => {
    const saved = draft[field];
    const options = people.filter((p) => p.roles?.includes(role) || p.id === saved);
    return (
      <Field id={id} label={label} hint={optional ? tx('Opcional') : undefined}>
        <Select id={id} value={saved} onChange={(v) => set({ [field]: v })}>
          <option value="">{tx('Elige una persona')}</option>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.roles?.includes(role) ? p.name : `${p.name} ${tx('(sin el rol)')}`}
            </option>
          ))}
        </Select>
      </Field>
    );
  };
  const maintenance = line === 'Mantenimiento';
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-3">
        {personSelect('wz-sup', tx('Supervisor'), 'supervisorId', 'supervisor')}
        {personSelect('wz-plan', maintenance ? tx('Planner de mantenimiento') : tx('Planner de palas'), 'plannerId', maintenance ? 'planner_mtto' : 'planner_palas')}
        {personSelect('wz-coord', tx('Coordinador'), 'coordinatorId', 'coord_palas', true)}
      </div>
      <TeamsSection draft={draft} set={set} />
      {errors.length > 0 ? (
        <ul role="alert" className="rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
          {errors.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-ink">
          {tx('Técnicos')} <span className="text-xs font-normal text-ink-muted">({draft.technicianIds.length})</span>
        </legend>
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label={tx('Buscar técnico')}
          placeholder={tx('Buscar técnico')}
          className={INPUT}
        />
        <ul className="max-h-56 overflow-y-auto rounded-lg border border-line-subtle">
          {technicians.length === 0 ? <li className="p-3 text-sm text-ink-muted">{tx('Sin técnicos que coincidan.')}</li> : null}
          {technicians.map((p) => {
            const selected = draft.technicianIds.includes(p.id);
            return (
              <li key={p.id} className="flex flex-wrap items-center border-b border-line-subtle last:border-0 sm:flex-nowrap sm:pr-3">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2 text-sm text-ink hover:bg-surface-card/50">
                  <input type="checkbox" checked={selected} onChange={() => toggle(p.id)} />
                  {p.name}
                </label>
                {selected && teams.length > 0 ? (
                  <div className="w-full px-3 pb-2 sm:w-48 sm:shrink-0 sm:p-0">
                    <select
                      value={draft.technicianTeams?.[p.id] ?? ''}
                      onChange={(e) => setTeam(p.id, e.target.value)}
                      aria-label={tx('Equipo de {{nombre}}', { nombre: p.name })}
                      className={INPUT}
                    >
                      <option value="">{tx('Sin equipo')}</option>
                      {teams.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </fieldset>
    </div>
  );
};
