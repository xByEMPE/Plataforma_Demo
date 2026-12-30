import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import PlannerDailySection from './PlannerDailySection';
import { shortDay, hours } from '@/components/dailyReports/dailyReportLabels';

const mocks = vi.hoisted(() => ({ repo: { listPending: vi.fn() } }));
vi.mock('@/data/repositories/dailyReportsRepository', () => ({ getDailyReportsRepository: () => mocks.repo }));

const project = (over = {}) => ({
  projectId: 'p1', code: 'PE-162-26', name: 'Supervisión P.E. PER I', parkName: 'P.E. PER I', total: 3,
  teams: [
    { teamId: 't1', teamName: 'Cuadrilla A', days: [{ date: '2026-12-28', kind: 'FALTA' }, { date: '2026-12-29', kind: 'FALTA' }] },
    { teamId: 't2', teamName: 'Cuadrilla B', days: [{ date: '2026-12-29', kind: 'INCOMPLETO' }] },
  ],
  ...over,
});
const DATA = [project(), project({ projectId: 'p2', code: 'PE-170-26', name: 'Reparación de borde', total: 1, teams: [
  { teamId: 't3', teamName: 'Cuadrilla C', days: [{ date: '2026-12-29', kind: 'ABIERTO' }] },
] })];

const setup = (props = {}) => render(<MemoryRouter><PlannerDailySection roleKey="planner_palas" line="Palas" {...props} /></MemoryRouter>);

beforeEach(() => mocks.repo.listPending.mockReset().mockResolvedValue(DATA));

describe('PlannerDailySection', () => {
  it('encabezado y una región por proyecto con sus días pendientes por tipo', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Reportes diarios pendientes' })).toBeInTheDocument();
    const first = await screen.findByRole('region', { name: /PE-162-26/ });
    expect(screen.getAllByRole('region')).toHaveLength(2);
    expect(within(first).getByText('Falta: lun 28, mar 29')).toBeInTheDocument();
    expect(within(first).getByText('Incompleto: mar 29')).toBeInTheDocument();
    expect(within(first).getByText('Cuadrilla A')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: /PE-170-26/ })).getByText('Abierto: mar 29')).toBeInTheDocument();
  });

  it('el enlace de la tarjeta apunta a los reportes diarios del proyecto', async () => {
    setup();
    const first = await screen.findByRole('region', { name: /PE-162-26/ });
    expect(within(first).getByRole('link')).toHaveAttribute('href', '/operaciones/proyectos/p1/diarios');
    expect(within(first).getByText('Ver reportes')).toBeInTheDocument();
  });

  it('la línea mono muestra «código · parque»; sin parque (raya) solo el código', async () => {
    mocks.repo.listPending.mockResolvedValue([project(), project({ projectId: 'p2', code: 'PE-170-26', parkName: '—' })]);
    setup();
    const first = await screen.findByRole('region', { name: /PE-162-26/ });
    expect(within(first).getByText('PE-162-26 · P.E. PER I')).toBeInTheDocument();
    const second = screen.getByRole('region', { name: /PE-170-26/ });
    expect(within(second).getByText('PE-170-26')).toBeInTheDocument();
    expect(within(second).queryByText(/·/)).toBeNull();
  });

  it('consulta los pendientes de la línea del rol', async () => {
    setup({ line: 'Palas' });
    await screen.findByRole('region', { name: /PE-162-26/ });
    expect(mocks.repo.listPending).toHaveBeenCalledWith({ line: 'Palas' });
  });

  it('vacío: «Todo al día»', async () => {
    mocks.repo.listPending.mockResolvedValue([]);
    setup();
    expect(await screen.findByText('Todo al día. No hay reportes diarios pendientes.')).toBeInTheDocument();
  });

  it('más de 8 proyectos: muestra 8 y enlaza a Operaciones › Reportes', async () => {
    mocks.repo.listPending.mockResolvedValue(Array.from({ length: 9 }, (_, i) => project({ projectId: `p${i}`, code: `PE-${i}-26` })));
    setup();
    await screen.findAllByRole('region');
    expect(screen.getAllByRole('region')).toHaveLength(8);
    expect(screen.getByRole('link', { name: 'Ver los 9 proyectos con pendientes' })).toHaveAttribute('href', '/operaciones/reportes');
  });

  it('error: mensaje y Reintentar que vuelve a consultar', async () => {
    mocks.repo.listPending.mockRejectedValueOnce(new Error('permission denied'));
    setup();
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(mocks.repo.listPending).toHaveBeenCalledTimes(2);
  });
});

describe('dailyReportLabels', () => {
  it('shortDay: día de la semana abreviado y día del mes', () => {
    expect(shortDay('2026-12-28')).toBe('lun 28');
    expect(shortDay('2026-12-27')).toBe('dom 27');
  });
  it('hours: una decimal o raya si no hay dato', () => {
    expect(hours(576)).toBe('9.6 h');
    expect(hours(null)).toBe('—');
  });
});
