# Sección «Proyectos» en Operaciones — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mover «Proyectos» del Centro Administrativo al Centro de Operaciones (página vacía, solo visual) y renombrar «Progreso General» e «Inspecciones de Palas».

**Architecture:** El registro `proyectos` sigue en `ADMIN_REGISTRIES` (paridad con la base) con `hub: 'operations'`; el Centro Administrativo lo excluye y el menú de Operaciones lo muestra si `my_registry_access` lo incluye. La ruta nueva usa `RegistryGuard`.

**Tech Stack:** React + Vite (JSX), react-router, Vitest + Testing Library, i18n con `tx()` + `literals.en.json` y `t()` + `locales/*/common.json`.

**Spec:** `docs/superpowers/specs/2026-12-09-operaciones-proyectos-design.md`

## Global Constraints
- Sin llamadas a Supabase en la página nueva; sin migraciones.
- Ruta nueva: `/operaciones/proyectos`. Permiso: registro `proyectos`.
- Textos en español vía `tx()`; cada literal nuevo con su traducción en `src/i18n/literals.en.json`.
- Etiquetas exactas: «Proyectos», «Inspecciones de Palas» (`/progress`), «Proyectos Inspección de Palas» (`/projects`).
- Trabajar en la rama `feat/operaciones-proyectos`. **No hacer commit ni push sin que el usuario lo pida.**
- Verificación final: `npm run lint && npm run test -- --run && npm run build`.

## Review Focus
1. Usuario `administrative` que abre `/centro-admin/proyectos` (marcador viejo) → llega a `/operaciones/proyectos`, no a un aviso de «sin acceso».
2. Usuario sin `proyectos` (hr, technician) que abre `/operaciones/proyectos` → aviso y redirección, nunca la página.
3. `administrative` cuyo único registro fuera `proyectos` → el bloque Centro Administrativo no aparece vacío.
4. Mientras `registriesLoading` → el elemento «Proyectos» no parpadea en el menú.
5. Technician sigue viendo «Inspecciones de Palas» (`/progress`) pero no «Proyectos Inspección de Palas».

---

### Task 1: Catálogo — `hub: 'operations'`

**Files:**
- Modify: `src/config/adminRegistries.js:457` y `:486-498`
- Test: `src/lib/rbac.test.js`

**Interfaces:**
- Produces: entrada `{ id: 'proyectos', label: 'Proyectos', icon: FolderKanban, columns: DEFAULT_COLUMNS, hub: 'operations', path: '/operaciones/proyectos' }`; `getVisibleRegistries(ids)` y `getLandingRegistry(ids)` excluyen `hub === 'operations'`; nueva `getOperationsRegistries(ids): AdminRegistry[]` (solo `hub === 'operations'` permitidos). `findAdminRegistry` sin cambios.

- [ ] **Step 1:** En `rbac.test.js`, quitar `'proyectos'` de los esperados de `administrative` y `dev` en el `it.each` (paridad de ids de la base intacta) y añadir:
```js
it('«proyectos» vive en Operaciones: fuera del Centro Administrativo', () => {
  expect(findAdminRegistry('proyectos')?.path).toBe('/operaciones/proyectos');
  expect(getOperationsRegistries(ACCESS.administrative).map((r) => r.id)).toEqual(['proyectos']);
  expect(getOperationsRegistries(ACCESS.hr)).toEqual([]);
  expect(getVisibleRegistries(['proyectos'])).toEqual([]);
  expect(getLandingRegistry(['proyectos'])).toBeNull();
});
```
- [ ] **Step 2:** `npx vitest run src/lib/rbac.test.js` → FAIL.
- [ ] **Step 3:** Implementar en `adminRegistries.js` (documentar `hub`/`path` en el typedef `AdminRegistry`).
- [ ] **Step 4:** `npx vitest run src/lib/rbac.test.js` → PASS.

### Task 2: Ruta y página `/operaciones/proyectos`

**Files:**
- Create: `src/pages/operations/OperationsProjectsPage.jsx`
- Create: `src/pages/operations/operations-projects-page.test.jsx`
- Modify: `src/App.jsx` (ruta nueva + redirección), `src/lib/utils.js:17-31` (`'/operaciones'` en `ADMIN_OPERATIONAL_ROUTES`), `src/lib/rbac.test.js:65-69` (añadir `'/operaciones'` a `RUTAS_ADMIN_ANTES`), `src/i18n/new-modules-i18n.test.js` (añadir la página a `FILES`), `src/i18n/literals.en.json`

