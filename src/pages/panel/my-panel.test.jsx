import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
// Permisos validados de cada rol (la misma lista que la base entrega con my_permissions())
import { permissionsFor } from '../../../docker/local-db/modelo/permisos_por_rol.mjs';
import MyPanelPage from './MyPanelPage';

const mocks = vi.hoisted(() => ({
  ctx: {}, today: new Date('2026-12-10T12:00:00'), toast: vi.fn(),
  repo: { listProjects: vi.fn(), getProjectProgress: vi.fn(), getProject: vi.fn(), decideCommercialApproval: vi.fn() },
  access: { listPending: vi.fn(), setStatus: vi.fn() },
  hse: { listPendingMonth: vi.fn() },
  daily: { listPending: vi.fn() },
  weekly: { listOpenWeeks: vi.fn() },
  reviews: { listQueue: vi.fn() },
  warehouse: { listTeamBalances: vi.fn(), listWeek: vi.fn(), listOveruse: vi.fn(), listProjects: vi.fn() },
}));
vi.mock('@/data/repositories/warehouseRepository', () => ({ getWarehouseRepository: () => mocks.warehouse }));
vi.mock('@/data/repositories/repairReviewRepository', () => ({ getRepairReviewRepository: () => mocks.reviews }));
vi.mock('@/data/repositories/hseRepository', () => ({ getHseRepository: () => mocks.hse }));
vi.mock('@/data/repositories/dailyReportsRepository', () => ({ getDailyReportsRepository: () => mocks.daily }));
vi.mock('@/data/repositories/weeklyReportsRepository', () => ({ getWeeklyReportsRepository: () => mocks.weekly }));
vi.mock('@/data/repositories/accessRepository', () => ({ getAccessRepository: () => mocks.access }));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));
vi.mock('./useToday', async (orig) => ({ ...(await orig()), useToday: () => mocks.today }));
vi.mock('@/components/ui/use-toast', () => ({ toast: mocks.toast }));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.repo }));
vi.mock('@/data/repositories/ticketsRepository', () => ({
  getTicketsRepository: () => ({ listUrgentTickets: async () => [], ticketStats: async () => ({ open: 0, urgent: 0, resolvedMonth: 0 }) }),
}));
vi.mock('@/pages/DashboardPage', () => ({ default: ({ embedded }) => <p>mapa de proyectos actual{embedded ? ' (incrustado)' : ''}</p> }));

const MONDAY = new Date('2026-12-07T12:00:00');
const row = (over = {}) => ({
  id: 'p1', code: 'PE-0821-26', name: 'Inspección de palas con drone', parkName: 'P.E. Sierra Norte', wtg: 32, clientName: 'Eólica del Golfo',
  serviceName: 'Inspección', line: 'Palas', lifecycle: { id: 'ejecucion', label: 'En ejecución', group: 'activos', pill: 'progress' },
  startDate: '2026-10-27', technicians: [], ...over,
});

const setup = (roleKey, { loading = false } = {}) => {
  mocks.ctx = {
    loading, effectiveRoleKey: roleKey, previewRoleKey: null, isClient: roleKey === 'client',
    permissions: permissionsFor(roleKey), can: () => true,
  };
  return render(<MemoryRouter><MyPanelPage /></MemoryRouter>);
};

beforeEach(() => {
  mocks.today = new Date('2026-12-10T12:00:00');
  mocks.toast.mockReset();
  mocks.repo.listProjects.mockReset().mockResolvedValue({ rows: [row()], total: 1 });
  mocks.repo.getProjectProgress.mockReset().mockResolvedValue({});
  mocks.repo.getProject.mockReset().mockResolvedValue(null);
  mocks.repo.decideCommercialApproval.mockReset().mockResolvedValue(undefined);
  mocks.access.listPending.mockReset().mockResolvedValue([]);
  mocks.access.setStatus.mockReset().mockResolvedValue(undefined);
  mocks.hse.listPendingMonth.mockReset().mockResolvedValue([]);
  mocks.daily.listPending.mockReset().mockResolvedValue([]);
  mocks.weekly.listOpenWeeks.mockReset().mockResolvedValue([]);
  mocks.reviews.listQueue.mockReset().mockResolvedValue([]);
  mocks.warehouse.listTeamBalances.mockReset().mockResolvedValue([]);
  mocks.warehouse.listWeek.mockReset().mockResolvedValue([]);
  mocks.warehouse.listOveruse.mockReset().mockResolvedValue([]);
  mocks.warehouse.listProjects.mockReset().mockResolvedValue([]);
});

