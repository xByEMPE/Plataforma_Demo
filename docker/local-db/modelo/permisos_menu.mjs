// Permisos de menú (módulo `menu`, etapa 1 de correcciones del portal, 2026-12-20): solo deciden qué secciones ve
// cada rol en el menú y qué rutas abre; no los usa la RLS. Fuente única para la propuesta SQL que los da en la base y
// para las pruebas del front. No toca permisos_por_rol.mjs (la prueba de base 19 depende de esa lista tal cual).

import { permissionsFor } from './permisos_por_rol.mjs';

const freezeLists = (record) => Object.freeze(Object.fromEntries(Object.entries(record).map(([k, v]) => [k, Object.freeze([...v])])));

/** Permiso de menú → roles que lo tienen. */
export const MENU_GRANTS = freezeLists({
  'menu:projects': [
    'ti_lead', 'ti_dev', 'direccion', 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas', 'comercial',
    'gestor_doc', 'hr_admin', 'client',
  ],
  'menu:reports_portal': [
    'ti_lead', 'ti_dev', 'direccion', 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas', 'comercial', 'client',
  ],
  'menu:wtg_generator': ['ti_lead', 'ti_dev', 'planner_palas'],
  'menu:catalogs': ['ti_lead', 'ti_dev', 'planner_palas', 'planner_mtto', 'coord_palas', 'quality', 'almacen'],
  'menu:my_repair_reports': ['repairer', 'auxiliar'],
});

/** Rol → permisos de datos que la etapa 1 le quita (el único: Calidad ya no captura reparaciones). */
export const MENU_REVOKES = freezeLists({
  quality: ['repairs:capture'],
});

/**
 * Permisos de un rol tras la etapa 1: los validados (permisos_por_rol.mjs) menos los revocados, más sus permisos de
 * menú. Rol desconocido o vacío → [].
 * @param {string} roleKey
 * @returns {string[]}
 */
export const menuPermissionsFor = (roleKey) => {
  const base = permissionsFor(roleKey);
  if (!base.length) return [];
  const revoked = MENU_REVOKES[roleKey] ?? [];
  const menu = Object.keys(MENU_GRANTS).filter((perm) => MENU_GRANTS[perm].includes(roleKey));
  return [...base.filter((p) => !revoked.includes(p)), ...menu];
};
