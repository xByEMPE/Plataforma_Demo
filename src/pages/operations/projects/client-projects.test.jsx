import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@/i18n/i18n';
import ProjectsListPage from './ProjectsListPage';
import ProjectDetailPage from './ProjectDetailPage';
import { shortDate } from './projectView';

const mocks = vi.hoisted(() => ({
  ctx: {},
  repo: {
    listProjects: vi.fn(), countProjects: vi.fn(), getProjectProgress: vi.fn(), listProjectClients: vi.fn(), getProject: vi.fn(),
  },
  client: { listProjects: vi.fn(), getProject: vi.fn(), listReleasedDamages: vi.fn() },
  insp: { listInspectionProjects: vi.fn(), getInspectionProgress: vi.fn(), getInspectionTurbines: vi.fn() },
}));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.repo }));
vi.mock('@/data/repositories/clientProjectsRepository', () => ({ getClientProjectsRepository: () => mocks.client }));
vi.mock('@/data/repositories/inspectionProjectsRepository', () => mocks.insp);
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: { email: 'cliente@golfo.com' } } }) } } }));
vi.mock('@/lib/storageUrls', () => ({ signImageUrl: vi.fn() }));
vi.mock('@/hooks/useProjectMapData', () => ({ useProjectMapData: () => ({ rows: [], loading: false, error: null, reload: vi.fn() }) }));
vi.mock('@/components/maps/TurbineMapSection', () => ({
  default: ({ items }) => <div data-testid="turbine-map">{items.map((i) => i.name).join(', ')}</div>,
}));

const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const project = (over = {}) => ({
  id: ID, code: 'PE-0821-26', name: 'Reparación de palas Sierra', clientName: 'Eólica del Golfo', parkName: 'P.E. Sierra Norte',
  parkLocation: 'Acuña, Coahuila', serviceName: 'Reparación de palas', line: 'Palas', startDate: '2026-10-27', endDate: '2026-12-19',
  actualStartDate: '2026-10-28', actualEndDate: null, wtg: 12, ...over,
});
const INSPECTIONS = [
  { id: 'd1', kind: 'inspeccion', type: 'Dron', name: 'Inspección dron Sierra', clientName: 'Eólica del Golfo', parkName: 'P.E. Sierra', wtg: 10, status: 'En progreso', group: 'activos', createdYear: 2026 },
];
const DAMAGE = {
  id: 'dm1', projectId: ID, turbineName: 'A 01', bladePosition: 'A', locationCode: 'LE-12', damageType: 'Erosión', releasedAt: '2026-12-10T15:00:00Z',
};

const clientCtx = () => ({ loading: false, effectiveRoleKey: 'client', realRoleKey: 'client', isClient: true, can: () => true });

beforeEach(() => {
  mocks.ctx = clientCtx();
  Object.values(mocks.repo).forEach((fn) => fn.mockReset());
  mocks.repo.getProjectProgress.mockImplementation(async (ids) =>
    Object.fromEntries(ids.map((id) => [id, id === ID ? { done: 3, total: 4, unit: 'reparación', pct: 75 } : null])));
  mocks.client.listProjects.mockReset().mockResolvedValue([project(), project({ id: ID2, code: 'PE-0830-26', name: 'Mantenimiento Norte', parkName: 'P.E. Norte' })]);
  mocks.client.getProject.mockReset().mockResolvedValue(project());
  mocks.client.listReleasedDamages.mockReset().mockResolvedValue([DAMAGE]);
  mocks.insp.listInspectionProjects.mockReset().mockResolvedValue(INSPECTIONS);
  mocks.insp.getInspectionProgress.mockReset().mockImplementation(async (p) => (p.id === 'd1' ? { done: 3, total: 10, pct: 30 } : null));
  mocks.insp.getInspectionTurbines.mockReset().mockResolvedValue({
    turbines: [{ id: 't1', turbine_name: 'A 01', status: 'Aprobado', coordinates: null }],
    progressRows: [],
  });
});

afterEach(() => vi.restoreAllMocks());

const renderList = () => render(<MemoryRouter><ProjectsListPage /></MemoryRouter>);
const rowOf = async (text) => (await screen.findByText(text)).closest('tr');

