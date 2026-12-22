# Etapa 2 — Almacén: consumo de materiales en el portal — diseño corto

Fecha: 2026-12-22 · Rama: `feat/portal-etapa1b` · Base: Docker `avances-norm-db` (nunca la nube sin aprobación).

## Intención
Etapa 2 de correcciones: «Almacén: concentrado en menú, consumo por proyecto y semana en Mi panel, Excel». El usuario
aclaró (22-dic) que **la captura y el control de almacén (entradas, entregas a equipos, existencias) los lleva ODOO**: el
portal **solo muestra y exporta**. Lo único de almacén que nace en el portal es el **consumo por reparación que registran
los técnicos en la app de campo** (`repair_material_consumptions`), y eso es lo que el portal concentra y exporta a
Excel para que Almacén lo lleve a ODOO. Sustituye la hoja CONSUMO_REPARACION del Excel «PROYECTO ALMACEN 2027» que hoy
se llena a mano.

## Metas
- Apartado **Almacén** en el menú con la página **Consumo de materiales** (`/almacen/consumo`), con tres pestañas:
  **Por semana** (proyecto · equipo · material, consumo de la semana elegida, semana ISO lunes–domingo),
  **Totales por material** y **Detalle por reparación**.
- **Exportar a Excel** con las columnas de la hoja CONSUMO_REPARACION, en este orden: Fecha, Semana, Año, Reparador,
  Parque Eólico, Turbina, Tipo de Daño, N° Informe, ID, Consumo Reparacion, Unidad, Descripcion, Comentarios (más Lote/Serie
  al final, que ya exporta la página). La pestaña Por semana exporta su propia tabla.
- **Mi panel de Almacén:** el control semanal deja de mostrar Recibido y Enviado (siempre serían 0: las entregas viven en
  ODOO) y muestra el **consumo de la semana** por proyecto, equipo y material.

## No-metas
- Entradas, entregas, existencias, saldos, devoluciones, ajustes, pendientes de devolver y avisos de sobreconsumo: los
  lleva ODOO. Las tablas de almacén que ya existen en la base no se tocan ni se usan en pantalla.
- Importar datos de ODOO. Costos y precios. Formato de importación de ODOO.

## Anti-metas
- Mostrar columnas o números de stock/saldo que el portal no puede saber (saldrían en cero y engañarían).
- Contar consumos anulados (`voided`).

## Enfoques (elegido: 1)
1. **Revivir la página existente** `MaterialConsumptionPage` (hecha el 15-dic, diseño
   `2026-12-15-consumo-materiales-palas-design.md`) dentro del apartado Almacén. Su vista
   `repair_material_consumption_v` se borró el 18-dic al retirar la migración local de consumo en favor de `app_02`;
   se rehace sobre la tabla actual de la app. Aprovecha código y pruebas existentes. **Elegido por el usuario.**
2. Página nueva desde cero: mismo resultado, más trabajo, se tira código que funciona.
3. Solo Mi panel con botón de Excel: no cumple «concentrado en menú» y deja fuera a los planners.

## Decisiones
- **Quién lo ve:** permiso de menú nuevo `menu:warehouse` (mismo patrón que per_10) para almacén, planner palas, planner
  mantenimiento, supervisor, coordinador de palas, dirección y TI (ti_dev, ti_lead). Todos pueden exportar. La lectura de
  datos ya la da la RLS de `repair_material_consumptions` (`warehouse:read`, que esos roles tienen, o miembros del
  equipo / daños visibles). Gestor documental tiene `warehouse:read` pero no ve el menú (no lo necesita).
- **Semana:** ISO, lunes a domingo, sobre la fecha local (America/Mexico_City) de `recorded_at`.
- **Equipo** de un consumo: el `team_id` de `project_technicians` del técnico que lo registró en ese proyecto; si no tiene
  equipo, «Sin equipo».

## Lo que queda al constructor
- La lista exacta de columnas de la vista: las que lee `src/lib/materialConsumption.js` hoy, más fecha local, semana,
  año, proyecto (id y código) y equipo; mapear «N° Informe» al número de reparación del daño (`repair_damages.repair_number`)
  y «Tipo de Daño» al nombre del catálogo. Vista `security_invoker`, sin anulados.
- Propuesta SQL + prueba en `docker/local-db/tests` (siguiente número 82), aplicada solo en Docker.
- Seed ficticio con algunos consumos de la semana para ver la página con datos.
