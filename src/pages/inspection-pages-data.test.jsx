import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import { can as canPerm } from '@/lib/permissions/catalog';
import { permissionsFor } from '../../docker/local-db/modelo/permisos_por_rol.mjs';
import ProjectsPage from './ProjectsPage';
import DataCapturePage from './DataCapturePage';

// Inspecciones (/projects) y Captura LPS (/capture): cada tarjeta abre «Ver datos», un diálogo con el mapa de
// aerogeneradores del proyecto (InspectionDataPanel), para Planner/Coordinador Palas y Supervisor.

const mocks = vi.hoisted(() => ({
  ctx: {},
  projects: [],
  getInspectionTurbines: vi.fn(),
}));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'u1@example.test' } } }) } } }));
vi.mock('@/utils/projectFiltering', () => ({ fetchFilteredProjects: async () => mocks.projects }));
vi.mock('@/pages/shared/data', () => ({
  fetchCompanies: async () => ({ data: [], error: null }),
  fetchWindFarms: async () => ({ data: [], error: null }),
  updateProject: vi.fn(),
  insertProjectReturning: vi.fn(),
}));
vi.mock('@/data/repositories/inspectionProjectsRepository', () => ({ getInspectionTurbines: mocks.getInspectionTurbines }));
vi.mock('@/lib/storageUrls', () => ({ signImageUrl: vi.fn() }));
vi.mock('@/hooks/useProjectMapData', () => ({ useProjectMapData: () => ({ rows: [], loading: false, error: null, reload: vi.fn() }) }));
vi.mock('@/components/maps/TurbineMapSection', () => ({
  default: ({ items }) => <div data-testid="turbine-map">{items.map((i) => i.name).join(', ')}</div>,
}));

const asRole = (roleKey) => {
  const permissions = permissionsFor(roleKey);
  mocks.ctx = { loading: false, isClient: false, realRoleKey: roleKey, effectiveRoleKey: roleKey, permissions, can: (p) => canPerm(permissions, p) };
};

const card = async (name) => (await screen.findByRole('heading', { name })).closest('li');

beforeEach(() => {
  asRole('planner_palas');
  mocks.getInspectionTurbines.mockReset().mockResolvedValue({ turbines: [{ id: 't1', turbine_name: 'WTG-01', status: 'Aprobado' }], progressRows: [] });
});

describe('Inspecciones y Captura LPS: «Ver datos» de cada tarjeta', () => {
  it('Inspecciones (dron): «Ver datos» abre el diálogo con el mapa del proyecto', async () => {
    mocks.projects = [{ id: 'd1', name: 'Dron Sierra', wind_farm: 'P.E. Sierra', project_type: 'DRONE', turbine_count: 10, status: 'En progreso' }];
    render(<MemoryRouter><ProjectsPage /></MemoryRouter>);
    const item = await card('Dron Sierra');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(item).getByRole('button', { name: /Ver datos/ }));
    const dialog = await screen.findByRole('dialog', { name: /Dron Sierra/ });
    expect(await within(dialog).findByTestId('turbine-map')).toHaveTextContent('WTG-01');
    expect(mocks.getInspectionTurbines).toHaveBeenCalledWith({ id: 'd1', type: 'Dron' }, { approvedOnly: false });
  });

  it('Captura LPS: «Ver datos» abre el diálogo con el mapa del proyecto LPS', async () => {
    asRole('supervisor');
    mocks.projects = [{ id: 'l1', name: 'LPS Norte', wind_farm: 'P.E. Norte', project_type: 'LPS', status: 'En progreso' }];
    render(<MemoryRouter><DataCapturePage /></MemoryRouter>);
    const item = await card('LPS Norte');
    fireEvent.click(within(item).getByRole('button', { name: /Ver datos/ }));
    const dialog = await screen.findByRole('dialog', { name: /LPS Norte/ });
    expect(await within(dialog).findByTestId('turbine-map')).toHaveTextContent('WTG-01');
    expect(mocks.getInspectionTurbines).toHaveBeenCalledWith({ id: 'l1', type: 'LPS' }, { approvedOnly: false });
  });
});