describe('MyPanelPage', () => {
  it('muestra Mi panel con la fecha, sin chip de rol', async () => {
    setup('planner_palas');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi panel' })).toBeInTheDocument();
    expect(screen.getByText(/jueves, 10 de diciembre de 2026/i)).toBeInTheDocument();
    expect(screen.queryByText('Planner palas')).toBeNull();
  });

  it('planners: el bloque de semanales aparece solo los lunes', async () => {
    const { unmount } = setup('planner_palas');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('Semanas por cerrar')).toBeNull();
    expect(screen.getByText('Reportes diarios pendientes')).toBeInTheDocument();
    unmount();
    mocks.today = MONDAY;
    setup('planner_palas');
    expect(await screen.findByText('Semanas por cerrar')).toBeInTheDocument();
  });

  it('supervisor: sin diarios ni semanales, con avance y rendimiento por equipo', async () => {
    mocks.today = MONDAY;
    setup('supervisor');
    expect(await screen.findByText('Proyectos activos · % de avance')).toBeInTheDocument();
    expect(screen.getByText('Rendimiento por equipo')).toBeInTheDocument();
    expect(screen.queryByText('Reportes diarios pendientes')).toBeNull();
    expect(screen.queryByText('Semanas por cerrar')).toBeNull();
  });

  it('coordinador: "Requiere tu atención" precede al seguimiento en el DOM', async () => {
    setup('coord_palas');
    const attention = await screen.findByRole('region', { name: /Requiere tu atención/ });
    expect(within(attention).getByRole('heading', { name: /Reparaciones por revisar/ })).toBeInTheDocument();
    expect(await within(attention).findByText('No tienes reparaciones por revisar')).toBeInTheDocument(); // datos reales, no el provisional
    expect(within(attention).queryByText(/se está desarrollando/)).toBeNull();
    const progress = await screen.findByText('Avance de proyectos de reparación e inspección');
    expect(attention.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no existe ninguna tarjeta KPI de "propuestas opcionales"', async () => {
    mocks.today = MONDAY;
    for (const role of ['planner_palas', 'coord_palas', 'comercial', 'hse']) {
      const { unmount } = setup(role);
      await screen.findByRole('heading', { level: 1 });
      ['Avance promedio', 'Proyectos a tiempo', 'Aprobados del mes', 'Cumplimiento del mes %', 'Reportes atrasados', 'Respuesta promedio'].forEach((t) =>
        expect(screen.queryByText(t)).toBeNull());
      unmount();
    }
  });

  it('gestor documental: «Evidencia documental por confirmar» con datos reales (no el placeholder)', async () => {
    mocks.access.listPending.mockResolvedValue([
      { projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', collaboratorId: 'c1', fullName: 'Daniel Cruz',
        status: 'PENDIENTE_DOCUMENTOS', note: null, dueOn: '2026-12-11', fit: true },
    ]);
    setup('gestor_doc');
    const attention = await screen.findByRole('region', { name: /Requiere tu atención/ });
    expect(await within(attention).findByText('Daniel Cruz')).toBeInTheDocument();
    expect(within(attention).getByRole('heading', { name: 'Evidencia documental por confirmar' })).toBeInTheDocument();
    expect(within(attention).getByText('Vence pronto')).toBeInTheDocument();
    expect(within(attention).getByRole('button', { name: 'Enviar al cliente' })).toBeInTheDocument();
    expect(within(attention).queryByText('Proyectos que esperan la evidencia de la carga documental con el cliente.')).toBeNull();
    expect(mocks.access.listPending).toHaveBeenCalledTimes(1);
  });

  it('HSE y auxiliar de seguridad: «Pendientes de recabar del mes» con datos reales (no el placeholder)', async () => {
    mocks.hse.listPendingMonth.mockResolvedValue([
      { projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', total: 1,
        items: [{ templateCode: 'RS', kind: 'diario', reportDate: '2026-12-09', teamName: 'Equipo demo', turbineName: null }] },
    ]);
    for (const role of ['hse', 'hse_aux']) {
      const { unmount } = setup(role);
      const attention = await screen.findByRole('region', { name: /Requiere tu atención/ });
      expect(within(attention).getByRole('heading', { name: 'Pendientes de recabar del mes' })).toBeInTheDocument();
      expect(await within(attention).findByText('1 pendiente')).toBeInTheDocument();
      expect(within(attention).queryByText(/se está desarrollando/)).toBeNull();
      unmount();
    }
  });

  it('almacén: «Material por equipo» y luego «Control semanal de material», sin mapa', async () => {
    mocks.warehouse.listTeamBalances.mockResolvedValue([
      { projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', teams: [{ teamId: 't1', teamName: 'Equipo demo', rows: [] }] },
    ]);
    setup('almacen');
    const teams = await screen.findByRole('heading', { name: 'Material por equipo' });
    const week = screen.getByRole('heading', { name: 'Control semanal de material' });
    expect(teams.compareDocumentPosition(week) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByText('Sin material asignado')).toBeInTheDocument();
    expect(screen.queryByText('mapa de proyectos actual')).toBeNull();
    expect(mocks.warehouse.listTeamBalances).toHaveBeenCalledTimes(1);
  });

  it('gestor documental y RH muestran sus bloques en desarrollo', async () => {
    for (const [role, texts] of [
      ['gestor_doc', ['Documentos por actualizar']],
      ['hr_admin', ['Cursos y certificaciones por vencer', 'Esta semana']],
      ['repairer', ['Mis proyectos y aerogeneradores']],
      ['quality', ['Reportes de reparación']],
    ]) {
      const { unmount } = setup(role);
      for (const t of texts) expect(await screen.findByText(t)).toBeInTheDocument();
      expect(screen.getAllByText(/se está desarrollando/).length).toBeGreaterThan(0);
      unmount();
    }
  });

  it('cliente: tarjeta con enlace al portal de reportes existente', async () => {
    setup('client');
    expect(await screen.findByRole('link', { name: /Abrir el portal de reportes/ })).toHaveAttribute('href', '/reports-portal');
  });

  it('cliente: debajo de los reportes ve el mapa de sus proyectos, sin pestañas y sin segundo encabezado', async () => {
    setup('client');
    expect(await screen.findByText('mapa de proyectos actual (incrustado)')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('TI: pestañas Mi panel (tickets en desarrollo) y Mapa de proyectos (panel actual)', async () => {
    setup('ti_lead');
    expect(await screen.findByRole('tab', { name: 'Mi panel' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Tickets urgentes')).toBeInTheDocument();
    ['Incidencias abiertas', 'Urgentes', 'Resueltas este mes'].forEach((t) => expect(screen.getByText(t)).toBeInTheDocument());
    expect(screen.queryByText('mapa de proyectos actual')).toBeNull();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Mapa de proyectos' }));
    expect(await screen.findByText('mapa de proyectos actual')).toBeInTheDocument();
  });

  it('los demás roles ven un solo panel, sin pestañas ni mapa', async () => {
    for (const role of ['planner_palas', 'supervisor', 'comercial', 'repairer']) {
      const { unmount } = setup(role);
      await screen.findByRole('heading', { level: 1, name: 'Mi panel' });
      expect(screen.queryByRole('tab')).toBeNull();
      expect(screen.queryByText('Mapa de proyectos')).toBeNull();
      expect(screen.queryByText('mapa de proyectos actual')).toBeNull();
      unmount();
    }
  });

  it('dirección y sin rol efectivo: panel neutro «Sin pendientes para tu rol» con título Mi panel, sin montar el mapa', async () => {
    for (const role of ['direccion', null]) {
      const { unmount } = setup(role);
      expect(await screen.findByRole('heading', { level: 1, name: 'Mi panel' })).toBeInTheDocument();
      expect(screen.getByText('Sin pendientes para tu rol')).toBeInTheDocument();
      expect(screen.queryByText('mapa de proyectos actual')).toBeNull();
      expect(screen.queryByRole('tab')).toBeNull();
      unmount();
    }
  });

  it('mientras se resuelve el rol muestra un skeleton', () => {
    setup('planner_palas', { loading: true });
    expect(screen.getByRole('status', { name: 'Cargando' })).toBeInTheDocument();
  });

  it('sin conexión muestra el banner', async () => {
    setup('hse');
    await screen.findByRole('heading', { level: 1 });
    fireEvent(window, new Event('offline'));
    expect(await screen.findByText(/Sin conexión/)).toBeInTheDocument();
    fireEvent(window, new Event('online'));
  });
});

describe('Avance de proyectos (datos reales)', () => {
  it('reparación 3 de 4 muestra 75%; sin datos muestra En desarrollo', async () => {
    mocks.repo.listProjects.mockResolvedValue({ rows: [row(), row({ id: 'p2', code: 'PE-0818-26', name: 'Reparación de borde' })], total: 2 });
    mocks.repo.getProjectProgress.mockResolvedValue({ p1: null, p2: { done: 3, total: 4, unit: 'reparación', pct: 75 } });
    setup('planner_palas');
    expect(await screen.findByText(/3 de 4 reparaciones/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75');
    expect(screen.getAllByText(/Avance: En desarrollo/)).toHaveLength(1);
  });

  it('pide solo proyectos activos de la línea del rol', async () => {
    setup('planner_mtto');
    await screen.findByText('Avance de proyectos');
    expect(mocks.repo.listProjects).toHaveBeenCalledWith(expect.objectContaining({ group: 'activos', line: 'Mantenimiento' }));
  });

  it('sin proyectos activos muestra el estado vacío', async () => {
    mocks.repo.listProjects.mockResolvedValue({ rows: [], total: 0 });
    setup('supervisor');
    expect(await screen.findByText('No hay proyectos activos en tu línea.')).toBeInTheDocument();
  });

  it('error: banner con Reintentar que vuelve a consultar', async () => {
    mocks.repo.listProjects.mockRejectedValueOnce(new Error('permission denied'));
    setup('supervisor');
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('link', { name: 'Inspección de palas con drone' })).toBeInTheDocument();
  });

  it('con más de 8 proyectos muestra 8 y un enlace a la lista completa', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => row({ id: `p${i}`, code: `PE-${100 + i}-26`, name: `Proyecto ${i}` }));
    mocks.repo.listProjects.mockResolvedValue({ rows, total: 12 });
    setup('supervisor');
    await screen.findByText('Proyecto 0');
    expect(screen.queryByText('Proyecto 9')).toBeNull();
    expect(screen.getByRole('link', { name: /Ver los 12 proyectos activos/ })).toHaveAttribute('href', '/operaciones/proyectos');
  });
});

describe('Cola de aprobación comercial (proyectos en Planeación reales)', () => {
  const planning = [
    row({ id: 'c1', code: 'PE-0829-26', name: 'Reparación de palas temporada 2027', lifecycle: { id: 'planeacion', label: 'Planeación', group: 'planeados', pill: 'planning' } }),
    row({ id: 'c2', code: 'PE-0830-26', name: 'Correctivo de multiplicadora', line: 'Mantenimiento', lifecycle: { id: 'planeacion', label: 'Planeación', group: 'planeados', pill: 'planning' } }),
  ];
  const detail = (id) => ({
    ...planning.find((p) => p.id === id), parkLocation: 'San Fernando', model: 'Vestas V136', serviceName: 'Reparación de palas', endDate: '2027-02-19',
    team: { supervisor: { id: 's', name: 'Ricardo Méndez' }, planner: null, coordinator: null }, technicians: [{ id: 't', name: 'Daniel Cruz' }],
  });
  beforeEach(() => {
    mocks.repo.listProjects.mockResolvedValue({ rows: planning, total: 2 });
    mocks.repo.getProject.mockImplementation(async (id) => detail(id));
  });

  it('pide solo los proyectos planeados y los lista con su cliente y parque', async () => {
    setup('comercial');
    expect(await screen.findByText('Reparación de palas temporada 2027')).toBeInTheDocument();
    expect(mocks.repo.listProjects).toHaveBeenCalledWith(expect.objectContaining({ group: 'planeados', awaitingCommercial: true }));
  });

  it('sin selección pide elegir un proyecto; seleccionar actualiza la vista previa', async () => {
    setup('comercial');
    expect(await screen.findByText(/Elige un proyecto para revisarlo/)).toBeInTheDocument();
    const buttons = await screen.findAllByRole('button', { name: 'Revisar' });
    fireEvent.click(buttons[1]);
    const preview = await screen.findByRole('region', { name: /Vista previa/ });
    expect(await within(preview).findByText(/Supervisor: Ricardo Méndez/)).toBeInTheDocument();
    expect(within(preview).getByText('Correctivo de multiplicadora')).toBeInTheDocument();
  });

  const openFirst = async () => {
    fireEvent.click((await screen.findAllByRole('button', { name: 'Revisar' }))[0]);
    await screen.findByRole('region', { name: /Vista previa/ });
  };

  it('Aprobar guarda la aprobación, avisa y el proyecto sale de la cola', async () => {
    setup('comercial');
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Proyecto aprobado' })));
    expect(mocks.repo.decideCommercialApproval).toHaveBeenCalledWith('c1', true);
    await waitFor(() => expect(screen.queryByText('Reparación de palas temporada 2027')).toBeNull());
    expect(screen.getByText('Correctivo de multiplicadora')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Revisar' })).toHaveLength(1);
  });

  it('un error al decidir avisa con el mensaje y el proyecto sigue en la cola', async () => {
    mocks.repo.decideCommercialApproval.mockRejectedValue(new Error('El proyecto no está esperando aprobación comercial'));
    setup('comercial');
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'El proyecto no está esperando aprobación comercial' })));
    expect(screen.getAllByRole('button', { name: 'Revisar' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Aprobar' })).not.toBeDisabled();
  });

  it('mientras se guarda los botones se deshabilitan: doble clic = una sola llamada', async () => {
    let finish;
    mocks.repo.decideCommercialApproval.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    setup('comercial');
    await openFirst();
    const approve = screen.getByRole('button', { name: 'Aprobar' });
    fireEvent.click(approve);
    fireEvent.click(approve);
    expect(approve).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeDisabled();
    expect(mocks.repo.decideCommercialApproval).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Proyecto aprobado' })));
  });

  it('el título largo se ve completo (sin truncar) y el código aparece como dato secundario', async () => {
    const long = 'Reparación de palas temporada 2027 con inspección de borde de ataque y bajada de pararrayos en todos los aerogeneradores';
    mocks.repo.listProjects.mockResolvedValue({ rows: [{ ...planning[0], name: long }], total: 1 });
    setup('comercial');
    expect(await screen.findByText(long)).not.toHaveClass('truncate');
    expect(screen.getByText(/PE-0829-26 · Eólica del Golfo · P\.E\. Sierra Norte/)).not.toHaveClass('truncate');
  });

  it('Rechazar exige motivo y, con él, devuelve el proyecto a planeación', async () => {
    setup('comercial');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Revisar' }))[0]);
    await screen.findByRole('region', { name: /Vista previa/ });
    fireEvent.click(screen.getByRole('button', { name: 'Rechazar' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    expect(within(dialog).getByRole('alert')).toBeInTheDocument();
    expect(mocks.toast).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Falta el alcance del cliente' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Proyecto devuelto a planeación' })));
    expect(mocks.repo.decideCommercialApproval).toHaveBeenCalledWith('c1', false, 'Falta el alcance del cliente');
    expect(mocks.repo.decideCommercialApproval).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText('Reparación de palas temporada 2027')).toBeNull());
  });

  it('cola vacía muestra el estado vacío', async () => {
    mocks.repo.listProjects.mockResolvedValue({ rows: [], total: 0 });
    setup('comercial');
    expect(await screen.findByText('No hay proyectos en planeación esperando aprobación.')).toBeInTheDocument();
  });
});
