# Front-end por rol — Plan de implementación

> **Para agentes:** REQUIRED SUB-SKILL: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan checkbox (`- [ ]`).

**Objetivo:** construir la navegación, los paneles y las secciones de cada rol con datos de ejemplo, listos para conectarse a Supabase conforme avancen las fases de BD.

**Arquitectura:** permisos `modulo:accion` resueltos en el front desde un catálogo temporal (espejo de la matriz §3 del plan maestro), consumidos por `usePermissions()`; menú y rutas declarativos filtrados por permiso; pantallas construidas sobre plantillas reutilizables; datos vía repositorios por módulo con fuente `mock` o `supabase`.

**Tech Stack:** React 18 · Vite 6 · react-router 7 · Tailwind (tokens VINDGROUP) · Radix · framer-motion · lucide-react · i18next · Vitest + React Testing Library · `idb-keyval` (autosave).

**Spec:** `docs/superpowers/specs/2026-12-09-frontend-por-rol-design.md` · **Plan maestro:** `docs/superpowers/plans/2026-12-09-roadmap-adecuacion-plataforma.md`

## Global Constraints
- Sin cambios de BD ni RLS en este plan; toda escritura nueva va contra fixtures.
- Textos de UI en español con `tx()`; cada texto nuevo con su entrada en `src/i18n/literals.en.json`.
- Reusar tokens y componentes de `src/components/ui/*`; no colores hex sueltos en JSX.
- WCAG 2.1 AA: foco visible (`FOCUS_RING`), estado nunca solo por color, `aria-live` en autosave y errores.
- Cada pantalla implementa los 5 estados: cargando, vacío, error, sin permiso, sin conexión.
- Las rutas existentes (`/progress`, `/projects`, `/reports-portal`, `/capture`, `/wtg-generator`, `/centro-admin/:registryId`, `/dev/auditoria`, `/settings`) siguen funcionando.
- Verificación por iteración: `npm run lint && npm run test -- --run && npm run build`.

## Review Focus
1. Usuario con dos roles (p. ej. `planner_palas` + `supervisor`) → menú con la unión de secciones, sin duplicados; panel con una pestaña por rol.
2. Rol sin ninguna sección en un hub → el hub no aparece (ni encabezado vacío).
3. URL directa a una sección sin permiso → `ForbiddenPage`, nunca pantalla en blanco ni bucle de redirección.
4. Recargar la página a mitad del wizard de proyecto → se ofrece restaurar el borrador con los mismos valores.
5. "Ver como rol" activo y luego cerrar sesión → la vista previa no persiste para el siguiente usuario.

---

## Iteraciones

| It. | Entrega | Semanas | Revisión con el usuario |
|---|---|---|---|
| I0 | Fundaciones: permisos, menú por hubs, guardas, "Ver como rol", rutas esqueleto, plantillas | 1.5 | Navegar como cada rol y validar menú |
| I1 | Kit de componentes nuevos + galería `/dev/ui-kit` | 1 | Validar look & feel de componentes |
| I2 | Proyectos: lista, wizard con autosave, detalle con pestañas | 2 | Flujo crear → ver proyecto |
| I3 | Paneles "Mi panel" de todos los roles | 2 | Un panel por rol |
| I4 | Reportes diarios/semanales, revisión de reparaciones, aprobación comercial, captura del reparador | 2 | Flujos de revisión |
| I5 | Calidad y HSE | 2 | Grid HSE y Control de calidad |
| I6 | RH, Documentación, TI (tickets y aprobaciones) | 1.5 | — |
| I7 | Planeación (Gantt) | 1 | — |

I0 está detallada abajo. I1–I7 se detallan (mismo formato) al terminar la iteración anterior, incorporando lo que el usuario corrija en la revisión.

---

## I0 — Fundaciones

### Task 1: Catálogo de roles y permisos

**Files:**
- Create: `src/lib/permissions/catalog.js`
- Create: `src/lib/permissions/resolve.js`
- Test: `src/lib/permissions/permissions.test.js`

