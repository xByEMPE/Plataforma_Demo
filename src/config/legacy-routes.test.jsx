import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import { can as canPerm } from '@/lib/permissions/catalog';
// Permisos de cada rol tal como los entrega la base con my_permissions() (validados + permisos de menú, etapa 1)
import { menuPermissionsFor } from '../../docker/local-db/modelo/permisos_menu.mjs';
import App from '@/App';

// Rutas de siempre (App.jsx) con el menú por rol: ocultar del menú exige el mismo permiso en la ruta, y los enlaces
// viejos a /progress llegan a Proyectos. Se monta App completo con sesión simulada y pantallas de relleno.

const mocks = vi.hoisted(() => ({
  ctx: {},
  stub: (name) => ({ default: () => `pagina:${name}` }),
}));

vi.mock('@/contexts/PermissionsContext', () => ({
  PermissionsProvider: ({ children }) => children,
  usePermissions: () => mocks.ctx,
  useOptionalPermissions: () => mocks.ctx,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1', email: 'u1@example.test' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: async () => ({}),
    },
  },
  signOutIfUserGone: async () => false,
}));
vi.mock('@/utils/userManagement', () => ({ notifyRoleChange: () => {} }));
vi.mock('@/lib/storageUrls', () => ({ clearImageUrlCache: () => {} }));
vi.mock('@/components/ui/toaster', () => ({ Toaster: () => null }));
vi.mock('@/components/Header', () => ({ default: () => null }));
vi.mock('@/components/layout/AppShell', async () => {
  const { createElement, Fragment } = await import('react');
  const { useLocation } = await import('react-router-dom');
  const Shell = ({ children }) => {
    const { pathname } = useLocation();
    return createElement(Fragment, null, createElement('output', { 'data-testid': 'path' }, pathname), children);
  };
  return { default: Shell };
});
vi.mock('@/components/RegistryGuard', () => ({ default: ({ children }) => children }));
vi.mock('@/pages/LoginPage', () => mocks.stub('login'));
vi.mock('@/pages/InvitePage', () => mocks.stub('invite'));
vi.mock('@/pages/PasswordResetPage', () => mocks.stub('password-reset'));
vi.mock('@/pages/panel/MyPanelPage', () => mocks.stub('mi-panel'));
vi.mock('@/pages/ProjectsPage', () => mocks.stub('inspecciones'));
vi.mock('@/pages/DataCapturePage', () => mocks.stub('captura'));
vi.mock('@/pages/ReportsPortalPage', () => mocks.stub('portal-reportes'));
vi.mock('@/pages/ReportEditorPage', () => mocks.stub('editor-reportes'));
vi.mock('@/pages/ReportViewerPage', () => mocks.stub('visor-reportes'));
vi.mock('@/pages/LpsViewerPage', () => mocks.stub('visor-lps'));
vi.mock('@/pages/DamageEditorPage', () => mocks.stub('editor-danos'));
vi.mock('@/pages/DamageEditorPageTest', () => mocks.stub('editor-danos-prueba'));
vi.mock('@/pages/ImageViewerPage', () => mocks.stub('visor-imagenes'));
vi.mock('@/pages/AdminPage', () => mocks.stub('usuarios'));
vi.mock('@/pages/ProfilePage', () => mocks.stub('perfil'));
vi.mock('@/pages/AuditLogsPage', () => mocks.stub('auditoria'));
vi.mock('@/pages/WtgGeneratorPage', () => mocks.stub('generador-wtg'));
vi.mock('@/pages/operations/ProjectProgressPage', () => mocks.stub('avances'));
vi.mock('@/pages/admin/AdminRegistryPage', () => mocks.stub('registro'));
vi.mock('@/pages/operations/projects/ProjectsListPage', () => mocks.stub('proyectos'));
vi.mock('@/pages/quality/RepairReportsPage', () => mocks.stub('reportes-reparacion'));
vi.mock('@/pages/operations/review/ClientPublishedRepairsPage', () => mocks.stub('reparaciones-publicadas'));

const asRole = (effectiveRoleKey, { realRoleKey = effectiveRoleKey } = {}) => {
  const permissions = menuPermissionsFor(effectiveRoleKey);
  mocks.ctx = {
    loading: false,
    realRoleKey,
    effectiveRoleKey,
    isClient: effectiveRoleKey === 'client',
    permissions,
    can: (p) => canPerm(permissions, p),
  };
};

// El rol con un permiso menos (p. ej. una base donde aún no se aplicó per_10).
const withoutPermission = (roleKey, permission) => {
  asRole(roleKey);
  const permissions = mocks.ctx.permissions.filter((p) => p !== permission);
  mocks.ctx = { ...mocks.ctx, permissions, can: (p) => canPerm(permissions, p) };
};

const renderAt = (entry) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <App />
    </MemoryRouter>,
  );

const forbidden = () => screen.findByRole('heading', { name: /No tienes permiso/ });

