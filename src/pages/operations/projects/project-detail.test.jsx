import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import '@/i18n/i18n';
import ProjectDetailPage from './ProjectDetailPage';

const mocks = vi.hoisted(() => ({
  repo: { getProject: vi.fn(), getProjectProgress: vi.fn(), discardDraft: vi.fn() },
  damages: { getPermissions: vi.fn(), listDamages: vi.fn(), getCatalogs: vi.fn(), listPhotos: vi.fn() },
  ctx: {},
}));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.repo }));
vi.mock('@/data/repositories/projectDamagesRepository', () => ({ getProjectDamagesRepository: () => mocks.damages }));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));
// El detalle del cliente tiene su propia prueba (client-projects.test.jsx).
vi.mock('./ClientProjectDetail', () => ({ default: ({ id }) => <p data-testid="client-project-detail">{id}</p> }));

const ID = '11111111-1111-4111-8111-111111111111';
const project = (over = {}) => ({
  id: ID, code: 'PE-0821-26', name: 'Inspección de palas con drone', parkName: 'P.E. Sierra Norte', parkLocation: 'San Fernando, Tamaulipas',
  model: 'Vestas V136', manufacturer: 'Vestas', clientName: 'Eólica del Golfo', serviceName: 'Inspección externa de palas con Drone',
  line: 'Palas', wtg: 32, isLegacy: false, startDate: '2026-10-27', endDate: '2026-12-19', actualStartDate: '2026-10-27', actualEndDate: null,
  planningApprovedAt: '2026-10-02T12:00:00Z', commercialApprovedAt: '2026-10-06T12:00:00Z', returnReason: null,
  lifecycle: { id: 'ejecucion', label: 'En ejecución', group: 'activos', pill: 'progress' },
  team: { supervisor: { id: 's', name: 'Ricardo Méndez' }, planner: { id: 'p', name: 'Ana Vega' }, coordinator: null },
  technicians: [{ id: 't1', name: 'Daniel Cruz' }, { id: 't2', name: 'Sofía Ramos' }],
  ...over,
});

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/operaciones/proyectos/:id" element={<><ProjectDetailPage /><Where /></>} />
        <Route path="/operaciones/proyectos/:id/:tab" element={<><ProjectDetailPage /><Where /></>} />
        <Route path="/operaciones/proyectos" element={<p>lista</p>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  mocks.repo.getProject.mockReset().mockResolvedValue(project());
  mocks.repo.getProjectProgress.mockReset().mockResolvedValue({});
  mocks.repo.discardDraft.mockReset().mockResolvedValue(undefined);
  mocks.damages.getPermissions.mockReset().mockResolvedValue({ canManage: false, canRead: true });
  mocks.damages.listDamages.mockReset().mockResolvedValue([]);
  mocks.damages.getCatalogs.mockReset().mockResolvedValue({ teams: [], turbines: [], locations: [], families: [], types: [], aliases: [] });
  mocks.damages.listPhotos.mockReset().mockResolvedValue({});
  mocks.ctx = { loading: false, can: (p) => p === 'projects:write' };
});

describe('botón Editar', () => {
  it('visible con projects:write y proyecto no concluido; lleva a la edición', async () => {
    mocks.repo.getProject.mockResolvedValue(project({ status: 'en_ejecucion' }));
    renderAt(`/operaciones/proyectos/${ID}`);
    expect(await screen.findByRole('link', { name: /^Editar$/ })).toHaveAttribute('href', `/operaciones/proyectos/${ID}/editar`);
  });

  it('oculto sin permiso de escritura', async () => {
    mocks.ctx = { loading: false, can: () => false };
    mocks.repo.getProject.mockResolvedValue(project({ status: 'en_ejecucion' }));
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /^Editar$/ })).toBeNull();
  });

  it.each(['finalizado', 'cancelado', 'rechazado'])('oculto con proyecto concluido (%s)', async (status) => {
    mocks.repo.getProject.mockResolvedValue(project({ status }));
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /^Editar$/ })).toBeNull();
  });
});

