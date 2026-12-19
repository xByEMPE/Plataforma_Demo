# Portal: correcciones etapa 1 — menús por rol, Proyectos con avance y planner

Fecha: 2026-12-19 · Fuente: `solicitud_de_correcciones_y_ajustes.md` (Downloads) y conversación con el usuario.

## Intención

Dejar a cada rol con solo las secciones que usa, quitar "Progreso General" como módulo suelto (su avance vive ahora en Proyectos) y cerrar huecos pequeños del planner y de proyectos. Es la primera de cinco etapas:

1. **Esta:** menús y permisos por rol, avance en Proyectos, edición de proyecto, coordenadas en el planner, unificación de Calidad (solo menú y ruta).
2. Almacén: concentrado en menú, consumo por proyecto y semana en Mi Panel, Excel.
3. Reportes y Revisión conectados a la base: fotos, edición de firmados conservando firma, edición en Revisión y Reparaciones, informe de reparación automático (VND-F01-COP-OPE-PRO-002).
4. Gantt automático con avance por día y número de semana.
5. Mi Panel del Cliente: informes de reparación pendientes de su validación.

## Objetivos

- **Progreso General desaparece** como entrada de menú y ruta propia para todos los roles. Cada tarjeta de Proyectos muestra su **porcentaje de avance**; las tarjetas de proyectos de **inspección** muestran además un **mapa** del parque con avance por aerogenerador.
  - Reparación: daños terminados / daños totales (`project_repair_progress`, ya existe).
  - Inspección: aerogeneradores con inspección completa / aerogeneradores del proyecto (la lógica de `get_project_progress` que usaba Progreso General).
  - Mantenimiento y otros sin fuente de avance: la tarjeta dice "Sin avance registrado" (se llena en la etapa 4).
- **Portal de Reportes** deja de ser visible para toda sesión: pasa a tener permiso propio. Lo conservan supervisor, coordinador de palas, comercial, dirección (gerencia), planners, desarrolladores y **cliente** (por ahí llega a sus reportes de inspección); lo pierden calidad, HSE, auxiliar HSE, RH, almacén, gestor documental, reparador y auxiliar.
- **Menú por rol** (tabla del usuario):

| Rol (role_key) | Quitar | Además |
|---|---|---|
| supervisor | Catálogos, Generador WTG | — |
| quality | Portal de Reportes, Proyectos, Progreso General; permiso de captura de reparaciones | Calidad unificada (abajo) |
| hse, hse_aux | Proyectos, Revisión, Reparaciones, Progreso General, Portal de Reportes | Menú solo con módulos HSE |
| coord_palas | Generador WTG | Usa la sección unificada de Calidad para revisar |
| comercial | — | Crear (ya puede) y **editar** proyectos |
| direccion (Gerencia) | Mi Panel | Entra directo a Proyectos |
| hr_admin | Portal de Reportes | — |
| almacen | Portal de Reportes, Proyectos, Progreso General | (Mi Panel de consumo: etapa 2) |
| gestor_doc | Portal de Reportes | — |
| repairer, auxiliar | Proyectos, Progreso General | Solo "Mis informes de reparación": la lista de daños que capturaron en campo |
| client | — | Ve en Proyectos solo los proyectos de su empresa, con avance |

  "Gerencia" = rol `direccion` (RH tiene fila propia en la tabla del usuario).
- **Calidad unificada:** "Revisión de reparaciones", "Informes de reparación" y "Reportes de reparación" eran tres vistas del mismo informe de reparación por daño (captura, revisión, archivo). Quedan en **una** sección "Reportes de reparación" con pestañas **Por revisar** (la cola: aprobar, rechazar con motivo; hoy la maqueta `RepairReviewPage`) y **Archivo** (árbol Cliente → Año → Mes → aerogenerador, vacío hasta la etapa 3). La usan calidad y coordinador de palas. "Mis informes de reparación" queda solo para reparador y auxiliar. "Control de reparaciones" (réplica del Excel de resumen) sigue aparte.
- **Motivo documentado del retiro en Calidad:** Proyectos, Progreso General y Portal de Reportes no forman parte de su trabajo; lo que necesita (revisión, archivo, KPI, control, documentos) está en el hub de Calidad.
- **Editar proyecto:** desde el detalle del proyecto, quien tenga `projects:write` abre el mismo asistente de creación ya lleno y guarda cambios. Aplica a comercial y a los demás roles con ese permiso.
- **Planner:** al elegir el parque se rellenan también las **coordenadas** (lat/lon de `wind_farms`), además de ciudad, estado y número de WTG que ya se rellenan.

- **Catálogo de parques (Parques existentes):** hoy la vista "Lista" solo muestra los parques **sin** coordenadas y arriba dice "X / 79 parques con/sin coordenadas". Pasa a:
  - pestaña **Lista** por defecto, con **todos** los parques (nombre, ciudad y estado, WTG, capacidad, año), con búsqueda; un parque sin coordenadas lo indica en su renglón ("Sin coordenadas") y se corrige desde Editar;
  - pestaña **Ubicación geográfica** con el mapa;
  - se quita el contador "X / 79 … coordenadas" (y el de "en mapa · sin ubicación" del mapa).
  - Revisar por qué la base de Docker muestra 0 de 79 parques con ubicación: si faltan lat/lon en `wind_farms`, el autollenado de coordenadas del planner tampoco tendrá datos. Si es un hueco de carga de Docker, se corrige la carga; si faltan en origen, se informa al usuario.

