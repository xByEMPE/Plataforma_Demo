import { tx } from '@/i18n/tx';
import { DEFAULT_DAILY_MINUTES, DEFAULT_TIME_ZONE, DEFAULT_WEEKDAYS, FIELD_APP_ON } from '@/data/repositories/projectWorkday';

// 3: el paso 3 elige aerogeneradores, jornada y la casilla de la app (un borrador de la versión 2 se descarta).
export const WIZARD_VERSION = 3;
export const WIZARD_STEPS = Object.freeze(['service', 'location', 'dates', 'team']);

// Jornada inicial (576 minutos, lunes a viernes), zona horaria por omisión y valor de field_app: un solo lugar.
export { DEFAULT_DAILY_MINUTES, DEFAULT_WEEKDAYS, DEFAULT_TIME_ZONE } from '@/data/repositories/projectWorkday';
export const WEEKDAYS = Object.freeze([
  [1, 'Lunes'], [2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'], [5, 'Viernes'], [6, 'Sábado'], [7, 'Domingo'],
]);
export const NO_PARK_TURBINES = 'Este parque no tiene aerogeneradores cargados. Dalos de alta en Parques Eólicos.';
export const LOCKED_TURBINE = 'No se puede quitar: tiene daños o capturas';
export const PICK_TURBINES = 'Elige los aerogeneradores del proyecto.';
export const PICK_WORKDAY = 'Elige al menos un día de trabajo.';

/** Aerogeneradores bloqueados (con daños o capturas) que `turbineIds` deja fuera: no se puede guardar así. */
export const droppedLockedTurbines = (turbineIds = [], lockedTurbineIds = []) => lockedTurbineIds.filter((id) => !turbineIds.includes(id));

// Zona horaria por estado del parque; el resto (o sin estado) usa la del centro.
const STATE_TIME_ZONES = Object.freeze({
  'quintana roo': 'America/Cancun',
  'baja california': 'America/Tijuana',
  sonora: 'America/Hermosillo',
  'baja california sur': 'America/Mazatlan',
  sinaloa: 'America/Mazatlan',
  nayarit: 'America/Mazatlan',
  chihuahua: 'America/Chihuahua',
});
const normState = (state) =>
  String(state ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Zona horaria IANA del proyecto según el estado de su parque (sin estado o desconocido → America/Mexico_City). */
export const timeZoneForState = (state) => STATE_TIME_ZONES[normState(state)] ?? DEFAULT_TIME_ZONE;

/**
 * Totales de la jornada: días de trabajo ordenados y sin repetir, cuántos son y las horas por semana
 * (minutos por día ÷ 60 × días, a 2 decimales).
 */
export const workWeek = (dailyMinutes, weekdays = []) => {
  const days = [...new Set(weekdays)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  const minutes = Number(dailyMinutes) || 0;
  return { workWeekdays: days, workDaysPerWeek: days.length, workHoursPerWeek: Math.round(((minutes / 60) * days.length) * 100) / 100 };
};

/** «9 h 36 min» a partir de minutos (vacío si no es un número válido). */
export const minutesLabel = (value) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return '';
  const h = Math.floor(n / 60);
  const m = n % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
};

const sameSet = (a = [], b = []) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((id) => y.has(id));
};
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
  // Aerogeneradores del proyecto (ids de `wind_turbines` del parque): el número de WTG se calcula de ellos.
  turbineIds: [],
  dailyWorkMinutes: DEFAULT_DAILY_MINUTES,
  workWeekdays: [...DEFAULT_WEEKDAYS],
  // Casilla «Usar en la app de campo»: apagada al inicio (se guarda nula; encendida = 'NUEVA').
  fieldApp: false,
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
    d.serviceId ?? '', d.parkId ?? '', d.startDate ?? '', d.endDate ?? '', [...(d.turbineIds ?? [])].sort(),
    String(d.dailyWorkMinutes ?? ''), [...(d.workWeekdays ?? [])].sort(), Boolean(d.fieldApp),
    d.supervisorId ?? '', d.plannerId ?? '', d.coordinatorId ?? '', [...(d.technicianIds ?? [])].sort(),
    d.name ?? '', d.clientId ?? '', d.turbinesPlanned ?? '',
    Object.entries(d.technicianTeams ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    (d.teams ?? []).map((t) => [t.key, t.id ?? null, t.name ?? '', [...(t.turbineIds ?? [])].sort()]),
  ]);

