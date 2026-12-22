import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import WarehouseTeamsSection from './WarehouseTeamsSection';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  repo: { listTeamBalances: vi.fn(), listTeamMembers: vi.fn(), listCatalog: vi.fn(), assignMaterial: vi.fn() },
}));
vi.mock('@/data/repositories/warehouseRepository', () => ({ getWarehouseRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: mocks.toast }));

const DATA = [
  {
    projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I',
    teams: [
      {
        teamId: 't1', teamName: 'Equipo demo',
        rows: [
          { materialId: 'm1', code: 'RES', name: 'Resina', unit: 'kg', assigned: 10, consumed: 3.5, remaining: 6.5, exceeded: false },
          { materialId: 'm2', code: 'FIB', name: 'Fibra', unit: 'm', assigned: 0, consumed: 2, remaining: -2, exceeded: true },
        ],
      },
      { teamId: 't2', teamName: 'Equipo B', rows: [] },
    ],
  },
  {
    projectId: 'p2', projectCode: 'PE-170-26', projectName: 'Reparación de borde',
    teams: [{ teamId: 't3', teamName: 'Equipo C', rows: [{ materialId: 'm3', code: 'GEL', name: 'Gelcoat', unit: 'l', assigned: 4, consumed: 1, remaining: 3, exceeded: false }] }],
  },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 10));
  mocks.toast.mockReset();
  mocks.repo.listTeamBalances.mockReset().mockResolvedValue(DATA);
  mocks.repo.listTeamMembers.mockReset().mockResolvedValue([{ collaboratorId: 'c1', fullName: 'Daniel Cruz' }]);
  mocks.repo.listCatalog.mockReset().mockResolvedValue([{ id: 'm1', code: 'RES', name: 'Resina', unit: 'kg' }]);
  mocks.repo.assignMaterial.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('WarehouseTeamsSection', () => {
  it('título, un bloque por proyecto y una tarjeta por equipo con sus columnas', async () => {
    render(<WarehouseTeamsSection />);
    expect(screen.getByRole('heading', { name: 'Material por equipo' })).toBeInTheDocument();
    const project = await screen.findByRole('region', { name: 'PE-162-26 · Supervisión P.E. PER I' });
    expect(within(project).getByText('PE-162-26')).toBeInTheDocument();
    expect(within(project).getByText('Supervisión P.E. PER I')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'PE-170-26 · Reparación de borde' })).toBeInTheDocument();
    const team = within(project).getByRole('region', { name: 'Equipo demo' });
    ['Material', 'Unidad', 'Asignado', 'Consumido', 'Restante'].forEach((h) =>
      expect(within(team).getByRole('columnheader', { name: h })).toBeInTheDocument());
    const rows = within(team).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Resina');
    expect(rows[0].textContent).toMatch(/kg.*10.*3\.5.*6\.5/);
    expect(within(team).getByRole('button', { name: 'Asignar material' })).toBeInTheDocument();
  });

  it('restante negativo muestra «Excedido» (también si nunca se asignó)', async () => {
    render(<WarehouseTeamsSection />);
    const team = await screen.findByRole('region', { name: 'Equipo demo' });
    const [resina, fibra] = within(team).getAllByRole('row').slice(1);
    expect(fibra).toHaveTextContent('Excedido');
    expect(fibra.textContent).toMatch(/-2/);
    expect(resina).not.toHaveTextContent('Excedido');
  });

  it('equipo sin renglones: «Sin material asignado» y su botón «Asignar material»', async () => {
    render(<WarehouseTeamsSection />);
    const team = await screen.findByRole('region', { name: 'Equipo B' });
    expect(within(team).getByText('Sin material asignado')).toBeInTheDocument();
    expect(within(team).queryByRole('table')).toBeNull();
    expect(within(team).getByRole('button', { name: 'Asignar material' })).toBeInTheDocument();
  });

  it('«Asignar material» abre el diálogo del equipo y, al guardar, recarga y lo cierra', async () => {
    render(<WarehouseTeamsSection />);
    const team = await screen.findByRole('region', { name: 'Equipo B' });
    fireEvent.click(within(team).getByRole('button', { name: 'Asignar material' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Asignar material a Equipo B' })).toBeInTheDocument();
    await waitFor(() => expect(mocks.repo.listTeamMembers).toHaveBeenCalledWith('t2'));
    fireEvent.change(await within(dialog).findByRole('combobox', { name: 'Recibe' }), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Material del renglón 1' }), { target: { value: 'm1' } });
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Cantidad del renglón 1' }), { target: { value: '5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar asignación' }));
    await waitFor(() => expect(mocks.repo.assignMaterial).toHaveBeenCalledWith({
      teamId: 't2', receivedBy: 'c1', movedOn: '2026-12-23', items: [{ materialId: 'm1', quantity: 5 }],
    }));
    await waitFor(() => expect(mocks.repo.listTeamBalances).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sin proyectos: «No hay proyectos activos»', async () => {
    mocks.repo.listTeamBalances.mockResolvedValue([]);
    render(<WarehouseTeamsSection />);
    expect(await screen.findByText('No hay proyectos activos')).toBeInTheDocument();
  });

  it('proyecto sin equipos activos lo dice en su bloque', async () => {
    mocks.repo.listTeamBalances.mockResolvedValue([{ projectId: 'p9', projectCode: 'PE-200-26', projectName: 'Sin gente', teams: [] }]);
    render(<WarehouseTeamsSection />);
    const project = await screen.findByRole('region', { name: 'PE-200-26 · Sin gente' });
    expect(within(project).getByText('Sin equipos activos')).toBeInTheDocument();
  });

  it('error: mensaje y Reintentar que vuelve a consultar', async () => {
    mocks.repo.listTeamBalances.mockRejectedValueOnce(new Error('permission denied'));
    render(<WarehouseTeamsSection />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: 'Equipo demo' })).toBeInTheDocument();
    expect(mocks.repo.listTeamBalances).toHaveBeenCalledTimes(2);
  });
});
