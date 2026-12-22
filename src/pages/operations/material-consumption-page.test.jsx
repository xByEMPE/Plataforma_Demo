import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import MaterialConsumptionPage from './MaterialConsumptionPage';

const mocks = vi.hoisted(() => ({
  fetchConsumptions: vi.fn(),
  exportWorkbook: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn() } }));
vi.mock('@/lib/materialConsumption', async () => {
  const actual = await vi.importActual('@/lib/materialConsumption');
  return {
    ...actual,
    fetchConsumptions: mocks.fetchConsumptions,
    exportWorkbook: mocks.exportWorkbook,
  };
});

const ROW = {
  id: 'r1',
  recorded_on: '2026-03-01',
  iso_week: 9,
  iso_year: 2026,
  repairer: 'Juan Pérez',
  wind_farm: 'La Ventosa',
  turbine: 'T-12',
  damage_type: 'Erosión',
  report_no: 'INF-1',
  material_code: 'MAT-027',
  quantity: '0.0104',
  unit: 'kg',
  material_name: 'Resina epóxica',
  lot_serial: 'L-1',
  comment: '',
  damage_id: 'D1',
};
const ROW2 = { ...ROW, id: 'r2', recorded_on: '2026-03-02', quantity: '0.4', report_no: 'INF-2', damage_id: 'D2' };

describe('Consumo de materiales', () => {
  beforeEach(() => {
    mocks.fetchConsumptions.mockReset().mockResolvedValue([ROW, ROW2]);
    mocks.exportWorkbook.mockReset().mockResolvedValue(undefined);
  });

  it('muestra totales por defecto', async () => {
    render(<MaterialConsumptionPage />);
    expect(await screen.findByText('MAT-027')).toBeInTheDocument();
    expect(screen.getByText('0.4104')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Totales' })).toHaveAttribute('aria-selected', 'true');
    expect(mocks.fetchConsumptions).toHaveBeenCalledWith(expect.anything(), {});
  });

  it('cambia a detalle', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Detalle' }), { button: 0 });
    expect(await screen.findByRole('columnheader', { name: 'Lote/Serie' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Consumo Reparacion' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Proyecto' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Equipo' })).toBeInTheDocument();
  });

  it('el detalle muestra fechas dd/mm/yyyy y el export recibe las filas sin formatear', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Detalle' }), { button: 0 });
    expect((await screen.findAllByText('01/03/2026')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('02/03/2026').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Exportar a Excel' }));
    await waitFor(() =>
      expect(mocks.exportWorkbook).toHaveBeenCalledWith({ kind: 'detalle', rows: [ROW, ROW2] }),
    );
  });

  it('etiqueta los filtros por lo que filtran', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    expect(screen.getByLabelText('Fecha desde')).toBeInTheDocument();
    expect(screen.getByLabelText('Fecha hasta')).toBeInTheDocument();
    expect(screen.getByLabelText('Categoría de pala')).toBeInTheDocument();
  });

  it('filtra', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    fireEvent.change(screen.getByLabelText('Parque'), { target: { value: 'La Ventosa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    await waitFor(() =>
      expect(mocks.fetchConsumptions).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ windFarm: 'La Ventosa' }),
      ),
    );
  });

  it('exporta la pestaña activa', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Detalle' }), { button: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar a Excel' }));
    await waitFor(() =>
      expect(mocks.exportWorkbook).toHaveBeenCalledWith({ kind: 'detalle', rows: [ROW, ROW2] }),
    );
  });

  it('exporta los totales en la pestaña Totales', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar a Excel' }));
    await waitFor(() =>
      expect(mocks.exportWorkbook).toHaveBeenCalledWith({ kind: 'totales', rows: [ROW, ROW2] }),
    );
  });

  it('con filtros aplicados y sin filas, el vacío lo dice', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    mocks.fetchConsumptions.mockResolvedValue([]);
    fireEvent.change(screen.getByLabelText('Parque'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByText('Sin consumos con estos filtros')).toBeInTheDocument();
  });

  it('Reintentar repite la consulta con los filtros aplicados', async () => {
    render(<MaterialConsumptionPage />);
    await screen.findByText('MAT-027');
    fireEvent.change(screen.getByLabelText('Parque'), { target: { value: 'La Ventosa' } });
    mocks.fetchConsumptions.mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(mocks.fetchConsumptions).toHaveBeenCalledTimes(3));
    expect(mocks.fetchConsumptions).toHaveBeenLastCalledWith(expect.anything(), { windFarm: 'La Ventosa' });
  });

  it('vacío', async () => {
    mocks.fetchConsumptions.mockResolvedValue([]);
    render(<MaterialConsumptionPage />);
    expect(await screen.findByText('Sin consumos en este rango')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar a Excel' })).toBeDisabled();
  });

  it('error', async () => {
    mocks.fetchConsumptions.mockRejectedValueOnce(new Error('boom'));
    render(<MaterialConsumptionPage />);
    expect(await screen.findByText('No se pudo cargar el consumo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('MAT-027')).toBeInTheDocument();
  });
});
