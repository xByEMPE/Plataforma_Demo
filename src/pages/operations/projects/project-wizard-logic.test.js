import { afterEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft';
import {
  INITIAL_DRAFT,
  WIZARD_VERSION,
  clearTeamTurbines,
  draftFingerprint,
  droppedLockedTurbines,
  keepProjectTurbines,
  minutesLabel,
  newTeamKey,
  nextTeamName,
  projectFields,
  stepErrors,
  timeZoneForState,
  validateStep,
  WIZARD_STEPS,
  wizardSteps,
  workWeek,
} from './projectWizardLogic';

const SERVICE = { id: 'sv', name: 'S', line: 'Palas' };
const PARK = { id: 'pk', name: 'P', clientId: 'c' };

describe('paso 3: aerogeneradores, jornada, zona horaria y app de campo', () => {
  const dates = (over = {}) => ({ ...INITIAL_DRAFT, startDate: '2026-12-01', endDate: '2027-01-15', turbineIds: ['w1'], ...over });
  const ready = (list) => ({ status: 'ready', list });
  const NO_TURBINES = 'Este parque no tiene aerogeneradores cargados. Dalos de alta en Parques Eólicos.';

  it('la jornada inicia en 576 minutos, de lunes a viernes, y la casilla de la app apagada; sin aerogeneradores', () => {
    expect(INITIAL_DRAFT).toMatchObject({ dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5], fieldApp: false, turbineIds: [] });
    expect(INITIAL_DRAFT).not.toHaveProperty('turbines');
  });

  it('un borrador correcto del paso 3 no tiene errores', () => {
    expect(validateStep('dates', dates(), { park: PARK, turbines: ready([{ id: 'w1', name: 'WTG 01' }]) })).toEqual([]);
  });

  it('sin aerogeneradores elegidos no avanza; un parque sin aerogeneradores cargados lo avisa con el texto exacto', () => {
    const list = [{ id: 'w1', name: 'WTG 01' }];
    expect(stepErrors('dates', dates({ turbineIds: [] }), { turbines: ready(list) }).missing).toEqual(['Elige los aerogeneradores del proyecto.']);
    expect(stepErrors('dates', dates({ turbineIds: [] }), { turbines: { status: 'loading', list: [] } }).missing).toEqual(['Elige los aerogeneradores del proyecto.']);
    expect(stepErrors('dates', dates({ turbineIds: [] }), { turbines: ready([]) }).missing).toEqual([NO_TURBINES]);
  });

  it('minutos por día de 1 a 1440 y al menos un día de trabajo', () => {
    const ctx = { turbines: ready([{ id: 'w1' }]) };
    expect(validateStep('dates', dates({ dailyWorkMinutes: '' }), ctx)).toEqual(['Indica los minutos por día.']);
    [0, 1441, 9.5].forEach((m) =>
      expect(stepErrors('dates', dates({ dailyWorkMinutes: m }), ctx).invalid).toEqual(['Los minutos por día deben ser un número entero de 1 a 1440.']),
    );
    expect(validateStep('dates', dates({ dailyWorkMinutes: 1440 }), ctx)).toEqual([]);
    expect(validateStep('dates', dates({ workWeekdays: [] }), ctx)).toEqual(['Elige al menos un día de trabajo.']);
  });

  it('workWeek: con sábado son 6 días y 57.6 h; ordena y quita repetidos', () => {
    expect(workWeek(576, [6, 1, 2, 3, 4, 5])).toEqual({ workWeekdays: [1, 2, 3, 4, 5, 6], workDaysPerWeek: 6, workHoursPerWeek: 57.6 });
    expect(workWeek(576, [1, 2, 3, 4, 5])).toEqual({ workWeekdays: [1, 2, 3, 4, 5], workDaysPerWeek: 5, workHoursPerWeek: 48 });
    expect(workWeek(500, [3, 3, 1])).toEqual({ workWeekdays: [1, 3], workDaysPerWeek: 2, workHoursPerWeek: 16.67 });
  });

  it('minutesLabel: 576 → «9 h 36 min»', () => {
    expect(minutesLabel(576)).toBe('9 h 36 min');
    expect(minutesLabel(480)).toBe('8 h');
    expect(minutesLabel(45)).toBe('45 min');
    expect(minutesLabel('')).toBe('');
  });

  it.each([
    ['Quintana Roo', 'America/Cancun'], ['Baja California', 'America/Tijuana'], ['Sonora', 'America/Hermosillo'],
    ['Baja California Sur', 'America/Mazatlan'], ['Sinaloa', 'America/Mazatlan'], ['Nayarit', 'America/Mazatlan'],
    ['Chihuahua', 'America/Chihuahua'], ['Oaxaca', 'America/Mexico_City'], [null, 'America/Mexico_City'], [' quintana  roo ', 'America/Cancun'],
  ])('zona horaria del estado %s = %s', (state, zone) => {
    expect(timeZoneForState(state)).toBe(zone);
  });

  it('el guardado manda aerogeneradores, su número, la jornada con sus totales, la zona horaria y field_app', () => {
    const d = dates({ turbineIds: ['w1', 'w2'], workWeekdays: [1, 2, 3, 4, 5, 6], fieldApp: false });
    const fields = projectFields(d, { service: SERVICE, park: { ...PARK, state: 'Quintana Roo' } });
    expect(fields).toMatchObject({
      turbineIds: ['w1', 'w2'], turbines: 2, dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5, 6], workDaysPerWeek: 6,
      workHoursPerWeek: 57.6, timeZone: 'America/Cancun', fieldApp: null,
    });
    expect(projectFields({ ...d, fieldApp: true }, { service: SERVICE, park: PARK })).toMatchObject({ fieldApp: 'NUEVA', timeZone: 'America/Mexico_City' });
  });

  it('en edición el número de WTG solo se manda si cambiaron los aerogeneradores elegidos', () => {
    const baseline = dates({ turbineIds: ['w1', 'w2'] });
    expect(projectFields(dates({ turbineIds: ['w2', 'w1'] }), { service: SERVICE, park: PARK }, baseline)).not.toHaveProperty('turbines');
    expect(projectFields(dates({ turbineIds: ['w2'] }), { service: SERVICE, park: PARK }, baseline)).toMatchObject({ turbines: 1, turbineIds: ['w2'] });
  });

  it('los bloqueados se agregan siempre a los elegidos con el parque guardado (no con otro parque)', () => {
    const baseline = dates({ parkId: 'pk', turbineIds: ['w1', 'w2'] });
    const ctx = { service: SERVICE, park: PARK, lockedTurbineIds: ['w2'] };
    expect(projectFields(dates({ parkId: 'pk', turbineIds: ['w1'] }), ctx, baseline).turbineIds).toEqual(['w1', 'w2']);
    expect(projectFields(dates({ parkId: 'pk', turbineIds: ['w2', 'w1'] }), ctx, baseline)).not.toHaveProperty('turbines');
    expect(projectFields(dates({ parkId: 'otro', turbineIds: ['v1'] }), ctx, baseline).turbineIds).toEqual(['v1']);
  });

  it('droppedLockedTurbines: los bloqueados que quedarían fuera', () => {
    expect(droppedLockedTurbines(['w1'], ['w2', 'w1'])).toEqual(['w2']);
    expect(droppedLockedTurbines(['w1', 'w2'], ['w2'])).toEqual([]);
    expect(droppedLockedTurbines(['w1'])).toEqual([]);
  });

  it('la huella cambia con los aerogeneradores, la jornada o la casilla de la app (sin importar el orden)', () => {
    const base = dates({ turbineIds: ['w1', 'w2'] });
    expect(draftFingerprint({ ...base, turbineIds: ['w2', 'w1'] })).toBe(draftFingerprint(base));
    [{ turbineIds: ['w1'] }, { dailyWorkMinutes: 480 }, { workWeekdays: [1, 2, 3, 4, 5, 6] }, { fieldApp: true }].forEach((over) =>
      expect(draftFingerprint({ ...base, ...over })).not.toBe(draftFingerprint(base)),
    );
  });
});

