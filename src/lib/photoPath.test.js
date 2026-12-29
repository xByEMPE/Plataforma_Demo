import { describe, it, expect } from 'vitest';
import { objectName } from './photoPath';

describe('objectName', () => {
  it('quita el nombre del bucket solo del inicio', () => {
    expect(objectName('field-photos/p1/r1/a.jpg')).toBe('p1/r1/a.jpg');
    expect(objectName('signatures/p1/r1/r1.png')).toBe('p1/r1/r1.png');
    expect(objectName('p1/field-photos/a.jpg')).toBe('p1/field-photos/a.jpg');
    expect(objectName('field-photos/signatures/a.jpg')).toBe('signatures/a.jpg');
  });

  it('sin prefijo queda igual', () => {
    expect(objectName('p1/r1/a.jpg')).toBe('p1/r1/a.jpg');
    expect(objectName('field-photos-viejas/a.jpg')).toBe('field-photos-viejas/a.jpg');
  });

  it('nulo o sin valor da nulo', () => {
    expect(objectName(null)).toBeNull();
    expect(objectName(undefined)).toBeNull();
  });
});
