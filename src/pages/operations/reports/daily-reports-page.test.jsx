import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import DailyReportsPage, { weekStart } from './DailyReportsPage';

const mocks = vi.hoisted(() => ({
  daily: { listReports: vi.fn(), listPending: vi.fn() },
  projects: { listActiveFieldProjects: vi.fn() },
  ctx: {},
}));
vi.mock('@/data/repositories/dailyReportsRepository', () => ({ getDailyReportsRepository: () => mocks.daily }));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.projects }));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const PROJECTS = [
  { id: P1, code: 'PE-162-26', name: 'Supervisión', parkName: 'Park 1', startDate: '2026-01-05', endDate: null, workWeekdays: null, timeZone: 'America/Mexico_City' },
  { id: P2, code: 'PE-170-26', name: 'Reparación de borde', parkName: 'Park 2', startDate: '2026-01-05', endDate: null, workWeekdays: null, timeZone: 'America/Mexico_City' },
];
const row = (over = {}) => ({
  id: 'r1', projectId: P1, projectCode: 'PE-162-26', projectName: 'Supervisión', teamId: 't1', teamName: 'Cuadrilla A',
  date: '2026-12-29', status: 'CLOSED', technicianCount: 3, isNonWorkingDay: false, totalMinutes: 576, ...over,
});
const pendingOf = (projectId, code, name) => ({
  projectId, code, name, parkName: 'P', total: 1,
  teams: [{ teamId: 't1', teamName: 'Cuadrilla A', days: [{ date: '2026-12-29', kind: 'FALTA' }] }],
});
const PENDING = [pendingOf(P1, 'PE-162-26', 'Supervisión'), pendingOf(P2, 'PE-170-26', 'Reparación de borde')];

const setup = () => render(<MemoryRouter><DailyReportsPage /></MemoryRouter>);

beforeEach(() => {
  // Solo Date: los temporizadores reales siguen para waitFor y las promesas. Miércoles 30-dic-2026.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T18:00:00Z'));
  mocks.ctx = { loading: false, effectiveRoleKey: 'planner_palas', can: () => true };
  mocks.projects.listActiveFieldProjects.mockReset().mockResolvedValue(PROJECTS);
  mocks.daily.listReports.mockReset().mockResolvedValue([row()]);
  mocks.daily.listPending.mockReset().mockImplementation(async ({ projectId } = {}) =>
    PENDING.filter((p) => !projectId || p.projectId === projectId));
});
afterEach(() => vi.useRealTimers());

