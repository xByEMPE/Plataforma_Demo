import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@/i18n/i18n';
import DailyReportsPage, { weekStart } from './DailyReportsPage';

describe('Reportes diarios y semanales (mockup)', () => {
  it('lista los reportes de muestra', () => {
    render(<DailyReportsPage />);
    expect(screen.getAllByRole('row')).toHaveLength(5); // cabecera + 4
  });

  it('filtra por equipo, estado y rango de fechas', () => {
    render(<DailyReportsPage />);
    fireEvent.change(screen.getByLabelText('Equipo'), { target: { value: 't-2' } });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Equipo'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'OPEN' } });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-16' } });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } });
    expect(screen.getByText('Sin reportes con estos filtros')).toBeInTheDocument();
  });

  it('abre el detalle con cuadrilla, hitos, tramos, totales, fotos y firma', () => {
    render(<DailyReportsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir reporte del 2026-12-14 de Cuadrilla A' }));
    expect(screen.getByText(/Luis Gómez/)).toBeInTheDocument();
    expect(screen.getByText('Ayudante')).toBeInTheDocument();
    expect(screen.getByText(/Llegada al parque/)).toBeInTheDocument();
    expect(screen.getByText(/Inicio de comida/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Tramos' })).toBeInTheDocument();
    expect(screen.getByText('10.0 h')).toBeInTheDocument(); // 598 min
    expect(screen.getByText('La Ventosa 14/12/2026 07:40')).toBeInTheDocument();
    expect(screen.getByText(/Ing. Carlos Díaz/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la lista' }));
    expect(screen.getByLabelText('Proyecto')).toBeInTheDocument();
  });

  it('vista semanal agrupa por equipo y semana con firma deshabilitada', () => {
    render(<DailyReportsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Semanal' }));
    const a = screen.getByRole('article', { name: 'Cuadrilla A 2026-12-14' });
    expect(within(a).getByText(/3 días reportados/)).toBeInTheDocument();
    expect(within(a).getByText('Pendiente')).toBeInTheDocument();
    expect(within(a).getByRole('button', { name: 'Marcar como revisado' })).toBeDisabled();
  });

  it('weekStart devuelve el lunes', () => {
    expect(weekStart('2026-12-16')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
  });

  it('estados de carga, error y vacío', () => {
    const { rerender } = render(<DailyReportsPage state="loading" />);
    expect(screen.getByRole('status')).toHaveTextContent('Cargando...');
    rerender(<DailyReportsPage state="error" />);
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron cargar los reportes');
    rerender(<DailyReportsPage reports={[]} />);
    expect(screen.getByText('Sin reportes con estos filtros')).toBeInTheDocument();
  });
});
