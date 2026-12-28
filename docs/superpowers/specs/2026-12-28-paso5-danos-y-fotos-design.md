# Paso 5 «Daños» en el asistente y fotos con vista previa — diseño corto

Fecha: 2026-12-28 · Rama: `feat/portal-etapa1b`. Aprobado por el usuario el 28-dic («la A, con subagentes»).
Sigue a la parte B (`docs/superpowers/specs/2026-12-28-danos-del-proyecto-design.md`), ya construida como pestaña «Daños».

## Intención
El usuario pidió: «eso de daños iba en el de nuevo proyecto, como paso número 5»; y de las fotos: poder **borrar una foto
subida por error**, **ver la imagen antes de subirla** y **subir más de dos imágenes**.

## Metas
1. **Paso 5 «Daños»** en el asistente, solo para proyectos de la línea Palas (los demás siguen con 4 pasos). Muestra la misma
   pantalla que la pestaña «Daños» (capturar, importar de la inspección, asignar equipo, corregir, quitar).
2. **Proyecto nuevo:** en el paso 4 el botón principal es «Guardar y seguir con daños»: crea el proyecto (en Planeación) y
   abre el paso 5 de ese proyecto ya guardado. Se conserva «Enviar a planeación» como botón secundario para terminar sin
   capturar daños. El paso 5 termina con «Terminar» (lleva al detalle del proyecto).
3. **Editar proyecto:** el paso 4 también ofrece «Guardar y seguir con daños» (guarda los cambios y abre el paso 5). La tarjeta
   del paso 5 se abre directo si no hay cambios sin guardar; si los hay, avisa «Guarda los cambios para capturar daños».
4. **Tarjeta del paso 5:** «5. Daños»; línea «{{n}} daños» (o «Sin daños») cuando no está activa; «Capturando daños» cuando lo
   está.
5. La pestaña «Daños» del detalle se queda (misma pantalla) para consultar y corregir después.
6. **Fotos del daño (capturar y corregir):** miniatura de cada foto elegida antes de guardar (con «Quitar»); se pueden agregar
   varias veces; tope de **10 fotos por daño** (contador «{{n}} de 10 fotos»); al corregir se ven las fotos ya subidas, cada una
   con «Quitar» (pide confirmación) que la borra del daño y del almacenamiento.

## No-metas
- Capturar daños antes de crear el proyecto (opción B, descartada: las fotos se perderían al recargar).
- Cambiar quién puede capturar (sigue: planner y coordinador de palas; el asistente solo lo abre quien puede editar proyectos).

## Enfoques
- **A (elegido):** el proyecto se guarda al pasar al paso 5 y el paso 5 reutiliza la pantalla de la pestaña.
- B: daños en el borrador del navegador hasta enviar (riesgo de perder fotos, mucho más trabajo).

## Decisiones del controlador (corregibles)
- Quitar una foto: función de base `remove_damage_photo` (solo planner/coordinador del proyecto; desactiva la fila) y luego se
  borra el archivo (la política de borrado ya solo deja borrar archivos sin fila activa). Se permite aunque el daño tenga trabajo
  de campo: son fotos de referencia, no del informe.
- El tope de 10 lo valida también la base al registrar la foto («Máximo 10 fotos por daño»).