**Interfaces:**
- Produces:
  - `ROLES: Readonly<Record<RoleCode, { label: string, department: string, serviceLines: ('palas'|'mantenimiento')[] }>>` con `RoleCode` ∈ `ti_lead, ti_dev, planner_palas, planner_mtto, supervisor, coord_palas, commercial, doc_manager, quality, hse, hr_admin, repairer, assistant, client`.
  - `PERMISSIONS: Readonly<Record<string, string>>` (constantes, p. ej. `PERMISSIONS.PROJECTS_WRITE = 'projects:write'`), cubriendo todos los permisos de la tabla de rutas del spec.
  - `ROLE_PERMISSIONS: Readonly<Record<RoleCode, string[]>>` = matriz §3 del plan maestro.
  - `resolvePermissions(roles: RoleCode[]): Set<string>` (unión).
  - `resolveServiceLines(roles: RoleCode[]): ('palas'|'mantenimiento')[]` (unión, ordenada, sin duplicados).
  - `legacyToAppRoles(role: string|null, subRole: string|null): RoleCode[]` (mapeo temporal del spec).

- [ ] **Step 1: Escribir los tests**
```js
it('planner_palas puede escribir proyectos y no ve HSE', () => {
  const p = resolvePermissions(['planner_palas']);
  expect(p.has('projects:write')).toBe(true);
  expect(p.has('hse:read')).toBe(false);
});
it('la unión de roles combina permisos y líneas', () => {
  expect(resolveServiceLines(['planner_palas', 'planner_mtto'])).toEqual(['mantenimiento', 'palas']);
  expect(resolvePermissions(['hse', 'hr_admin']).has('hr:write')).toBe(true);
});
it('solo commercial (y TI) aprueba comercialmente', () => {
  const approvers = Object.keys(ROLE_PERMISSIONS).filter((r) => ROLE_PERMISSIONS[r].includes('projects:approve_commercial'));
  expect(approvers.sort()).toEqual(['commercial', 'ti_dev', 'ti_lead']);
});
it('cliente no tiene permisos de escritura', () => {
  expect([...resolvePermissions(['client'])].some((p) => p.endsWith(':write'))).toBe(false);
});
it.each([
  ['dev', null, ['ti_lead']], ['management', 'administrative', ['supervisor']], ['management', 'hr', ['hr_admin']],
  ['management', 'quality', ['quality']], ['technician', null, ['repairer']], ['client', null, ['client']], [null, null, []],
])('legacyToAppRoles(%s, %s)', (role, sub, expected) => expect(legacyToAppRoles(role, sub)).toEqual(expected));
it('todo permiso usado en ROLE_PERMISSIONS existe en PERMISSIONS', () => {
  const known = new Set(Object.values(PERMISSIONS));
  Object.values(ROLE_PERMISSIONS).flat().forEach((p) => expect(known.has(p)).toBe(true));
});
```
- [ ] **Step 2:** `npx vitest run src/lib/permissions` → FAIL (módulo inexistente).
- [ ] **Step 3:** implementar `catalog.js` y `resolve.js` (objetos `Object.freeze`; sin dependencias de React).
- [ ] **Step 4:** `npx vitest run src/lib/permissions` → PASS.
- [ ] **Step 5:** commit `feat(permissions): catálogo temporal de roles y permisos por módulo`.

### Task 2: Hook `usePermissions` con "Ver como rol"

**Files:**
- Create: `src/hooks/usePermissions.js`
- Create: `src/lib/permissions/rolePreview.js`
- Test: `src/hooks/usePermissions.test.jsx`

