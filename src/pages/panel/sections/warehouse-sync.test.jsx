import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import WarehouseTeamsSection from './WarehouseTeamsSection';
import WarehouseWeekSection from './WarehouseWeekSection';

// Mi panel de Almacén: las dos secciones tienen estado propio; una asignación guardada en «Material por equipo» debe
// recargar el «Control semanal de material» (evento de ventana vind:warehouse-changed).
const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  repo: {
    listTeamBalances: vi.fn(),
    listTeamMembers: vi.fn(),
    listCatalog: vi.fn(),
    assignMaterial: vi.fn(),
    listWeek: vi.fn(),
    listOveruse: vi.fn(),
    listProjects: vi.fn(),
  },
}));
vi.mock('@/data/repositories/warehouseRepository', () => ({ getWarehouseRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: mocks.toast }));
vi.mock('@/lib/materialConsumption', () => ({ exportConsumptionExcel: vi.fn() }));

const TEAMS = [
  {
    projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I',
    teams: [{ teamId: 't2', teamName: 'Equipo B', rows: [] }],
  },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 10));
  mocks.toast.mockReset();
  mocks.repo.listTeamBalances.mockReset().mockResolvedValue(TEAMS);
  mocks.repo.listTeamMembers.mockReset().mockResolvedValue([{ collaboratorId: 'c1', fullName: 'Daniel Cruz' }]);
  mocks.repo.listCatalog.mockReset().mockResolvedValue([{ id: 'm1', code: 'RES', name: 'Resina', unit: 'kg' }]);
  mocks.repo.assignMaterial.mockReset().mockResolvedValue(undefined);
  mocks.repo.listWeek.mockReset().mockResolvedValue([]);
  mocks.repo.listOveruse.mockReset().mockResolvedValue([]);
  mocks.repo.listProjects.mockReset().mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

const assignFive = async () => {
  const team = await screen.findByRole('region', { name: 'Equipo B' });
  fireEvent.click(within(team).getByRole('button', { name: 'Asignar material' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(await within(dialog).findByRole('combobox', { name: 'Recibe' }), { target: { value: 'c1' } });
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Material del renglón 1' }), { target: { value: 'm1' } });
  fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Cantidad del renglón 1' }), { target: { value: '5' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar asignación' }));
};

describe('Mi panel de Almacén: secciones sincronizadas', () => {
  it('guardar una asignación en «Material por equipo» recarga el control semanal', async () => {
    render(
      <>
        <WarehouseTeamsSection />
        <WarehouseWeekSection />
      </>,
    );
    await screen.findByText('Sin movimientos esta semana');
    expect(mocks.repo.listWeek).toHaveBeenCalledTimes(1);
    await assignFive();
    await waitFor(() => expect(mocks.repo.assignMaterial).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenCalledTimes(2));
    expect(mocks.repo.listOveruse).toHaveBeenCalledTimes(2);
  });

  it('una asignación que falla no recarga el control semanal', async () => {
    mocks.repo.assignMaterial.mockRejectedValueOnce(new Error('boom'));
    render(
      <>
        <WarehouseTeamsSection />
        <WarehouseWeekSection />
      </>,
    );
    await screen.findByText('Sin movimientos esta semana');
    await assignFive();
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    expect(mocks.repo.listWeek).toHaveBeenCalledTimes(1);
  });

  it('el control semanal deja de escuchar al desmontarse', async () => {
    const { unmount } = render(<WarehouseWeekSection />);
    await screen.findByText('Sin movimientos esta semana');
    window.dispatchEvent(new CustomEvent('vind:warehouse-changed'));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenCalledTimes(2));
    unmount();
    window.dispatchEvent(new CustomEvent('vind:warehouse-changed'));
    expect(mocks.repo.listWeek).toHaveBeenCalledTimes(2);
  });
});
