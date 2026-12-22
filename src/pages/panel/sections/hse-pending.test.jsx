import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@/i18n/i18n';
import HsePendingSection from './HsePendingSection';

const mocks = vi.hoisted(() => ({ repo: { listPendingMonth: vi.fn() } }));
vi.mock('@/data/repositories/hseRepository', () => ({ getHseRepository: () => mocks.repo }));

const item = (over = {}) => ({ templateCode: 'RS', kind: 'diario', reportDate: '2026-12-10', teamName: 'Equipo demo', turbineName: null, ...over });
const DATA = [
  {
    projectId: 'p2', projectCode: 'PE-170-26', projectName: 'Reparación de borde', total: 3,
    items: [
      item({ templateCode: 'PT', kind: 'torre', reportDate: '2026-12-11', turbineName: 'T-07' }),
      item({ templateCode: 'SV', kind: 'mensual', reportDate: null }),
      item({ templateCode: 'JSA', reportDate: '2026-12-12' }),
    ],
  },
  { projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', total: 1, items: [item()] },
];

beforeEach(() => mocks.repo.listPendingMonth.mockReset().mockResolvedValue(DATA));

describe('HsePendingSection', () => {
  it('un bloque por proyecto con su título y total', async () => {
    render(<HsePendingSection roleKey="hse" />);
    expect(await screen.findByRole('heading', { name: 'Pendientes de recabar del mes' })).toBeInTheDocument();
    const first = await screen.findByRole('region', { name: /PE-170-26/ });
    const second = screen.getByRole('region', { name: /PE-162-26/ });
    expect(within(first).getByText('3 pendientes')).toBeInTheDocument();
    expect(within(second).getByText('1 pendiente')).toBeInTheDocument();
    expect(within(first).getAllByRole('listitem')).toHaveLength(3);
  });

  it('cada faltante muestra formato, fecha o «Mensual», equipo y torre', async () => {
    render(<HsePendingSection roleKey="hse" />);
    const first = await screen.findByRole('region', { name: /PE-170-26/ });
    const [pt, sv, jsa] = within(first).getAllByRole('listitem');
    expect(pt).toHaveTextContent('PT');
    expect(pt).toHaveTextContent('Equipo demo');
    expect(pt).toHaveTextContent('T-07');
    expect(pt).toHaveTextContent(/11 dic/);
    expect(sv).toHaveTextContent('SV');
    expect(sv).toHaveTextContent('Mensual');
    expect(jsa).toHaveTextContent(/12 dic/);
    expect(jsa).not.toHaveTextContent('Mensual');
  });

  it('vacío: «Sin pendientes este mes»', async () => {
    mocks.repo.listPendingMonth.mockResolvedValue([]);
    render(<HsePendingSection roleKey="hse" />);
    expect(await screen.findByText('Sin pendientes este mes')).toBeInTheDocument();
  });

  it('error: mensaje y Reintentar que vuelve a consultar', async () => {
    mocks.repo.listPendingMonth.mockRejectedValueOnce(new Error('permission denied'));
    render(<HsePendingSection roleKey="hse" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(mocks.repo.listPendingMonth).toHaveBeenCalledTimes(2);
  });
});