/** Al cambiar de parque los aerogeneradores elegidos ya no pertenecen a él: se vacían en todos los equipos. */
export const clearTeamTurbines = (teams = []) => teams.map((t) => ({ ...t, turbineIds: [] }));

/** Los equipos solo reparten aerogeneradores del proyecto: quita de cada equipo los que no están en `projectTurbineIds`. */
export const keepProjectTurbines = (teams = [], projectTurbineIds = []) => {
  const chosen = new Set(projectTurbineIds);
  return teams.map((t) => (Array.isArray(t.turbineIds) ? { ...t, turbineIds: t.turbineIds.filter((id) => chosen.has(id)) } : t));
};

/**
 * Campos que el asistente guarda. En alta (`baseline` ausente) van todos. En edición `baseline` es el proyecto tal como
 * se cargó: el nombre se regenera solo si cambia el servicio o el parque, el cliente solo si cambia el parque y los WTG
 * solo si cambiaron los aerogeneradores elegidos; si no, se omiten y la base conserva los suyos.
 * La zona horaria sale del estado del parque; la jornada lleva sus totales por semana.
 * `lockedTurbineIds` (con daños o capturas) nunca se quitan: con el parque guardado se agregan siempre a los elegidos.
 */
export const projectFields = (draft, { service, park, lockedTurbineIds = [] }, baseline) => {
  const parkChanged = !baseline || draft.parkId !== baseline.parkId;
  const serviceChanged = !baseline || draft.serviceId !== baseline.serviceId;
  const chosen = draft.turbineIds ?? [];
  const turbineIds = [...chosen, ...(parkChanged ? [] : lockedTurbineIds.filter((id) => !chosen.includes(id)))];
  const turbinesChanged = !baseline || !sameSet(turbineIds, baseline.turbineIds ?? []);
  const dailyWorkMinutes = Number(draft.dailyWorkMinutes);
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
    ...(turbinesChanged && { turbines: turbineIds.length }),
    turbineIds,
    dailyWorkMinutes,
    ...workWeek(dailyWorkMinutes, draft.workWeekdays ?? []),
    fieldApp: draft.fieldApp ? FIELD_APP_ON : null,
    timeZone: timeZoneForState(park.state),
    technicianIds: draft.technicianIds,
    // Equipos del proyecto y equipo de cada técnico (la clave de equipo se traduce a id al guardar).
    ...(draft.technicianTeams && { technicianTeams: draft.technicianTeams }),
    // `damageCount` solo se muestra (no se guarda). Cada equipo solo lleva aerogeneradores del proyecto.
    teams: keepProjectTurbines((draft.teams ?? []).map(({ damageCount: _shown, ...team }) => team), turbineIds),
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
 * `turbines` ({ status: 'loading'|'ready'|'failed', list }) son los aerogeneradores del parque: sin ninguno cargado el
 * paso 3 no avanza (el aviso lo pinta el paso).
 * @returns {{ missing: string[], invalid: string[] }}
 */
export const stepErrors = (step, draft, { service, park, turbines } = {}) => {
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
    if ((draft.turbineIds ?? []).length === 0) {
      const none = turbines?.status === 'ready' && (turbines.list ?? []).length === 0;
      missing.push(none ? tx(NO_PARK_TURBINES) : tx(PICK_TURBINES));
    }
    const minutes = draft.dailyWorkMinutes;
    if (minutes === '' || minutes == null) missing.push(tx('Indica los minutos por día.'));
    else if (!Number.isInteger(Number(minutes)) || Number(minutes) < 1 || Number(minutes) > 1440) {
      invalid.push(tx('Los minutos por día deben ser un número entero de 1 a 1440.'));
    }
    if ((draft.workWeekdays ?? []).length === 0) missing.push(tx(PICK_WORKDAY));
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
