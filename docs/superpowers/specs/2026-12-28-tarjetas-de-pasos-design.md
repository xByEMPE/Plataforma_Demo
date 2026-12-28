# Asistente de proyecto: tarjetas de pasos en lugar del resumen lateral — diseño corto

Fecha: 2026-12-28 · Rama: `feat/portal-etapa1b`. Aprobado por el usuario el 28-dic («Sí, apruebo»), a partir de su captura
(tarjetas «✓ Completado / Paso Activo» con título numerado y una línea de datos) y «obviamente con la info que ya mostramos
en resumen».

## Intención
Los pasos del asistente (hoy botones chicos) se ven como tarjetas que dicen qué se capturó en cada paso, y el panel
«Resumen» de la derecha desaparece (su información pasa a las tarjetas). El contenido del paso usa todo el ancho, lo que
además da espacio a los paneles de equipos y técnicos del paso 4.

## Metas
1. Una tarjeta por paso, en fila de 4 en escritorio, 2 × 2 en tableta y una debajo de otra en teléfono. Cada tarjeta:
   - etiqueta de estado: «Completado» (verde, con ✓) para los pasos anteriores al actual, «Paso activo» (dorado) para el
     actual, «Pendiente» (gris) para los siguientes;
   - título «{{n}}. {{paso}}» (p. ej. «1. Servicio y línea»);
   - una línea de datos (abajo); si no hay nada capturado, «Sin capturar»;
   - en las completadas, un botón lápiz con etiqueta accesible «Editar {{paso}}» que lleva a ese paso.
   - Toda la tarjeta lleva al paso con la misma regla de hoy (`canGoTo`); la del paso actual lleva `aria-current="step"`.
2. Líneas de datos (los mismos datos que hoy muestra «Resumen», separados con « • »):
   - Paso 1: código • servicio • línea • «por {{unidad}}» (unidad de avance: «máquina (WTG)» o «reparación»).
   - Paso 2: «Parque {{parque}}» • «Cliente: {{cliente}}» (cliente «—» si no hay).
   - Paso 3: «{{inicio}} → {{fin}}» • «{{n}} / {{total}} WTG» (sin «/ total» si el parque no lo tiene) • modelo.
   - Paso 4: activo → «Asignando personal y equipos»; si no → «{{e}} equipos • {{t}} técnicos» (singular «1 equipo»,
     «1 técnico»).
   - Solo se muestran las partes que tienen dato (sin « • » sueltos).
3. La tarjeta del paso activo agrega al final « • » y el indicador de autoguardado («Guardado hace 8 min»), con
   `aria-live="polite"`; se quita la línea de autoguardado que hoy va arriba del contenido.
4. Sin panel «Resumen». En un proyecto nuevo, debajo de las tarjetas: «El código definitivo se asigna al enviar.».
   «Estado al enviar: Planeación» se quita (el botón ya dice «Enviar a planeación»).
5. Colores solo con tokens del tema; textos con `tx()` y `literals.en.json`.

## No-metas
- Cambiar la validación, el orden de los pasos, los botones Atrás/Siguiente o el guardado.

## Enfoques
- **A (elegido):** `WizardTemplate` (solo lo usa el asistente de proyecto) recibe por paso `detail` (y `activeDetail`
  opcional) y dibuja las tarjetas; `ProjectWizardPage` arma las líneas y deja de pasar `summary`.
- B: tarjetas solo dentro de `ProjectWizardPage` dejando la plantilla igual: duplica la navegación de pasos.

## Decisiones del controlador (corregibles)
- «Avance por» va en la tarjeta 1 como «por máquina (WTG)» / «por reparación» (depende del servicio).
- «Sin capturar» para tarjetas sin datos; la etiqueta «Pendiente» no cambia aunque el paso tenga datos (edición).
