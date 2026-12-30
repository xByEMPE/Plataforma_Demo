import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import PlannerWeeklySection from './PlannerWeeklySection';

const mocks = vi.hoisted(() => ({ repo: { listOpenWeeks: vi.fn() } }));
vi.mock('@/data/repositories/weeklyReportsRepository', () => ({ getWeeklyReportsRepository: () => mocks.repo }));

const project = (over = {}) => ({
  projectId: 'p1', code: 'PE-162-26', name: 'Supervisión P.E. PER I', parkName: 'P.E. PER I',
  weeks: [
    { weekStart: '2026-12-21', weekEnd: '2026-12-27', state: 'LISTA' },
    { weekStart: '2026-12-14', weekEnd: '2026-12-20', state: 'FALTAN_DIARIOS' },
  ],
  ...over,
});
const DATA = [
  project(),
  project({ projectId: 'p2', code: 'PE-170-26', name: 'Reparación de borde', parkName: 'P.E. Sur', weeks: [
    { weekStart: '2026-12-21', weekEnd: '2026-12-27', state: 'FALTAN_DIARIOS' },
  ] }),
];

const setup = (props = {}) => render(<MemoryRouter><PlannerWeeklySection roleKey="planner_palas" line="Palas" {...props} /></MemoryRouter>);

beforeEach(() => mocks.repo.listOpenWeeks.mockReset().mockResolvedValue(DATA));

describe('PlannerWeeklySection', () => {
  it('título «Semanas por cerrar» y una tarjeta por proyecto con sus semanas y enlaces', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Semanas por cerrar' })).toBeInTheDocument();
    const first = await screen.findByRole('region', { name: /PE-162-26/ });
    expect(screen.getAllByRole('region')).toHaveLength(2);
    expect(within(first).getByText('Supervisión P.E. PER I')).toBeInTheDocument();
    expect(within(first).getByText('PE-162-26 · P.E. PER I')).toBeInTheDocument();
    const links = within(first).getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', '/operaciones/proyectos/p1/semanal/2026-12-21');
    expect(links[1]).toHaveAttribute('href', '/operaciones/proyectos/p1/semanal/2026-12-14');
    expect(within(first).getByText('Lista para firma')).toBeInTheDocument();
    expect(within(first).getByText('Faltan diarios')).toBeInTheDocument();
    const second = screen.getByRole('region', { name: /PE-170-26/ });
    expect(within(second).getByRole('link')).toHaveAttribute('href', '/operaciones/proyectos/p2/semanal/2026-12-21');
  });

  it('consulta las semanas abiertas de la línea del rol', async () => {
    setup({ line: 'Mantenimiento' });
    await screen.findByRole('region', { name: /PE-162-26/ });
    expect(mocks.repo.listOpenWeeks).toHaveBeenCalledWith({ line: 'Mantenimiento' });
  });

  it('sin parque (raya) la línea mono muestra solo el código', async () => {
    mocks.repo.listOpenWeeks.mockResolvedValue([project({ parkName: '—' })]);
    setup();
    const first = await screen.findByRole('region', { name: /PE-162-26/ });
    expect(within(first).getByText('PE-162-26')).toBeInTheDocument();
    expect(within(first).queryByText(/PE-162-26 ·/)).toBeNull();
  });

  it('vacío: «Todas las semanas están firmadas.»', async () => {
    mocks.repo.listOpenWeeks.mockResolvedValue([]);
    setup();
    expect(await screen.findByText('Todas las semanas están firmadas.')).toBeInTheDocument();
  });

  it('más de 8 proyectos: muestra 8 y enlaza a Operaciones › Reportes', async () => {
    mocks.repo.listOpenWeeks.mockResolvedValue(Array.from({ length: 9 }, (_, i) => project({ projectId: `p${i}`, code: `PE-${i}-26` })));
    setup();
    await screen.findAllByRole('region');
    expect(screen.getAllByRole('region')).toHaveLength(8);
    expect(screen.getByRole('link', { name: 'Ver los 9 proyectos con semanas por cerrar' })).toHaveAttribute('href', '/operaciones/reportes');
  });

  it('error: mensaje y Reintentar que vuelve a consultar', async () => {
    mocks.repo.listOpenWeeks.mockRejectedValueOnce(new Error('permission denied'));
    setup();
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(mocks.repo.listOpenWeeks).toHaveBeenCalledTimes(2);
  });
});
