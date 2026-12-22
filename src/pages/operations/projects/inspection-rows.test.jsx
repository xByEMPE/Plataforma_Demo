import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import ProjectsListPage from './ProjectsListPage';

const YEAR = new Date().getFullYear();

const mocks = vi.hoisted(() => ({
  ctx: {},
  repo: { listProjects: vi.fn(), countProjects: vi.fn(), getProjectProgress: vi.fn(), listProjectClients: vi.fn() },
  insp: { listInspectionProjects: vi.fn(), getInspectionProgress: vi.fn(), getInspectionTurbines: vi.fn() },
}));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.repo }));
vi.mock('@/data/repositories/inspectionProjectsRepository', () => mocks.insp);
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: { email: 'yo@vindgroup.com' } } }) } } }));
vi.mock('@/lib/storageUrls', () => ({ signImageUrl: vi.fn() }));
vi.mock('@/hooks/useProjectMapData', () => ({ useProjectMapData: () => ({ rows: [], loading: false, error: null, reload: vi.fn() }) }));
vi.mock('@/components/maps/TurbineMapSection', () => ({
  default: ({ items, onOpenReport }) => (
    <div data-testid="turbine-map">
      {items.map((item) => (
        <button key={item.id} type="button" onClick={() => onOpenReport(item)}>{`Abrir reporte ${item.name}`}</button>
      ))}
    </div>
  ),
}));

const backoffice = (id, code, name) => ({
  id, code, name, parkName: 'P.E. Sierra Norte', wtg: 32, clientName: 'Eólica del Golfo', serviceName: 'Reparación', line: 'Palas',
  lifecycle: { id: 'ejecucion', label: 'En ejecución', group: 'activos', pill: 'progress' }, startDate: null, endDate: null,
  actualEndDate: null, returnReason: null, isLegacy: false, technicians: [],
});
const BACKOFFICE = { activos: [backoffice('p1', 'PE-0821-26', 'Reparación de palas')], planeados: [], concluidos: [] };

const insp = (over) => ({ kind: 'inspeccion', type: 'Dron', clientName: 'Eólica del Golfo', parkName: 'P.E. Sierra', wtg: 10, status: 'En progreso', group: 'activos', createdYear: YEAR, ...over });
const INSPECTIONS = [
  insp({ id: 'd1', name: 'Inspección dron Sierra' }),
  insp({ id: 'l1', type: 'LPS', name: 'LPS Norte', clientName: 'Viento del Norte', parkName: 'P.E. Norte', status: 'Completado', group: 'concluidos' }),
  insp({ id: 'v1', name: 'Dron de hace dos años', status: 'Planeado', group: 'planeados', createdYear: YEAR - 2 }),
];

const setup = (roleKey = 'ti_lead') => {
  mocks.ctx = { loading: false, effectiveRoleKey: roleKey, isClient: roleKey === 'client', can: () => true };
  return render(<MemoryRouter><ProjectsListPage /></MemoryRouter>);
};
const section = (name) => screen.getByRole('region', { name: new RegExp(name) });
const rowOf = async (name) => (await screen.findByText(name)).closest('tr');

beforeEach(() => {
  mocks.repo.listProjects.mockReset().mockImplementation(async ({ group }) => ({ rows: BACKOFFICE[group], total: BACKOFFICE[group].length }));
  mocks.repo.countProjects.mockResolvedValue({ total: 10, fromYear: YEAR - 3, toYear: YEAR });
  mocks.repo.getProjectProgress.mockReset().mockResolvedValue({});
  mocks.repo.listProjectClients.mockResolvedValue([{ id: 'c-golfo', name: 'Eólica del Golfo' }, { id: 'c-norte', name: 'Viento del Norte' }]);
  mocks.insp.listInspectionProjects.mockReset().mockResolvedValue(INSPECTIONS);
  mocks.insp.getInspectionProgress.mockReset().mockImplementation(async (p) => (p.id === 'd1' ? { done: 3, total: 10, pct: 30 } : null));
  mocks.insp.getInspectionTurbines.mockReset().mockResolvedValue({
    turbines: [{ id: 't1', turbine_name: 'A 01', status: 'Aprobado', coordinates: null }],
    progressRows: [],
  });
});

afterEach(() => vi.restoreAllMocks());