**Interfaces:**
- Consumes: `useRolePermissions()` (existente: `role`, `loading`), `getCurrentSubRole()` de `src/utils/userManagement.js`, Task 1.
- Produces:
  - `rolePreview`: `getPreviewRoles(): RoleCode[]|null`, `setPreviewRoles(roles: RoleCode[]|null): void` (sessionStorage `vnd.rolePreview`, emite evento `vnd:role-preview`), `clearPreviewRoles(): void`.
  - `usePermissions(): { loading: boolean, realRoles: RoleCode[], roles: RoleCode[], isPreview: boolean, permissions: Set<string>, serviceLines: string[], has(p: string): boolean, hasAny(ps: string[]): boolean }`. `roles` = preview si existe y el usuario real tiene `ti_lead` o `ti_dev`; si no, `realRoles`.

- [ ] **Step 1: tests** (mock de `useRolePermissions` y `getCurrentSubRole`):
  - `management/hr` → `roles` = `['hr_admin']`, `has('hr:write')` true.
  - `dev` con preview `['planner_mtto']` → `isPreview` true, `has('projects:write')` true, `has('tickets:manage')` false.
  - `technician` con preview guardada → preview ignorada (`isPreview` false).
  - `clearPreviewRoles()` dispara re-render a los roles reales.
- [ ] **Step 2:** correr → FAIL. **Step 3:** implementar. **Step 4:** correr → PASS.
- [ ] **Step 5:** `clearPreviewRoles()` se llama en el flujo de cierre de sesión existente (buscar el `signOut` en `src/lib/supabase.js` o `Header`); test: tras `signOut` mockeado, `getPreviewRoles()` es `null`.
- [ ] **Step 6:** commit `feat(permissions): hook usePermissions con vista previa de rol`.

### Task 3: Configuración de navegación por hubs y `SideNav`

**Files:**
- Create: `src/config/navigation.js`
- Modify: `src/components/layout/SideNav.jsx`
- Modify: `src/components/layout/sidenav-registries.test.jsx`
- Test: `src/config/navigation.test.js`

**Interfaces:**
- Consumes: Task 1, Task 2, `ADMIN_REGISTRIES`/`getVisibleRegistries` (para el hub Catálogos).
- Produces:
  - `NAV_HUBS: ReadonlyArray<{ id: 'operations'|'commercial'|'documents'|'quality'|'hse'|'hr'|'field'|'catalogs'|'it', label: string, icon: LucideIcon, items: { id: string, path: string, label: string, icon: LucideIcon, permission: string, end?: boolean }[] }>` con todas las rutas de la tabla del spec.
  - `getNavForPermissions(perms: Set<string>): Hub[]` — filtra items por permiso y elimina hubs vacíos; conserva el orden declarado.

- [ ] **Step 1: tests** de `getNavForPermissions`:
  - `hse` → solo hub `hse` (+ ninguno más) con 7 items.
  - `planner_palas` + `supervisor` → hub `operations` sin items duplicados (ids únicos).
  - `client` → solo `operations` con `/progress` y `/reports-portal`.
  - set vacío → `[]`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar `navigation.js`. **Step 4:** PASS.
- [ ] **Step 5:** `SideNav` renderiza `getNavForPermissions(permissions)`: un acordeón por hub (abierto el que contiene `pathname`); con un solo hub, lista plana sin encabezado. Mantener `itemClass`, `GroupHeader`, `FOCUS_RING` y animación actuales.
- [ ] **Step 6:** actualizar `sidenav-registries.test.jsx`: casos `hse` (un hub, lista plana), `planner_palas`, `dev` (todos los hubs).
- [ ] **Step 7:** `npx vitest run src/config src/components/layout` → PASS; commit `feat(nav): menú por departamento filtrado por permisos`.

### Task 4: `PermissionGuard`, `ForbiddenPage` y rutas esqueleto

**Files:**
- Create: `src/components/PermissionGuard.jsx`
- Create: `src/pages/system/ForbiddenPage.jsx`
- Create: `src/pages/system/SectionPlaceholder.jsx`
- Create: `src/config/sectionRoutes.jsx`
- Modify: `src/App.jsx`
- Modify: `src/lib/utils.js` (`ROLE_ACCESS`: agregar prefijos nuevos para que `RoleGuard` no bloquee)
- Test: `src/components/permission-guard.test.jsx`

