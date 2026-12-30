import React, { useMemo } from 'react';
import { Wrench, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { BTN_SECONDARY, INPUT } from '@/lib/classes';
import { cn } from '@/lib/utils';
import {
  LOCKED_TURBINE, NO_PARK_TURBINES, PICK_TURBINES, PICK_WORKDAY, WEEKDAYS, avanceUnit, clearTeamTurbines, keepProjectTurbines, minutesLabel, timeZoneForState, validateStep, workWeek,
} from './projectWizardLogic';
import TeamBoard from './TeamBoard';

const Field = ({ id, label, children, hint }) => (
  <div className="flex flex-col gap-1.5">
    <label htmlFor={id} className="text-sm font-medium text-ink">
      {label}
    </label>
    {children}
    {hint ? (
      <p id={`${id}-hint`} className="text-xs text-ink-muted">
        {hint}
      </p>
    ) : null}
  </div>
);

const Select = ({ id, value, onChange, children, describedBy, disabled = false }) => (
  <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} disabled={disabled} className={INPUT}>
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
  const serviceOptions = useMemo(() => services.map((s) => ({ value: s.id, label: s.name })), [services]);
  return (
    <div className="flex flex-col gap-5">
      <Field id="wz-service" label={tx('Servicio')}>
        <SearchableSelect
          id="wz-service"
          value={draft.serviceId}
          options={serviceOptions}
          onChange={(v) => set({ serviceId: v })}
          placeholder={tx('Elige un servicio')}
        />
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

/**
 * Paso 2: el parque autollena ubicación, cliente, modelo y encargado (este último aún no existe en la base).
 * Con aerogeneradores bloqueados (`lockedTurbineIds`, al editar: tienen daños no quitados o capturas de campo en el
 * proyecto, aunque aún no estén en sus aerogeneradores guardados) el parque no se puede cambiar.
 */
export const LocationStep = ({ draft, set, parks, park, lockedTurbineIds = [] }) => {
  useTranslation();
  const parkLocked = lockedTurbineIds.length > 0;
  const parkOptions = useMemo(() => parks.map((p) => ({ value: p.id, label: p.name })), [parks]);
  const rows = [
    ['Ubicación', park?.location],
    ['Cliente', park?.clientName],
    ['Coordenadas', park ? coordsLabel(park) : null],
    ['Modelo de máquina', park?.model],
    ['Encargado del parque', null],
  ];
  // Otro parque: sus aerogeneradores son otros, así que se vacían los del proyecto y los de cada equipo.
  const onPark = (id) => {
    set((prev) => ({
      parkId: id,
      ...(id !== prev.parkId && { turbineIds: [], teams: clearTeamTurbines(prev.teams) }),
    }));
  };
  return (
    <div className="flex flex-col gap-5">
      <Field
        id="wz-park"
        label={tx('Parque')}
        hint={parkLocked ? tx('No se puede cambiar el parque: hay aerogeneradores con daños o capturas') : undefined}
      >
        <SearchableSelect
          id="wz-park"
          value={draft.parkId}
          options={parkOptions}
          onChange={onPark}
          placeholder={tx('Elige un parque')}
          disabled={parkLocked}
          describedBy={parkLocked ? 'wz-park-hint' : undefined}
        />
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

const FIELDSET = 'flex flex-col gap-3 rounded-lg border border-line-subtle p-3';
const LEGEND = 'px-1 text-sm font-medium text-ink';
const LOCKED_NOTE_ID = 'wz-turbines-locked';

/**
 * Aerogeneradores del proyecto: casillas con los del parque y «Todos». Quitar uno también lo saca del reparto del paso 4.
 * Los de `lockedIds` (con daños o capturas, leídos de la base al editar) quedan bloqueados (siempre están entre los
 * elegidos: el parque no se puede cambiar y al guardar se agregan). `onRetry` vuelve a pedir los del parque si fallaron.
 */
const TurbinePicker = ({ draft, set, turbines, status, lockedIds = [], onRetry }) => {
  const chosen = draft.turbineIds ?? [];
  const locked = new Set(lockedIds);
  const toggle = (id, on) =>
    set((prev) => {
      const current = prev.turbineIds ?? [];
      const next = on ? [...current.filter((x) => x !== id), id] : current.filter((x) => x !== id);
      return { turbineIds: next, teams: keepProjectTurbines(prev.teams ?? [], next) };
    });
  const all = () => set({ turbineIds: turbines.map((t) => t.id) });
  const lockedShown = turbines.some((t) => locked.has(t.id));
  return (
    <fieldset className={FIELDSET}>
      <legend className={LEGEND}>{tx('Aerogeneradores del proyecto')}</legend>
      {status === 'loading' ? <p className="text-xs text-ink-muted">{tx('Cargando aerogeneradores…')}</p> : null}
      {status === 'failed' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs text-ink-muted">{tx('No se pudieron cargar los aerogeneradores del parque.')}</p>
          {onRetry ? (
            <button type="button" onClick={onRetry} className={BTN_SECONDARY}>
              {tx('Reintentar')}
            </button>
          ) : null}
        </div>
      ) : null}
      {status === 'ready' && turbines.length === 0 ? (
        <p className="rounded-lg border border-status-alert/40 bg-status-alert/10 px-3 py-2 text-sm text-status-alert">{tx(NO_PARK_TURBINES)}</p>
      ) : null}
      {turbines.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={all} className={BTN_SECONDARY}>
              {tx('Todos')}
            </button>
            <p className="text-xs text-ink-muted">{tx('{{n}} de {{total}} elegidos', { n: chosen.length, total: turbines.length })}</p>
          </div>
          {chosen.length === 0 ? <p className="text-xs text-status-alert">{tx(PICK_TURBINES)}</p> : null}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
            {turbines.map((t) => {
              const isLocked = locked.has(t.id);
              return (
                <label key={t.id} className={cn('flex items-center gap-1.5 text-sm text-ink', isLocked && 'text-ink-muted')}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(t.id)}
                    disabled={isLocked}
                    aria-describedby={isLocked ? LOCKED_NOTE_ID : undefined}
                    onChange={(e) => toggle(t.id, e.target.checked)}
                  />
                  {t.name}
                </label>
              );
            })}
          </div>
          {lockedShown ? (
            <p id={LOCKED_NOTE_ID} className="text-xs text-ink-muted">
              {tx(LOCKED_TURBINE)}
            </p>
          ) : null}
        </>
      ) : null}
    </fieldset>
  );
};

/** Jornada: minutos por día y días de trabajo (1 = lunes … 7 = domingo), con los totales por semana. */
const WorkdayFields = ({ draft, set }) => {
  const days = draft.workWeekdays ?? [];
  const { workDaysPerWeek, workHoursPerWeek } = workWeek(draft.dailyWorkMinutes, days);
  const toggle = (day, on) =>
    set((prev) => {
      const current = prev.workWeekdays ?? [];
      return { workWeekdays: (on ? [...current, day] : current.filter((d) => d !== day)).filter((d, i, a) => a.indexOf(d) === i).sort((a, b) => a - b) };
    });
  const onMinutes = (value) => set({ dailyWorkMinutes: value === '' ? '' : Number(value) });
  const length = minutesLabel(draft.dailyWorkMinutes);
  return (
    <fieldset className={FIELDSET}>
      <legend className={LEGEND}>{tx('Jornada')}</legend>
      <div className="max-w-xs">
        <Field id="wz-minutes" label={tx('Minutos por día')} hint={length || undefined}>
          <input
            id="wz-minutes"
            type="number"
            min={1}
            max={1440}
            inputMode="numeric"
            value={draft.dailyWorkMinutes ?? ''}
            onChange={(e) => onMinutes(e.target.value)}
            aria-describedby={length ? 'wz-minutes-hint' : undefined}
            className={INPUT}
          />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-ink">{tx('Días de trabajo')}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {WEEKDAYS.map(([day, label]) => (
            <label key={day} className="flex items-center gap-1.5 text-sm text-ink">
              <input type="checkbox" checked={days.includes(day)} onChange={(e) => toggle(day, e.target.checked)} />
              {tx(label)}
            </label>
          ))}
        </div>
        {days.length === 0 ? <p className="text-xs text-status-alert">{tx(PICK_WORKDAY)}</p> : null}
      </fieldset>
      {draft.dailyWorkMinutes === '' || draft.dailyWorkMinutes == null ? (
        <p className="text-xs text-status-alert">{tx('Indica los minutos por día.')}</p>
      ) : null}
      <p className="text-xs text-ink-muted">
        {tx('{{dias}} días · {{horas}} h por semana', { dias: workDaysPerWeek, horas: workHoursPerWeek })}
      </p>
    </fieldset>
  );
};

