import { describe, it, expect } from 'vitest';
import * as catalog from './catalog';
import { ROLE_KEYS, ROLE_LABELS, SECTION_PERMISSIONS, TI_ROLE_KEYS, can, roleCategoryFor } from './catalog';
// Los permisos por rol ya no viven en la app (los da la base con my_permissions()): la lista validada está junto a las
// semillas de la base y aquí solo sirve para comprobar que el menú abre lo que la matriz del mockup espera.
import { permissionsFor } from '../../../docker/local-db/modelo/permisos_por_rol.mjs';
// Lo que la base entrega tras la etapa 1 de correcciones: los validados + permisos de menú (menu:*), sin repairs:capture a Calidad
import { menuPermissionsFor } from '../../../docker/local-db/modelo/permisos_menu.mjs';

// Matriz `A` de docs/mockups/2026-12-10/SideNav.dc.html (ids de rol del mockup), con los permisos validados por
// Operaciones y Enrique (per_01, 16-dic-2026): revisión (+reparador, −ti_dev), Documentación (+rh), Capacitación
// (+gestor_doc, −reparador, −auxiliar), Servicios (+coord_palas) y Materiales (+planner_mtto). Etapa 1 (2026-12-20):
// Proyectos, Portal de Reportes, Generador WTG, Catálogos y «Mis informes» salen de los permisos de menú; Revisión =
// lo publicado; Reportes de Calidad = quien aprueba revisiones; Vehículos de Documentación = documents:read.
const all = ['ti_lider', 'ti_dev'];
const menuProjects = [...all, 'direccion', 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas', 'comercial', 'gestor_doc', 'rh', 'cliente'];
// Roles de base_03 (no están en el mockup): Dirección consulta casi todo; Auxiliar de seguridad ve lo de HSE; Almacén, materiales
const dir = 'direccion';
const hseRoles = ['hse', 'hse_aux', dir];
const catOps = [...all, 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas'];
const inspRead = [...all, 'planner_palas', 'supervisor', 'coord_palas', 'cliente', dir];
const A = {
  proyectos: menuProjects,
  reportsPortal: [...all, dir, 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas', 'comercial', 'cliente'],
  gantt: [...all, 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas', 'comercial', dir],
  reportes: [...all, 'planner_palas', 'planner_mtto', dir],
  // lo publicado (el menú, además, solo se lo muestra al cliente: clientOnly)
  revision: ['ti_lider', 'coord_palas', 'reparador', 'cliente', 'hse', 'hse_aux'],
  insp: inspRead,
  // Inspecciones LPS: el mismo permiso que las inspecciones (el menú, además, se la oculta al cliente: staffOnly)
  capture: inspRead,
  wtg: [...all, 'planner_palas'],
  campo: ['reparador', 'auxiliar'],
  aprob: [...all, 'comercial'],
  // «Pendientes de carga» (docpend) se retiró en la etapa 1b: su contenido vive en Mi panel del gestor documental
  docveh: [...all, 'gestor_doc', 'rh', dir], doccol: [...all, 'gestor_doc', 'rh', dir],
  drive: [...all, 'gestor_doc', 'rh', dir],
  calrep: ['ti_lider', 'planner_palas', 'coord_palas', 'calidad'],
  calkpi: [...all, 'calidad', dir], calctrl: [...all, 'calidad', dir], caldoc: [...all, 'calidad', dir],
  calenc: [...all, 'calidad', dir],
  hsecum: [...all, ...hseRoles], hsecal: [...all, ...hseRoles], hseveh: [...all, ...hseRoles], hseext: [...all, ...hseRoles],
  hsekit: [...all, ...hseRoles], hsecan: [...all, ...hseRoles], hsedoc: [...all, ...hseRoles],
  rhcol: [...all, 'rh', dir], rhcap: [...all, 'rh', 'gestor_doc', dir], rhveh: [...all, 'rh', dir],
  parques: catOps, fabricantes: catOps, componentes: catOps,
  clientes: [...all, 'planner_palas', 'planner_mtto', 'supervisor'],
  servicios: [...all, 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas'],
  materiales: [...all, 'planner_palas', 'planner_mtto', 'coord_palas', 'calidad', 'almacen'],
  catalogos: [...all, 'planner_palas', 'planner_mtto', 'coord_palas', 'calidad', 'almacen'],
  tickets: all, aprobaciones: ['ti_lider'], auditoria: all,
};
// ids de rol del mockup → claves del spec
const MOCK_TO_KEY = { ti_lider: 'ti_lead', calidad: 'quality', rh: 'hr_admin', reparador: 'repairer', cliente: 'client' };
const keyOf = (mockRole) => MOCK_TO_KEY[mockRole] ?? mockRole;

describe('catálogo de roles y secciones', () => {
  it('hay 17 roles (los 14 de base_01 y los 3 de base_03), cada uno con su etiqueta', () => {
    expect(ROLE_KEYS).toHaveLength(17);
    ROLE_KEYS.forEach((k) => expect(ROLE_LABELS[k]).toBeTruthy());
  });

  it('matriz: con los permisos que da la base a cada uno de los 17 roles, las secciones visibles son exactamente las de la constante A', () => {
    for (const roleKey of ROLE_KEYS) {
      const perms = menuPermissionsFor(roleKey);
      const expected = Object.keys(A).filter((id) => A[id].map(keyOf).includes(roleKey)).sort();
      const actual = Object.keys(SECTION_PERMISSIONS).filter((id) => can(perms, SECTION_PERMISSIONS[id])).sort();
      expect({ roleKey, sections: actual }).toEqual({ roleKey, sections: expected });
    }
  });

  it('Inspecciones LPS se abre por permiso de inspecciones; el Generador WTG, por su permiso de menú', () => {
    expect(SECTION_PERMISSIONS.capture).toBe('inspections:read');
    expect(SECTION_PERMISSIONS.wtg).toBe('menu:wtg_generator');
  });

  it('el respaldo de permisos por rol ya no está en la app (los da la base)', () => {
    for (const gone of ['permissionsFor', 'roleKeyFor', 'legacyRoleFor', 'BASE_PERMISSIONS', 'ROLE_PERMISSIONS', 'LEGACY_BY_KEY']) {
      expect(catalog).not.toHaveProperty(gone);
    }
  });

  it('ya no hay sección «Pendientes de carga» (docpend)', () => {
    expect(SECTION_PERMISSIONS).not.toHaveProperty('docpend');
  });

  it('TI = Master Dev y desarrolladores', () => {
    expect([...TI_ROLE_KEYS]).toEqual(['ti_lead', 'ti_dev']);
  });

  it('categoría junto al rol: Administrativo, Gerencia o ninguna', () => {
    expect(roleCategoryFor('planner_palas')).toBe('Administrativo');
    expect(roleCategoryFor('hr_admin')).toBe('Gerencia');
    expect(roleCategoryFor('hse')).toBeNull();
    expect(roleCategoryFor(null)).toBeNull();
  });

  it('can acepta una lista (cualquiera) y rechaza vacíos', () => {
    expect(can(['a:b'], ['x:y', 'a:b'])).toBe(true);
    expect(can(['a:b'], 'x:y')).toBe(false);
    expect(can([], 'a:b')).toBe(false);
    expect(can(['a:b'], undefined)).toBe(false);
  });
});

describe('permisos de menú (docker/local-db/modelo/permisos_menu.mjs, etapa 1)', () => {
  it('lo único que se quita es repairs:capture a Calidad; el resto de permisos de datos se conserva', () => {
    for (const roleKey of ROLE_KEYS) {
      const removed = permissionsFor(roleKey).filter((p) => !menuPermissionsFor(roleKey).includes(p));
      expect({ roleKey, removed }).toEqual({ roleKey, removed: roleKey === 'quality' ? ['repairs:capture'] : [] });
    }
  });

  it('lo único que se agrega son permisos menu:* y siguen el formato modulo:accion', () => {
    for (const roleKey of ROLE_KEYS) {
      const added = menuPermissionsFor(roleKey).filter((p) => !permissionsFor(roleKey).includes(p));
      added.forEach((p) => expect(p).toMatch(/^menu:[a-z_]+$/));
    }
  });

  it('un rol desconocido o vacío no recibe permisos de menú', () => {
    expect(menuPermissionsFor(null)).toEqual([]);
    expect(menuPermissionsFor('no_existe')).toEqual([]);
  });
});

describe('permisos validados por rol (docker/local-db/modelo/permisos_por_rol.mjs, la misma lista que role_permissions)', () => {
  it('permissionsFor(null) o un rol desconocido → []', () => {
    expect(permissionsFor(null)).toEqual([]);
    expect(permissionsFor('no_existe')).toEqual([]);
  });

  it('ti_dev tiene los mismos permisos que ti_lead salvo aprobar cambios, la revisión de reparaciones (per_01) y eliminar usuarios (per_05)', () => {
    const lead = permissionsFor('ti_lead');
    const dev = permissionsFor('ti_dev');
    expect(lead.filter((p) => !dev.includes(p))).toEqual(['repair_reviews:approve', 'repair_reviews:read_published', 'changes:approve', 'users:delete']);
    expect(dev.filter((p) => !lead.includes(p))).toEqual([]);
  });

  it('todos los permisos tienen formato modulo:accion', () => {
    ROLE_KEYS.flatMap(permissionsFor).forEach((p) => expect(p).toMatch(/^[a-z_]+(:[a-z_]+)+$/));
  });

  it('todos reportan problemas (tickets:report) menos el cliente; solo TI atiende (tickets:manage)', () => {
    ROLE_KEYS.forEach((r) => {
      expect(can(permissionsFor(r), 'tickets:report')).toBe(r !== 'client');
      expect(can(permissionsFor(r), 'tickets:manage')).toBe(r === 'ti_lead' || r === 'ti_dev');
    });
  });
});
