import { describe, it, expect } from 'vitest';
import { ROLE_KEYS } from '@/lib/permissions/catalog';
import { ADMIN_REGISTRIES } from '@/config/adminRegistries';
// Permisos de cada rol tal como los entrega la base con my_permissions() tras la etapa 1: los validados más los de menú
import { menuPermissionsFor } from '../../docker/local-db/modelo/permisos_menu.mjs';
import { getVisibleHubs, homePathFor, showsMyPanel } from './navigation';

const hubsFor = (roleKey, registryIds = []) => getVisibleHubs({ permissions: menuPermissionsFor(roleKey), roleKey, registryIds });
const hubIds = (roleKey, registryIds) => hubsFor(roleKey, registryIds).map((h) => h.id);
const itemTos = (roleKey, registryIds) => hubsFor(roleKey, registryIds).flatMap((h) => h.items.map((i) => i.to));
const opsTos = (ctx) => (getVisibleHubs(ctx).find((h) => h.id === 'ops')?.items ?? []).map((i) => i.to);
const ALL_REGISTRIES = ADMIN_REGISTRIES.map((r) => r.id);

describe('getVisibleHubs', () => {
  it('sin permisos ni rol: no hay ninguna sección (falla cerrado; Mi panel vive fuera de los hubs)', () => {
    expect(getVisibleHubs({ permissions: [], roleKey: null, registryIds: [] })).toEqual([]);
  });

  it('cliente ve solo Operaciones (proyectos, reparaciones publicadas y portal de reportes)', () => {
    expect(hubIds('client')).toEqual(['ops']);
    expect(itemTos('client')).toEqual(['/operaciones/proyectos', '/operaciones/revision', '/reports-portal']);
  });

  it('ti_lead ve los 7 hubs en el orden del spec (Tickets y Auditoría viven en el menú del usuario, ya no hay hub TI)', () => {
    const registryIds = ['fabricantes', 'componentes', 'cliente', 'materiales', 'rh', 'servicios'];
    expect(hubIds('ti_lead', registryIds)).toEqual(['ops', 'com', 'doc', 'cal', 'hse', 'rh', 'cat']);
  });

  it('un hub sin ítems permitidos no aparece (Catálogos sin registros)', () => {
    expect(hubIds('ti_lead', [])).not.toContain('cat');
  });

  it('Catálogos = registros permitidos ∩ permiso del rol (coord_palas no ve clientes)', () => {
    const registryIds = ['fabricantes', 'materiales', 'cliente'];
    const cat = hubsFor('coord_palas', registryIds).find((h) => h.id === 'cat');
    expect(cat.items.map((i) => i.to)).toEqual(['/centro-admin/fabricantes', '/centro-admin/materiales']);
  });

  it('Parques Eólicos (pe) aparece en Catálogos para quien tiene el menú de catálogos y el permiso de parques', () => {
    const tos = (role) => (hubsFor(role, ['pe']).find((h) => h.id === 'cat')?.items ?? []).map((i) => i.to);
    ['ti_lead', 'planner_palas', 'planner_mtto', 'coord_palas'].forEach((r) => expect(tos(r)).toEqual(['/centro-admin/pe']));
    ['supervisor', 'comercial', 'hse', 'client', 'quality'].forEach((r) => expect(tos(r)).toEqual([]));
  });

  it('sin menu:catalogs no hay hub Catálogos aunque tenga catalogs:*:read', () => {
    const permissions = ['catalogs:fabricantes:read', 'catalogs:parques:read'];
    const ids = getVisibleHubs({ permissions, roleKey: 'supervisor', registryIds: ['pe', 'fabricantes'] }).map((h) => h.id);
    expect(ids).not.toContain('cat');
    const withMenu = getVisibleHubs({ permissions: [...permissions, 'menu:catalogs'], roleKey: 'supervisor', registryIds: ['pe', 'fabricantes'] });
    expect(withMenu.map((h) => h.id)).toContain('cat');
  });

  it('Recursos Humanos ya no está en Catálogos: vive en su propio hub', () => {
    const registryIds = ['fabricantes', 'componentes', 'cliente', 'materiales', 'rh', 'servicios'];
    const cat = hubsFor('ti_lead', registryIds).find((h) => h.id === 'cat');
    expect(cat.items.map((i) => i.to)).not.toContain('/centro-admin/rh');
    const rh = hubsFor('ti_lead', registryIds).find((h) => h.id === 'rh');
    expect(rh.items[0]).toMatchObject({ label: 'Colaboradores', to: '/centro-admin/rh' });
  });

  it('RH → Colaboradores solo aparece si la base le da acceso al registro de RH', () => {
    const rhTos = (registryIds) => (hubsFor('hr_admin', registryIds).find((h) => h.id === 'rh')?.items ?? []).map((i) => i.to);
    expect(rhTos(['rh'])).toContain('/centro-admin/rh');
    expect(rhTos([])).not.toContain('/centro-admin/rh');
    expect(rhTos([])).toContain('/rh/capacitaciones');
  });

  it('hr_admin no tiene hub Catálogos', () => {
    expect(hubIds('hr_admin', ['rh', 'cliente', 'vehiculos'])).not.toContain('cat');
  });

  it('ya no hay hub TI: nadie ve /ti/tickets, /ti/aprobaciones ni /dev/auditoria en el menú lateral', () => {
    for (const role of ['ti_lead', 'ti_dev']) {
      for (const to of ['/ti/tickets', '/ti/aprobaciones', '/dev/auditoria']) expect(itemTos(role)).not.toContain(to);
    }
  });

  it('todo hub visible de un rol conocido tiene ítems (ninguno queda vacío)', () => {
    for (const k of ROLE_KEYS) hubsFor(k, ['rh']).forEach((h) => expect(h.items.length).toBeGreaterThan(0));
  });
});

