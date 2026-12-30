import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@/i18n/i18n';
import PermissionGuard from '@/components/auth/PermissionGuard';
import SectionPlaceholderPage from '@/pages/SectionPlaceholderPage';
import { APP_ROUTES } from './appRoutes';

const mocks = vi.hoisted(() => ({ ctx: {} }));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));

// Tabla «Rutas» de docs/mockups/2026-12-10/spec-frontend-por-rol.md (las nuevas; las existentes conservan su guard).
const SPEC_PATHS = [
  '/operaciones/proyectos', '/operaciones/proyectos/nuevo', '/operaciones/proyectos/:id', '/operaciones/proyectos/:id/:tab',
  '/operaciones/planeacion', '/operaciones/reportes', '/operaciones/revision', '/comercial/aprobaciones',
  '/documentacion/vehiculos', '/documentacion/colaboradores', '/documentacion/drive',
  '/calidad/reportes', '/calidad/kpi', '/calidad/control-reparaciones', '/calidad/documentos', '/calidad/encuestas',
  '/hse/cumplimiento', '/hse/calendario', '/hse/vehiculos', '/hse/extintores', '/hse/kits', '/hse/canastillas', '/hse/control-documental',
  '/rh/colaboradores', '/rh/capacitaciones', '/rh/vehiculos', '/campo/reparaciones', '/campo/reparaciones/:damageId',
  '/ti/tickets', '/ti/aprobaciones',
];

describe('appRoutes', () => {
  it('cada ruta del spec existe en APP_ROUTES con permiso y título', () => {
    const paths = APP_ROUTES.map((r) => r.path);
    SPEC_PATHS.forEach((p) => expect(paths).toContain(p));
    APP_ROUTES.forEach((r) => {
      expect(r.permission).toBeTruthy();
      expect(r.title).toBeTruthy();
    });
  });

  it('permisos de las rutas que cambian con el menú por rol (etapa 1)', () => {
    const permissionOf = (path) => APP_ROUTES.find((r) => r.path === path)?.permission;
    expect(permissionOf('/operaciones/proyectos')).toBe('menu:projects');
    expect(permissionOf('/operaciones/proyectos/:id')).toBe('menu:projects');
    expect(permissionOf('/operaciones/proyectos/:id/:tab')).toBe('menu:projects');
    expect(permissionOf('/operaciones/proyectos/nuevo')).toBe('projects:write');
    expect(permissionOf('/calidad/reportes')).toBe('repair_reviews:approve');
    expect(permissionOf('/campo/reparaciones')).toBe('menu:my_repair_reports');
    expect(permissionOf('/campo/reparaciones/:damageId')).toBe('menu:my_repair_reports');
  });

  it('editar proyecto pide projects:write y gana a /:id/:tab', () => {
    const edit = APP_ROUTES.find((r) => r.path === '/operaciones/proyectos/:id/editar');
    expect(edit?.permission).toBe('projects:write');
    render(
      <MemoryRouter initialEntries={['/operaciones/proyectos/abc/editar']}>
        <Routes>
          {APP_ROUTES.map((r) => <Route key={r.path} path={r.path} element={<p>{`ruta ${r.path}`}</p>} />)}
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('ruta /operaciones/proyectos/:id/editar')).toBeInTheDocument();
  });

  it('el detalle de un reporte diario existe, pide el permiso de proyectos y va antes de /:id/:tab', () => {
    const paths = APP_ROUTES.map((r) => r.path);
    const detail = APP_ROUTES.find((r) => r.path === '/operaciones/proyectos/:id/diarios/:reportId');
    expect(detail?.permission).toBe('menu:projects');
    expect(paths.indexOf('/operaciones/proyectos/:id/diarios/:reportId')).toBeLessThan(paths.indexOf('/operaciones/proyectos/:id/:tab'));
  });

  it('el detalle de una semana del reporte semanal existe, pide el permiso de proyectos y va antes de /:id/:tab', () => {
    const paths = APP_ROUTES.map((r) => r.path);
    const detail = APP_ROUTES.find((r) => r.path === '/operaciones/proyectos/:id/semanal/:weekStart');
    expect(detail?.permission).toBe('menu:projects');
    expect(paths.indexOf('/operaciones/proyectos/:id/semanal/:weekStart')).toBeLessThan(paths.indexOf('/operaciones/proyectos/:id/:tab'));
  });

  it('«Pendientes de carga» ya no existe: su contenido vive en Mi panel del gestor documental', () => {
    expect(APP_ROUTES.map((r) => r.path)).not.toContain('/documentacion/pendientes');
    expect(APP_ROUTES.map((r) => r.title)).not.toContain('Pendientes de carga');
  });

  it('no hay rutas duplicadas', () => {
    const paths = APP_ROUTES.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  const renderRoute = (route, can) => {
    mocks.ctx = { loading: false, effectiveRoleKey: 'hse', isClient: false, previewRoleKey: null, can };
    const path = route.path.replace(':id', 'abc').replace(':tab', 'info').replace(':damageId', 'd1');
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path={route.path}
            element={<PermissionGuard permission={route.permission}><SectionPlaceholderPage title={route.title} description={route.description} /></PermissionGuard>}
          />
        </Routes>
      </MemoryRouter>,
    );
  };

  it('ruta sin permiso renderiza ForbiddenPage', () => {
    renderRoute(APP_ROUTES.find((r) => r.path === '/ti/tickets'), () => false);
    expect(screen.getByRole('heading', { name: /No tienes permiso/ })).toBeInTheDocument();
  });

  it('ruta con permiso muestra el título y el aviso En desarrollo', () => {
    const route = APP_ROUTES.find((r) => r.path === '/hse/cumplimiento');
    renderRoute(route, () => true);
    expect(screen.getByRole('heading', { level: 1, name: route.title })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/se está desarrollando/i);
  });
});