describe('borrador', () => {
  const draft = (over = {}) => project({
    status: 'planificacion', workflowState: 'BORRADOR', commercialApprovedAt: null, planningApprovedAt: null, actualStartDate: null,
    lifecycle: { id: 'planeacion', label: 'Borrador', group: 'planeados', pill: 'pending', draft: true }, ...over,
  });

  it('muestra la etiqueta Borrador en el estado y en el paso Planeación del ciclo de vida', async () => {
    mocks.repo.getProject.mockResolvedValue(draft());
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getAllByText('Borrador').length).toBeGreaterThanOrEqual(2);
    const steps = within(screen.getByRole('navigation', { name: 'Ciclo de vida' })).getAllByRole('listitem');
    expect(steps[0]).toHaveTextContent('Borrador');
    expect(steps[0]).not.toHaveTextContent('Planeación');
  });

  it('con projects:write ofrece «Descartar borrador»; confirmar llama discardDraft(id) y vuelve a la lista', async () => {
    mocks.repo.getProject.mockResolvedValue(draft());
    renderAt(`/operaciones/proyectos/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar borrador' }));
    expect(mocks.repo.discardDraft).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Descartar borrador' }));
    await waitFor(() => expect(mocks.repo.discardDraft).toHaveBeenCalledWith(ID));
    expect(await screen.findByText('lista')).toBeInTheDocument();
  });

  it('cancelar el diálogo no descarta nada', async () => {
    mocks.repo.getProject.mockResolvedValue(draft());
    renderAt(`/operaciones/proyectos/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar borrador' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mocks.repo.discardDraft).not.toHaveBeenCalled();
  });

  it('si la base lo niega (42501) muestra el mensaje y se queda en el detalle', async () => {
    mocks.repo.getProject.mockResolvedValue(draft());
    mocks.repo.discardDraft.mockRejectedValue(new Error('El borrador ya tiene trabajo de campo: no se puede descartar'));
    renderAt(`/operaciones/proyectos/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar borrador' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Descartar borrador' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El borrador ya tiene trabajo de campo');
    expect(screen.queryByText('lista')).toBeNull();
    expect(screen.getByTestId('where')).toHaveTextContent(`/operaciones/proyectos/${ID}`);
  });

  it('sin projects:write no hay botón', async () => {
    mocks.ctx = { loading: false, can: () => false };
    mocks.repo.getProject.mockResolvedValue(draft());
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Descartar borrador' })).toBeNull();
  });

  it('un proyecto que no es borrador no tiene el botón y su ciclo sigue diciendo Planeación', async () => {
    mocks.repo.getProject.mockResolvedValue(project({
      status: 'planificacion', workflowState: 'EN_PLANEACION', commercialApprovedAt: null,
      lifecycle: { id: 'planeacion', label: 'Planeación', group: 'planeados', pill: 'planning' },
    }));
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Descartar borrador' })).toBeNull();
    expect(screen.queryByText('Borrador')).toBeNull();
  });
});

describe('vista del cliente', () => {
  beforeEach(() => {
    mocks.ctx = { loading: false, isClient: true, can: () => true };
  });

  it.each(['', '/diarios', '/info'])('monta ClientProjectDetail con el id (ruta%s) y nunca consulta el proyecto del personal', async (suffix) => {
    renderAt(`/operaciones/proyectos/${ID}${suffix}`);
    expect(await screen.findByTestId('client-project-detail')).toHaveTextContent(ID);
    expect(screen.queryByRole('navigation', { name: 'Ciclo de vida' })).toBeNull();
    expect(document.querySelector('[data-status]')).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(mocks.repo.getProject).not.toHaveBeenCalled();
  });

  it('el personal (supervisor) sigue viendo StatusPill y el stepper', async () => {
    mocks.ctx = { loading: false, isClient: false, effectiveRoleKey: 'supervisor', can: () => false };
    renderAt(`/operaciones/proyectos/${ID}`);
    expect(await screen.findByRole('navigation', { name: 'Ciclo de vida' })).toBeInTheDocument();
    expect(document.querySelector('[data-status]')).toHaveTextContent('En ejecución');
    expect(screen.queryByTestId('client-project-detail')).toBeNull();
  });
});

describe('ProjectDetailPage', () => {
  it('muestra código, nombre, línea, estado y el ciclo de vida del proyecto', async () => {
    renderAt(`/operaciones/proyectos/${ID}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Inspección de palas con drone' })).toBeInTheDocument();
    expect(screen.getByText('PE-0821-26')).toBeInTheDocument();
    expect(screen.getAllByText('Palas').length).toBeGreaterThan(0);
    const stepper = screen.getByRole('navigation', { name: 'Ciclo de vida' });
    expect(within(stepper).getAllByRole('listitem').find((i) => i.hasAttribute('aria-current'))).toHaveTextContent('En ejecución');
    expect(within(stepper).getAllByRole('listitem')[1]).toHaveTextContent('Completado');
  });

  it('Información: datos reales del proyecto', async () => {
    renderAt(`/operaciones/proyectos/${ID}`);
    const panel = await screen.findByRole('tabpanel');
    expect(within(panel).getByText('Eólica del Golfo')).toBeInTheDocument();
    expect(within(panel).getByText('San Fernando, Tamaulipas')).toBeInTheDocument();
    expect(within(panel).getByText('Vestas V136')).toBeInTheDocument();
    expect(within(panel).getByText('32')).toBeInTheDocument();
  });

  it('el panel lateral muestra el equipo (supervisor, planner y técnicos)', async () => {
    renderAt(`/operaciones/proyectos/${ID}`);
    const aside = await screen.findByRole('complementary');
    expect(within(aside).getByText('Ricardo Méndez')).toBeInTheDocument();
    expect(within(aside).getByText('Ana Vega')).toBeInTheDocument();
    expect(within(aside).getByText('Daniel Cruz')).toBeInTheDocument();
    expect(within(aside).getByText('Sofía Ramos')).toBeInTheDocument();
  });

  it('los técnicos salen agrupados por equipo, en orden, y los sin equipo al final', async () => {
    const e1 = { id: 'e1', name: 'Equipo A', sortOrder: 1 };
    const e2 = { id: 'e2', name: 'Equipo B', sortOrder: 2 };
    mocks.repo.getProject.mockResolvedValue(project({
      technicians: [
        { id: 't0', name: 'Luis Sin', team: null },
        { id: 't1', name: 'Berta Dos', team: e2 },
        { id: 't2', name: 'Ana Uno', team: e1 },
        { id: 't3', name: 'Carlos Uno', team: e1 },
      ],
    }));
    renderAt(`/operaciones/proyectos/${ID}`);
    const aside = await screen.findByRole('complementary');
    const groups = within(aside).getAllByRole('region');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Equipo A', 'Equipo B', 'Sin equipo']);
    expect(groups[0]).toHaveTextContent('2 técnicos');
    expect(within(groups[0]).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Ana Uno', 'Carlos Uno']);
    expect(groups[1]).toHaveTextContent('1 técnico');
    expect(groups[1]).not.toHaveTextContent('1 técnicos');
    expect(within(groups[2]).getByText('Luis Sin')).toBeInTheDocument();
  });

  it('la pestaña sale de la URL; una pestaña inválida cae a Información', async () => {
    const { unmount } = renderAt(`/operaciones/proyectos/${ID}/docs`);
    expect(await screen.findByRole('tab', { name: /Documentación/ })).toHaveAttribute('aria-selected', 'true');
    unmount();
    renderAt(`/operaciones/proyectos/${ID}/inventada`);
    expect(await screen.findByRole('tab', { name: /Información/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('cambiar de pestaña actualiza la URL', async () => {
    renderAt(`/operaciones/proyectos/${ID}`);
    const tab = await screen.findByRole('tab', { name: /Reporte semanal/ });
    fireEvent.mouseDown(tab);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(`/operaciones/proyectos/${ID}/semanal`));
  });

  it('no hay pestaña Inspecciones (ni en Palas ni en otras líneas)', async () => {
    const { unmount } = renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('tab', { name: /Información/ });
    expect(screen.queryByRole('tab', { name: /Inspecciones/ })).toBeNull();
    unmount();
    mocks.repo.getProject.mockResolvedValue(project({ line: 'Mantenimiento' }));
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('tab', { name: /Inspecciones/ })).toBeNull();
  });

  it('Daños: aparece para el personal en Palas; oculta para cliente, técnicos y otras líneas', async () => {
    mocks.ctx = { loading: false, realRoleKey: 'planner_palas', can: () => false };
    const { unmount } = renderAt(`/operaciones/proyectos/${ID}`);
    expect(await screen.findByRole('tab', { name: /Daños/ })).toBeInTheDocument();
    unmount();
    for (const realRoleKey of ['repairer', 'auxiliar']) {
      mocks.ctx = { loading: false, realRoleKey, can: () => false };
      const r = renderAt(`/operaciones/proyectos/${ID}`);
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('tab', { name: /Daños/ })).toBeNull();
      r.unmount();
    }
    mocks.ctx = { loading: false, realRoleKey: 'planner_palas', can: () => false };
    mocks.repo.getProject.mockResolvedValue(project({ line: 'Mantenimiento' }));
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('tab', { name: /Daños/ })).toBeNull();
  });

  it('Daños: oculta para quien la base no deja leer daños (dirección, comercial: canRead false)', async () => {
    mocks.ctx = { loading: false, realRoleKey: 'direccion', can: () => false };
    mocks.damages.getPermissions.mockResolvedValue({ canManage: false, canRead: false });
    renderAt(`/operaciones/proyectos/${ID}/danos`);
    await waitFor(() => expect(mocks.damages.getPermissions).toHaveBeenCalledWith(ID));
    expect(await screen.findByRole('tab', { name: /Información/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: /Daños/ })).toBeNull();
    expect(screen.queryByText('Sin daños en este proyecto')).toBeNull();
  });

  it('Daños: si el permiso no se pudo leer, la pestaña se muestra con su error (no una lista vacía)', async () => {
    mocks.ctx = { loading: false, realRoleKey: 'planner_palas', can: () => false };
    mocks.damages.getPermissions.mockRejectedValue(new Error('sin conexión'));
    renderAt(`/operaciones/proyectos/${ID}/danos`);
    expect(await screen.findByRole('tab', { name: /Daños/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('alert')).toHaveTextContent('sin conexión');
    expect(screen.queryByText('Sin daños en este proyecto')).toBeNull();
  });

  it('Daños: con canRead la pestaña abre la lista', async () => {
    mocks.ctx = { loading: false, realRoleKey: 'supervisor', can: () => false };
    renderAt(`/operaciones/proyectos/${ID}/danos`);
    expect(await screen.findByText('Sin daños en este proyecto')).toBeInTheDocument();
  });

  it('Daños: técnicos y cliente no consultan el permiso', async () => {
    mocks.ctx = { loading: false, realRoleKey: 'repairer', can: () => false };
    renderAt(`/operaciones/proyectos/${ID}`);
    await screen.findByRole('heading', { level: 1 });
    expect(mocks.damages.getPermissions).not.toHaveBeenCalled();
  });

  it.each(['diarios', 'semanal', 'docs', 'plan'])('la pestaña %s muestra En desarrollo', async (tab) => {
    renderAt(`/operaciones/proyectos/${ID}/${tab}`);
    expect(await screen.findByText(/se está desarrollando/)).toBeInTheDocument();
  });

  it('/insp ya no existe: cae en Información', async () => {
    renderAt(`/operaciones/proyectos/${ID}/insp`);
    expect(await screen.findByRole('tab', { name: /Información/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('link', { name: /Abrir inspecciones de palas/ })).toBeNull();
  });

  describe('Daños en el detalle: solo el coordinador de palas edita', () => {
    beforeEach(() => {
      mocks.damages.getPermissions.mockResolvedValue({ canManage: true, canRead: true });
      mocks.damages.listDamages.mockResolvedValue([{
        id: 'd1', repairNumber: 1, turbineId: 't1', turbineName: 'WTG 01', bladePosition: 'A', locationCode: 'Root-LE', damageTypeName: 'Erosión',
        familyCode: 'ER', severity: 3, lengthMm: 1, widthMm: 1, teamId: null, teamName: null, status: 'pendiente', hasFieldWork: false, photoCount: 0,
      }]);
    });

    it('planner (canManage true): solo lectura y nota hacia el asistente', async () => {
      mocks.ctx = { loading: false, realRoleKey: 'planner', can: () => true };
      renderAt(`/operaciones/proyectos/${ID}/danos`);
      expect(await screen.findByText('Los daños se capturan en el paso 5 del asistente (Editar).')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Capturar daño' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Importar de la inspección' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Quitar|Corregir/ })).toBeNull();
      expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    });

    it('coord_palas conserva captura e importación', async () => {
      mocks.ctx = { loading: false, realRoleKey: 'coord_palas', can: () => true };
      renderAt(`/operaciones/proyectos/${ID}/danos`);
      expect(await screen.findByRole('button', { name: 'Capturar daño' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Importar de la inspección' })).toBeInTheDocument();
      expect(screen.queryByText('Los daños se capturan en el paso 5 del asistente (Editar).')).toBeNull();
    });
  });

  it('id inexistente o no-UUID → "no encontrado", sin skeleton infinito', async () => {
    mocks.repo.getProject.mockResolvedValue(null);
    renderAt('/operaciones/proyectos/no-es-uuid');
    expect(await screen.findByText('No encontramos este proyecto.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Volver a Proyectos/ })).toHaveAttribute('href', '/operaciones/proyectos');
    expect(screen.queryByRole('status', { name: 'Cargando' })).toBeNull();
  });

  it('proyecto con campos nulos muestra — y no lanza', async () => {
    mocks.repo.getProject.mockResolvedValue(project({
      code: '—', name: '—', parkName: '—', parkLocation: '—', model: '—', clientName: '—', serviceName: '—', wtg: null, startDate: null, endDate: null,
      actualStartDate: null, planningApprovedAt: null, commercialApprovedAt: null, team: { supervisor: null, planner: null, coordinator: null }, technicians: [],
      lifecycle: { id: 'ninguno', label: 'Concluido', group: 'concluidos', pill: 'pending' }, isLegacy: true,
    }));
    renderAt(`/operaciones/proyectos/${ID}`);
    const panel = await screen.findByRole('tabpanel');
    expect(within(panel).getAllByText('—').length).toBeGreaterThan(3);
    expect(within(screen.getByRole('complementary')).getAllByText('Sin asignar').length).toBeGreaterThan(0);
  });

  it('proyecto de reparación con daños muestra el avance real (3 de 4 = 75%)', async () => {
    mocks.repo.getProjectProgress.mockResolvedValue({ [ID]: { done: 3, total: 4, unit: 'reparación', pct: 75 } });
    renderAt(`/operaciones/proyectos/${ID}`);
    const aside = await screen.findByRole('complementary');
    await waitFor(() => expect(within(aside).getByText(/3 de 4 reparaciones/)).toBeInTheDocument());
    expect(within(aside).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75');
  });

  it('proyecto sin daños no muestra un avance numérico', async () => {
    renderAt(`/operaciones/proyectos/${ID}`);
    const aside = await screen.findByRole('complementary');
    await waitFor(() => expect(mocks.repo.getProjectProgress).toHaveBeenCalled());
    expect(within(aside).queryByRole('progressbar')).toBeNull();
    expect(within(aside).getByText('Sin avance registrado')).toBeInTheDocument();
  });

  it('avance null (mantenimiento) dice lo mismo que la lista: «Sin avance registrado»', async () => {
    mocks.repo.getProject.mockResolvedValue(project({ line: 'Mantenimiento' }));
    mocks.repo.getProjectProgress.mockResolvedValue({ [ID]: null });
    renderAt(`/operaciones/proyectos/${ID}`);
    const aside = await screen.findByRole('complementary');
    await waitFor(() => expect(mocks.repo.getProjectProgress).toHaveBeenCalled());
    expect(within(aside).getByText('Sin avance registrado')).toBeInTheDocument();
    expect(within(aside).queryByText(/En desarrollo/)).toBeNull();
  });

  it('cargando muestra un skeleton', async () => {
    mocks.repo.getProject.mockImplementation(() => new Promise(() => {}));
    renderAt(`/operaciones/proyectos/${ID}`);
    expect(await screen.findByRole('status', { name: 'Cargando' })).toBeInTheDocument();
  });

  it('error: banner con Reintentar que vuelve a consultar', async () => {
    mocks.repo.getProject.mockRejectedValueOnce(new Error('permission denied')).mockResolvedValueOnce(project());
    renderAt(`/operaciones/proyectos/${ID}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Inspección de palas con drone' })).toBeInTheDocument();
  });
});
