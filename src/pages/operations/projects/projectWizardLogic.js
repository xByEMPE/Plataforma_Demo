import { tx } from '@/i18n/tx';

export const WIZARD_VERSION = 2;
export const WIZARD_STEPS = Object.freeze(['service', 'location', 'dates', 'team']);
const WIZARD_STEPS_PALAS = Object.freeze([...WIZARD_STEPS, 'damages']);

/**
 * Pasos del asistente según la línea del servicio: la línea Palas agrega el paso 5 «Daños» (se captura sobre el
 * proyecto ya guardado); las demás se quedan con los 4 de siempre.
 * `damages: false` (quien no gestiona daños) deja los 4 pasos aun en Palas.
 * @param {string|undefined} line
 * @param {{ damages?: boolean }} [options]
 * @returns {readonly string[]}
 */
export const wizardSteps = (line, { damages = true } = {}) => (line === 'Palas' && damages ? WIZARD_STEPS_PALAS : WIZARD_STEPS);

/** Borrador inicial del asistente (se guarda tal cual en el equipo). */
export const INITIAL_DRAFT = Object.freeze({
  step: 'service',
  serviceId: '',
  parkId: '',
  startDate: '',
  endDate: '',
  turbines: '',
  supervisorId: '',
  plannerId: '',
  coordinatorId: '',
  technicianIds: [],
  // Equipos del proyecto: { key, id?, name }. `key` es el id en la base o una clave local (`new-N`) si es nuevo.
  teams: [],
});

/**
 * Huella estable de los campos que edita el asistente (técnicos ordenados). En edición, el borrador local solo se
 * restaura si se guardó partiendo de un proyecto con esta misma huella.
 */