describe('Operaciones › Reportes (conectado a la base)', () => {
  it('weekStart devuelve el lunes', () => {
    expect(weekStart('2026-12-16')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
  });

  it('carga la semana de hoy (lunes a domingo) de los proyectos de la línea del rol', async () => {
    setup();
    expect(await screen.findByRole('link', { name: /3 técnicos/ })).toHaveAttribute('href', `/operaciones/proyectos/${P1}/diarios/r1`);
    expect(mocks.projects.listActiveFieldProjects).toHaveBeenCalledWith({ line: 'Palas' });
    expect(mocks.daily.listReports).toHaveBeenCalledWith({ projectIds: [P1, P2], from: '2026-12-28', to: '2027-01-03' });
    expect(mocks.daily.listPending).toHaveBeenCalledWith({ line: 'Palas' });
    expect(screen.getByText('28 dic – 3 ene')).toBeInTheDocument();
  });

  it('«Semana anterior» resta 7 días y «Semana siguiente» está deshabilitada en la semana actual', async () => {
    setup();
    await screen.findByRole('link', { name: /3 técnicos/ });
    const next = screen.getByRole('button', { name: 'Semana siguiente' });
    expect(next).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    await waitFor(() => expect(mocks.daily.listReports).toHaveBeenLastCalledWith({ projectIds: [P1, P2], from: '2026-12-21', to: '2026-12-27' }));
    expect(screen.getByText('21 dic – 27 dic')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Semana siguiente' })).toBeEnabled();
    // Los pendientes no dependen de la semana: no se vuelven a pedir.
    expect(mocks.daily.listPending).toHaveBeenCalledTimes(1);
  });

  it('elegir un proyecto consulta con ese proyecto y filtra las tarjetas de pendientes', async () => {
    setup();
    await screen.findByRole('link', { name: /3 técnicos/ });
    expect(await screen.findAllByRole('region', { name: /PE-/ })).toHaveLength(2);
    fireEvent.focus(screen.getByLabelText('Proyecto'));
    fireEvent.click(screen.getByRole('option', { name: 'PE-170-26 · Reparación de borde' }));
    await waitFor(() => expect(mocks.daily.listReports).toHaveBeenLastCalledWith({ projectId: P2, from: '2026-12-28', to: '2027-01-03' }));
    expect(mocks.daily.listPending).toHaveBeenLastCalledWith({ line: 'Palas', projectId: P2 });
    await waitFor(() => expect(screen.getAllByRole('region', { name: /PE-/ })).toHaveLength(1));
    expect(screen.getByRole('region', { name: /PE-170-26/ })).toBeInTheDocument();
  });

  describe('al cambiar de consulta no quedan filas de la anterior', () => {
    const deferred = () => {
      let resolve;
      const promise = new Promise((r) => { resolve = r; });
      return { promise, resolve };
    };
    const weekSection = () => screen.getByRole('region', { name: 'Reportes de la semana' });

    it('al elegir un proyecto', async () => {
      mocks.daily.listReports.mockResolvedValueOnce([row({ teamName: 'Equipo Viejo' })]);
      setup();
      expect(await within(weekSection()).findByText('Equipo Viejo')).toBeInTheDocument();
      const next = deferred();
      mocks.daily.listReports.mockReturnValueOnce(next.promise);
      fireEvent.focus(screen.getByLabelText('Proyecto'));
      fireEvent.click(screen.getByRole('option', { name: 'PE-170-26 · Reparación de borde' }));
      await waitFor(() => expect(mocks.daily.listReports).toHaveBeenLastCalledWith({ projectId: P2, from: '2026-12-28', to: '2027-01-03' }));
      expect(within(weekSection()).queryByText('Equipo Viejo')).toBeNull();
      next.resolve([row({ id: 'r2', projectId: P2, teamName: 'Equipo Nuevo' })]);
      expect(await within(weekSection()).findByText('Equipo Nuevo')).toBeInTheDocument();
    });

    it('al cambiar de semana', async () => {
      mocks.daily.listReports.mockResolvedValueOnce([row({ teamName: 'Equipo Viejo' })]);
      setup();
      expect(await within(weekSection()).findByText('Equipo Viejo')).toBeInTheDocument();
      const next = deferred();
      mocks.daily.listReports.mockReturnValueOnce(next.promise);
      fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
      await waitFor(() => expect(mocks.daily.listReports).toHaveBeenLastCalledWith({ projectIds: [P1, P2], from: '2026-12-21', to: '2026-12-27' }));
      expect(within(weekSection()).queryByText('Equipo Viejo')).toBeNull();
      next.resolve([row({ id: 'r3', date: '2026-12-22', teamName: 'Equipo Nuevo' })]);
      expect(await within(weekSection()).findByText('Equipo Nuevo')).toBeInTheDocument();
    });
  });

  it('la primera opción es «Todos los proyectos»', async () => {
    setup();
    await screen.findByRole('link', { name: /3 técnicos/ });
    fireEvent.focus(screen.getByLabelText('Proyecto'));
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveTextContent('Todos los proyectos');
    expect(options).toHaveLength(3);
  });

  it('vacíos: «Todo al día.» y «No hay reportes en esta semana.»', async () => {
    mocks.daily.listPending.mockResolvedValue([]);
    mocks.daily.listReports.mockResolvedValue([]);
    setup();
    expect(await screen.findByText('Todo al día.')).toBeInTheDocument();
    expect(await screen.findByText('No hay reportes en esta semana.')).toBeInTheDocument();
  });

  it('sin proyectos activos en la línea no consulta reportes y muestra los vacíos', async () => {
    mocks.projects.listActiveFieldProjects.mockResolvedValue([]);
    mocks.daily.listPending.mockResolvedValue([]);
    setup();
    expect(await screen.findByText('No hay reportes en esta semana.')).toBeInTheDocument();
    expect(screen.getByText('Todo al día.')).toBeInTheDocument();
    expect(mocks.daily.listReports).not.toHaveBeenCalled();
  });

  it('error de reportes con reintento; los pendientes siguen visibles', async () => {
    mocks.daily.listReports.mockRejectedValueOnce(new Error('sin red')).mockResolvedValue([row()]);
    setup();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('sin red');
    expect(await screen.findAllByRole('region', { name: /PE-/ })).toHaveLength(2);
    fireEvent.click(within(alert).getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByRole('link', { name: /3 técnicos/ })).toBeInTheDocument();
  });

  it('si los pendientes fallan, la lista de reportes sigue funcionando', async () => {
    mocks.daily.listPending.mockRejectedValue(new Error('boom'));
    setup();
    expect(await screen.findByRole('link', { name: /3 técnicos/ })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
  });

  it('un error al cargar los proyectos se reintenta y recupera la lista', async () => {
    mocks.projects.listActiveFieldProjects.mockRejectedValueOnce(new Error('sin proyectos')).mockResolvedValue(PROJECTS);
    setup();
    const alert = await screen.findByText('sin proyectos');
    fireEvent.click(within(alert.closest('[role="alert"]')).getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByRole('link', { name: /3 técnicos/ })).toBeInTheDocument();
  });

  it('solo hay dos filtros (proyecto y semana) y ninguna tabla', async () => {
    setup();
    await screen.findByRole('link', { name: /3 técnicos/ });
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(document.querySelectorAll('select, input[type="date"]')).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Semana' })).toBeInTheDocument();
    expect(document.querySelector('table')).toBeNull();
  });

  it('cierra con «Reporte semanal» en desarrollo', async () => {
    setup();
    await screen.findByRole('link', { name: /3 técnicos/ });
    expect(screen.getByText('Reporte semanal')).toBeInTheDocument();
    expect(screen.getByText('Esta sección se está desarrollando.')).toBeInTheDocument();
  });
});
