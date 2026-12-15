# Sección «Proyectos» en el Centro de Operaciones (solo front)

**Fecha:** 2026-12-09 · **Tamaño:** cambio pequeño · **Estado:** aprobado por el usuario

## Intención
El portal tendrá una sección **Proyectos** que reúne todos los servicios (mantenimiento, reparación de palas, etc.) y que
trabajará junto con la app Android Kotlin (ver `contextPortal..md`). Hoy existe como registro vacío en el Centro
Administrativo; pasa al Centro de Operaciones. En este paso solo se trabaja lo visual: **la sección no lee datos**.

## Objetivos
- Menú de Operaciones, en este orden:
  1. Panel principal (`/`)
  2. **Proyectos** (`/operaciones/proyectos`, nueva) — visible si `my_registry_access` incluye `proyectos` (sub-rol `administrative`; dev lo tiene todo)
  3. **Inspecciones de Palas** (`/progress`, antes «Progreso General»)
  4. Portal de Reportes (`/reports-portal`)
  5. **Proyectos Inspección de Palas** (`/projects`, antes «Inspecciones de Palas»; sigue `adminOnly`)
  6. Inspecciones LPS · 7. Generador WTG
- «Proyectos» desaparece del Centro Administrativo; `/centro-admin/proyectos` redirige a `/operaciones/proyectos`.
- Página nueva con encabezado y estado vacío, protegida por el permiso `proyectos`.
- Renombres también en los títulos de página y en las traducciones al inglés.

## No objetivos
- Leer o escribir datos (Supabase, `rollout`, `projects_backoffice`).
- Cambios en la base: el permiso `proyectos` y su RLS siguen igual.
- El diseño gráfico del contenido (avance por torre, evidencias, reportes): siguiente paso.

## Enfoques (elegido: A)
- **A — reusar el permiso `proyectos`** (elegido): sin cambios en la base; menú y RLS bajo la misma regla.
- B — permiso nuevo en la base: migración y duplicación.
- C — revisar el sub-rol en el front: se desalinea con la RLS.

## Decisiones de construcción (llamadas mías)
- El registro `proyectos` se **queda** en `ADMIN_REGISTRIES` (la paridad con los 11 ids de la base es un invariante
  probado en `rbac.test.js`), marcado con `hub: 'operations'` y `path: '/operaciones/proyectos'`.
  `getVisibleRegistries` / `getLandingRegistry` (Centro Administrativo) excluyen los de `hub: 'operations'`.
- La ruta nueva usa `RegistryGuard registryId="proyectos"` (misma regla que la base).
- `/operaciones` se añade a las rutas de management y dev en `ROLE_ACCESS` (sin ella, `RoleGuard` bloquea).
- Página nueva en `src/pages/operations/OperationsProjectsPage.jsx`, con `PageHeader` + `EmptyState`.
- Títulos: «Inspecciones de Palas» → `Blade Inspections`; «Proyectos Inspección de Palas» → `Blade Inspection Projects`;
  «Proyectos» → `Projects`.

## Lo que queda al implementador
- Texto exacto del estado vacío y descripción de la página.
- Icono del nuevo elemento del menú.