**Interfaces:**
- Consumes: `findAdminRegistry('proyectos').path` (Task 1).
- Produces: `export default OperationsProjectsPage` (sin props).

- [ ] **Step 1:** Test de la página: renderiza `heading` de nivel 1 «Proyectos» y el texto del estado vacío; `vi.mock('@/lib/supabase')` con `from` espía y `expect(from).not.toHaveBeenCalled()`.
- [ ] **Step 2:** Ejecutar → FAIL (módulo no existe).
- [ ] **Step 3:** Página con `PageHeader` (`icon={<FolderKanban size={24} />}`, `overline={tx('Centro de Operaciones')}`, `title={tx('Proyectos')}`, `description={tx('Mantenimiento, reparación de palas y demás servicios en campo.')}`) dentro de `Reveal`/`BentoCard`, y `EmptyState` con `tx('Aún no hay proyectos para mostrar.')`. Contenedor como `ProjectProgressPage` (`mx-auto max-w-7xl space-y-6 p-4 sm:p-8`). Traducciones: «Mantenimiento, reparación de palas y demás servicios en campo.» → `Maintenance, blade repair and other field services.`; «Aún no hay proyectos para mostrar.» → `No projects to show yet.`
- [ ] **Step 4:** En `App.jsx`: ruta `/operaciones/proyectos` = `RoleGuard` → `<RegistryGuard registryId="proyectos"><OperationsProjectsPage /></RegistryGuard>`; ruta `/centro-admin/proyectos` (declarada antes de `/centro-admin/:registryId`) = `<Navigate to="/operaciones/proyectos" replace />`. Añadir `'/operaciones'` a rutas y a la prueba de paridad.
- [ ] **Step 5:** `npx vitest run src/pages/operations src/lib/rbac.test.js src/i18n` → PASS.

### Task 3: Menú lateral y renombres

**Files:**
- Modify: `src/components/layout/SideNav.jsx:12-19,58-63,89-96`
- Modify: `src/pages/GeneralProgressPage.jsx:575,585`, `src/pages/ProjectsPage.jsx:786,798`, `src/locales/{es,en}/common.json` (`progress.title`, `progress.titleFull`, `projects.title`)
- Modify: `src/i18n/literals.en.json`, `src/i18n/new-modules-i18n.test.js:73`
- Test: `src/components/layout/sidenav-registries.test.jsx`

**Interfaces:**
- Consumes: `getOperationsRegistries(registries)` (Task 1).

- [ ] **Step 1:** Ajustar/añadir tests en `sidenav-registries.test.jsx`:
  - administrative (`isAdmin: () => true`, registries de `ACCESS.administrative`): `adminLinks()` sin `/centro-admin/proyectos`; hrefs del bloque `nav-operations` = `['/', '/operaciones/proyectos', '/progress', '/reports-portal', '/projects', '/capture', '/wtg-generator']`.
  - hr (`registries: ['cliente','rh','vehiculos']`): sin enlace `/operaciones/proyectos`.
  - `registriesLoading: true`: sin enlace `/operaciones/proyectos`.
  - Gerencia: enlaces con nombre exacto «Inspecciones de Palas» (`/progress`) y «Proyectos Inspección de Palas» (`/projects`); technician: ve «Inspecciones de Palas», no «Proyectos Inspección de Palas». Reemplaza las aserciones de las líneas 62-71.
- [ ] **Step 2:** Ejecutar → FAIL.
- [ ] **Step 3:** `SideNav`: `/progress` → «Inspecciones de Palas»; `/projects` → «Proyectos Inspección de Palas»; insertar tras «Panel principal» los registros de `getOperationsRegistries(registriesLoading ? [] : registries)` como `{ to: r.path, label: r.label, icon: r.icon }`. Literales: «Proyectos Inspección de Palas» → `Blade Inspection Projects`; en `FROM_CONSTANTS` cambiar `'Progreso General'` por `'Proyectos Inspección de Palas'`. Locales: `progress.title`/`titleFull` = «Inspecciones de Palas» / `Blade Inspections`; `projects.title` = «Proyectos Inspección de Palas» / `Blade Inspection Projects`. Actualizar el comentario de `formKit.jsx:24`.
- [ ] **Step 4:** `npm run lint && npm run test -- --run && npm run build` → todo en verde.
