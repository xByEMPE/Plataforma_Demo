# Etapa 3 (1 de 3) — Revisión de reparaciones con datos reales — diseño

Fecha: 2026-12-22 · Rama: `feat/portal-etapa1b` · Base: Docker `avances-norm-db` (nunca la nube sin aprobación).
Aprobado por el usuario el 22-dic («sí, así está bien»).

## Intención
La etapa 3 se divide en tres proyectos, en este orden (acordado con el usuario): **(1) revisión de reparaciones con datos
reales**, (2) informe de reparación automático VND-F01-COP-OPE-PRO-002 (el usuario consigue el formato) y (3) reportes
diarios y semanales con datos reales. Este documento es el (1).

Por qué (lectura del controlador, no corregida por el usuario): que Calidad revise en el portal lo que manda la app de
campo, deje registro de qué aprobó, qué rechazó y por qué, y que eso alimente el informe automático. Hoy la pantalla de
revisión es una maqueta: aprobar y rechazar no guardan nada.

## Lo que ya existe (no se rehace)
- La app manda cada proceso de reparación del daño a `process_runs` (`status` BORRADOR | NO_REALIZADO |
  ENVIADO_A_CALIDAD | APROBADO | RECHAZADO, `params jsonb`, `attempt`, `quality_reviewed_by/at`, `quality_comment`) con
  fotos en `photos` (`context`, `damage_id`, `process_id`, `photo_type_id`, `storage_path`, …) y materiales en
  `repair_material_consumptions` (por daño).
- `private.guard_process_run_review`: solo quien tiene `repair_reviews:approve` aprueba o rechaza; la app no toca los
  campos de Calidad; un proceso aprobado ya no lo cambia la app; el revisor sí puede cambiar `params`.
- Auditoría `audit_capture_row_changes` en `process_runs` (cada cambio queda con valor anterior y nuevo).
- Liberación = `private.repair_released`: daño `finalizado` con `repair_damage_signoffs (signer_role 'calidad')` (o informe
  ACEPTADO). El cliente ya ve lo liberado (etapa 1b, per_11).
- Pantalla maqueta `RepairReviewPage` (Calidad → Reportes de reparación → Por revisar) y pestaña «Archivo» vacía.

## Metas
1. **Por revisar:** lista de daños con al menos un proceso ENVIADO_A_CALIDAD, agrupada por proyecto y aerogenerador
   (código del proyecto, aerogenerador, pala, ubicación, tipo de daño, técnico, fecha del último envío, procesos
   pendientes). Al abrir un daño: sus procesos en el orden del catálogo (`repair_processes`), cada uno con sus valores
   (`params` con la etiqueta de `repair_process_parameters`), sus fotos y su estado; arriba, los materiales consumidos del daño.
2. **Aprobar** un proceso enviado.
3. **Rechazar** con motivo obligatorio (mínimo 10 caracteres, como la maqueta); el motivo queda en `quality_comment` y le
   llega un aviso en la campana al técnico que lo capturó.
4. **Corregir valor:** el revisor edita un valor capturado de un proceso (errores de captura menores) antes de aprobarlo;
   queda en la bitácora quién, cuándo, valor anterior y nuevo, y el portal muestra «corregido por Calidad» junto al valor.
5. **Liberar daño:** cuando todos los procesos realizados del daño están APROBADO y el técnico lo finalizó, Calidad lo
   libera (firma `calidad` en `repair_damage_signoffs`); desde ahí el cliente lo ve.
6. **Archivo:** daños liberados ordenados cliente → año → mes (fecha de liberación), en solo lectura, con el mismo detalle.
7. **Sin procesos NA:** los NO_REALIZADO no se muestran en el detalle ni cuentan para liberar.

## Quién ve qué
- Calidad (`quality`) y TI: todos los daños.
- Coordinador de palas y planner de palas: los de sus proyectos (lo que ya da `visible_damage_ids`), y también revisan
  (tienen `repair_reviews:approve`).
- Nadie más; el cliente sigue viendo solo lo liberado por su pantalla.

## No-metas
- El informe PDF (proyecto 2), firmas del técnico/coordinador/cliente en el informe (proyecto 2), reportes diarios y
  semanales (proyecto 3).
- Rechazar o editar fotos individuales (la base tiene `review_status` en `photos`, pero no se pidió).
- Reabrir un daño liberado (lo hace el coordinador por otra vía, RN-APP-04).

## Anti-metas
- Que una corrección de Calidad borre lo que mandó la app sin rastro.
- Liberar un daño con procesos pendientes o rechazados.
- Que el cliente vea algo antes de la liberación.

## Enfoques
1. **Conectar la maqueta existente a la base (elegido):** `RepairReviewPage` y la pestaña Archivo leen y escriben las
   tablas reales; lo que falta en la base (liberación atómica, aviso al técnico) se agrega como propuesta.
2. Página nueva: más trabajo sin beneficio; la maqueta ya tiene la forma aprobada.
3. Revisión solo de lectura en el portal y decisión fuera: no cumple «aprobar o rechazar de verdad».

## Decisiones del controlador (corregibles)
- La liberación se hace con una función de la base que valida todo de una vez (todos los realizados APROBADO, daño
  finalizado, permiso) y escribe la firma `calidad`; así no se libera a medias.
- El aviso de rechazo va al usuario del colaborador que capturó el proceso (`process_runs.collaborator_id` →
  `collaborators.user_id`), título «Proceso rechazado por Calidad», con el motivo.
- «Corregido por Calidad» se calcula de la bitácora (cambios en `params` hechos por un revisor), no con columnas nuevas.
- Mínimo 10 caracteres para el motivo de rechazo (como la maqueta).

## Lo que queda al constructor
- Propuesta SQL (siguiente número de prueba 84) solo en Docker: función de liberación, aviso de rechazo (trigger o
  función), vista o consultas de «por revisar» y «archivo» si hacen falta para no cargar de más.
- Cómo mostrar fotos (URL firmada del bucket `field-photos`; en Docker no hay archivos, usar placeholder).
- Seed ficticio con procesos enviados, uno rechazado, fotos y un daño listo para liberar.
