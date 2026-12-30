import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@/i18n/i18n';
import ProjectWeeklyTab from './ProjectWeeklyTab';
import ProjectDetailPage from './ProjectDetailPage';

const mocks = vi.hoisted(() => ({
  weekly: { listWeeks: vi.fn(), getWeek: vi.fn(), saveTeamNote: vi.fn(), reopenWeek: vi.fn() },
  projects: { getProject: vi.fn(), getProjectProgress: vi.fn() },
  exportRepo: { getDailyExport: vi.fn(), getWeeklyExport: vi.fn() },
  ctx: {},
}));
vi.mock('@/data/repositories/reportExportRepository', () => ({ getReportExportRepository: () => mocks.exportRepo }));
vi.mock('@/data/repositories/weeklyReportsRepository', () => ({ getWeeklyReportsRepository: () => mocks.weekly }));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.projects }));
vi.mock('@/data/repositories/projectDamagesRepository', () => ({
  getProjectDamagesRepository: () => ({ getPermissions: vi.fn().mockResolvedValue({ canRead: false }) }),
}));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));

const PID = '11111111-1111-4111-8111-111111111111';
const project = (over = {}) => ({
  id: PID, code: 'PE-162-26', name: 'Supervisión', line: 'Mantenimiento', startDate: '2026-01-05', timeZone: 'America/Mexico_City', ...over,
});
const week = (over = {}) => ({ weekStart: '2026-12-21', weekEnd: '2026-12-27', state: 'LISTA', totalMinutes: 576, ...over });

const DAYS = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
const totals = { ordinary: 480, overtime: 0, standby: 0, offworkdayStandby: 0, nonComputable: 0, total: 480 };
const detail = (over = {}) => ({
  project: project(),
  weekStart: '2026-12-21',
  weekEnd: '2026-12-27',
  state: 'EN_CURSO',
  status: { signed: false, signerName: null, signedAt: null, readyToSign: false, dailyReports: 1, openDailies: 0, missingSignatures: 0 },
  gaps: [],
  teams: [{
    teamId: 't1', teamName: 'Cuadrilla A', plannedMinutes: 2880, pending: 0, totals,
    days: DAYS.map((date, i) => ({ date, report: i === 0 ? { id: 'r1', status: 'CLOSED', totals } : null })),
  }],
  technicians: [{ name: 'Ana Pérez', days: ['2026-12-21'], minutes: { ordinary: 480, overtime: 0, standby: 0, offworkdayStandby: 0, nonComputable: 0, total: 480 } }],
  notes: [{ teamId: 't1', teamName: 'Cuadrilla A', note: null, stopsWork: false, writtenAt: null, writtenBy: null }],
  ...over,
});
const signed = {
  signed: true, signerName: 'Marta Cliente', signedAt: '2026-12-29T15:00:00Z', readyToSign: true, dailyReports: 5, openDailies: 0, missingSignatures: 0,
};

const renderTab = (props = {}) => render(
  <MemoryRouter><ProjectWeeklyTab project={project()} {...props} /></MemoryRouter>,
);
const asPlanner = (key = 'planner_mtto') => {
  mocks.ctx = { loading: false, effectiveRoleKey: key, can: (p) => p === 'field_reports:read' };
};

