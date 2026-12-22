import { tx } from '@/i18n/tx';

export const WIZARD_VERSION = 1;
export const WIZARD_STEPS = Object.freeze(['service', 'location', 'dates', 'team']);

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
  ]);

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
    // Equipo de cada técnico (solo en edición: un proyecto nuevo aún no tiene equipos).
    ...(draft.technicianTeams && { technicianTeams: draft.technicianTeams }),
  };
};

/** Unidad de avance: la reparación de palas se mide por reparación; todo lo demás, por máquina (WTG). */
export const avanceUnit = (service) =>
  service?.line === 'Palas' && /reparaci/i.test(service?.name ?? '') ? 'reparación' : 'máquina (WTG)';

/**
 * Errores de un paso separados en `missing` (falta un dato) e `invalid` (hay un dato, pero no es válido). La
 * pantalla solo muestra `invalid`; ambos bloquean «Siguiente».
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
  }
  return { missing, invalid };
};

/** Todos los errores de un paso (faltantes e inválidos). Vacío = el paso puede avanzar. */
export const validateStep = (step, draft, ctx) => {
  const { missing, invalid } = stepErrors(step, draft, ctx);
  return [...missing, ...invalid];
};
