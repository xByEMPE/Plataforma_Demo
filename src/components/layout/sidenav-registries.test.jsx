import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import { can as canPerm } from '@/lib/permissions/catalog';
// Permisos de cada rol tal como los entrega la base con my_permissions() (validados + permisos de menú, etapa 1)
import { menuPermissionsFor } from '../../../docker/local-db/modelo/permisos_menu.mjs';
import SideNav from './SideNav';

const mocks = vi.hoisted(() => ({ perms: {} }));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.perms }));

const renderNav = (roleKey, { registries = [], registriesLoading = false, path = '/', realRoleKey = roleKey } = {}) => {
  // Rol, permisos y registros del Centro Administrativo salen del mismo contexto («Ver como rol»: el menú usa el efectivo)
  const permissions = menuPermissionsFor(roleKey);
  mocks.perms = {
    realRoleKey,
    effectiveRoleKey: roleKey,
    isClient: roleKey === 'client',
    permissions,
    can: (p) => canPerm(permissions, p),
    registries,
    registriesLoading,
  };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SideNav />
    </MemoryRouter>,
  );
};
const catalogLinks = () => {
  const list = document.getElementById('nav-hub-cat');
  return list && list.tagName === 'UL' ? within(list).getAllByRole('link').map((a) => a.getAttribute('href')) : [];
};
const hubButtons = () => screen.queryAllByRole('button').filter((b) => b.hasAttribute('aria-expanded')).map((b) => b.textContent);

