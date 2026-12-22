import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import WarehouseWeekSection from './WarehouseWeekSection';

const mocks = vi.hoisted(() => ({ repo: { listWeek: vi.fn(), listOveruse: vi.fn() } }));
vi.mock('@/data/repositories/warehouseRepository', () => ({ getWarehouseRepository: () => mocks.repo }));

const DATA = [
  {
    projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I',
    rows: [
      { teamName: 'Equipo demo', materialName: 'Resina', unit: 'kg', received: 10, sent: 2, consumed: 3.5 },
      { teamName: 'Equipo demo', materialName: 'Fibra', unit: 'm', received: 0, sent: 0, consumed: 1 },
    ],
  },
  { projectId: 'p2', projectCode: 'PE-170-26', projectName: 'Reparación de borde', rows: [{ teamName: 'Equipo B', materialName: 'Gelcoat', unit: null, received: 1, sent: 1, consumed: 1 }] },
];
const ALERTS = [{ id: 'n1', body: 'RES: saldo -2 en Equipo demo', createdAt: '2026-12-22T10:00:00Z' }];

beforeEach(() => {
  // Miércoles 23 dic 2026: la semana actual es la del lunes 21
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 10));
  mocks.repo.listWeek.mockReset().mockResolvedValue(DATA);
  mocks.repo.listOveruse.mockReset().mockResolvedValue(ALERTS);
});
afterEach(() => vi.useRealTimers());

describe('WarehouseWeekSection', () => {
  it('consulta la semana actual por defecto y la muestra en el selector', async () => {
    render(<WarehouseWeekSection />);
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(mocks.repo.listWeek).toHaveBeenCalledWith('2026-12-21');
    expect(mocks.repo.listOveruse).toHaveBeenCalledWith('2026-12-21');
    expect(screen.getByText('Semana 52 · 21–27 dic 2026')).toBeInTheDocument();
  });

  it('tabla material, recibido, enviado y consumido por proyecto', async () => {
    render(<WarehouseWeekSection />);
    const first = await screen.findByRole('region', { name: /PE-162-26/ });
    ['Material', 'Recibido', 'Enviado', 'Consumido'].forEach((h) => expect(within(first).getByRole('columnheader', { name: h })).toBeInTheDocument());
    const rows = within(first).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Resina');
    expect(rows[0]).toHaveTextContent('Equipo demo');
    expect(rows[0].textContent).toMatch(/10.*2.*3\.5/);
    expect(screen.getByRole('region', { name: /PE-170-26/ })).toBeInTheDocument();
  });

  it('lista arriba los avisos de sobreconsumo de la semana', async () => {
    render(<WarehouseWeekSection />);
    const alerts = await screen.findByRole('region', { name: 'Avisos de sobreconsumo' });
    expect(alerts).toHaveTextContent('RES: saldo -2 en Equipo demo');
  });

  it('semana anterior y siguiente recargan con la semana nueva', async () => {
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenLastCalledWith('2026-12-14'));
    expect(mocks.repo.listOveruse).toHaveBeenLastCalledWith('2026-12-14');
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenLastCalledWith('2026-12-28'));
    expect(await screen.findByText('Semana 53 · 28 dic – 3 ene 2027')).toBeInTheDocument();
  });

  it('sin filas: «Sin movimientos esta semana» con el selector visible y funcionando', async () => {
    mocks.repo.listWeek.mockResolvedValue([]);
    mocks.repo.listOveruse.mockResolvedValue([]);
    render(<WarehouseWeekSection />);
    expect(await screen.findByText('Sin movimientos esta semana')).toBeInTheDocument();
    expect(screen.getByText('Semana 52 · 21–27 dic 2026')).toBeInTheDocument();
    mocks.repo.listWeek.mockResolvedValue(DATA);
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(screen.queryByText('Sin movimientos esta semana')).not.toBeInTheDocument();
  });

  it('error: mensaje y Reintentar que vuelve a consultar, con el selector visible', async () => {
    mocks.repo.listWeek.mockRejectedValueOnce(new Error('permission denied'));
    render(<WarehouseWeekSection />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    expect(screen.getByRole('button', { name: 'Semana anterior' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(mocks.repo.listWeek).toHaveBeenCalledTimes(2);
  });
});