beforeEach(() => {
  // Solo Date: los temporizadores reales siguen para waitFor y las promesas.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T18:00:00Z'));
  mocks.ctx = { loading: false, effectiveRoleKey: 'supervisor', can: (p) => p === 'field_reports:read' };
  mocks.weekly.listWeeks.mockReset().mockResolvedValue([week()]);
  mocks.weekly.getWeek.mockReset().mockResolvedValue(detail());
  mocks.weekly.saveTeamNote.mockReset().mockResolvedValue(undefined);
  mocks.weekly.reopenWeek.mockReset().mockResolvedValue(undefined);
  mocks.exportRepo.getWeeklyExport.mockReset().mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe('pestaña Reporte semanal (lista)', () => {
  it('lista las últimas 8 semanas con enlaces al detalle', async () => {
    renderTab();
    const link = await screen.findByRole('link', { name: /Semana 52/ });
    expect(link).toHaveAttribute('href', `/operaciones/proyectos/${PID}/semanal/2026-12-21`);
    expect(mocks.weekly.listWeeks).toHaveBeenCalledWith(expect.objectContaining({ projectId: PID, from: '2026-11-09', to: '2026-12-30' }));
  });

  it('«Ver semanas anteriores» pide 8 semanas más', async () => {
    renderTab();
    await screen.findByRole('link', { name: /Semana 52/ });
    fireEvent.click(screen.getByRole('button', { name: 'Ver semanas anteriores' }));
    await waitFor(() => expect(mocks.weekly.listWeeks).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: PID, from: '2026-09-14', to: '2026-12-30' }),
    ));
  });

  it('oculta «Ver semanas anteriores» cuando la ventana llega a la semana de inicio del proyecto', async () => {
    renderTab({ project: project({ startDate: '2026-11-12' }) });
    await screen.findByRole('link', { name: /Semana 52/ });
    expect(screen.queryByRole('button', { name: 'Ver semanas anteriores' })).toBeNull();
  });

  it('sin fecha de inicio, el botón desaparece si el clic no trae más semanas', async () => {
    renderTab({ project: project({ startDate: null }) });
    await screen.findByRole('link', { name: /Semana 52/ });
    fireEvent.click(screen.getByRole('button', { name: 'Ver semanas anteriores' }));
    await waitFor(() => expect(mocks.weekly.listWeeks).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ver semanas anteriores' })).toBeNull());
  });

  it('vacío', async () => {
    mocks.weekly.listWeeks.mockResolvedValue([]);
    renderTab();
    expect(await screen.findByText('Este proyecto aún no tiene semanas con reportes.')).toBeInTheDocument();
  });

  it('sin permiso no consulta y lo dice', () => {
    mocks.ctx = { loading: false, effectiveRoleKey: 'supervisor', can: () => false };
    renderTab();
    expect(screen.getByText('No tienes permiso para ver los reportes semanales.')).toBeInTheDocument();
    renderTab({ weekStart: '2026-12-21' });
    expect(mocks.weekly.listWeeks).not.toHaveBeenCalled();
    expect(mocks.weekly.getWeek).not.toHaveBeenCalled();
  });
});

