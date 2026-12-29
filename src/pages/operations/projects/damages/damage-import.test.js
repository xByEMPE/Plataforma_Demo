import { describe, it, expect } from 'vitest';
import { normalizeName, matchDamageType, matchTurbine, sideFromSection, zoneFromRadius, findingToDraft } from './damageImport';

const catalogs = {
  types: [
    { id: 't1', name: 'EROSIÓN DE BORDE DE ATAQUE', familyCode: 'x' },
    { id: 't2', name: 'AMPOLLAS EN EL COAT', familyCode: 'x' },
  ],
  aliases: [{ alias: 'Delaminación', damageTypeId: 't2' }],
  locations: [
    { id: 1, code: 'R-LE', zone: 'root', side: 'LE' },
    { id: 2, code: 'M-WW', zone: 'mid', side: 'WW' },
  ],
};
const park = [{ id: 'w4', name: 'WTG 04' }, { id: 'w5', name: 'WTG 05' }];

describe('normalizeName', () => {
  it('quita acentos, mayúsculas y espacios sobrantes', () => {
    expect(normalizeName('  Erosión  de  borde ')).toBe('EROSION DE BORDE');
  });
});

describe('matchDamageType', () => {
  it('usa el texto después de « - » sin acentos ni mayúsculas', () => {
    expect(matchDamageType('Borde de Ataque (BA) - Erosión de borde de ataque', catalogs)).toBe('t1');
  });
  it('sin equivalencia devuelve null', () => {
    expect(matchDamageType('Otro', catalogs)).toBeNull();
  });
  it('usa alias', () => {
    expect(matchDamageType('delaminacion', catalogs)).toBe('t2');
  });
});

describe('findingToDraft con aerogeneradores del proyecto', () => {
  it('un aerogenerador del parque que no está en la lista del proyecto queda en missing', () => {
    const projectOnly = [{ id: 'w1', name: 'WTG 01' }];
    const f = { id: 'f', attributes: {}, inspectionTurbine: { name: '04', windTurbineId: 'w4' } };
    const { item, missing } = findingToDraft(f, { aliases: [], types: [], locations: [] }, projectOnly, []);
    expect(item.turbineId).toBeNull();
    expect(missing).toContain('aerogenerador');
  });
});

describe('matchTurbine', () => {
  it('por el mismo número en el nombre', () => {
    expect(matchTurbine({ name: '04', windTurbineId: null }, park)).toBe('w4');
  });
  it('por wind_turbine_id', () => {
    expect(matchTurbine({ name: 'X', windTurbineId: 'w5' }, park)).toBe('w5');
  });
  it('sin coincidencia o con empate devuelve null', () => {
    expect(matchTurbine({ name: '09', windTurbineId: null }, park)).toBeNull();
    expect(matchTurbine({ name: '4', windTurbineId: null }, [...park, { id: 'w4b', name: 'T-4' }])).toBeNull();
  });
});

describe('sección y zona', () => {
  it('sideFromSection', () => {
    expect(sideFromSection('PS')).toBe('WW');
    expect(sideFromSection('SS')).toBe('LW');
    expect(sideFromSection('LE')).toBe('LE');
    expect(sideFromSection('TE')).toBe('TE');
  });
  it('zoneFromRadius', () => {
    expect(zoneFromRadius(5000, 45)).toBe('root');
    expect(zoneFromRadius(20000, 45)).toBe('mid');
    expect(zoneFromRadius(40000, 45)).toBe('tip');
    expect(zoneFromRadius(null, 45)).toBeNull();
    expect(zoneFromRadius(5000, null)).toBeNull();
  });
});