describe('pasos según la línea', () => {
  it('Palas agrega «damages» al final; las demás líneas (o sin servicio) se quedan con los 4', () => {
    expect(wizardSteps('Palas')).toEqual(['service', 'location', 'dates', 'team', 'damages']);
    expect(wizardSteps('Mantenimiento')).toEqual(['service', 'location', 'dates', 'team']);
    expect(wizardSteps(undefined)).toBe(WIZARD_STEPS);
    expect(WIZARD_STEPS).toEqual(['service', 'location', 'dates', 'team']);
  });

  it('«damages» no tiene errores propios (no bloquea)', () => {
    expect(validateStep('damages', INITIAL_DRAFT, {})).toEqual([]);
  });
});

const team = (key, name, extra = {}) => ({ key, name, ...extra });
const draft = (over = {}) => ({
  ...INITIAL_DRAFT,
  supervisorId: 's1',
  plannerId: 'p1',
  teams: [team('new-1', 'Equipo 1')],
  technicianIds: ['c1'],
  technicianTeams: { c1: 'new-1' },
  ...over,
});
const errs = (d) => validateStep('team', d, {});

describe('borrador del asistente: versión y forma', () => {
  it('sube la versión y arranca sin equipos', () => {
    expect(WIZARD_VERSION).toBe(3);
    expect(INITIAL_DRAFT.teams).toEqual([]);
  });

  it('la huella cambia al renombrar, agregar o reordenar equipos', () => {
    const base = draft();
    expect(draftFingerprint(base)).toBe(draftFingerprint(draft()));
    expect(draftFingerprint({ ...base, teams: [team('new-1', 'Otro')] })).not.toBe(draftFingerprint(base));
    expect(draftFingerprint({ ...base, teams: [...base.teams, team('new-2', 'B')] })).not.toBe(draftFingerprint(base));
  });

  it('el guardado pasa los equipos', () => {
    const fields = projectFields(draft(), { service: { id: 'sv', name: 'S', line: 'Palas' }, park: { id: 'pk', name: 'P', clientId: 'c' } });
    expect(fields.teams).toEqual([team('new-1', 'Equipo 1')]);
  });

  it('damageCount solo se muestra: no cambia la huella ni se manda al guardar', () => {
    const saved = draft({ teams: [team('t-1', 'Equipo 1', { id: 't-1' })] });
    const withCount = draft({ teams: [team('t-1', 'Equipo 1', { id: 't-1', damageCount: 3 })] });
    expect(draftFingerprint(withCount)).toBe(draftFingerprint(saved));
    const ctx = { service: { id: 'sv', name: 'S', line: 'Palas' }, park: { id: 'pk', name: 'P', clientId: 'c' } };
    expect(projectFields(withCount, ctx).teams).toEqual([{ key: 't-1', id: 't-1', name: 'Equipo 1' }]);
  });
});