**Interfaces:**
- Consumes: Task 2, Task 3 (`NAV_HUBS`).
- Produces:
  - `<PermissionGuard permission: string | string[] (any-of)>` → `children` si `hasAny`, skeleton mientras `loading`, `ForbiddenPage` si no.
  - `SECTION_ROUTES: { path: string, permission: string|string[], element: ReactElement }[]` derivado de `NAV_HUBS` + rutas de detalle (`/operaciones/proyectos/nuevo`, `/operaciones/proyectos/:id/:tab?`, `/campo/reparaciones/:damageId`); por ahora cada `element` es `<SectionPlaceholder title=… />`.
- [ ] **Step 1: tests:** sin permiso → texto "No tienes acceso a esta sección" y el rol actual; con permiso → hijos; `loading` → `role="status"`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** `App.jsx` mapea `SECTION_ROUTES` dentro de `RoleGuard` + `PermissionGuard`; rutas existentes sin cambios. Test de humo: `/hse/cumplimiento` como `hse` muestra el placeholder; como `planner_palas` muestra `ForbiddenPage`.
- [ ] **Step 6:** commit `feat(routing): guardas por permiso y rutas esqueleto de todas las secciones`.

### Task 5: Selector "Ver como rol" en el encabezado

**Files:**
- Create: `src/components/layout/RolePreviewSwitcher.jsx`
- Create: `src/components/layout/RolePreviewBanner.jsx`
- Modify: `src/components/layout/AppShell.jsx` (banner sobre el contenido) y el encabezado donde vive `UserProfile`
- Test: `src/components/layout/role-preview.test.jsx`

**Interfaces:**
- Consumes: Task 2 (`realRoles`, `isPreview`), `rolePreview`, `ROLES`.
- Produces: switcher (Radix `popover`, lista de roles con checkbox para combinar) visible solo si `realRoles` incluye `ti_lead` o `ti_dev`; banner `role="status"`: "Viendo como: {roles} · Salir de la vista previa".
- [ ] **Step 1: tests:** oculto para `hse`; visible para `ti_lead`; elegir `coord_palas` muestra banner y el menú cambia; "Salir" restaura.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** commit `feat(dev): vista previa de la interfaz por rol`.

### Task 6: Plantillas de página

**Files:**
- Create: `src/components/templates/{DashboardTemplate,ListTemplate,DetailTemplate,WizardTemplate,ReviewQueueTemplate,GridTemplate,TreeBrowserTemplate}.jsx`
- Create: `src/components/templates/index.js`
- Test: `src/components/templates/templates.test.jsx`

**Interfaces:**
- Produces (solo presentación, sin fetch):
  - `DashboardTemplate({ title, roleChips, attention: ReactNode, kpis: ReactNode, children })`
  - `ListTemplate({ title, description?, primaryAction?, filters?, groups?: { id, label, count, content }[], children?, pagination? , state: 'loading'|'empty'|'error'|'ready', onRetry?, emptyProps? })`
  - `DetailTemplate({ code, title, status: ReactNode, stepper?, tabs: { id, label, content }[], activeTab, onTabChange, aside? })`
  - `WizardTemplate({ steps: { id, label }[], current: number, onBack, onNext, nextLabel, autosave: ReactNode, children })`
  - `ReviewQueueTemplate({ items, selectedId, onSelect, preview: ReactNode, actions: ReactNode, state })`
  - `GridTemplate({ caption, legend: ReactNode, children })` · `TreeBrowserTemplate({ breadcrumbs: { id, label }[], onNavigate, children })`
- [ ] **Step 1: tests** por plantilla: renderiza título/estructura; `ListTemplate` con `state` muestra skeleton/`EmptyState`/banner de error con botón "Reintentar"; `WizardTemplate` deshabilita "Atrás" en el paso 1 y anuncia "Paso 2 de 4"; `DetailTemplate` cambia de pestaña con teclado (Radix).
- [ ] **Step 2–4:** FAIL → implementar con `PageHeader`, `KpiGrid`, `EmptyState`, `Pagination`, Radix `tabs` → PASS.
- [ ] **Step 5:** commit `feat(ui): plantillas de página reutilizables`.