## No-objetivos

- Datos reales en Revisión/Archivo, fotos, edición de reportes, informe automático (etapa 3).
- Gantt (etapa 4), Almacén (etapa 2), Mi Panel del Cliente (etapa 5).
- Cambios en la base de producción: todo va a propuestas SQL aplicadas solo en Docker (`avances-norm-db`).

## Anti-objetivos

- Que un rol pierda acceso a datos que sí usa por quitar un permiso que también protege otra sección (revisar dependencias de cada permiso antes de quitarlo).
- Ocultar solo el menú dejando la ruta abierta: la ruta debe exigir el mismo permiso.
- Romper "Ver como rol" o las cuentas de prueba de Docker.

## Restricciones

- Menú = `src/config/navigation.js` (HUBS) + `SECTION_PERMISSIONS` (`src/lib/permissions/catalog.js`); permisos del rol solo de la base (`my_permissions()`). Cambiar un rol = `docker/local-db/modelo/permisos_por_rol.mjs` + nueva propuesta SQL de `role_permissions` + prueba `docker/local-db/tests/19_*`.
- `allSessions: true` (Progreso General, Portal de Reportes) se reemplaza por permiso de sección.
- Textos nuevos en español con su entrada en `src/i18n/literals.en.json`; colores solo con tokens.
- Verificación: `npm run lint && npx vitest run && npm run build`, pruebas SQL de Docker, y entrar con cada cuenta de prueba (`<rol>@vindgroup.test`, contraseña local) en el portal de Docker (puerto 5175).

## Enfoques considerados

1. **Permisos en la base + menú por sección (elegido):** cada sección con su permiso; los roles cambian en `role_permissions`. Una sola fuente de verdad, ya es el modelo del proyecto.
2. Lista de ocultos por rol en el front: rápido pero duplica la fuente de verdad y deja las rutas abiertas. Descartado.
3. Mantener Progreso General y solo esconderlo: el usuario pidió integrarlo en Proyectos (opción B: solo avance, mapa en inspecciones).

## Decisiones tras la revisión del constructor (mías, el usuario puede corregir)

- **Quitar del menú no quita datos.** Las secciones se esconden con permisos de menú nuevos (p. ej. `projects:menu`, `wtg_generator:use`, `reports_portal:read`, `progress` desaparece). Se conservan `projects:read`, `inspections:write`, `repair_reviews:read_published` y los de catálogos porque también deciden qué filas lee cada rol en la base (`per_07`, `per_09`, `base_01`, `per_08`): calidad necesita `projects:read` para ver los daños que revisa, almacén para el consumo (etapa 2), HSE para "lo liberado". Lo único que se quita de verdad es `repairs:capture` a calidad.
- **Supervisor sin Catálogos:** se le quita el menú de Catálogos; si un permiso de catálogo protege datos que usa en otra pantalla, se conserva y solo se esconde el menú.
- **"Reportes de reparación" unificada** se muestra con `repair_reviews:approve` (calidad, coordinador de palas, planner de palas, desarrolladores), no con `quality:read`, para no abrirle al coordinador KPI, Control, Documentos y Encuestas. La entrada "Revisión" de Operaciones desaparece para el personal; el **cliente** conserva su vista de solo lectura "Reparaciones publicadas". El reparador la pierde (tiene su propia lista).
- **Cliente en Proyectos:** nuevo alcance por empresa (`private.is_project_client()` / `role_project_scopes`) para que vea solo los proyectos de su empresa; ve la tarjeta con avance (y mapa si es inspección) y la pestaña Información sin nombres de técnicos. Sin pestañas de reportes, documentación ni planeación.
- **Mapa de inspección** enlaza al visor de reportes de ese proyecto.

## Respuestas del usuario (2026-12-19)

- **Inspecciones de la plataforma vieja:** Proyectos muestra también los proyectos de inspección con dron de la tabla vieja (`projects`/`turbines`, incluidos LPS), como tarjetas de **solo lectura** con su avance, su mapa y el enlace a su reporte, junto a los de `projects_backoffice`, en los mismos grupos (activos, planeados, concluidos). Respeta el plan original de unificar Inspecciones de palas en Proyectos. Visibilidad: la misma que tenía Progreso General por rol (el cliente solo los de su empresa).
- **Editar proyecto:** editable hasta que se concluye; las aprobaciones comercial y de planeación **se conservan**; el cambio queda en la bitácora de auditoría con quién y cuándo. Un proyecto concluido no se edita.

## Lo que queda al constructor

- Nombre exacto de los permisos nuevos (p. ej. `reports_portal:read`) y su alta en el catálogo.
- Cómo se ubica el avance de inspección de un proyecto de `projects_backoffice` en los datos de inspección.
- Componente de mapa: reutilizar el de Progreso General / Dashboard.
- Redirección de inicio para `direccion` (ruta `/` → Proyectos) sin romper el resto.