describe('Proyectos del cliente: lista «Mis proyectos»', () => {
  it('encabezados exactamente Código, Proyecto, Parque, Avance', async () => {
    renderList();
    await screen.findByText('PE-0821-26');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Código', 'Proyecto', 'Parque', 'Avance']);
    expect(screen.getByRole('heading', { level: 1, name: 'Mis proyectos' })).toBeInTheDocument();
    // Las inspecciones del cliente salen de la vista permitida, no de la tabla `projects`
    expect(mocks.insp.listInspectionProjects).toHaveBeenCalledWith({ client: true });
  });

  it('sin grupos, estados, línea, horas ni filtros de cliente o año', async () => {
    renderList();
    await screen.findByText('PE-0821-26');
    for (const text of ['Activos', 'Planeados', 'Concluidos', 'En ejecución', 'Línea', 'Horas']) {
      expect(screen.queryByText(new RegExp(text))).toBeNull();
    }
    expect(screen.queryByLabelText('Cliente')).toBeNull();
    expect(screen.queryByLabelText('Año')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.querySelector('[data-status]')).toBeNull();
  });

  it('nunca pide la lista, el conteo ni los clientes del personal', async () => {
    renderList();
    await screen.findByText('PE-0821-26');
    expect(mocks.repo.listProjects).not.toHaveBeenCalled();
    expect(mocks.repo.countProjects).not.toHaveBeenCalled();
    expect(mocks.repo.listProjectClients).not.toHaveBeenCalled();
    expect(mocks.repo.getProject).not.toHaveBeenCalled();
  });

  it('cada proyecto: código, nombre que abre el detalle, parque con ubicación y su avance', async () => {
    renderList();
    const row = await rowOf('PE-0821-26');
    expect(within(row).getByRole('link', { name: 'Reparación de palas Sierra' })).toHaveAttribute('href', `/operaciones/proyectos/${ID}`);
    expect(within(row).getByText('P.E. Sierra Norte')).toBeInTheDocument();
    expect(within(row).getByText('Acuña, Coahuila')).toBeInTheDocument();
    expect(await within(row).findByText('75%')).toBeInTheDocument();
    expect(within(row).getByText('3 de 4')).toBeInTheDocument();
    expect(mocks.repo.getProjectProgress).toHaveBeenCalledWith([ID, ID2]);
  });

  it('proyecto sin avance → «Sin avance registrado»', async () => {
    renderList();
    const row = await rowOf('PE-0830-26');
    expect(await within(row).findByText('Sin avance registrado')).toBeInTheDocument();
    expect(within(row).queryByRole('progressbar')).toBeNull();
  });

  it('las inspecciones de su empresa salen como filas con su avance (solo aprobadas) y sin pill de estado', async () => {
    renderList();
    const row = await rowOf('Inspección dron Sierra');
    expect(within(row).getByText('Inspección · Dron')).toBeInTheDocument();
    expect(within(row).getByText('P.E. Sierra')).toBeInTheDocument();
    expect(await within(row).findByText('30%')).toBeInTheDocument();
    expect(within(row).queryByText('En progreso')).toBeNull();
    expect(row.querySelector('[data-status]')).toBeNull();
    expect(mocks.insp.getInspectionProgress).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }), { approvedOnly: true });
  });

  it('abrir una inspección con dron sigue mostrando su mapa (solo turbinas aprobadas)', async () => {
    renderList();
    const row = await rowOf('Inspección dron Sierra');
    const btn = within(row).getByRole('button', { name: /Ver mapa/ });
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    const map = await screen.findByTestId('turbine-map');
    expect(row.nextElementSibling).toContainElement(map);
    expect(mocks.insp.getInspectionTurbines).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }), { approvedOnly: true });
  });

  it('una inspección LPS también tiene «Ver mapa» (solo turbinas aprobadas)', async () => {
    mocks.insp.listInspectionProjects.mockResolvedValue([
      ...INSPECTIONS,
      { ...INSPECTIONS[0], id: 'l1', type: 'LPS', name: 'LPS Norte', parkName: 'P.E. Norte' },
    ]);
    renderList();
    const row = await rowOf('LPS Norte');
    fireEvent.click(within(row).getByRole('button', { name: /Ver mapa/ }));
    const map = await screen.findByTestId('turbine-map');
    expect(row.nextElementSibling).toContainElement(map);
    expect(mocks.insp.getInspectionTurbines).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1', type: 'LPS' }), { approvedOnly: true });
  });

  it('sin proyectos ni inspecciones → «Aún no tienes proyectos.»', async () => {
    mocks.client.listProjects.mockResolvedValue([]);
    mocks.insp.listInspectionProjects.mockResolvedValue([]);
    renderList();
    expect(await screen.findByText('Aún no tienes proyectos.')).toBeInTheDocument();
  });

  it('error al cargar: banner con Reintentar que vuelve a consultar; las inspecciones siguen visibles', async () => {
    mocks.client.listProjects.mockRejectedValueOnce(new Error('permission denied'));
    renderList();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/permission denied/);
    expect(await screen.findByText('Inspección dron Sierra')).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('PE-0821-26')).toBeInTheDocument();
    expect(mocks.client.listProjects).toHaveBeenCalledTimes(2);
  });
});

