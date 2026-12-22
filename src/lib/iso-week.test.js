import { describe, it, expect } from 'vitest';
import '@/i18n/i18n';
import { isoWeekStart, shiftWeek, isoWeekLabel } from './isoWeek';

describe('isoWeekStart', () => {
  it('domingo 27 dic 2026 pertenece a la semana del lunes 21', () => {
    expect(isoWeekStart(new Date(2026, 11, 27))).toBe('2026-12-21');
  });
  it('domingo 3 ene 2027 pertenece a la semana del lunes 28 dic 2026', () => {
    expect(isoWeekStart(new Date(2027, 0, 3))).toBe('2026-12-28');
  });
  it('un lunes a las 00:00 locales se queda en su día', () => {
    expect(isoWeekStart(new Date(2026, 11, 21, 0, 0, 0))).toBe('2026-12-21');
  });
});

describe('shiftWeek', () => {
  it('retrocede y avanza semanas, también entre años', () => {
    expect(shiftWeek('2026-12-21', -1)).toBe('2026-12-14');
    expect(shiftWeek('2026-12-21', 1)).toBe('2026-12-28');
    expect(shiftWeek('2026-12-28', 1)).toBe('2027-01-04');
  });
});

describe('isoWeekLabel', () => {
  it('semana 52 de 2026', () => {
    expect(isoWeekLabel('2026-12-21')).toBe('Semana 52 · 21–27 dic 2026');
  });
  it('la semana que cruza de año usa la semana ISO 53 de 2026 y muestra ambos meses', () => {
    expect(isoWeekLabel('2026-12-28')).toBe('Semana 53 · 28 dic – 3 ene 2027');
  });
  it('primera semana de 2027', () => {
    expect(isoWeekLabel('2027-01-04')).toMatch(/^Semana 1 · 4–10 ene 2027$/);
  });
});
