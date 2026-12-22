# Etapa 2 — Almacén: asignación inicial y consumo de campo en Mi panel — diseño corto

Fecha: 2026-12-22 (revisado el mismo día con la respuesta del jefe del usuario) · Rama: `feat/portal-etapa1b` · Base:
Docker `avances-norm-db` (nunca la nube sin aprobación).

## Intención
Etapa 2 de correcciones: «Almacén: consumo por proyecto y semana en Mi panel, Excel». Respuesta del usuario y su jefe
(22-dic):
- «La idea es que el reparador capture todo lo que consume en campo.»
- «Almacén solo asignaría cantidad de material al inicio del proyecto, y de ahí con lo que reporte el técnico en campo,
  el portal exporte ese consumo en el Excel.»
- Todo en **Mi panel de Almacén** con un botón de Excel; **sin apartado en el menú** (aprobado por el jefe).
- La asignación inicial **se captura en el portal**. Entradas al almacén y existencias siguen en **ODOO**.

El consumo lo registra el técnico en la app de campo (`repair_material_consumptions`). El Excel sustituye la hoja
CONSUMO_REPARACION de «PROYECTO ALMACEN 2027», que hoy se llena a mano.

## Metas (todo en Mi panel del rol `almacen`)
1. **Material por equipo:** por proyecto activo (en ejecución o pausado; también programado, para poder asignar antes de
   arrancar), una tarjeta por equipo con: Material · Unidad · Asignado · Consumido · Restante, y marca **Excedido** cuando
   el restante es negativo (el consumo nunca se bloquea).
2. **Asignar material:** botón por equipo que abre un diálogo con renglones (material del catálogo, que muestra su unidad,
   y cantidad > 0, sin repetir material), la persona del equipo que recibe y la fecha (hoy o antes). Se puede volver a
   asignar más al mismo equipo después (queda como asignación adicional, se suma).
3. **Consumo de la semana:** el control semanal que ya está en Mi panel (etapa 1b) cambia sus columnas a Asignado en la
   semana · Consumido en la semana, con el selector de semana ISO (lunes a domingo) y los avisos de sobreconsumo que ya
   muestra.
4. **Descargar Excel:** botón que exporta el consumo de campo con las columnas de la hoja CONSUMO_REPARACION, en este
   orden: Fecha, Semana, Año, Reparador, Parque Eólico, Turbina, Tipo de Daño, N° Informe, ID, Consumo Reparacion,
   Unidad, Descripcion, Comentarios (y Lote/Serie al final). Filtro por rango de semanas (por defecto la semana elegida)
   y opcionalmente por proyecto.

## No-metas
- Apartado Almacén en el menú y vista para planners, supervisor o coordinador (decisión del jefe).
- Entradas al almacén, existencias, devoluciones, traspaso de sobrante, ajustes y pendientes de devolver (ODOO o fuera de
  alcance).
- Importar datos de ODOO; costos.

## Anti-metas
- Bloquear o perder un consumo de campo por falta de asignación o por exceder lo asignado.
- Contar consumos anulados (`voided`).
- Mostrar stock del almacén (vive en ODOO; en el portal saldría negativo o en cero).

## Enfoques considerados
1. Apartado «Almacén» en el menú con la página de consumo revivida, visible también a planners, supervisor, coordinador
   y dirección.
2. Página nueva desde cero.
3. **Solo Mi panel de Almacén con botón de Excel — elegido por el jefe del usuario**, ampliado con la captura de la
   asignación inicial por equipo (respuesta del usuario).

## Decisiones
- **Reutilizar lo existente:** la base ya tiene movimientos a equipos (`team_material_movements` + renglones, tipos
  `asignacion`/`adicional`, «quién recibe» obligatorio y técnico activo del equipo, fecha ≤ hoy, solo `warehouse:write`) y la
  vista `team_material_balance` (recibido, consumido, saldo y excedido por equipo y material) y `material_weekly_control`
  (por semana). El aviso de sobreconsumo (`notify_material_overuse`) ya existe y empieza a tener sentido con las
  asignaciones. La exportación a Excel reutiliza `src/lib/materialConsumption.js` (`write-excel-file`), de la página de
  consumo del 15-dic, cuya vista `repair_material_consumption_v` se borró el 18-dic y se rehace sobre la tabla actual de
  la app. La página `MaterialConsumptionPage` no se conecta al menú (queda como está).
- La primera entrega a un equipo es `asignacion`; las siguientes, `adicional` (mi decisión: la base distingue ambas y el
  restante las suma igual).
- El control de existencias del portal no debe bloquear entregas: el parámetro `inventory_overdraw_blocked` se queda en 0
  (las existencias viven en ODOO).
- Semana ISO sobre la fecha local (America/Mexico_City). Un consumo de un técnico sin equipo en ese proyecto aparece como
  «Sin equipo» en el Excel y no entra en ninguna tarjeta.

## Lo que queda al constructor
- Columnas exactas de la vista `repair_material_consumption_v` (las que lee `materialConsumption.js` más fecha local,
  semana, año, proyecto y equipo); «N° Informe» = `repair_damages.repair_number`; «Tipo de Daño» = nombre del catálogo.
  Vista `security_invoker`, sin anulados. Propuesta SQL + prueba (siguiente número 82), solo Docker.
- Diseño visual de tarjetas y diálogo con los componentes existentes de Mi panel.
- Seed ficticio: una asignación inicial y algunos consumos de campo de la semana en el equipo demo para ver la página con
  datos.
