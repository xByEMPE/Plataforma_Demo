# Paso 4 con arrastre de técnicos — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rehacer la sección de equipos y técnicos del paso 4 del asistente en dos paneles (Equipos / Técnicos), asignando técnicos arrastrando su nombre a la tarjeta del equipo, con «Mover a ▾» como alternativa.

**Architecture:** Solo front. `TeamStep` conserva responsables y avisos; la sección de equipos y la lista de técnicos se reemplazan por `TeamBoard` (contenedor) con `TeamCard` (zona para soltar) y `TechnicianPool` (lista arrastrable). Asignar = poner al técnico en `technicianIds` y su equipo en `technicianTeams`; quitar = sacarlo de ambos. Repositorio y validación de la parte A no cambian.

**Tech Stack:** React 18 + Vite, HTML5 drag and drop nativo, Vitest + RTL (`fireEvent.dragStart/dragOver/drop` con `dataTransfer` simulado).

**Spec:** `docs/superpowers/specs/2026-12-28-paso4-arrastrar-tecnicos-design.md` (aprobado 2026-12-28).

## Global Constraints

- `tx('…')` + `src/i18n/literals.en.json`; archivos nuevos con `tx()` en `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`; colores solo con tokens (UI nueva en `MIGRATED_FILES` de `src/test/no-raw-colors.test.js`); mocks Proxy en línea; commits por ruta en español con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push; no tocar los `.md` borrados del árbol.
- Sin fotos ni avatares. Sin librerías nuevas.
- Textos exactos: «Equipos ({{n}})», «+ Nuevo equipo», «{{n}} técnicos» (singular «1 técnico»), «Editar», «Quitar», «{{n}} técnicos asignados», «Técnicos ({{n}})», «Buscar técnico por nombre…», «Todos», «Disponibles ({{n}})», «En el proyecto ({{n}})», «Disponible», «Mover a», «Quitar del proyecto», «{{n}} técnicos del proyecto sin equipo · Arrastra cada nombre a su equipo», anuncio «{{nombre}} agregado a {{equipo}}».
- Estar en el proyecto = estar en un equipo; la validación de la parte A (`validateStep('team')`) se mantiene y sus avisos siguen visibles.
- «Quitar» de un equipo con daños sigue bloqueado con el aviso de la parte A.

## Review Focus

1. **Soltar un nombre fuera de una tarjeta o sobre la misma tarjeta:** no cambia nada.
2. **Arrastrar a un técnico que ya está en otro equipo:** se mueve (no se duplica) y la ficha desaparece del equipo anterior.
3. **Tableta / teclado:** «Mover a ▾» asigna, cambia y quita igual que el arrastre.
4. **Proyecto viejo con técnicos sin equipo:** aparece el aviso con el número correcto y esos técnicos se pueden arrastrar o quitar.
5. **Equipo renombrado con «Editar»:** el nuevo nombre se ve en la tarjeta, en el estado de cada técnico y en el menú «Mover a».

---

### Task 1: tablero de equipos y técnicos

**Files:**
- Create: `src/pages/operations/projects/TeamBoard.jsx` (contenedor + aviso + región `aria-live`), `src/pages/operations/projects/TeamCard.jsx`, `src/pages/operations/projects/TechnicianPool.jsx`, `src/pages/operations/projects/teamColors.js` (paleta de 6 clases de tokens por índice)
- Modify: `src/pages/operations/projects/ProjectWizardSteps.jsx` (`TeamStep` usa `TeamBoard` en lugar de `TeamsSection` y de la lista con casillas); quitar `TeamsSection.jsx` si queda sin uso
- Test: `src/pages/operations/projects/team-board.test.jsx` (nuevo) y ajustar `project-wizard.test.jsx`

**Interfaces:**
- Consumes: borrador `{ teams: [{ key, id?, name, damageCount? }], technicianIds: string[], technicianTeams: { [id]: teamKey|null } }`; `set(patch | prev => patch)`; `nextTeamName`, `newTeamKey` de `projectWizardLogic.js`; personas `{ id, name, isTechnician, roles }`.
- Produces: `TeamBoard({ draft, set, people })`.

- [ ] **Step 1: Pruebas que fallan** (`team-board.test.jsx`): soltar «ARATH…» en la tarjeta «Equipo 2» lo agrega a `technicianIds` con `technicianTeams[id]` = clave de Equipo 2 y aparece su ficha; soltarlo luego en «Equipo 3» lo mueve (una sola ficha); soltar en zona vacía no cambia nada; «✕» lo saca de `technicianIds` y de `technicianTeams`; «Mover a ▾» → «Equipo 2» asigna y «Quitar del proyecto» saca; filtros «Disponibles»/«En el proyecto» y buscador; contadores; «+ Nuevo equipo» crea «Equipo N» y «Editar» renombra (el nombre cambia en estado y menú); «Quitar» de un equipo con `damageCount > 0` está deshabilitado con el aviso; aviso de técnicos viejos sin equipo con su número; anuncio `aria-live` tras soltar; no hay `<img>`.
- [ ] **Step 2:** `npx vitest run src/pages/operations/projects` → FAIL.
- [ ] **Step 3:** implementar (HTML5 DnD: `draggable`, `onDragStart` con el id en `dataTransfer`, `onDragOver` con `preventDefault` y resaltado, `onDrop`).
- [ ] **Step 4:** `npx vitest run src/pages/operations/projects src/i18n src/test src/config` → PASS; lint; suite completa (línea base 132 archivos / 2081).
- [ ] **Step 5: Commit** `feat(operaciones): paso 4 con tablero de equipos y técnicos que se arrastran`.

### Task 2: verificación y entrega

**Files:**
- Modify: `docs/ENTREGA.md`

- [ ] **Step 1:** navegador (lo hace el controlador) como planner de palas: editar PE-0001-26, crear un equipo, arrastrar técnicos, moverlos, quitarlos, usar «Mover a», guardar y comprobar en la base.
- [ ] **Step 2:** `docs/ENTREGA.md`: el paso 4 con arrastre. Commit `docs: entrega con el paso 4 de arrastre`.