describe('Proyectos: inspecciones de la plataforma anterior', () => {
  it('aparecen en su grupo con su etiqueta, su avance y sin enlace al detalle', async () => {
    setup();
    const dron = await rowOf('Inspección dron Sierra');
    expect(section('Activos')).toContainElement(dron);
    expect(within(dron).getByText('Inspección · Dron')).toBeInTheDocument();
    expect(await within(dron).findByText('30%')).toBeInTheDocument();
    expect(within(dron).getByText('3 de 10')).toBeInTheDocument();
    expect(within(dron).queryByRole('link')).toBeNull();

    const lps = await rowOf('LPS Norte');
    expect(section('Concluidos')).toContainElement(lps);
    expect(within(lps).getByText('Inspección · LPS')).toBeInTheDocument();
    expect(await within(lps).findByText('Sin avance registrado')).toBeInTheDocument();
    expect(within(lps).queryByRole('link')).toBeNull();

    // las filas del backoffice siguen ahí, antes que las inspecciones
    const rows = within(section('Activos')).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('PE-0821-26');
    expect(rows[1]).toHaveTextContent('Inspección dron Sierra');
  });

  it('su avance se pide por fila y no pasa por el avance del backoffice', async () => {
    setup();
    await rowOf('Inspección dron Sierra');
    await waitFor(() => expect(mocks.insp.getInspectionProgress).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }), { approvedOnly: false }));
    mocks.repo.getProjectProgress.mock.calls.forEach(([ids]) => expect(ids).not.toContain('d1'));
  });

  it('el cliente cuenta solo turbinas aprobadas', async () => {
    setup('client');
    await rowOf('Inspección dron Sierra');
    await waitFor(() => expect(mocks.insp.getInspectionProgress).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }), { approvedOnly: true }));
  });

  it('respetan el año (de creación)', async () => {
    setup();
    await rowOf('Inspección dron Sierra');
    expect(screen.queryByText('Dron de hace dos años')).toBeNull();
    fireEvent.change(screen.getByLabelText('Año'), { target: { value: String(YEAR - 2) } });
    const viejo = await rowOf('Dron de hace dos años');
    expect(section('Planeados')).toContainElement(viejo);
    expect(screen.queryByText('Inspección dron Sierra')).toBeNull();
  });

  it('respetan la búsqueda por nombre', async () => {
    setup();
    await rowOf('LPS Norte');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'sierra' } });
    await waitFor(() => expect(screen.queryByText('LPS Norte')).toBeNull());
    expect(screen.getByText('Inspección dron Sierra')).toBeInTheDocument();
  });

  it('respetan la línea: aparecen con Todas y Palas, no con Mantenimiento', async () => {
    setup();
    await rowOf('Inspección dron Sierra');
    fireEvent.click(screen.getByRole('button', { name: 'Mantenimiento' }));
    await waitFor(() => expect(screen.queryByText('Inspección dron Sierra')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Palas' }));
    expect(await screen.findByText('Inspección dron Sierra')).toBeInTheDocument();
  });

  it('con la línea fija en Mantenimiento (planner_mtto) no aparecen', async () => {
    setup('planner_mtto');
    await screen.findByText('PE-0821-26');
    await waitFor(() => expect(mocks.insp.listInspectionProjects).toHaveBeenCalled());
    expect(screen.queryByText('Inspección dron Sierra')).toBeNull();
    expect(screen.queryByText('Inspección · Dron')).toBeNull();
  });

  it('con un cliente elegido, solo las de ese cliente (por nombre)', async () => {
    setup();
    await rowOf('LPS Norte');
    await waitFor(() => expect(within(screen.getByLabelText('Cliente')).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Cliente'), { target: { value: 'c-golfo' } });
    await waitFor(() => expect(screen.queryByText('LPS Norte')).toBeNull());
    expect(screen.getByText('Inspección dron Sierra')).toBeInTheDocument();
  });

  it('«Ver mapa» también en LPS: abrir un aerogenerador va al visor LPS en una pestaña nueva', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    setup();
    const lps = await rowOf('LPS Norte');
    const btn = within(lps).getByRole('button', { name: /Ver mapa/ });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    const map = await screen.findByTestId('turbine-map');
    expect(lps.nextElementSibling).toContainElement(map);
    expect(mocks.insp.getInspectionTurbines).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1', type: 'LPS' }), { approvedOnly: false });

    fireEvent.click(within(map).getByRole('button', { name: 'Abrir reporte A 01' }));
    expect(open).toHaveBeenCalledWith('/lps-viewer/l1/A%2001', '_blank', 'noopener,noreferrer');
  });

  it('«Ver mapa» en Dron: despliega el mapa debajo y abrir un reporte usa una pestaña nueva', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    setup();
    const dron = await rowOf('Inspección dron Sierra');
    const btn = within(dron).getByRole('button', { name: /Ver mapa/ });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('turbine-map')).toBeNull();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    const map = await screen.findByTestId('turbine-map');
    expect(dron.nextElementSibling).toContainElement(map);
    expect(mocks.insp.getInspectionTurbines).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }), { approvedOnly: false });

    fireEvent.click(within(map).getByRole('button', { name: 'Abrir reporte A 01' }));
    expect(open).toHaveBeenCalledWith('/report-viewer/d1/A%2001', '_blank', 'noopener,noreferrer');

    fireEvent.click(btn);
    expect(screen.queryByTestId('turbine-map')).toBeNull();
  });

  it('en un grupo solo con inspecciones, recargar la lista no las remonta (el mapa sigue abierto, sin consultas repetidas)', async () => {
    mocks.repo.listProjects.mockImplementation(async () => ({ rows: [], total: 0 }));
    setup();
    const progressOfD1 = () => mocks.insp.getInspectionProgress.mock.calls.filter(([p]) => p.id === 'd1').length;
    const dron = await rowOf('Inspección dron Sierra');
    expect(await within(dron).findByText('30%')).toBeInTheDocument();
    fireEvent.click(within(dron).getByRole('button', { name: /Ver mapa/ }));
    await screen.findByTestId('turbine-map');
    const calls = mocks.repo.listProjects.mock.calls.length;
    const before = progressOfD1();

    fireEvent.click(screen.getByRole('button', { name: 'Palas' })); // otra línea: cada grupo vuelve a consultar
    await waitFor(() => expect(mocks.repo.listProjects.mock.calls.length).toBeGreaterThan(calls));
    await waitFor(() => expect(within(section('Activos')).queryByRole('status', { name: 'Cargando' })).toBeNull());

    expect(screen.getByTestId('turbine-map')).toBeInTheDocument();
    expect(within(dron).getByRole('button', { name: /Ver mapa/ })).toHaveAttribute('aria-expanded', 'true');
    expect(progressOfD1()).toBe(before);
    expect(mocks.insp.getInspectionTurbines).toHaveBeenCalledTimes(1);
  });

  it('si la lista de inspecciones falla, la lista de proyectos sigue funcionando', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.insp.listInspectionProjects.mockRejectedValue(new Error('x'));
    setup();
    expect(await screen.findByText('PE-0821-26')).toBeInTheDocument();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.queryByText('Inspección · Dron')).toBeNull();
  });
});