describe('getVisibleHubs: inspecciones con dron, LPS y generador por permiso (ya no por rol heredado)', () => {
  it('Inspecciones de Palas e Inspecciones LPS: personal con inspections:read', () => {
    const tos = opsTos({ permissions: ['inspections:read'], roleKey: 'direccion' });
    expect(tos).toEqual(expect.arrayContaining(['/projects', '/capture']));
    expect(tos).not.toContain('/wtg-generator'); // solo consulta: sin generador
  });

  it('el cliente no ve Inspecciones de Palas ni LPS aunque tenga inspections:read (solo personal)', () => {
    const tos = opsTos({ permissions: ['inspections:read', 'inspections:write'], roleKey: 'client' });
    expect(tos).not.toContain('/projects');
    expect(tos).not.toContain('/capture');
  });

  it('sin inspections:read, el personal no las ve', () => {
    const tos = opsTos({ permissions: ['projects:read'], roleKey: 'repairer' });
    expect(tos).not.toContain('/projects');
    expect(tos).not.toContain('/capture');
  });

  it('Generador WTG: menu:wtg_generator (inspections:write ya no basta)', () => {
    expect(opsTos({ permissions: ['menu:wtg_generator'], roleKey: 'supervisor' })).toContain('/wtg-generator');
    expect(opsTos({ permissions: ['inspections:write'], roleKey: 'supervisor' })).not.toContain('/wtg-generator');
  });

  it('Portal de Reportes: solo con menu:reports_portal (ya no lo ve toda cuenta con sesión)', () => {
    expect(opsTos({ permissions: ['menu:reports_portal'], roleKey: 'supervisor' })).toContain('/reports-portal');
    for (const ctx of [{ permissions: [], roleKey: 'repairer' }, { permissions: ['hse:read'], roleKey: 'hse' }]) {
      expect(opsTos(ctx)).not.toContain('/reports-portal');
    }
  });

  it('con los permisos de la base: planner ve inspecciones, LPS y generador; el reparador solo sus informes', () => {
    expect(itemTos('planner_palas')).toEqual(expect.arrayContaining(['/projects', '/capture', '/wtg-generator']));
    expect(itemTos('repairer')).toEqual(['/campo/reparaciones']);
  });
});