/**
 * Paso 3: fechas, aerogeneradores del proyecto (el # de WTG se calcula de los elegidos), jornada, zona horaria (por el
 * estado del parque), la casilla de la app de campo y la unidad con la que se mide el avance.
 */
export const DatesStep = ({
  draft, set, park, service, invalid, turbines = [], turbinesStatus = 'ready', lockedTurbineIds = [], onRetryTurbines,
}) => {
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
      <TurbinePicker draft={draft} set={set} turbines={turbines} status={turbinesStatus} lockedIds={lockedTurbineIds} onRetry={onRetryTurbines} />
      <WorkdayFields draft={draft} set={set} />
      <p className="text-sm text-ink-muted">{tx('Zona horaria: {{zona}}', { zona: timeZoneForState(park?.state) })}</p>
      <label className="flex items-center gap-2 text-sm font-medium text-ink">
        <input type="checkbox" checked={Boolean(draft.fieldApp)} onChange={(e) => set({ fieldApp: e.target.checked })} />
        {tx('Usar en la app de campo')}
      </label>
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
 * proyecto y técnicos (se arrastran a su equipo). Los errores del paso se muestran aquí mismo (los de otros pasos los pinta la página).
 * Si nadie tiene el puesto de un menú, una pista lo dice (el coordinador es opcional: solo avisa).
 * `damageCounts` (id de equipo → daños asignados) llega de la base y bloquea «Quitar» en esos equipos.
 */
export const TeamStep = ({ draft, set, people, line, damageCounts, turbines = [], busy = {} }) => {
  useTranslation();
  const errors = useMemo(() => validateStep('team', draft), [draft]);
  const personSelect = (id, label, field, role, nobody, optional = false) => {
    const saved = draft[field];
    const options = people.filter((p) => p.roles?.includes(role) || p.id === saved);
    // Sin nadie con el puesto el menú queda vacío: la pista dice dónde asignarlo.
    const empty = !people.some((p) => p.roles?.includes(role));
    const hint = [optional ? tx('Opcional') : null, empty ? nobody : null].filter(Boolean).join(' · ') || undefined;
    return (
      <Field id={id} label={label} hint={hint}>
        <Select id={id} value={saved} onChange={(v) => set({ [field]: v })} describedBy={hint ? `${id}-hint` : undefined}>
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
        {personSelect('wz-sup', tx('Supervisor'), 'supervisorId', 'supervisor', tx('Nadie tiene el puesto de supervisor. Asígnalo en Colaboradores.'))}
        {maintenance
          ? personSelect('wz-plan', tx('Planner de mantenimiento'), 'plannerId', 'planner_mtto', tx('Nadie tiene el puesto de planner de mantenimiento. Asígnalo en Colaboradores.'))
          : personSelect('wz-plan', tx('Planner de palas'), 'plannerId', 'planner_palas', tx('Nadie tiene el puesto de planner de palas. Asígnalo en Colaboradores.'))}
        {personSelect('wz-coord', tx('Coordinador'), 'coordinatorId', 'coord_palas', tx('Nadie tiene el puesto de coordinador. Asígnalo en Colaboradores.'), true)}
      </div>
      <TeamBoard draft={draft} set={set} people={people} damageCounts={damageCounts} turbines={turbines} busy={busy} />
      {errors.length > 0 ? (
        <ul role="status" aria-live="polite" className="rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
          {errors.map((m, i) => (
            <li key={`${i}-${m}`}>{m}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};