describe('pestaña Reporte semanal (detalle)', () => {
  it('muestra regreso, encabezado, faltantes, horas, técnicos y notas en ese orden', async () => {
    mocks.weekly.getWeek.mockResolvedValue(detail({
      state: 'FALTAN_DIARIOS',
      gaps: [{ teamId: 't1', teamName: 'Cuadrilla A', days: [{ date: '2026-12-22', kind: 'FALTA' }] }],
    }));
    renderTab({ weekStart: '2026-12-21' });
    const back = await screen.findByRole('link', { name: /Volver a las semanas/ });
    expect(back).toHaveAttribute('href', `/operaciones/proyectos/${PID}/semanal`);
    expect(mocks.weekly.getWeek).toHaveBeenCalledWith(PID, '2026-12-21', expect.anything());
    const nodes = [
      back,
      screen.getByRole('heading', { level: 2, name: /Semana 52 · 21–27 dic/ }),
      screen.getAllByText('Faltan diarios')[0],
      screen.getByRole('heading', { level: 3, name: 'Cuáles faltan' }),
      screen.getByRole('heading', { level: 3, name: 'Horas de la semana' }),
      screen.getAllByText('Total de la semana')[0],
      screen.getByRole('heading', { level: 3, name: 'Horas por técnico' }),
      screen.getByText('Ana Pérez'),
      screen.getByRole('heading', { level: 3, name: 'Notas por equipo' }),
      screen.getByText('Sin nota'),
    ];
    for (let i = 1; i < nodes.length; i += 1) {
      expect(nodes[i - 1].compareDocumentPosition(nodes[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getAllByRole('link').some((l) => l.getAttribute('href') === `/operaciones/proyectos/${PID}/diarios/r1`)).toBe(true);
  });

  it('semana firmada: «Firmada por {nombre} el {fecha}» y los faltantes se avisan como pendientes tras la firma', async () => {
    mocks.weekly.getWeek.mockResolvedValue(detail({
      state: 'FIRMADA', status: signed,
      gaps: [{ teamId: 't1', teamName: 'Cuadrilla A', days: [{ date: '2026-12-22', kind: 'FALTA' }] }],
    }));
    renderTab({ weekStart: '2026-12-21' });
    expect(await screen.findByText(/Firmada por Marta Cliente el 29 dic/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Pendientes después de la firma' })).toBeInTheDocument();
    expect(screen.queryByText('Cuáles faltan')).toBeNull();
  });

  it('la fecha de la firma es el día local del proyecto: 02:00Z del 28 se firmó el 27', async () => {
    mocks.weekly.getWeek.mockResolvedValue(detail({ state: 'FIRMADA', status: { ...signed, signedAt: '2026-12-28T02:00:00Z' } }));
    renderTab({ weekStart: '2026-12-21' });
    expect(await screen.findByText(/Firmada por Marta Cliente el 27 dic/)).toBeInTheDocument();
  });

  it('sin tarjetas de notas dice «Sin equipos en esta semana.»', async () => {
    mocks.weekly.getWeek.mockResolvedValue(detail({ notes: [] }));
    renderTab({ weekStart: '2026-12-21' });
    expect(await screen.findByText('Sin equipos en esta semana.')).toBeInTheDocument();
  });

  it('un rechazo sin mensaje dice «error desconocido» en el aviso de la página', async () => {
    asPlanner();
    mocks.weekly.saveTeamNote.mockRejectedValue(new Error());
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nota de Cuadrilla A' }), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.weekly.getWeek).toHaveBeenCalledTimes(2));
    expect((await screen.findAllByRole('alert')).map((a) => a.textContent).join('|')).toContain('No se guardó la nota de Cuadrilla A: error desconocido');
  });

  it('planner en EN_CURSO ve el formulario y saveTeamNote recibe teamId, weekStart, nota y stopsWork booleano', async () => {
    asPlanner();
    renderTab({ weekStart: '2026-12-21' });
    const box = await screen.findByRole('textbox', { name: 'Nota de Cuadrilla A' });
    fireEvent.change(box, { target: { value: 'Viento fuerte' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.weekly.saveTeamNote).toHaveBeenCalledWith({
      teamId: 't1', weekStart: '2026-12-21', note: 'Viento fuerte', stopsWork: false,
    }));
    // Tras guardar se vuelve a leer la semana.
    await waitFor(() => expect(mocks.weekly.getWeek).toHaveBeenCalledTimes(2));
  });

  it('si la base rechaza la nota, el error sigue visible después de volver a leer', async () => {
    asPlanner();
    mocks.weekly.saveTeamNote.mockRejectedValue(new Error('La semana ya terminó'));
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nota de Cuadrilla A' }), { target: { value: 'Tarde' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.weekly.getWeek).toHaveBeenCalledTimes(2));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.map((a) => a.textContent).join('|')).toContain('La semana ya terminó');
  });

  it('nota rechazada y la relectura trae una semana terminada: el aviso de la página queda y no hay textarea', async () => {
    asPlanner();
    mocks.weekly.getWeek.mockResolvedValueOnce(detail()).mockResolvedValue(detail({ state: 'FALTAN_DIARIOS' }));
    mocks.weekly.saveTeamNote.mockRejectedValue(new Error('La semana ya terminó'));
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nota de Cuadrilla A' }), { target: { value: 'Tarde' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó la nota de Cuadrilla A: La semana ya terminó');
  });

  it('nota guardada con writtenAt distinto: el estado de la página dice «Nota de … guardada»', async () => {
    asPlanner();
    mocks.weekly.getWeek
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(detail({ notes: [{ teamId: 't1', teamName: 'Cuadrilla A', note: 'Viento', stopsWork: false, writtenAt: '2026-12-30T12:00:00Z', writtenBy: null }] }));
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nota de Cuadrilla A' }), { target: { value: 'Viento' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Nota de Cuadrilla A guardada')).toBeInTheDocument();
    expect(screen.getByText('Nota de Cuadrilla A guardada')).toHaveAttribute('role', 'status');
  });

  it('el aviso desaparece al pasar a otra semana', async () => {
    asPlanner();
    mocks.weekly.saveTeamNote.mockRejectedValue(new Error('boom'));
    const view = (ws) => <MemoryRouter><ProjectWeeklyTab project={project()} weekStart={ws} /></MemoryRouter>;
    const { rerender } = render(view('2026-12-21'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nota de Cuadrilla A' }), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findAllByRole('alert');
    rerender(view('2026-12-14'));
    await screen.findByRole('heading', { level: 2, name: /Semana 51|Semana 52/ });
    expect(screen.queryByText(/No se guardó la nota/)).toBeNull();
  });

  it('tras guardar, la tarjeta se vuelve a montar con la nota leída de nuevo', async () => {
    asPlanner();
    mocks.weekly.getWeek
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(detail({ notes: [{ teamId: 't1', teamName: 'Cuadrilla A', note: 'Viento', stopsWork: true, writtenAt: '2026-12-30T12:00:00Z', writtenBy: null }] }));
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nota de Cuadrilla A' }), { target: { value: 'Viento' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Nota de Cuadrilla A' })).toHaveValue('Viento'));
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('planner en FALTAN_DIARIOS no ve textarea (la nota queda de solo lectura)', async () => {
    asPlanner();
    mocks.weekly.getWeek.mockResolvedValue(detail({ state: 'FALTAN_DIARIOS' }));
    renderTab({ weekStart: '2026-12-21' });
    await screen.findByRole('heading', { level: 2, name: /Semana 52/ });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Sin nota')).toBeInTheDocument();
  });

  it('supervisor no ve formulario ni «Reabrir semana»', async () => {
    mocks.weekly.getWeek.mockResolvedValue(detail({ state: 'FIRMADA', status: signed }));
    const { unmount } = renderTab({ weekStart: '2026-12-21' });
    await screen.findByText(/Firmada por/);
    expect(screen.queryByRole('button', { name: 'Reabrir semana' })).toBeNull();
    unmount();
    mocks.weekly.getWeek.mockResolvedValue(detail());
    renderTab({ weekStart: '2026-12-21' });
    await screen.findByRole('heading', { level: 2, name: /Semana 52/ });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('planner en una semana que no está firmada no ve «Reabrir semana»', async () => {
    asPlanner('planner_palas');
    renderTab({ weekStart: '2026-12-21' });
    await screen.findByRole('textbox');
    expect(screen.queryByRole('button', { name: 'Reabrir semana' })).toBeNull();
  });

  it('reabrir confirmado llama reopenWeek(project.id, weekStart) y vuelve a leer', async () => {
    asPlanner();
    mocks.weekly.getWeek
      .mockResolvedValueOnce(detail({ state: 'FIRMADA', status: signed }))
      .mockResolvedValue(detail({ state: 'LISTA' }));
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.click(await screen.findByRole('button', { name: 'Reabrir semana' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reabrir semana' }));
    await waitFor(() => expect(mocks.weekly.reopenWeek).toHaveBeenCalledWith(PID, '2026-12-21'));
    await waitFor(() => expect(mocks.weekly.getWeek).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/Firmada por/)).toBeNull());
  });

  it('si la base rechaza reabrir, el error se ve en el diálogo y la semana se vuelve a leer', async () => {
    asPlanner();
    mocks.weekly.getWeek.mockResolvedValue(detail({ state: 'FIRMADA', status: signed }));
    mocks.weekly.reopenWeek.mockRejectedValue(new Error('No se pudo reabrir: sin permiso'));
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.click(await screen.findByRole('button', { name: 'Reabrir semana' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reabrir semana' }));
    await waitFor(() => expect(mocks.weekly.getWeek).toHaveBeenCalledTimes(2));
    expect(await within(await screen.findByRole('alertdialog')).findByRole('alert')).toHaveTextContent('No se pudo reabrir: sin permiso');
  });

  it('reabrir rechazado y la relectura ya no es FIRMADA: el aviso de la página queda y el botón desaparece', async () => {
    asPlanner();
    mocks.weekly.getWeek.mockResolvedValueOnce(detail({ state: 'FIRMADA', status: signed })).mockResolvedValue(detail({ state: 'LISTA' }));
    mocks.weekly.reopenWeek.mockRejectedValue(new Error('ya estaba reabierta'));
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.click(await screen.findByRole('button', { name: 'Reabrir semana' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reabrir semana' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reabrir semana' })).toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent('No se reabrió la semana: ya estaba reabierta');
  });

  it('getWeek → null → «No encontramos esta semana.» con enlace a la lista', async () => {
    mocks.weekly.getWeek.mockResolvedValue(null);
    renderTab({ weekStart: '2026-12-22' });
    expect(await screen.findByText('No encontramos esta semana.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Volver a las semanas/ })).toHaveAttribute('href', `/operaciones/proyectos/${PID}/semanal`);
  });

  it('una semana con estado null se trata como no encontrada', async () => {
    mocks.weekly.getWeek.mockResolvedValue(detail({ state: null }));
    renderTab({ weekStart: '2026-12-21' });
    expect(await screen.findByText('No encontramos esta semana.')).toBeInTheDocument();
  });

  it('un error de lectura se muestra con reintento', async () => {
    mocks.weekly.getWeek.mockRejectedValueOnce(new Error('sin red')).mockResolvedValue(detail());
    renderTab({ weekStart: '2026-12-21' });
    fireEvent.click(await screen.findByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByRole('heading', { level: 2, name: /Semana 52/ })).toBeInTheDocument();
  });

  it('al cambiar de semana ignora la respuesta vieja', async () => {
    let resolveOld;
    mocks.weekly.getWeek
      .mockImplementationOnce(() => new Promise((r) => { resolveOld = r; }))
      .mockResolvedValue(detail({ weekStart: '2026-12-14', weekEnd: '2026-12-20' }));
    const view = (ws) => (
      <MemoryRouter><ProjectWeeklyTab project={project()} weekStart={ws} /></MemoryRouter>
    );
    const { rerender } = render(view('2026-12-21'));
    rerender(view('2026-12-14'));
    expect(await screen.findByRole('heading', { level: 2, name: /Semana 51/ })).toBeInTheDocument();
    resolveOld(detail());
    await new Promise((r) => { setTimeout(r, 10); });
    expect(screen.queryByRole('heading', { level: 2, name: /Semana 52/ })).toBeNull();
  });
});

describe('pestaña Reporte semanal (descargas)', () => {
  it('el detalle ofrece las descargas bajo el encabezado y antes de los faltantes, y carga el modelo de la semana al pulsar', async () => {
    mocks.weekly.getWeek.mockResolvedValue(detail({
      state: 'FALTAN_DIARIOS',
      gaps: [{ teamId: 't1', teamName: 'Cuadrilla A', days: [{ date: '2026-12-22', kind: 'FALTA' }] }],
    }));
    renderTab({ weekStart: '2026-12-21' });
    const pdf = await screen.findByRole('button', { name: 'Descargar PDF' });
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeInTheDocument();
    const header = screen.getByRole('heading', { level: 2, name: /Semana 52/ });
    const gaps = screen.getByRole('heading', { level: 3, name: 'Cuáles faltan' });
    expect(header.compareDocumentPosition(pdf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pdf.compareDocumentPosition(gaps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(pdf);
    await waitFor(() => expect(mocks.exportRepo.getWeeklyExport).toHaveBeenCalledWith(PID, '2026-12-21'));
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos el reporte para descargar.');
  });

  it('no hay descargas cuando la semana no se encontró', async () => {
    mocks.weekly.getWeek.mockResolvedValue(null);
    renderTab({ weekStart: '2026-12-21' });
    await screen.findByText('No encontramos esta semana.');
    expect(screen.queryByRole('button', { name: 'Descargar PDF' })).toBeNull();
  });
});

describe('ProjectDetailPage con la pestaña semanal', () => {
  it('con weekStart en la URL la pestaña «Reporte semanal» sigue activa y muestra el detalle', async () => {
    mocks.projects.getProject.mockReset().mockResolvedValue({
      ...project(), parkName: 'P', parkLocation: '', model: '', clientName: 'C', serviceName: 'S', wtg: 1, isLegacy: false,
      lifecycle: { id: 'ejecucion', label: 'En ejecución', group: 'activos', pill: 'progress' },
      team: { supervisor: null, planner: null, coordinator: null }, technicians: [],
    });
    mocks.projects.getProjectProgress.mockReset().mockResolvedValue({});
    render(
      <MemoryRouter initialEntries={[`/operaciones/proyectos/${PID}/semanal/2026-12-21`]}>
        <Routes>
          <Route path="/operaciones/proyectos/:id/semanal/:weekStart" element={<ProjectDetailPage tab="semanal" />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { level: 2, name: /Semana 52/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Reporte semanal' })).toHaveAttribute('aria-selected', 'true');
    expect(mocks.weekly.getWeek).toHaveBeenCalledWith(PID, '2026-12-21', expect.anything());
  });
});