describe('findingToDraft', () => {
  const base = {
    id: 'f1', section: 'PS', bladePosition: 'B', severity: '3',
    inspectionTurbine: { id: 'i4', name: '04', windTurbineId: null, bladeLengthM: 45 },
    attributes: { damage_type: 'Conchas - Ampollas en el coat', length_mm: 120, radius_mm: 20000 },
  };
  const teams = [{ id: 'e1', name: 'Equipo 1', turbineIds: ['w4'] }];

  it('convierte severidad, medidas, zona y equipo', () => {
    const { item, missing } = findingToDraft(base, catalogs, park, teams);
    expect(missing).toEqual([]);
    expect(item).toMatchObject({
      turbineId: 'w4', bladePosition: 'B', locationId: 2, damageTypeId: 't2', severity: 3,
      lengthMm: 120, radiusStartMm: 20000, radiusEndMm: 20120, teamId: 'e1', sourceFindingId: 'f1',
    });
  });
  it('acepta llaves alternas length/width/radio', () => {
    const { item } = findingToDraft({ ...base, attributes: { ...base.attributes, length_mm: undefined, length: '50', width: 7, radius_mm: undefined, radio: 100 } }, catalogs, park, teams);
    expect(item).toMatchObject({ lengthMm: 50, widthMm: 7, radiusStartMm: 100, radiusEndMm: 150 });
  });
  describe('unidades del radio', () => {
    const tipCatalogs = { ...catalogs, locations: [...catalogs.locations, { id: 3, code: 'T-WW', zone: 'tip', side: 'WW' }, { id: 4, code: 'R-WW', zone: 'root', side: 'WW' }] };
    const draft = (attributes, bladeLengthM = 44) => findingToDraft({
      ...base, attributes: { damage_type: 'Ampollas en el coat', ...attributes },
      inspectionTurbine: { ...base.inspectionTurbine, bladeLengthM },
    }, tipCatalogs, park, teams);

    it('radius en metros como texto', () => {
      const { item, missing } = draft({ radius: '43.93', length_mm: '70' });
      expect(item.radiusStartMm).toBe(43930);
      expect(item.radiusEndMm).toBe(44000);
      expect(item.locationId).toBe(3);
      expect(missing).toEqual([]);
    });
    it('radius ya en mm', () => {
      const { item } = draft({ radius: 38345.8 });
      expect(item.radiusStartMm).toBe(38345.8);
      expect(item.locationId).toBe(3);
    });
    it('radio negativo o mayor que la pala deja la zona por elegir', () => {
      for (const attrs of [{ radio: '-0.72' }, { radius: '50.04' }]) {
        const { item, missing } = draft(attrs);
        expect(item.radiusStartMm).toBeNull();
        expect(item.radiusEndMm).toBeNull();
        expect(item.locationId).toBeNull();
        expect(missing).toContain('zona');
      }
    });
    it('sin largo de pala, hasta 200 se toma como metros', () => {
      expect(draft({ radius: '12' }, null).item.radiusStartMm).toBe(12000);
      expect(draft({ radius: '5000' }, null).item.radiusStartMm).toBe(5000);
    });
    it('hallazgo real con números como texto', () => {
      const { item, missing } = draft({ radius_mm: '5000', length: '120.5', width: '30' });
      expect(missing).toEqual([]);
      expect(item).toMatchObject({ severity: 3, lengthMm: 120.5, widthMm: 30, radiusStartMm: 5000, radiusEndMm: 5120.5, locationId: 4 });
    });
  });
  it.each([[null], [undefined], ['D'], ['']])('pala %s inválida: falta «pala» y no se manda', (blade) => {
    const { item, missing } = findingToDraft({ ...base, bladePosition: blade }, catalogs, park, teams);
    expect(missing).toEqual(['pala']);
    expect(item.bladePosition).toBeNull();
  });
  it.each([[null], [''], ['0'], ['6'], ['2.5'], ['abc']])('categoría %s fuera de 1–5: falta «categoria» y no se manda', (severity) => {
    const { item, missing } = findingToDraft({ ...base, severity }, catalogs, park, teams);
    expect(missing).toEqual(['categoria']);
    expect(item.severity).toBeNull();
  });
  it.each([['1', 1], [5, 5]])('categoría %s válida', (severity, expected) => {
    const { item, missing } = findingToDraft({ ...base, severity }, catalogs, park, teams);
    expect(missing).toEqual([]);
    expect(item.severity).toBe(expected);
  });
  it('lista lo que falta elegir', () => {
    const { item, missing } = findingToDraft({
      ...base, attributes: { damage_type: 'Otro' }, inspectionTurbine: { id: 'i9', name: '09', windTurbineId: null, bladeLengthM: 45 },
    }, catalogs, park, teams);
    expect(missing).toEqual(['tipo', 'aerogenerador', 'zona']);
    expect(item.radiusEndMm).toBeNull();
    expect(item.teamId).toBeNull();
  });
});