describe('aerogeneradores por equipo', () => {
  it('la huella los incluye sin importar el orden y un borrador viejo sin turbineIds equivale a []', () => {
    const a = draft({ teams: [team('t-1', 'E', { id: 't-1', turbineIds: ['w2', 'w1'] })] });
    const b = draft({ teams: [team('t-1', 'E', { id: 't-1', turbineIds: ['w1', 'w2'] })] });
    const c = draft({ teams: [team('t-1', 'E', { id: 't-1', turbineIds: ['w1'] })] });
    expect(draftFingerprint(a)).toBe(draftFingerprint(b));
    expect(draftFingerprint(a)).not.toBe(draftFingerprint(c));
    expect(draftFingerprint(draft({ teams: [team('t-1', 'E', { id: 't-1' })] }))).toBe(
      draftFingerprint(draft({ teams: [team('t-1', 'E', { id: 't-1', turbineIds: [] })] })),
    );
  });

  it('el guardado manda turbineIds de cada equipo, solo los del proyecto', () => {
    const ctx = { service: { id: 'sv', name: 'S', line: 'Palas' }, park: { id: 'pk', name: 'P', clientId: 'c' } };
    const d = draft({ turbineIds: ['w1'], teams: [team('new-1', 'E', { turbineIds: ['w1', 'w9'] }), team('new-2', 'F')] });
    expect(projectFields(d, ctx).teams).toEqual([team('new-1', 'E', { turbineIds: ['w1'] }), team('new-2', 'F')]);
  });

  it('keepProjectTurbines quita de cada equipo los que no son del proyecto', () => {
    const teams = [team('a', 'A', { turbineIds: ['w1', 'w2'] }), team('b', 'B')];
    expect(keepProjectTurbines(teams, ['w2'])).toEqual([team('a', 'A', { turbineIds: ['w2'] }), team('b', 'B')]);
  });

  it('clearTeamTurbines vacía los de todos los equipos y conserva lo demás', () => {
    const teams = [team('a', 'A', { id: 'a', turbineIds: ['w1'] }), team('b', 'B')];
    expect(clearTeamTurbines(teams)).toEqual([team('a', 'A', { id: 'a', turbineIds: [] }), team('b', 'B', { turbineIds: [] })]);
  });
});

