import { describe, it, expect } from 'vitest';
import { lpsEntries } from './lpsData';

describe('lpsEntries', () => {
  it('omite ficticio, etiqueta la clave y formatea números en locale es', () => {
    expect(lpsEntries({ resistencia_ohm: 2.3, ficticio: true }, 'es-MX')).toEqual([
      { key: 'resistencia_ohm', label: 'Resistencia ohm', value: '2.3' },
    ]);
  });

  it('sin locale usa el del idioma activo (español por defecto)', () => {
    expect(lpsEntries({ resistencia_ohm: 2.3 })[0].value).toBe('2.3');
  });

  it('{} → []', () => {
    expect(lpsEntries({})).toEqual([]);
  });

  it('objetos anidados como JSON legible, nunca [object Object]', () => {
    const [entry] = lpsEntries({ punto: { a: 1 } });
    expect(entry.value).toContain('"a": 1');
    expect(entry.value).not.toContain('[object Object]');
  });

  it('arreglos también como JSON', () => {
    expect(lpsEntries({ fotos: [1, 2] })[0].value).toBe(JSON.stringify([1, 2], null, 1));
  });

  it('null, no-objeto o arreglo raíz → []', () => {
    expect(lpsEntries(null)).toEqual([]);
    expect(lpsEntries(undefined)).toEqual([]);
    expect(lpsEntries('texto')).toEqual([]);
    expect(lpsEntries([1, 2])).toEqual([]);
  });

  it('texto, booleanos y nulos se muestran como texto', () => {
    expect(lpsEntries({ estado: 'OK', conforme: false, nota: null }).map((e) => e.value)).toEqual(['OK', 'false', '—']);
  });
});