describe('menú por rol (etapa 1)', () => {
  const visibleHubs = (role) => getVisibleHubs({ permissions: menuPermissionsFor(role), roleKey: role, registryIds: ALL_REGISTRIES });
  const ids = (role) => visibleHubs(role).flatMap((h) => h.items.map((i) => i.id));
  const itemOf = (role, id) => visibleHubs(role).flatMap((h) => h.items).find((i) => i.id === id);

  it.each([
    ['supervisor', { has: ['proyectos', 'reports-portal'], not: ['wtg', 'progress'], noHub: ['cat'] }],
    ['quality', { has: ['calrep', 'calkpi'], not: ['proyectos', 'reports-portal', 'progress', 'campo', 'revision'] }],
    ['hse', { onlyHubs: ['hse'] }],
    ['hse_aux', { onlyHubs: ['hse'] }],
    ['coord_palas', { has: ['proyectos', 'calrep'], not: ['wtg', 'campo', 'revision', 'calkpi'] }],
    ['direccion', { has: ['proyectos', 'reports-portal'] }],
    ['hr_admin', { has: ['proyectos'], not: ['reports-portal'] }],
    ['gestor_doc', { has: ['proyectos'], not: ['reports-portal'] }],
    ['almacen', { not: ['proyectos', 'reports-portal', 'progress'] }],
    ['repairer', { has: ['campo'], not: ['proyectos', 'progress', 'revision', 'reports-portal'] }],
    ['auxiliar', { has: ['campo'], not: ['proyectos', 'progress'] }],
    ['client', { has: ['proyectos', 'reports-portal', 'revision'], not: ['insp', 'capture'] }],
  ])('%s ve su menú', (role, rule) => {
    const visible = ids(role);
    const hubs = visibleHubs(role).map((h) => h.id);
    (rule.has ?? []).forEach((id) => expect(visible, `${role} debería ver ${id}`).toContain(id));
    (rule.not ?? []).forEach((id) => expect(visible, `${role} no debería ver ${id}`).not.toContain(id));
    (rule.noHub ?? []).forEach((id) => expect(hubs, `${role} no debería ver el hub ${id}`).not.toContain(id));
    if (rule.onlyHubs) expect(hubs).toEqual(rule.onlyHubs);
  });

  it('ningún rol ve Progreso General', () => {
    ROLE_KEYS.forEach((r) => expect(ids(r)).not.toContain('progress'));
  });

  it('el ítem campo siempre se llama «Mis informes de reparación»', () => {
    for (const role of ['repairer', 'auxiliar']) expect(itemOf(role, 'campo')?.label).toBe('Mis informes de reparación');
    const anyRole = getVisibleHubs({ permissions: ['menu:my_repair_reports'], roleKey: 'ti_lead' })
      .flatMap((h) => h.items).find((i) => i.id === 'campo');
    expect(anyRole?.label).toBe('Mis informes de reparación');
  });

  it('el ítem revision solo lo ve el cliente y se llama «Reparaciones publicadas»', () => {
    ROLE_KEYS.filter((r) => r !== 'client').forEach((r) => expect(ids(r)).not.toContain('revision'));
    expect(itemOf('client', 'revision')?.label).toBe('Reparaciones publicadas');
    // aunque otro rol tenga el permiso de lectura, el ítem es solo del cliente
    expect(opsTos({ permissions: ['repair_reviews:read_published'], roleKey: 'hse' })).not.toContain('/operaciones/revision');
  });

  it('ni el gestor documental ni RH (ni nadie) ven «Pendientes de carga»', () => {
    for (const role of ['gestor_doc', 'hr_admin', ...ROLE_KEYS]) {
      const items = visibleHubs(role).flatMap((h) => h.items);
      expect(items.map((i) => i.label), role).not.toContain('Pendientes de carga');
      expect(items.map((i) => i.to), role).not.toContain('/documentacion/pendientes');
    }
    expect(ids('gestor_doc')).toEqual(expect.arrayContaining(['docveh', 'doccol', 'drive']));
  });

  it('Vehículos de Documentación ya no se abre con vehicles:read (HSE no lo ve)', () => {
    expect(ids('hse')).not.toContain('docveh');
    expect(ids('gestor_doc')).toContain('docveh');
  });

  it('homePathFor y showsMyPanel', () => {
    expect(homePathFor('direccion')).toBe('/operaciones/proyectos');
    expect(homePathFor('supervisor')).toBe('/');
    expect(homePathFor(null)).toBe('/');
    expect(showsMyPanel('direccion')).toBe(false);
    expect(showsMyPanel('supervisor')).toBe(true);
    expect(showsMyPanel(null)).toBe(true);
  });
});