export const draftFingerprint = (d) =>
  JSON.stringify([
    d.serviceId ?? '', d.parkId ?? '', d.startDate ?? '', d.endDate ?? '', String(d.turbines ?? ''),
    d.supervisorId ?? '', d.plannerId ?? '', d.coordinatorId ?? '', [...(d.technicianIds ?? [])].sort(),
    d.name ?? '', d.clientId ?? '', d.turbinesPlanned ?? '',
    Object.entries(d.technicianTeams ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    (d.teams ?? []).map((t) => [t.key, t.id ?? null, t.name ?? '', [...(t.turbineIds ?? [])].sort()]),
  ]);

/** Al cambiar de parque los aerogeneradores elegidos ya no pertenecen a él: se vacían en todos los equipos. */
export const clearTeamTurbines = (teams = []) => teams.map((t) => ({ ...t, turbineIds: [] }));

/**
 * Campos que el asistente guarda. En alta (`baseline` ausente) van todos. En edición `baseline` es el proyecto tal como
 * se cargó: el nombre se regenera solo si cambia el servicio o el parque, el cliente solo si cambia el parque y los WTG
 * solo si cambió el número; si no, se omiten y la base conserva los suyos.
 */
export const projectFields = (draft, { service, park }, baseline) => {
  const parkChanged = !baseline || draft.parkId !== baseline.parkId;
  const serviceChanged = !baseline || draft.serviceId !== baseline.serviceId;
  const turbinesChanged = !baseline || String(draft.turbines ?? '') !== String(baseline.turbines ?? '');
  return {
    ...((parkChanged || serviceChanged) && { name: `${service.name} · ${park.name}` }),
    ...(parkChanged && { clientId: park.clientId }),
    windFarmId: park.id,
    serviceId: service.id,
    serviceLine: service.line,
    supervisorId: draft.supervisorId || null,
    plannerId: draft.plannerId || null,
    coordinatorId: draft.coordinatorId || null,
    startDate: draft.startDate,
    endDate: draft.endDate,
    ...(turbinesChanged && { turbines: Number(draft.turbines) }),
    technicianIds: draft.technicianIds,
    // Equipos del proyecto y equipo de cada técnico (la clave de equipo se traduce a id al guardar).
    ...(draft.technicianTeams && { technicianTeams: draft.technicianTeams }),
    // `damageCount` solo se muestra (no se guarda).
    teams: (draft.teams ?? []).map(({ damageCount: _shown, ...team }) => team),
  };
};

const normName = (name) => (name ?? '').trim().toLowerCase();

/** Nombre por omisión de un equipo nuevo: «Equipo N» con el menor N que no esté en uso. */
export const nextTeamName = (teams = []) => {
  const used = new Set(teams.map((t) => normName(t.name)));
  let n = 1;
  while (used.has(`equipo ${n}`)) n += 1;
  return `Equipo ${n}`;
};

/** Clave local única (`new-N`) para un equipo nuevo. */
export const newTeamKey = (teams = []) => {
  const used = new Set(teams.map((t) => t.key));
  let n = 1;
  while (used.has(`new-${n}`)) n += 1;
  return `new-${n}`;
};

/** Unidad de avance: la reparación de palas se mide por reparación; todo lo demás, por máquina (WTG). */
export const avanceUnit = (service) =>
  service?.line === 'Palas' && /reparaci/i.test(service?.name ?? '') ? 'reparación' : 'máquina (WTG)';

/**
 * Errores de un paso separados en `missing` (falta un dato) e `invalid` (hay un dato, pero no es válido). Ambos
 * bloquean «Siguiente». En los pasos 1-3 la página solo muestra `invalid`; el paso 4 pinta su propia lista con todos
 * (`validateStep`).
 * @returns {{ missing: string[], invalid: string[] }}
 */
export const stepErrors = (step, draft, { service, park } = {}) => {
  const missing = [];
  const invalid = [];
  if (step === 'service' && !(draft.serviceId && service)) missing.push(tx('Elige un servicio.'));
  if (step === 'location' && !(draft.parkId && park)) missing.push(tx('Elige un parque.'));
  if (step === 'dates') {
    if (!draft.startDate) missing.push(tx('Indica la fecha de inicio.'));
    if (!draft.endDate) missing.push(tx('Indica la fecha de fin.'));
    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      invalid.push(tx('La fecha de fin no puede ser anterior a la de inicio.'));
    }
    if (draft.turbines === '' || draft.turbines == null) {
      missing.push(tx('Indica cuántos aerogeneradores se asignan.'));
    } else {
      const n = Number(draft.turbines);
      if (!Number.isInteger(n) || n < 1) invalid.push(tx('Los aerogeneradores asignados deben ser un número entero de 1 en adelante.'));
      else if (park?.turbineCount != null && n > park.turbineCount) {
        invalid.push(tx('El parque tiene {{n}} aerogeneradores.', { n: park.turbineCount }));
      }
    }
  }
  if (step === 'team') {
    if (!draft.supervisorId) missing.push(tx('Elige un supervisor.'));
    if (!draft.plannerId) missing.push(tx('Elige un planner.'));
    const teams = draft.teams ?? [];
    const keys = new Set(teams.map((t) => t.key));
    const names = teams.map((t) => normName(t.name));
    if (teams.length === 0) missing.push(tx('Agrega al menos un equipo'));
    if (names.some((n) => !n)) missing.push(tx('Ponle nombre a cada equipo'));
    if (new Set(names.filter(Boolean)).size < names.filter(Boolean).length) invalid.push(tx('Hay equipos con el mismo nombre'));
    const assigned = draft.technicianTeams ?? {};
    const technicians = draft.technicianIds ?? [];
    if (technicians.some((id) => !keys.has(assigned[id]))) missing.push(tx('Asigna un equipo a cada técnico'));
    for (const t of teams) {
      const name = (t.name ?? '').trim();
      if (name && !technicians.some((id) => assigned[id] === t.key)) invalid.push(tx('El equipo {{nombre}} no tiene técnicos', { nombre: name }));
    }
  }
  return { missing, invalid };
};

/** Todos los errores de un paso (faltantes e inválidos). Vacío = el paso puede avanzar. */
export const validateStep = (step, draft, ctx) => {
  const { missing, invalid } = stepErrors(step, draft, ctx);
  return [...missing, ...invalid];
};
