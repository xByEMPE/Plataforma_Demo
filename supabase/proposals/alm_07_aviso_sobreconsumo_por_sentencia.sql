-- alm_07_aviso_sobreconsumo_por_sentencia.sql  (APLICADO en avances-norm-db 2026-12-22; prueba 83 en verde)
-- Etapa 2 de Almacén (spec docs/superpowers/specs/2026-12-22-almacen-consumo-design.md; corrección de la revisión de la rama).
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- Por qué: el aviso de consumo mayor al saldo (alm_02, D3, RN-ALM-07) era un trigger AFTER INSERT FOR EACH ROW que avisaba cuando
-- `saldo_después < 0 AND saldo_después + NEW.quantity >= 0`. En un INSERT de varios renglones todos los triggers de fila corren al
-- final de la sentencia y ven el saldo FINAL: cada renglón que por sí solo «cabría» en la condición vuelve a avisar. El seed de la
-- etapa 2 dejó 2 avisos duplicados y la app de campo inserta en lote por PostgREST (mismo camino).
--
-- Qué hace: private.notify_material_overuse() pasa a ser de sentencia (AFTER INSERT … REFERENCING NEW TABLE AS new_rows FOR EACH
-- STATEMENT). Agrupa los renglones nuevos no anulados por (equipo, material) con la misma regla de equipo que
-- private.team_material_flows_all() (project_technicians del que registró, en ese proyecto, con equipo); after = saldo del equipo
-- (private.team_material_balance) y before = after + lo insertado en la sentencia. Avisa UNA vez por cruce (after < 0 AND
-- before >= 0) a los mismos destinatarios de antes (usuarios con rol almacen + el usuario del planner del proyecto).
-- Título igual ('Consumo mayor al saldo del equipo': el front lo busca por ese texto); cuerpo
-- '<código o nombre del material>: saldo <after> en <equipo> (<código del proyecto>)'.
-- No borra avisos existentes (los duplicados del seed se quedan; el front los deduplica por cuerpo).
-- Idempotente: se puede volver a correr completa (DROP TRIGGER IF EXISTS + CREATE OR REPLACE).
--
-- Pruebas: docker/local-db/tests/83_alm_07_aviso_sobreconsumo_por_sentencia.sql

BEGIN;

-- El trigger de fila usa la misma función: se quita antes de cambiarla (una función de sentencia no tiene NEW).
DROP TRIGGER IF EXISTS repair_material_consumptions_overuse ON public.repair_material_consumptions;

-- Consumo excedido (D3, RN-ALM-07): avisa una vez por sentencia y (equipo, material) cuando el saldo cruza a negativo.
-- DEFINER: avisa el sistema.
CREATE OR REPLACE FUNCTION private.notify_material_overuse() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  g record;
BEGIN
  FOR g IN
    SELECT s.team_id, s.material_id, s.project_id, s.after_qty
      FROM (SELECT a.team_id, a.material_id, a.project_id, a.added,
                   private.team_material_balance(a.team_id, a.material_id) AS after_qty
              FROM (SELECT pt.team_id, n.material_id, n.project_id, sum(n.quantity) AS added
                      FROM new_rows n
                      JOIN public.project_technicians pt
                        ON pt.project_id = n.project_id AND pt.collaborator_id = n.recorded_by AND pt.team_id IS NOT NULL
                     WHERE NOT n.voided
                     GROUP BY pt.team_id, n.material_id, n.project_id) a) s
     WHERE s.after_qty < 0 AND s.after_qty + s.added >= 0
  LOOP
    PERFORM private.notify_user(u.user_id, 'sistema', 'Consumo mayor al saldo del equipo',
                                format('%s: saldo %s en %s (%s)', coalesce(m.code, m.name), g.after_qty, t.name, p.code), NULL)
       FROM public.materials m, public.project_teams t, public.projects_backoffice p,
            (SELECT ur.user_id FROM public.user_roles ur WHERE ur.role_key = 'almacen'
             UNION SELECT c.user_id FROM public.projects_backoffice pp JOIN public.collaborators c ON c.id = pp.planner_id
              WHERE pp.id = g.project_id) u
      WHERE m.id = g.material_id AND t.id = g.team_id AND p.id = g.project_id AND u.user_id IS NOT NULL;
  END LOOP;
  RETURN NULL;
END $$;

ALTER FUNCTION private.notify_material_overuse() OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION private.notify_material_overuse() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER repair_material_consumptions_overuse AFTER INSERT ON public.repair_material_consumptions
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION private.notify_material_overuse();

-- Seguros ------------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT (tgtype & 1) = 0 AND tgnewtable = 'new_rows' FROM pg_trigger
           WHERE tgrelid = 'public.repair_material_consumptions'::regclass AND tgname = 'repair_material_consumptions_overuse'),
         'alm_07: repair_material_consumptions_overuse no quedó FOR EACH STATEMENT con la tabla de transición new_rows';
  ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = 'private.notify_material_overuse()'::regprocedure),
         'alm_07: notify_material_overuse debe ser SECURITY DEFINER (avisa el sistema)';
  ASSERT NOT has_function_privilege('authenticated', 'private.notify_material_overuse()', 'EXECUTE'),
         'alm_07: authenticated no debe ejecutar notify_material_overuse';
END $$;

COMMIT;

-- Reversa (solo Docker): volver al trigger de fila de alm_02 —
-- BEGIN;
--   DROP TRIGGER IF EXISTS repair_material_consumptions_overuse ON public.repair_material_consumptions;
--   -- volver a crear private.notify_material_overuse() como en alm_02 (sección 4, «Consumo excedido», con NEW y sin proyecto en
--   -- el cuerpo) y su trigger:
--   CREATE TRIGGER repair_material_consumptions_overuse AFTER INSERT ON public.repair_material_consumptions
--     FOR EACH ROW EXECUTE FUNCTION private.notify_material_overuse();
--   REVOKE EXECUTE ON FUNCTION private.notify_material_overuse() FROM PUBLIC, anon, authenticated;
-- COMMIT;
