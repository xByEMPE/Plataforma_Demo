# Equipos del proyecto en el asistente (parte A de «asignar daños a equipos») — diseño corto

Fecha: 2026-12-28 · Rama: `feat/portal-etapa1b` · Base: Docker `avances-norm-db` (nunca la nube sin aprobación).
Aprobado por el usuario el 28-dic («si»).

## Intención
El informe PRO-002 solo lo arma el equipo del daño (`repair_damages.team_id`), pero el portal no tiene dónde crear equipos
ni asignar daños. El usuario pidió adecuar el paso 4 «Equipo» del asistente de proyecto: **primero crear los equipos
(«Agregar equipo», se pueden agregar más), luego asignar cada técnico a un equipo y luego asignar cada daño a un equipo**,
y de una vez **filtrar los menús por rol** («si Uriel es supervisor, que solo esté su nombre ahí; igual planners y
coordinador»). Se dividió en dos partes (aprobado): **A** = equipos, filtros y técnicos (este documento); **B** = daños.

## Metas (parte A)
1. **Menús por rol:** Supervisor → solo colaboradores cuyo puesto tiene el rol `supervisor`; Planner → solo `planner_palas`
   (línea Palas) o `planner_mtto` (línea Mantenimiento); Coordinador → solo `coord_palas`. El rol sale de
   `job_positions` → `job_position_roles.role_key` (igual que hoy se marca a los técnicos con `repairer`).
2. **Equipos:** sección «Equipos» con «Agregar equipo» («Equipo 1», «Equipo 2»… nombre editable), tantos como hagan falta,
   y «Quitar».
3. **Técnicos:** al marcar un técnico aparece su menú de equipo; con un solo equipo se asigna solo.
4. **Para guardar:** al menos un equipo, cada técnico marcado con equipo y ningún equipo vacío; si falta algo, el portal
   dice qué y no deja avanzar.
5. **Al guardar** (crear y editar): se crean, renombran y desactivan los equipos (`project_teams`) y se guarda el equipo de
   cada técnico (`project_technicians.team_id`, que el portal ya escribe).

## Reglas
- Quitar un equipo deja a sus técnicos sin equipo (hay que reasignarlos antes de guardar). Al editar, un equipo que ya
  existe en la base no se borra: se desactiva (`is_active = false`), como los técnicos.
- Nombres de equipo obligatorios, sin repetir dentro del proyecto.

## No-metas
- Daños (parte B), fechas de movilización/desmovilización por equipo, cambiar quién puede crear o editar proyectos.

## Enfoques
1. **Ampliar el paso 4 del asistente (elegido):** todo junto, como pidió el usuario; reutiliza el guardado de técnicos.
2. Pantalla aparte de equipos en el detalle del proyecto: obliga a ir y venir; descartada.

## Decisiones del controlador (corregibles)
- La validación de guardado es la del punto 4 (propuesta mía, aprobada con el diseño).
- Si la base no deja a quien crea/edita el proyecto escribir `project_teams`, se agrega la política mínima en una propuesta
  Docker (siguiente número de prueba **90**).

## Parte B (siguiente diseño, para contexto)
Daños del proyecto, asignables a un equipo: (1) de los hallazgos de la inspección con drones más reciente del parque — el
**planner de palas o el coordinador de palas** elige cuáles entran; cada uno se vuelve un daño con foto, tipo (catálogo de
48 tipos en 6 familias, con la tabla de equivalencias `repair_damage_type_aliases`), categoría, sección y medidas; (2) si no
existe en la inspección, captura a mano de n daños: fotos, medida longitudinal y transversal, radio de inicio y fin,
categoría 1–5, sección/lado (`repair_locations`) y tipo.