describe('rutas de siempre con el menú por rol (etapa 1)', () => {
  beforeEach(() => asRole('supervisor'));

  it('/progress redirige a Proyectos', async () => {
    renderAt('/progress');
    expect(await screen.findByText('pagina:proyectos')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/operaciones\/proyectos$/);
  });

  it('/progress con state.selectedProject (enlace del Dashboard) también llega a Proyectos, sin 403', async () => {
    asRole('client');
    renderAt({ pathname: '/progress', state: { selectedProject: { id: 'p1', name: 'Parque X' } } });
    expect(await screen.findByText('pagina:proyectos')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/operaciones\/proyectos$/);
  });

  it('/progress con un rol sin Proyectos (quality) va a su inicio, no a un 403', async () => {
    asRole('quality');
    expect(menuPermissionsFor('quality')).not.toContain('menu:projects');
    renderAt('/progress');
    expect(await screen.findByText('pagina:mi-panel')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);
  });

  it('/operaciones/revision: el personal con permiso va a Calidad › Por revisar', async () => {
    asRole('quality');
    renderAt('/operaciones/revision');
    expect(await screen.findByText('pagina:reportes-reparacion')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/calidad\/reportes\/por-revisar$/);
  });

  it('/operaciones/revision: el cliente ve Reparaciones publicadas reales, no la maqueta', async () => {
    asRole('client');
    renderAt('/operaciones/revision');
    expect(await screen.findByText('pagina:reparaciones-publicadas')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/operaciones\/revision$/);
    expect(screen.queryByText('pagina:reportes-reparacion')).toBeNull();
  });

  it('/reports-portal sin menu:reports_portal → ForbiddenPage; con él, el portal', async () => {
    asRole('hr_admin');
    const { unmount } = renderAt('/reports-portal');
    expect(await forbidden()).toBeInTheDocument();
    unmount();
    asRole('supervisor');
    renderAt('/reports-portal');
    expect(await screen.findByText('pagina:portal-reportes')).toBeInTheDocument();
  });

  it('/wtg-generator pide menu:wtg_generator (inspections:write ya no basta)', async () => {
    expect(menuPermissionsFor('supervisor')).toContain('inspections:write');
    const { unmount } = renderAt('/wtg-generator');
    expect(await forbidden()).toBeInTheDocument();
    unmount();
    asRole('planner_palas');
    renderAt('/wtg-generator');
    expect(await screen.findByText('pagina:generador-wtg')).toBeInTheDocument();
  });

  it('/centro-admin/pe sin menu:catalogs → ForbiddenPage; con él, el registro', async () => {
    const { unmount } = renderAt('/centro-admin/pe');
    expect(await forbidden()).toBeInTheDocument();
    unmount();
    asRole('coord_palas');
    renderAt('/centro-admin/pe');
    expect(await screen.findByText('pagina:registro')).toBeInTheDocument();
  });

  it('/centro-admin/rh no cambia: no pide menu:catalogs (lo decide el guard de registros)', async () => {
    asRole('hr_admin');
    renderAt('/centro-admin/rh');
    expect(await screen.findByText('pagina:registro')).toBeInTheDocument();
  });

  it('/ con rol efectivo direccion → Proyectos (también si el rol real es TI)', async () => {
    asRole('direccion', { realRoleKey: 'ti_lead' });
    renderAt('/');
    expect(await screen.findByText('pagina:proyectos')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/operaciones\/proyectos$/);
  });

  it('/ con otro rol efectivo sigue siendo Mi panel (también un director viendo como supervisor)', async () => {
    asRole('supervisor', { realRoleKey: 'direccion' });
    renderAt('/');
    expect(await screen.findByText('pagina:mi-panel')).toBeInTheDocument();
  });

  it('/ con direccion sin menu:projects → Mi panel, no un 403', async () => {
    withoutPermission('direccion', 'menu:projects');
    renderAt('/');
    expect(await screen.findByText('pagina:mi-panel')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);
    expect(screen.queryByRole('heading', { name: /No tienes permiso/ })).toBeNull();
  });

  it('/progress con direccion sin menu:projects → Mi panel, no un 403', async () => {
    withoutPermission('direccion', 'menu:projects');
    renderAt('/progress');
    expect(await screen.findByText('pagina:mi-panel')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);
  });

  it('/operaciones/revision: personal que solo lee lo publicado (hse) va a su inicio, no a un 403', async () => {
    asRole('hse');
    expect(menuPermissionsFor('hse')).toContain('repair_reviews:read_published');
    expect(menuPermissionsFor('hse')).not.toContain('repair_reviews:approve');
    renderAt('/operaciones/revision');
    expect(await screen.findByText('pagina:mi-panel')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);
    expect(screen.queryByRole('heading', { name: /No tienes permiso/ })).toBeNull();
  });

  it('/lps-viewer/:projectId/:turbineName existe y se monta para Planner Palas y para el cliente (igual que /report-viewer)', async () => {
    asRole('planner_palas');
    const { unmount } = renderAt('/lps-viewer/p/WTG-01');
    expect(await screen.findByText('pagina:visor-lps')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/lps-viewer\/p\/WTG-01$/);
    unmount();
    asRole('client');
    renderAt('/lps-viewer/p/WTG-01');
    expect(await screen.findByText('pagina:visor-lps')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /No tienes permiso/ })).toBeNull();
  });

  it('mientras se resuelven los permisos, / no redirige todavía', async () => {
    asRole('direccion');
    mocks.ctx = { ...mocks.ctx, loading: true, effectiveRoleKey: null };
    renderAt('/');
    expect(await screen.findByTestId('path')).toHaveTextContent(/^\/$/);
    expect(screen.queryByText('pagina:mi-panel')).toBeNull();
  });
});
