import { afterEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft';
import {
  INITIAL_DRAFT,
  WIZARD_VERSION,
  clearTeamTurbines,
  draftFingerprint,
  newTeamKey,
  nextTeamName,
  projectFields,
  validateStep,
  WIZARD_STEPS,
  wizardSteps,
} from './projectWizardLogic';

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
    expect(WIZARD_VERSION).toBe(2);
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

  it('el guardado manda turbineIds de cada equipo', () => {
    const ctx = { service: { id: 'sv', name: 'S', line: 'Palas' }, park: { id: 'pk', name: 'P', clientId: 'c' } };
    expect(projectFields(draft({ teams: [team('new-1', 'E', { turbineIds: ['w1'] })] }), ctx).teams).toEqual([team('new-1', 'E', { turbineIds: ['w1'] })]);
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