### Task 7: Capa de datos con fixtures y "Mi panel" despachador

**Files:**
- Create: `src/data/repository.js`
- Create: `src/data/fixtures/{projects,dailyReports,repairs,hse,people,tickets}.js`
- Create: `src/pages/home/RoleHomePage.jsx`
- Create: `src/pages/home/panels/index.js` (un placeholder `DashboardTemplate` por rol)
- Modify: `src/App.jsx` (`/` → `RoleHomePage`; el `DashboardPage` actual pasa a ser el panel de `ti_lead`/`supervisor` hasta I3)
- Test: `src/data/repository.test.js`, `src/pages/home/role-home.test.jsx`

**Interfaces:**
- Produces:
  - `createRepository(moduleName: string, { mock: Api, supabase?: Api }): Api` — elige por `import.meta.env[`VITE_DATA_SOURCE_${moduleName.toUpperCase()}`] ?? 'mock'`; si se pide `supabase` y no existe, usa `mock` y avisa en consola una vez.
  - Fixtures con datos realistas (nombres de parques/clientes reales de la BD, personas con iniciales), incluyendo al menos un proyecto por estado del ciclo de vida y por línea de servicio.
  - `RoleHomePage`: un rol → su panel; varios → Radix `tabs` (pestaña recordada en `localStorage` `vnd.homeTab`).
- [ ] **Step 1: tests:** repositorio respeta la variable y hace fallback; `RoleHomePage` con `['planner_palas','supervisor']` muestra 2 pestañas; con `['hse']` muestra el panel HSE sin pestañas.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `npm run lint && npm run test -- --run && npm run build` → todo verde.
- [ ] **Step 6:** commit `feat(home): panel por rol y repositorios con datos de ejemplo`.

### Cierre de I0
- [ ] Revisión con el usuario usando "Ver como rol" sobre cada uno de los 14 roles (lista de verificación: menú esperado según §3 del plan maestro).
- [ ] Code Reviewer + Auditor (CLAUDE.md); corregir BLOCKING.
- [ ] Ajustar el spec con las correcciones del usuario antes de detallar I1.

---

## Contenido previsto de I1–I7 (se detalla al llegar)
- **I1:** `FilterBar`, `ServiceLineBadge`, `LifecycleStepper`, `AutosaveIndicator` + `useDraft` (IndexedDB), `AttentionQueue`, `ApprovalBar`/`RejectReasonDialog`, `PhotoGallery`, `FileDropzone`, `NotificationBell`, `ReportProblemButton`, `MonthGrid`, `HoursTable`; galería `/dev/ui-kit` (permiso `audit:read`).
- **I2:** `/operaciones/proyectos` (grupos Activos → Planeados → Concluidos, lectura real de `projects_backoffice` + inspección vía repositorio), wizard de 4 pasos con autosave, detalle con 6 pestañas (contenido de diarios/semanal con fixtures).
- **I3:** paneles de planner palas/mtto (bloque de lunes), supervisor, coordinador, comercial, gestor documental, calidad, HSE, RH, reparador, TI.
- **I4:** portal de reportes diarios/semanales (filtro línea), detalle con `HoursTable` + comentarios + PDF de muestra; revisión de reparaciones y aprobación comercial (`ReviewQueueTemplate`); flujo del reparador Proyecto → WTG → Pala → Daño.
- **I5:** Calidad (árbol, KPI, control de reparaciones, documentos, encuestas); HSE (grid mensual con teclado, 6 pestañas + control documental).
- **I6:** RH (colaboradores, capacitaciones/exámenes), Documentación (checklist por proyecto, vencimientos, Drive simulado), TI (tickets, aprobaciones).
- **I7:** Gantt (`frappe-gantt`) y exportación a PDF.
