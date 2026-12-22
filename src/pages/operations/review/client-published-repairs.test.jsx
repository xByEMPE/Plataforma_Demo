import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import ClientPublishedRepairsPage from './ClientPublishedRepairsPage';

const mocks = vi.hoisted(() => ({ listProjects: vi.fn(), listReleasedDamages: vi.fn() }));

vi.mock('@/data/repositories/clientProjectsRepository', () => ({
  getClientProjectsRepository: () => ({ listProjects: mocks.listProjects, listReleasedDamages: mocks.listReleasedDamages }),
}));

const projects = [
  { id: 'p1', code: 'PR-1', name: 'Parque Norte' },
  { id: 'p2', code: 'PR-2', name: 'Parque Sur' },
];
const damages = [
  { id: 'd1', projectId: 'p1', turbineName: 'WTG-01', bladePosition: 'A', locationCode: 'LE-2', damageType: 'Erosión', releasedAt: '2026-03-05' },
  { id: 'd2', projectId: 'p1', turbineName: 'WTG-02', bladePosition: 'B', locationCode: 'TE-4', damageType: 'Grieta', releasedAt: '2026-03-04' },
  { id: 'd3', projectId: 'p2', turbineName: 'WTG-77', bladePosition: 'C', locationCode: 'PS-1', damageType: 'Delaminación', releasedAt: '2026-02-10' },
];

const renderPage = () =>
  render(
    <MemoryRouter>
      <ClientPublishedRepairsPage />
    </MemoryRouter>,
  );

describe('Reparaciones publicadas (cliente)', () => {
  beforeEach(() => {
    mocks.listProjects.mockReset().mockResolvedValue(projects);
    mocks.listReleasedDamages.mockReset().mockResolvedValue(damages);
  });

  it('agrupa los daños liberados por proyecto con su nombre como encabezado', async () => {
    renderPage();
    const norte = await screen.findByRole('heading', { name: /Parque Norte/ });
    const sur = screen.getByRole('heading', { name: /Parque Sur/ });
    const groupNorte = norte.closest('section');
    const groupSur = sur.closest('section');
    expect(within(groupNorte).getByText('WTG-01')).toBeInTheDocument();
    expect(within(groupNorte).getByText('WTG-02')).toBeInTheDocument();
    expect(within(groupNorte).queryByText('WTG-77')).toBeNull();
    expect(within(groupSur).getByText('WTG-77')).toBeInTheDocument();
    expect(within(groupNorte).getByText(/Erosión/)).toBeInTheDocument();
    expect(within(groupNorte).getByText(/LE-2/)).toBeInTheDocument();
    expect(within(groupNorte).getByText(/Pala: A/)).toBeInTheDocument();
    expect(within(groupNorte).getByText('5 mar')).toBeInTheDocument();
  });

  it('sin daños liberados muestra «Aún no hay reparaciones publicadas»', async () => {
    mocks.listReleasedDamages.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('Aún no hay reparaciones publicadas')).toBeInTheDocument();
  });

  it('no ofrece Aprobar ni Rechazar ni muestra textos de la maqueta', async () => {
    renderPage();
    await screen.findByRole('heading', { name: /Parque Norte/ });
    expect(screen.queryByRole('button', { name: /Aprobar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rechazar/ })).toBeNull();
    expect(screen.queryByText('WTG-12')).toBeNull();
    expect(screen.queryByText('WTG-14')).toBeNull();
  });

  it('si falla la consulta ofrece Reintentar', async () => {
    mocks.listReleasedDamages.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    const retry = await screen.findByRole('button', { name: /Reintentar/ });
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: /Parque Norte/ })).toBeInTheDocument();
  });
});
