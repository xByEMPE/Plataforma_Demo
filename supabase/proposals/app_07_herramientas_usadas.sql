-- app_07_herramientas_usadas.sql  (APLICADO 2026-12-24 en avances-norm-db; prueba 96 en verde)
-- App de campo, parte 7: herramientas que el técnico marcó como usadas en una reparación (decisión del usuario, 2026-12-24:
-- «el técnico debe mostrar o seleccionar las herramientas que se usaron marcándolas, aquí no se muestran por pasos»).
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube sin su autorización. Necesita cal_06 (`tools`).
--
-- Qué hace:
--   • `repair_damage_tools`: una fila por daño y herramienta. Va por daño, no por paso. Desmarcar no borra: is_used = false,
--     porque la app no borra filas y así el cambio llega al servidor aunque se haga sin señal.
--   • El informe PRO-002 puede imprimir el catálogo completo y poner la X donde is_used es verdadero.
--   • Escribe el equipo del daño (app o portal). Lee el equipo y quien ve el daño; el cliente no. Nadie borra desde el portal.
--   • Se puede corregir después de finalizar el daño (decisión del usuario, 2026-12-24: el técnico corrige en el portal), hasta que
--     Calidad lo libera al cliente (private.repair_released). Después, solo quien tiene repair_reviews:reopen. Todo queda auditado.
--
-- Diseño: docs/superpowers/specs/2026-12-24-herramientas-consulta-design.md
-- Pruebas: docker/local-db/tests/96_app_07_herramientas_usadas.sql

BEGIN;

DO $$ BEGIN
  IF to_regclass('public.tools') IS NULL THEN RAISE EXCEPTION 'Falta cal_06'; END IF;
END $$;

CREATE TABLE public.repair_damage_tools (
  damage_id  uuid NOT NULL REFERENCES public.repair_damages (id),
  tool_id    smallint NOT NULL REFERENCES public.tools (id),
  is_used    boolean NOT NULL DEFAULT true,
  marked_by  uuid NOT NULL REFERENCES public.collaborators (id),
  marked_at  timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (damage_id, tool_id)
);
CREATE INDEX repair_damage_tools_tool_id_idx ON public.repair_damage_tools (tool_id);
COMMENT ON TABLE public.repair_damage_tools IS 'Herramientas usadas en la reparación de un daño, marcadas por el técnico. is_used = false: se desmarcó.';

ALTER TABLE public.repair_damage_tools ENABLE ROW LEVEL SECURITY;
CREATE POLICY repair_damage_tools_select ON public.repair_damage_tools FOR SELECT TO authenticated
  USING (NOT (SELECT private.has_role('client'))
         AND (private.is_damage_member(damage_id) OR damage_id IN (SELECT private.visible_damage_ids())));
CREATE POLICY repair_damage_tools_insert ON public.repair_damage_tools FOR INSERT TO authenticated
  WITH CHECK (private.is_damage_member(damage_id));
CREATE POLICY repair_damage_tools_update ON public.repair_damage_tools FOR UPDATE TO authenticated
  USING (private.is_damage_member(damage_id)) WITH CHECK (private.is_damage_member(damage_id));
REVOKE ALL ON public.repair_damage_tools FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.repair_damage_tools TO authenticated;

-- Finalizado sí se corrige; liberado no (guard_finalized_damage_children, la de los materiales, cerraría antes).
CREATE OR REPLACE FUNCTION private.guard_released_damage_tools() RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF current_user = 'authenticated' AND private.repair_released(NEW.damage_id)
     AND NOT (SELECT private.has_permission('repair_reviews', 'reopen')) THEN
    RAISE EXCEPTION 'El daño ya está liberado y no admite cambios' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_released_damage_tools() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER repair_damage_tools_guard_released_damage BEFORE INSERT OR UPDATE ON public.repair_damage_tools
  FOR EACH ROW EXECUTE FUNCTION private.guard_released_damage_tools();
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.repair_damage_tools
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Reversa (solo Docker):
-- BEGIN; DROP TABLE public.repair_damage_tools; DROP FUNCTION private.guard_released_damage_tools(); NOTIFY pgrst, 'reload schema'; COMMIT;
