import { describe, it, expect } from 'vitest';
import { hoursMinutes, zonedDateTime } from './workHours';

describe('hoursMinutes', () => {
  it('muestra minutos como h:mm sin límite de 24 horas', () => {
    expect(hoursMinutes(576)).toBe('9:36');
    expect(hoursMinutes(60)).toBe('1:00');
    expect(hoursMinutes(2940)).toBe('49:00');
    expect(hoursMinutes(5)).toBe('0:05');
    expect(hoursMinutes(0)).toBe('0:00');
  });

  it('sin dato da guion, no cero', () => {
    expect(hoursMinutes(null)).toBe('—');
    expect(hoursMinutes(undefined)).toBe('—');
  });
});

describe('zonedDateTime', () => {
  it('convierte de UTC a la zona del proyecto', () => {
    expect(zonedDateTime('2026-12-16T13:00:00+00:00', 'America/Mexico_City')).toEqual({ date: '2026-12-16', time: '07:00' });
    expect(zonedDateTime('2026-12-16T13:00:00+00:00', 'America/Tijuana')).toEqual({ date: '2026-12-16', time: '05:00' });
  });

  it('cambia de día cuando toca y la medianoche es 00', () => {
    expect(zonedDateTime('2026-12-17T00:36:00Z', 'America/Mexico_City')).toEqual({ date: '2026-12-16', time: '18:36' });
    expect(zonedDateTime('2026-12-17T06:00:00Z', 'America/Mexico_City')).toEqual({ date: '2026-12-17', time: '00:00' });
  });

  it('sin zona, o con una que no existe, usa la Ciudad de México', () => {
    expect(zonedDateTime('2026-12-16T13:00:00Z', null).time).toBe('07:00');
    expect(zonedDateTime('2026-12-16T13:00:00Z', 'Marte/Olimpo').time).toBe('07:00');
  });

  it('sin fecha o con una inválida da guiones', () => {
    expect(zonedDateTime(null)).toEqual({ date: '—', time: '—' });
    expect(zonedDateTime('nada')).toEqual({ date: '—', time: '—' });
  });
});
