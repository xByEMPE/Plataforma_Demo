import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@/i18n/i18n';
import ProjectDailyReportsTab from './ProjectDailyReportsTab';
import ProjectDetailPage from './ProjectDetailPage';

const mocks = vi.hoisted(() => ({
  daily: { listReports: vi.fn(), getReport: vi.fn(), listPending: vi.fn() },
  projects: { getProject: vi.fn(), getProjectProgress: vi.fn() },
  exportRepo: { getDailyExport: vi.fn(), getWeeklyExport: vi.fn() },
  ctx: {},
}));
vi.mock('@/data/repositories/reportExportRepository', () => ({ getReportExportRepository: () => mocks.exportRepo }));
vi.mock('@/data/repositories/dailyReportsRepository', () => ({ getDailyReportsRepository: () => mocks.daily }));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.projects }));
vi.mock('@/data/repositories/projectDamagesRepository', () => ({
  getProjectDamagesRepository: () => ({ getPermissions: vi.fn().mockResolvedValue({ canRead: false }) }),
}));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));

const PID = '11111111-1111-4111-8111-111111111111';
const project = (over = {}) => ({
  id: PID, code: 'PE-162-26', name: 'Supervisión', line: 'Mantenimiento', startDate: '2026-01-05', timeZone: 'America/Mexico_City', ...over,
});
const row = (over = {}) => ({
  id: 'r1', projectId: PID, projectCode: 'PE-162-26', projectName: 'Supervisión', teamId: 't1', teamName: 'Cuadrilla A',
  date: '2026-12-29', status: 'CLOSED', technicianCount: 3, isNonWorkingDay: false, totalMinutes: 576, ...over,
});
const detail = (over = {}) => ({
  report: { id: 'r1', projectId: PID, projectCode: 'PE-162-26', projectName: 'Supervisión', teamId: 't1', teamName: 'Cuadrilla A',
    date: '2026-12-29', status: 'CLOSED', technicianCount: 3, isNonWorkingDay: false, totalMinutes: 576, closedOffline: false,
    openedAt: null, closedAt: null, timeZone: 'America/Mexico_City', ...over },
  totals: null, crew: [], milestones: [], photos: [],
});
const pendingOf = (days) => [{ projectId: PID, code: 'PE-162-26', name: 'Supervisión', parkName: 'P', total: days.length,
  teams: [{ teamId: 't1', teamName: 'Cuadrilla A', days: days.map((date) => ({ date, kind: 'FALTA' })) }] }];

const renderTab = (props = {}) => render(
  <MemoryRouter><ProjectDailyReportsTab project={project()} {...props} /></MemoryRouter>,
);

