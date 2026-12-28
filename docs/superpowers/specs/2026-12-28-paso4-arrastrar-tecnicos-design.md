# Paso 4 del asistente: equipos y técnicos con arrastre — diseño corto

Fecha: 2026-12-28 · Rama: `feat/portal-etapa1b`. Aprobado por el usuario el 28-dic («la A, así está bien»).
Sigue a la parte A (`docs/superpowers/specs/2026-12-28-equipos-del-proyecto-design.md`), que ya guarda equipos y técnicos.

## Intención
La sección de equipos y técnicos del paso 4 «se ve muy simple». El usuario mostró una maqueta con dos paneles (Equipos a la
izquierda, Técnicos a la derecha, aviso de técnicos sin equipo arriba) y pidió: **«en vez de la selección, que se arrastre su
nombre al equipo»**; **sin fotos** («no lo manejamos»).

## Metas
1. **Aviso arriba** (solo si aplica): «{{n}} técnicos del proyecto sin equipo · Arrastra cada nombre a su equipo» (proyectos
   viejos que traen técnicos sin equipo).
2. **Panel Equipos:** encabezado «Equipos ({{n}})» con «+ Nuevo equipo»; una tarjeta por equipo con su nombre, una etiqueta
   de color (paleta fija por orden, con tokens), «{{n}} técnicos», los nombres de sus técnicos como fichas con «✕», y
   «Editar» (renombrar en la misma tarjeta) y «Quitar» (bloqueado con el aviso de daños de la parte A). Pie: «{{n}} técnicos
   asignados». La tarjeta es zona para soltar: se resalta mientras se arrastra un nombre encima.
3. **Panel Técnicos:** «Técnicos ({{n}})», buscador «Buscar técnico por nombre…», filtros «Todos», «Disponibles ({{n}})»,
   «En el proyecto ({{n}})»; cada renglón: asa de arrastre, nombre, estado («Disponible» o el nombre del equipo en su color)
   (~~botón «Mover a ▾»~~: quitado por el usuario el 28-dic, ver el punto 5).
4. **Asignar arrastrando:** soltar un nombre en una tarjeta lo agrega al proyecto en ese equipo; soltarlo en otra tarjeta lo
   cambia de equipo. Arrastre nativo del navegador (HTML5 drag and drop), sin librerías nuevas.
5. ~~**«Mover a ▾»**~~ **Quitado por el usuario el 28-dic** («lo de mover ya no debería de estar»; eligió «Todo "Mover a"»):
   solo se asigna arrastrando el nombre y solo se quita con la «✕» de la ficha. Consecuencia: no hay forma de asignar con
   tableta (el arrastre nativo no funciona con el dedo) ni con teclado.
6. **Quitar:** la «✕» de la ficha saca al técnico del proyecto (regresa a «Disponibles»).
7. **Regla nueva:** estar en el proyecto = estar en un equipo. Se quitan las casillas. Un técnico sin equipo solo puede venir
   de un proyecto viejo (aviso del punto 1) y se arrastra a un equipo o se quita.
8. Responsables (supervisor, planner, coordinador) se quedan arriba igual, con sus menús filtrados por rol y sus avisos.
9. Sin fotos ni avatares.

## No-metas
- Cambiar cómo se guardan equipos y técnicos (repositorio y validación de la parte A se reutilizan), ni la base de datos.

## Enfoques
- **A (elegido):** arrastre nativo + botón «Mover a ▾» para tableta y teclado; sin dependencias nuevas.
- B: librería dnd-kit (arrastre con dedo y teclado), a cambio de una dependencia nueva.

## Decisiones del controlador (corregibles)
- Paleta de etiquetas de equipo: 6 colores de los tokens del tema, por orden del equipo (se repiten después del sexto).
- La validación de guardado de la parte A se mantiene (al menos un equipo, todos con equipo, ningún equipo vacío, nombres sin
  repetir); con la regla del punto 7 «Asigna un equipo a cada técnico» solo aparece con técnicos viejos sin equipo.
- Accesibilidad: las tarjetas anuncian al soltar («{{nombre}} agregado a {{equipo}}») con una región `aria-live="polite"`;
  el asa y el renglón llevan etiqueta con el nombre.
