import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import '@/i18n/i18n';
import MyRepairReportsPage from './MyRepairReportsPage';

const mocks = vi.hoisted(() => ({ repo: {}, toast: vi.fn() }));
vi.mock('@/data/repositories/repairReportRepository', () => ({ getRepairReportRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (...a) => mocks.toast(...a) }));

const item = (over = {}) => ({
  damageId: 'd1', repairNumber: null, projectCode: 'PRJ-1', turbine: 'WTG-01', blade: 'A', damageType: 'Erosión', status: 'finalizado',
  reportId: null, step: 'listo', returnReason: null, ...over,
});

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const setup = (items) => {
  mocks.repo.listMyDamages = vi.fn().mockResolvedValue(items);
  render(
    <MemoryRouter initialEntries={['/campo/reparaciones']}>
      <Routes>
        <Route path="/campo/reparaciones" element={<MyRepairReportsPage />} />
        <Route path="/campo/reparaciones/:damageId" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
};

beforeEach(() => {
  mocks.toast.mockReset();
  mocks.repo.start = vi.fn().mockResolvedValue('r1');
});

describe('MyRepairReportsPage', () => {
  it('muestra cada daño con el texto de su estado', async () => {
    setup([
      item({ damageId: 'a', step: 'procesos' }),
      item({ damageId: 'b', step: 'listo' }),
      item({ damageId: 'c', step: 'borrador', reportId: 'r3' }),
      item({ damageId: 'd', step: 'devuelto', reportId: 'r4', returnReason: 'Faltan fotos del núcleo' }),
      item({ damageId: 'e', step: 'en_revision', reportId: 'r5' }),
      item({ damageId: 'f', step: 'en_calidad', reportId: 'r6' }),
      item({ damageId: 'g', step: 'aceptado', reportId: 'r7' }),
    ]);
    await screen.findByText('Procesos en revisión');
    expect(screen.getByText('Listo para generar informe')).toBeInTheDocument();
    expect(screen.getByText('Borrador')).toBeInTheDocument();
    expect(screen.getByText('Devuelto: Faltan fotos del núcleo')).toBeInTheDocument();
    expect(screen.getByText('En revisión del coordinador')).toBeInTheDocument();
    expect(screen.getByText('En revisión de Calidad')).toBeInTheDocument();
    expect(screen.getByText('Aceptado')).toBeInTheDocument();
    expect(screen.getAllByText(/PRJ-1 · WTG-01 · Pala A · Erosión/)).toHaveLength(7);
  });

  it('«Generar informe» solo sale en «listo», llama start y abre el informe del daño', async () => {
    setup([item({ damageId: 'a', step: 'procesos' }), item({ damageId: 'b', step: 'listo' }), item({ damageId: 'c', step: 'borrador', reportId: 'r3' })]);
    await screen.findByText('Procesos en revisión');
    const buttons = screen.getAllByRole('button', { name: 'Generar informe' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[0]); // doble clic: una sola llamada
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/campo/reparaciones/b'));
    expect(mocks.repo.start).toHaveBeenCalledTimes(1);
    expect(mocks.repo.start).toHaveBeenCalledWith('b');
  });

  it('un borrador o un devuelto se abre con «Abrir»; procesos en revisión no tiene acciones', async () => {
    setup([item({ damageId: 'c', step: 'borrador', reportId: 'r3' }), item({ damageId: 'a', step: 'procesos' })]);
    await screen.findByText('Borrador');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/campo/reparaciones/c');
  });

  it.each(['en_revision', 'en_calidad', 'aceptado'])('%s: «Ver» abre el informe (el editor lo muestra solo para leer)', async (step) => {
    setup([item({ damageId: 'e', step, reportId: 'r5' })]);
    const view = await screen.findByRole('button', { name: 'Ver' });
    expect(screen.queryByRole('button', { name: 'Abrir' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generar informe' })).not.toBeInTheDocument();
    fireEvent.click(view);
    expect(screen.getByTestId('where')).toHaveTextContent('/campo/reparaciones/e');
  });

  it('sin número de reparación: «Falta el número de reparación» y ningún botón', async () => {
    setup([item({ damageId: 'n', step: 'sin_numero' })]);
    expect(await screen.findByText('Falta el número de reparación')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('el título empieza con A-<número de reparación> para distinguir daños iguales', async () => {
    setup([
      item({ damageId: 'x', repairNumber: 'E3-002', step: 'procesos' }),
      item({ damageId: 'y', repairNumber: 'E3-003', step: 'procesos' }),
    ]);
    expect(await screen.findByText('A-E3-002 · PRJ-1 · WTG-01 · Pala A · Erosión')).toBeInTheDocument();
    expect(screen.getByText('A-E3-003 · PRJ-1 · WTG-01 · Pala A · Erosión')).toBeInTheDocument();
  });

  it('si start falla muestra un toast con el mensaje y no navega', async () => {
    mocks.repo.start = vi.fn().mockRejectedValue(new Error('El daño no está listo'));
    setup([item()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Generar informe' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'El daño no está listo' })));
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });

  it('sin daños muestra el estado vacío y si la lista falla, el error', async () => {
    setup([]);
    expect(await screen.findByText('No tienes daños asignados.')).toBeInTheDocument();
  });

  it('error al cargar: muestra el mensaje', async () => {
    mocks.repo.listMyDamages = vi.fn().mockRejectedValue(new Error('sin red'));
    render(<MemoryRouter><MyRepairReportsPage /></MemoryRouter>);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('sin red')).toBeInTheDocument();
  });
});
