import { describe, it, expect } from 'vitest';
import { ageLabel } from './timeAgo';

const NOW = new Date('2026-12-29T21:05:00Z');
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();

describe('ageLabel', () => {
  it('menos de un minuto: «hace un momento»', () => {
    expect(ageLabel(ago(30_000), NOW)).toBe('hace un momento');
  });

  it('cuenta minutos durante la primera hora', () => {
    expect(ageLabel(ago(60_000), NOW)).toBe('hace 1 min');
    expect(ageLabel(ago(13 * 60_000), NOW)).toBe('hace 13 min');
    expect(ageLabel(ago(59 * 60_000 + 59_000), NOW)).toBe('hace 59 min');
  });

  it('después, horas y días', () => {
    expect(ageLabel(ago(60 * 60_000), NOW)).toBe('hace 1 h');
    expect(ageLabel(ago(23 * 3_600_000), NOW)).toBe('hace 23 h');
    expect(ageLabel(ago(50 * 3_600_000), NOW)).toBe('hace 2 d');
  });

  it('fecha inválida: vacío', () => {
    expect(ageLabel('no-es-fecha', NOW)).toBe('');
  });
});
