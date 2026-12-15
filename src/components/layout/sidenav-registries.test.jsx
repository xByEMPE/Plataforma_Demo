import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import SideNav from './SideNav';

const mocks = vi.hoisted(() => ({ perms: {} }));
vi.mock('@/hooks/useRolePermissions', () => ({ useRolePermissions: () => mocks.perms }));


const base = { registriesLoading: false, registries: [], isAdmin: () => false };
const renderNav = (perms, path = '/centro-admin/rh') => {
  mocks.perms = { ...base, ...perms };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SideNav />
    </MemoryRouter>,
  );
};
const linksOf = (id) => {
  const list = document.getElementById(id);
  return list && list.tagName === 'UL' ? within(list).getAllByRole('link').map((a) => a.getAttribute('href')) : [];
};
const adminLinks = () => linksOf('nav-admin');
const opsLinks = () => linksOf('nav-operations');
const ADMINISTRATIVE = ['procedimientos', 'servicios', 'proyectos', 'pe', 'fabricantes', 'componentes', 'materiales'];

describe('SideNav: Centro Administrativo según my_registry_access', () => {
  it('hr: solo cliente, R.H. y vehículos, en el orden del menú', () => {
    renderNav({ registries: ['vehiculos', 'rh', 'cliente'], isAdmin: () => true });
    expect(screen.getByRole('button', { name: /Centro Administrativo/ })).toBeInTheDocument();
    expect(adminLinks()).toEqual(['/centro-admin/cliente', '/centro-admin/rh', '/centro-admin/vehiculos']);
  });

  it('administrative: 6 registros, incluido «Componentes»; «Proyectos» ya no está aquí', () => {
    renderNav({ registries: ADMINISTRATIVE, isAdmin: () => true }, '/centro-admin/pe');
    expect(adminLinks()).toEqual([
      '/centro-admin/pe', '/centro-admin/fabricantes', '/centro-admin/componentes', '/centro-admin/materiales',
      '/centro-admin/servicios', '/centro-admin/procedimientos',
    ]);
    expect(screen.getByRole('link', { name: 'Componentes' })).toBeInTheDocument();
  });

  it('technician y client: el bloque Centro Administrativo no existe (ni encabezado ni acordeón)', () => {
    renderNav({ registries: [] }, '/');
    expect(screen.queryByRole('button', { name: /Centro Administrativo/ })).toBeNull();
    expect(document.getElementById('nav-admin')).toBeNull();
    expect(screen.getByRole('button', { name: /Centro de Operaciones/ })).toBeInTheDocument();
  });

  it('management sin sub-rol (la base no lo permite; fallo cerrado): sin bloque', () => {
    renderNav({ registries: [], isAdmin: () => true }, '/');
    expect(screen.queryByRole('button', { name: /Centro Administrativo/ })).toBeNull();
  });

  it('mientras se consulta: no se pinta el bloque (sin parpadeo de registros que luego desaparezcan)', () => {
    renderNav({ registries: ['rh'], registriesLoading: true, isAdmin: () => true });
    expect(screen.queryByRole('button', { name: /Centro Administrativo/ })).toBeNull();
  });

  it('Centro de Operaciones: gerencia ve las inspecciones y el generador; technician no', () => {
    const { unmount } = renderNav({ isAdmin: () => true }, '/');
    expect(screen.getByRole('link', { name: 'Inspecciones de Palas' })).toHaveAttribute('href', '/progress');
    expect(screen.getByRole('link', { name: 'Proyectos Inspección de Palas' })).toHaveAttribute('href', '/projects');
    expect(screen.getByRole('link', { name: /Inspecciones LPS/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Generador WTG/ })).toBeInTheDocument();
    unmount();
    renderNav({ isAdmin: () => false }, '/');
    expect(screen.getByRole('link', { name: 'Inspecciones de Palas' })).toHaveAttribute('href', '/progress');
    expect(screen.queryByRole('link', { name: 'Proyectos Inspección de Palas' })).toBeNull();
    expect(screen.getByRole('link', { name: /Portal de Reportes/ })).toBeInTheDocument();
  });

  it('administrative: «Proyectos» va en Operaciones, justo después del Panel principal', () => {
    renderNav({ registries: ADMINISTRATIVE, isAdmin: () => true }, '/');
    expect(opsLinks()).toEqual([
      '/', '/operaciones/proyectos', '/operaciones/consumo-materiales', '/progress', '/reports-portal', '/projects',
      '/capture', '/wtg-generator',
    ]);
    expect(screen.getByRole('link', { name: 'Proyectos' })).toHaveAttribute('href', '/operaciones/proyectos');
    expect(screen.getByRole('link', { name: 'Consumo de materiales' })).toHaveAttribute(
      'href', '/operaciones/consumo-materiales',
    );
  });

  it('sin el permiso «proyectos» (hr) o mientras se consulta: no aparece «Proyectos»', () => {
    const { unmount } = renderNav({ registries: ['cliente', 'rh', 'vehiculos'], isAdmin: () => true }, '/');
    expect(opsLinks()).not.toContain('/operaciones/proyectos');
    expect(opsLinks()).not.toContain('/operaciones/consumo-materiales');
    unmount();
    renderNav({ registries: ADMINISTRATIVE, registriesLoading: true, isAdmin: () => true }, '/');
    expect(opsLinks()).not.toContain('/operaciones/proyectos');
    expect(opsLinks()).not.toContain('/operaciones/consumo-materiales');
  });
});
