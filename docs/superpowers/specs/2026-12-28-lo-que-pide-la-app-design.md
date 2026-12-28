# Lo que pide la app de campo (parte C) — diseño corto

Fecha: 2026-12-28 · Rama: `feat/portal-etapa1b` · Base: Docker `avances-norm-db` (nunca la nube sin aprobación).
Fuente: `ENTREGA_APP_YA_LA_ULTIMA.md` (equipo de la app, 28-dic) revisado contra el portal; decisiones del usuario del 28-dic.

## Decisiones del usuario (28-dic)
1. **Informe al finalizar:** «la app sirve el informe cuando se cierra el daño y el portal recibe la información; el portal debe
   permitir al técnico hacer alguna modificación». Elegido: **borrador para el técnico** — la base crea el informe sola al
   finalizar el daño, como borrador; el técnico lo ve en «Mis informes de reparación», corrige y lo envía a revisión
   (coordinador → Calidad). Ya no hace falta «Generar informe» (queda solo para daños finalizados antes de este cambio).
2. **Quitar daños** (archivar, nunca borrar; no si tienen trabajo de campo): coordinador de palas, **planner de palas**, y el
   reparador o auxiliar **solo de los daños de su equipo**. Calidad y TI ya no; se cierra el borrado directo de la tabla.
3. **Códigos de proyecto:** no debe haber repetidos, ni en pruebas; si los hay, la codificación está mal → la base asigna el
   código y no deja repetirlo.
4. **Tipo de foto 11** («Bote: lote y caducidad»): se quita de `repair_photo_types` (la foto del bote va en el consumo:
   `repair_material_consumptions.photo_id`, `photo_storage_path`, `lot_serial`). Antes, confirmar que ninguna foto lo use en
   `photos`, `repair_photos` ni `repair_damage_photos` (hoy 0, 0, 0). Quitarlo también de
   `docker/local-db/normalizacion/21_seed_catalogos.sql`.
5. **`field_app`:** casilla en el asistente, **apagada al inicio**; apagada = nulo, encendida = `'NUEVA'`. (Cuando el envío de la
   app esté probado se dejará encendida por defecto.)
6. **Jornada en el paso 3:** `daily_work_minutes` (inicio **576** = 9 h 36 min) y `work_weekdays` (1 = lunes … 7 = domingo; inicio
   lunes a viernes); también `work_days_per_week` y `work_hours_per_week` coherentes. Si trabajan sábado debe estar en
   `work_weekdays`. `time_zone` según el parque (estado); si no se sabe, `America/Mexico_City`.
7. **Aerogeneradores en el paso 3:** elegir cuáles (ids de `wind_turbines` del parque) y guardarlos en `project_turbines`; el número
   se calcula de los elegidos; botón «Todos»; si el parque no tiene aerogeneradores cargados, avisar que primero hay que darlos
   de alta; al editar no se puede quitar uno con daños o capturas. El paso 4 solo reparte aerogeneradores del proyecto.
8. Cada técnico necesita `team_id` en `project_technicians` (el asistente ya lo exige). La app no lee el reparto del paso 4 (cada
   equipo ve todos los aerogeneradores del proyecto); el portal lo usa para proponer el equipo del daño.

## Correcciones que salieron de la revisión (no requieren decisión)
- **Rutas de fotos de la app:** `photos.storage_path` llega con el bucket al inicio (`field-photos/…`). Portal (informe PRO-002,
  revisión de Calidad, regla de fotos del cliente y cualquier firma de URL) debe aceptar ambas formas (con y sin prefijo).
- **Columnas aprobadas que faltan:** `photos.quality_rejected boolean NOT NULL DEFAULT false` y
  `daily_reports.missing_evidence_count integer NOT NULL DEFAULT 0 CHECK (>= 0)`.
- **Técnicos sin lectura de `vehicle_models`:** darles lectura (marca y modelo salen vacíos).

## No-metas
- Zonas de un daño, materiales por paso y kits (scripts `app_07`–`app_09` del repo de la app): fuera de esta parte hasta tener los
  scripts.
- Cambiar la app.

## Enfoques
- Informe: **disparador al finalizar que llama la misma creación de borrador que usa «Generar informe»** (elegido) vs. crear desde
  el portal al abrir la lista (dependería de que alguien abra la pantalla).
- Código: **la base lo asigna al insertar** (disparador con candado + índice único) vs. función que el portal llama antes de
  insertar (dos pasos, carrera posible).
