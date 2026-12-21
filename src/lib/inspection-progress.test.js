import { describe, it, expect } from 'vitest';
import { REQUIRED_SECTIONS, inspectionProgress, inspectionTurbineDone, inspectionTurbineState, legacyGroup } from './inspectionProgress';

describe('inspectionTurbineDone (dron: 12 secciones o Aprobado)', () => {
  it('pide 12 secciones', () => expect(REQUIRED_SECTIONS).toBe(12));
  it('12 secciones → hecha', () => expect(inspectionTurbineDone({ completed_sections: 12 }, 'En progreso')).toBe(true));
  it('11 secciones → no', () => expect(inspectionTurbineDone({ completed_sections: 11 }, 'En progreso')).toBe(false));
  it('Aprobado con 0 secciones → hecha', () => expect(inspectionTurbineDone({ completed_sections: 0 }, 'Aprobado')).toBe(true));
  it('sin fila de avance ni aprobación → no', () => expect(inspectionTurbineDone(undefined, null)).toBe(false));
});

describe('inspectionProgress', () => {
  const turbines = Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, status: 'En progreso' }));

  it('turbineCount 10 con 3 hechas → {done:3,total:10,pct:30}', () => {
    const progressRows = [
      { turbine_id: 't0', completed_sections: 12 },
      { turbine_id: 't1', completed_sections: 14 },
      { turbine_id: 't2', completed_sections: 11 },
    ];
    const withApproved = turbines.map((t) => (t.id === 't3' ? { ...t, status: 'Aprobado' } : t));
    expect(inspectionProgress({ turbines: withApproved, progressRows, turbineCount: 10 })).toEqual({ done: 3, total: 10, pct: 30 });
  });

  it('el total es el mayor entre el conteo del proyecto y las turbinas registradas', () => {
    expect(inspectionProgress({ turbines, progressRows: [], turbineCount: 2 })).toEqual({ done: 0, total: 5, pct: 0 });
  });

  it('sin turbinas ni conteo → null', () => {
    expect(inspectionProgress({ turbines: [], progressRows: [], turbineCount: 0 })).toBeNull();
    expect(inspectionProgress({ turbines: undefined, progressRows: undefined, turbineCount: null })).toBeNull();
  });

  it('LPS: hecha si Completado, Aprobado o con lps_data no vacío', () => {
    const lps = [
      { id: 'a', status: 'Pendiente', lps_data: { fotos: ['x'] } },
      { id: 'b', status: 'Pendiente', lps_data: {} },
      { id: 'c', status: 'Completado', lps_data: null },
      { id: 'd', status: 'Aprobado' },
    ];
    expect(inspectionProgress({ type: 'LPS', turbines: lps, turbineCount: 8 })).toEqual({ done: 3, total: 8, pct: 38 });
  });
});

describe('inspectionTurbineState (estado de cada turbina para el mapa)', () => {
  it('dron: hecha, en progreso con secciones o pendiente', () => {
    expect(inspectionTurbineState({ status: 'Aprobado' }, null)).toBe('done');
    expect(inspectionTurbineState({ status: 'x' }, { completed_sections: 12 })).toBe('done');
    expect(inspectionTurbineState({ status: 'x' }, { completed_sections: 3 })).toBe('progress');
    expect(inspectionTurbineState({ status: 'x' }, undefined)).toBe('pending');
  });
});

describe('legacyGroup', () => {
  it.each([
    ['Completado', 'concluidos'], ['Finalizado', 'concluidos'], ['cerrado', 'concluidos'], ['Concluido', 'concluidos'],
    ['Planeado', 'planeados'], ['Planeación', 'planeados'], ['Programado', 'planeados'], ['Pendiente', 'planeados'],
    ['En progreso', 'activos'], [null, 'activos'], ['', 'activos'],
  ])('%s → %s', (status, group) => expect(legacyGroup(status)).toBe(group));
});