const renderDetail = (path = `/operaciones/proyectos/${ID}`) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/operaciones/proyectos/:id" element={<ProjectDetailPage />} />
        <Route path="/operaciones/proyectos/:id/:tab" element={<ProjectDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('Proyectos del cliente: detalle', () => {
  beforeEach(() => {
    mocks.repo.getProjectProgress.mockImplementation(async () => ({ [ID]: { done: 1, total: 2, unit: 'reparación', pct: 50 } }));
  });

  it('encabezado con código, nombre y parque; sin LifecycleStepper ni StatusPill', async () => {
    renderDetail();
    expect(await screen.findByRole('heading', { level: 1, name: 'Reparación de palas Sierra' })).toBeInTheDocument();
    expect(screen.getByText('PE-0821-26')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Ciclo de vida' })).toBeNull();
    expect(document.querySelector('[data-status]')).toBeNull();
    expect(screen.queryByText('En ejecución')).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
  });

  it('lee solo las vistas del cliente: nunca getProject del personal', async () => {
    renderDetail(`/operaciones/proyectos/${ID}/diarios`);
    await screen.findByRole('heading', { level: 1 });
    expect(mocks.client.getProject).toHaveBeenCalledWith(ID);
    expect(mocks.client.listReleasedDamages).toHaveBeenCalledWith({ projectId: ID });
    expect(mocks.repo.getProject).not.toHaveBeenCalled();
    expect(mocks.repo.listProjects).not.toHaveBeenCalled();
  });

  it('secciones Avance, Reparaciones («2 en total · 1 liberadas») e Informes aprobados por Calidad', async () => {
    renderDetail();
    const avance = await screen.findByRole('region', { name: 'Avance' });
    await waitFor(() => expect(within(avance).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50'));
    const reparaciones = screen.getByRole('region', { name: 'Reparaciones' });
    expect(await within(reparaciones).findByText('2 en total · 1 liberadas')).toBeInTheDocument();
    const informes = screen.getByRole('region', { name: 'Informes aprobados por Calidad' });
    const item = within(informes).getByText('A 01').closest('li');
    expect(within(item).getByText(shortDate(DAMAGE.releasedAt))).toBeInTheDocument();
  });

  it('sin daños liberados → «Aún no hay informes aprobados»', async () => {
    mocks.client.listReleasedDamages.mockResolvedValue([]);
    renderDetail();
    const informes = await screen.findByRole('region', { name: 'Informes aprobados por Calidad' });
    expect(await within(informes).findByText('Aún no hay informes aprobados')).toBeInTheDocument();
  });

  it('sin avance → «Sin avance registrado», nunca null% ni NaN', async () => {
    mocks.repo.getProjectProgress.mockResolvedValue({ [ID]: null });
    mocks.client.listReleasedDamages.mockResolvedValue([]);
    renderDetail();
    const avance = await screen.findByRole('region', { name: 'Avance' });
    expect(await within(avance).findByText('Sin avance registrado')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/null%|NaN/);
  });

  it('id que la base no le entrega → «No encontramos este proyecto.»', async () => {
    mocks.client.getProject.mockResolvedValue(null);
    renderDetail();
    expect(await screen.findByText('No encontramos este proyecto.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Volver a Proyectos/ })).toHaveAttribute('href', '/operaciones/proyectos');
  });

  it('error: banner con Reintentar que vuelve a consultar', async () => {
    mocks.client.getProject.mockRejectedValueOnce(new Error('permission denied'));
    renderDetail();
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Reparación de palas Sierra' })).toBeInTheDocument();
  });
});