describe('borrador versión 1 guardado en el navegador', () => {
  afterEach(() => localStorage.clear());

  it('se descarta al cargar sin error', () => {
    const { teams: _t, ...v1 } = INITIAL_DRAFT;
    localStorage.setItem('vnd-draft:wz', JSON.stringify({ version: 1, value: { ...v1, serviceId: 'viejo' }, savedAt: new Date().toISOString() }));
    const { result } = renderHook(() => useAutosaveDraft('wz', INITIAL_DRAFT, { version: WIZARD_VERSION }));
    expect(result.current.value).toBe(INITIAL_DRAFT);
    expect(result.current.recovery).toBe('none');
  });
});

describe('nombres y claves de equipos nuevos', () => {
  it('nextTeamName usa el menor número libre', () => {
    expect(nextTeamName([])).toBe('Equipo 1');
    expect(nextTeamName([team('a', 'Equipo 1'), team('b', 'Equipo 3')])).toBe('Equipo 2');
    expect(nextTeamName([team('a', ' equipo 1 ')])).toBe('Equipo 2');
  });

  it('newTeamKey nunca repite', () => {
    const teams = [team('new-1', 'A'), team('new-3', 'B'), team('uuid-x', 'C')];
    const key = newTeamKey(teams);
    expect(teams.some((t) => t.key === key)).toBe(false);
    expect(key).toMatch(/^new-\d+$/);
    expect(newTeamKey([])).toBe('new-1');
  });
});

describe('validación del paso 4 (equipos)', () => {
  it('un borrador correcto no tiene errores', () => {
    expect(errs(draft())).toEqual([]);
  });

  it('pide al menos un equipo', () => {
    const msg = 'Agrega al menos un equipo';
    expect(errs(draft({ teams: [], technicianIds: [], technicianTeams: {} }))).toContain(msg);
    expect(errs(draft())).not.toContain(msg);
  });

  it('pide nombre a cada equipo', () => {
    const msg = 'Ponle nombre a cada equipo';
    expect(errs(draft({ teams: [team('new-1', '   ')] }))).toContain(msg);
    expect(errs(draft({ teams: [team('new-1', 'A')] }))).not.toContain(msg);
  });

  it('detecta nombres repetidos sin distinguir mayúsculas ni espacios', () => {
    const msg = 'Hay equipos con el mismo nombre';
    const teams = [team('new-1', 'Norte'), team('new-2', '  nORTE ')];
    const d = draft({ teams, technicianIds: ['c1', 'c2'], technicianTeams: { c1: 'new-1', c2: 'new-2' } });
    expect(errs(d)).toContain(msg);
    expect(errs({ ...d, teams: [team('new-1', 'Norte'), team('new-2', 'Sur')] })).not.toContain(msg);
  });

  it('pide equipo para cada técnico', () => {
    const msg = 'Asigna un equipo a cada técnico';
    expect(errs(draft({ technicianTeams: { c1: null } }))).toContain(msg);
    expect(errs(draft({ technicianTeams: {} }))).toContain(msg);
    expect(errs(draft({ technicianTeams: { c1: 'no-existe' } }))).toContain(msg);
    expect(errs(draft())).not.toContain(msg);
  });

  it('no deja equipos vacíos', () => {
    const msg = 'El equipo Sur no tiene técnicos';
    const d = draft({ teams: [team('new-1', 'Norte'), team('new-2', 'Sur')] });
    expect(errs(d)).toContain(msg);
    expect(errs({ ...d, technicianIds: ['c1', 'c2'], technicianTeams: { c1: 'new-1', c2: 'new-2' } })).not.toContain(msg);
  });

  it('conserva los errores de supervisor y planner', () => {
    expect(errs(draft({ supervisorId: '', plannerId: '' }))).toEqual(['Elige un supervisor.', 'Elige un planner.']);
  });
});