beforeEach(() => {
  // Solo Date: los temporizadores reales siguen para waitFor y las promesas.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T18:00:00Z'));
  mocks.ctx = { loading: false, can: (p) => p === 'field_reports:read' };
  mocks.daily.listReports.mockReset().mockResolvedValue([row()]);
  mocks.daily.getReport.mockReset().mockResolvedValue(detail());
  mocks.daily.listPending.mockReset().mockResolvedValue([]);
  mocks.exportRepo.getDailyExport.mockReset().mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe('pestaña Reportes diarios (lista)', () => {
  it('lista los últimos 14 días con enlaces al detalle del reporte', async () => {
    renderTab();
    const link = await screen.findByRole('link', { name: /Cuadrilla A/ });
    expect(link).toHaveAttribute('href', `/operaciones/proyectos/${PID}/diarios/r1`);
    expect(mocks.daily.listReports).toHaveBeenCalledWith({ projectId: PID, from: '2026-12-17', to: '2026-12-30' });
  });

  it('avisa los reportes que faltan del proyecto', async () => {
    mocks.daily.listPending.mockResolvedValue(pendingOf(['2026-12-29', '2026-12-28']));
    renderTab();
    expect(await screen.findByText('2 reportes pendientes: lun 28, mar 29')).toBeInTheDocument();
    expect(mocks.daily.listPending).toHaveBeenCalledWith({ projectId: PID });
  });

  it('singular y sin aviso cuando no falta nada', async () => {
    mocks.daily.listPending.mockResolvedValue(pendingOf(['2026-12-29']));
    const { unmount } = renderTab();
    expect(await screen.findByText('1 reporte pendiente: mar 29')).toBeInTheDocument();
    unmount();
    mocks.daily.listPending.mockResolvedValue([]);
    renderTab();
    await screen.findByRole('link', { name: /Cuadrilla A/ });
    expect(screen.queryByText(/Falta/)).toBeNull();
  });

  it('si los pendientes fallan, el aviso no aparece y la lista sí', async () => {
    mocks.daily.listPending.mockRejectedValue(new Error('boom'));
    renderTab();
    expect(await screen.findByRole('link', { name: /Cuadrilla A/ })).toBeInTheDocument();
    expect(screen.queryByText(/Falt/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('«Ver días anteriores» vuelve a consultar con from 14 días antes', async () => {
    renderTab();
    await screen.findByRole('link', { name: /Cuadrilla A/ });
    fireEvent.click(screen.getByRole('button', { name: 'Ver días anteriores' }));
    await waitFor(() => expect(mocks.daily.listReports).toHaveBeenLastCalledWith({ projectId: PID, from: '2026-12-03', to: '2026-12-30' }));
  });

  it('oculta «Ver días anteriores» cuando from llega al inicio del proyecto', async () => {
    renderTab({ project: project({ startDate: '2026-12-20' }) });
    await screen.findByRole('link', { name: /Cuadrilla A/ });
    expect(screen.queryByRole('button', { name: 'Ver días anteriores' })).toBeNull();
  });

  it('vacío', async () => {
    mocks.daily.listReports.mockResolvedValue([]);
    renderTab();
    expect(await screen.findByText('Este proyecto aún no tiene reportes diarios.')).toBeInTheDocument();
  });

  it('sin permiso no consulta y lo dice', () => {
    mocks.ctx = { loading: false, can: () => false };
    renderTab();
    expect(screen.getByText('No tienes permiso para ver los reportes diarios.')).toBeInTheDocument();
    expect(mocks.daily.listReports).not.toHaveBeenCalled();
    expect(mocks.daily.listPending).not.toHaveBeenCalled();
    expect(mocks.daily.getReport).not.toHaveBeenCalled();
  });
});

describe('pestaña Reportes diarios (detalle)', () => {
  it('reportId válido muestra el detalle con regreso a la lista', async () => {
    renderTab({ reportId: 'r1' });
    expect(await screen.findByRole('heading', { level: 2, name: /Cuadrilla A/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Volver a los reportes/ })).toHaveAttribute('href', `/operaciones/proyectos/${PID}/diarios`);
    expect(mocks.daily.getReport).toHaveBeenCalledWith('r1');
    expect(mocks.daily.listReports).not.toHaveBeenCalled();
  });

  it('reporte de otro proyecto → «No encontramos este reporte.» con enlace de regreso', async () => {
    mocks.daily.getReport.mockResolvedValue(detail({ projectId: '22222222-2222-4222-8222-222222222222' }));
    renderTab({ reportId: 'r1' });
    expect(await screen.findByText('No encontramos este reporte.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Volver a los reportes/ })).toHaveAttribute('href', `/operaciones/proyectos/${PID}/diarios`);
  });

  it('getReport → null → «No encontramos este reporte.»', async () => {
    mocks.daily.getReport.mockResolvedValue(null);
    renderTab({ reportId: 'nada' });
    expect(await screen.findByText('No encontramos este reporte.')).toBeInTheDocument();
  });

  it('un error de lectura se muestra con reintento', async () => {
    mocks.daily.getReport.mockRejectedValueOnce(new Error('sin red')).mockResolvedValue(detail());
    renderTab({ reportId: 'r1' });
    fireEvent.click(await screen.findByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByRole('heading', { level: 2, name: /Cuadrilla A/ })).toBeInTheDocument();
  });
});

describe('pestaña Reportes diarios (descargas)', () => {
  it('el detalle ofrece las descargas antes del cuerpo y carga el modelo del reporte al pulsar', async () => {
    renderTab({ reportId: 'r1' });
    const pdf = await screen.findByRole('button', { name: 'Descargar PDF' });
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeInTheDocument();
    const heading = screen.getByRole('heading', { level: 2, name: /Cuadrilla A/ });
    expect(pdf.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mocks.exportRepo.getDailyExport).not.toHaveBeenCalled();
    fireEvent.click(pdf);
    await waitFor(() => expect(mocks.exportRepo.getDailyExport).toHaveBeenCalledWith('r1'));
    // El repositorio simulado devuelve null: la pestaña lo muestra como «no encontramos el reporte para descargar».
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos el reporte para descargar.');
  });

  it('no hay descargas en la lista ni cuando el reporte no se encontró', async () => {
    mocks.daily.getReport.mockResolvedValue(null);
    renderTab({ reportId: 'nada' });
    await screen.findByText('No encontramos este reporte.');
    expect(screen.queryByRole('button', { name: 'Descargar PDF' })).toBeNull();
  });
});

describe('ProjectDetailPage con la pestaña de diarios', () => {
  it('con reportId en la URL la pestaña «Reportes diarios» sigue activa y la prop tab gana al parámetro', async () => {
    mocks.projects.getProject.mockReset().mockResolvedValue({
      ...project(), parkName: 'P', parkLocation: '', model: '', clientName: 'C', serviceName: 'S', wtg: 1, isLegacy: false,
      lifecycle: { id: 'ejecucion', label: 'En ejecución', group: 'activos', pill: 'progress' },
      team: { supervisor: null, planner: null, coordinator: null }, technicians: [],
    });
    mocks.projects.getProjectProgress.mockReset().mockResolvedValue({});
    render(
      <MemoryRouter initialEntries={[`/operaciones/proyectos/${PID}/diarios/r1`]}>
        <Routes>
          <Route path="/operaciones/proyectos/:id/diarios/:reportId" element={<ProjectDetailPage tab="diarios" />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { level: 2, name: /Cuadrilla A/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Reportes diarios' })).toHaveAttribute('aria-selected', 'true');
  });
});