describe('SideNav: hubs por departamento', () => {
  it('hr_admin: sin Catálogos; Colaboradores y Puestos viven en el hub Recursos Humanos', () => {
    renderNav('hr_admin', { registries: ['vehiculos', 'rh', 'cliente'], path: '/centro-admin/rh' });
    expect(screen.queryByRole('button', { name: /Catálogos/ })).toBeNull();
    // desde per_01 RH también consulta Documentación, que tiene su propio «Colaboradores» (documentos del colaborador)
    const rh = screen.getAllByRole('link', { name: 'Colaboradores' }).find((a) => a.getAttribute('href') === '/centro-admin/rh');
    expect(rh).toBeDefined();
    // la ruta del registro marca como activo el hub de RH y abre solo
    expect(rh).toHaveAttribute('aria-current', 'page');
  });

  it('coord_palas: Catálogos = registros permitidos ∩ permisos (sin Clientes), en el orden del menú', () => {
    renderNav('coord_palas', {
      registries: ['procedimientos', 'servicios', 'proyectos', 'pe', 'fabricantes', 'componentes', 'cliente'],
      path: '/centro-admin/fabricantes',
    });
    // Parques Eólicos (registro `pe`) es el catálogo «Parques» del spec: no debe desaparecer
    expect(catalogLinks()).toEqual(['/centro-admin/pe', '/centro-admin/fabricantes', '/centro-admin/componentes', '/centro-admin/servicios']);
    expect(screen.getByRole('link', { name: 'Componentes' })).toBeInTheDocument();
  });

  it('supervisor no ve el hub Catálogos aunque tenga catalogs:*:read', () => {
    renderNav('supervisor', { registries: ['pe', 'fabricantes', 'componentes', 'cliente', 'servicios'], path: '/centro-admin/pe' });
    expect(mocks.perms.permissions).toContain('catalogs:parques:read');
    expect(screen.queryByRole('button', { name: /Catálogos/ })).toBeNull();
    expect(document.getElementById('nav-hub-cat')).toBeNull();
  });

  it('con rol efectivo direccion no pinta «Mi panel» (aunque el rol real sea TI)', () => {
    renderNav('direccion', { realRoleKey: 'ti_lead', path: '/operaciones/proyectos' });
    expect(screen.queryByRole('link', { name: 'Mi panel' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Proyectos' })).toBeInTheDocument();
    cleanup();
    // y al revés: un director viendo como supervisor sí lo ve
    renderNav('supervisor', { realRoleKey: 'direccion' });
    expect(screen.getByRole('link', { name: 'Mi panel' })).toBeInTheDocument();
  });

  it('repairer y client: no existe el hub Catálogos', () => {
    renderNav('repairer', { registries: [] });
    expect(screen.queryByRole('button', { name: /Catálogos/ })).toBeNull();
    expect(document.getElementById('nav-hub-cat')).toBeNull();
  });

  it('sin rol efectivo (fallo cerrado): solo Mi panel, sin Progreso General ni Portal de Reportes', () => {
    renderNav(null, { registries: [] });
    expect(hubButtons()).toEqual([]);
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Mi panel']);
    expect(screen.queryByRole('link', { name: /Progreso General/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Portal de Reportes/ })).toBeNull();
  });

  it('mientras se consultan los registros no se pinta Catálogos (sin parpadeo)', () => {
    renderNav('ti_lead', { registries: ['rh'], registriesLoading: true });
    expect(screen.queryByRole('button', { name: /Catálogos/ })).toBeNull();
  });

  it('Operaciones: el planner ve inspecciones, LPS y generador; el reparador solo «Mis informes de reparación»', () => {
    const { unmount } = renderNav('planner_palas');
    expect(screen.getByRole('link', { name: /Inspecciones de Palas/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Inspecciones LPS/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Generador WTG/ })).toBeInTheDocument();
    unmount();
    renderNav('repairer');
    expect(screen.queryByRole('link', { name: /Inspecciones de Palas/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Inspecciones LPS/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Portal de Reportes/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Mis informes de reparación' })).toHaveAttribute('href', '/campo/reparaciones');
  });

  it('Dirección (solo inspections:read) ve inspecciones y LPS, pero no el generador', () => {
    renderNav('direccion', { path: '/operaciones/proyectos' }); // con varios hubs, Operaciones se abre por la ruta activa
    expect(screen.getByRole('link', { name: /Inspecciones de Palas/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Inspecciones LPS/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Generador WTG/ })).toBeNull();
  });

  it('el cliente (inspections:read) no ve Inspecciones de Palas ni LPS: son solo del personal', () => {
    renderNav('client');
    expect(screen.queryByRole('link', { name: /Inspecciones de Palas/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Inspecciones LPS/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Progreso General/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Proyectos' })).toBeInTheDocument();
  });

  it('con un solo hub el menú es plano (sin botón de hub)', () => {
    renderNav('client');
    expect(hubButtons()).toEqual([]);
    expect(screen.getByRole('link', { name: /Portal de Reportes/ })).toBeInTheDocument();
  });

  it('el hub de la ruta activa abre solo y el ítem lleva aria-current', () => {
    renderNav('ti_lead', { registries: ['rh'], path: '/hse/cumplimiento' });
    const hse = screen.getByRole('button', { name: /HSE/ });
    expect(hse).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: /Cumplimiento mensual/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /Comercial/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('el hub se colapsa y se abre con su botón (aria-expanded)', () => {
    renderNav('ti_lead', { registries: ['rh'], path: '/hse/cumplimiento' });
    const hse = screen.getByRole('button', { name: /HSE/ });
    fireEvent.click(hse);
    expect(hse).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: /Cumplimiento mensual/ })).toBeNull();
    fireEvent.click(hse);
    expect(screen.getByRole('link', { name: /Cumplimiento mensual/ })).toBeInTheDocument();
  });

  it('Mi panel va primero y el pie trae el Portal de soporte para quien reporta', () => {
    renderNav('supervisor');
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Mi panel');
    expect(screen.getByRole('link', { name: 'Portal de soporte' })).toHaveAttribute('href', '/soporte');
  });

  it('ni el Master Dev ni los desarrolladores ven el Portal de soporte', () => {
    renderNav('ti_lead', { registries: ['rh'] });
    expect(screen.queryByRole('link', { name: 'Portal de soporte' })).toBeNull();
    cleanup();
    renderNav('ti_dev');
    expect(screen.queryByRole('link', { name: 'Portal de soporte' })).toBeNull();
  });

  it('el cliente no ve el Portal de soporte (la base no le deja crear tickets)', () => {
    renderNav('client');
    expect(screen.queryByRole('link', { name: 'Portal de soporte' })).toBeNull();
  });
});
