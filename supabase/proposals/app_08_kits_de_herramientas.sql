-- app_08_kits_de_herramientas.sql  (propuesta; SOLO Docker, ensayo en avances-norm-db)
-- App de campo, parte 8: el técnico confirma qué kit de herramientas usó en una reparación (decisión del usuario, 2026-12-28).
-- Nunca se aplica en Supabase nube sin su autorización. Necesita cal_06 (`tools`) y app_07 (`repair_damage_tools`).
--
-- Qué hace:
--   • `field_tool_kits` y `field_tool_kit_items`: los kits A, B y C del libro «Tools Kit A B C», con su lista completa (B trae lo de
--     A, C trae lo de B). Las filas «Toolkit C (only Lightning)» son opcionales: solo cuentan si fue reparación de pararrayos.
--     No se llaman `tool_kits` porque cal_06 borra esa tabla cada vez que se corre.
--   • `repair_damage_tool_kits`: un kit por daño. `tool_ids` es la lista que se confirmó; si llega NULL se toma del kit.
--   • Al guardar un kit se llena `repair_damage_tools`: lo del kit en true y lo demás en false. El informe sigue leyendo esa tabla.
--     Reenviar lo mismo no la toca (no deshace una corrección del portal) y una confirmación más vieja que la guardada se ignora.
--   • Permisos y candado de daño liberado: los de app_07.
--
-- Diseño: docs/superpowers/specs/2026-12-28-herramientas-por-kit-design.md
-- Pruebas: docker/local-db/tests/91_app_08_kits_de_herramientas.sql

BEGIN;

DO $$ BEGIN
  IF to_regclass('public.tools') IS NULL THEN RAISE EXCEPTION 'Falta cal_06'; END IF;
  IF to_regclass('public.repair_damage_tools') IS NULL THEN RAISE EXCEPTION 'Falta app_07'; END IF;
END $$;

-- 1) Catálogo de kits ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public.field_tool_kits (
  code           text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_]{1,20}$'),
  name           text NOT NULL UNIQUE,
  description    text,
  optional_label text,   -- texto de la casilla que agrega las herramientas opcionales; NULL si el kit no tiene
  sort_order     smallint NOT NULL,
  is_active      boolean NOT NULL DEFAULT true
);
CREATE TABLE public.field_tool_kit_items (
  kit_code    text NOT NULL REFERENCES public.field_tool_kits (code),
  tool_id     smallint NOT NULL REFERENCES public.tools (id),
  is_optional boolean NOT NULL DEFAULT false,
  PRIMARY KEY (kit_code, tool_id)
);
CREATE INDEX field_tool_kit_items_tool_id_idx ON public.field_tool_kit_items (tool_id);
COMMENT ON TABLE public.field_tool_kits IS 'Kits de herramientas que el técnico puede confirmar en la app. Para retirar uno: is_active = false.';
COMMENT ON TABLE public.field_tool_kit_items IS 'Contenido completo de cada kit. is_optional: solo cuenta si se marca la casilla del kit.';

INSERT INTO public.field_tool_kits (code, name, description, optional_label, sort_order) VALUES
  ('A', 'Kit A', 'Herramienta básica', NULL, 1),
  ('B', 'Kit B', 'Todo el Kit A, más mantas calefactoras, vacío y compresor', NULL, 2),
  ('C', 'Kit C', 'Todo el Kit B, más mantas y termómetro para carbono', 'Fue reparación de pararrayos', 3);

-- sort_order de cal_06 es el orden de la hoja: 1–13 kit A · 14–27 kit B · 28–30 kit C · 31–39 kit C «only Lightning»
INSERT INTO public.field_tool_kit_items (kit_code, tool_id, is_optional)
SELECT k.code, t.id, t.sort_order > 30
  FROM (VALUES ('A', 13), ('B', 27), ('C', 39)) AS k (code, hasta) JOIN public.tools t ON t.sort_order <= k.hasta;

-- 2) Kit confirmado en un daño --------------------------------------------------------------------------------------------------------
CREATE TABLE public.repair_damage_tool_kits (
  damage_id         uuid PRIMARY KEY REFERENCES public.repair_damages (id),
  kit_code          text NOT NULL REFERENCES public.field_tool_kits (code),
  includes_optional boolean NOT NULL DEFAULT false,
  tool_ids          smallint[] NOT NULL CHECK (cardinality(tool_ids) > 0),
  confirmed_by      uuid NOT NULL REFERENCES public.collaborators (id),
  confirmed_at      timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX repair_damage_tool_kits_kit_code_idx ON public.repair_damage_tool_kits (kit_code);
COMMENT ON TABLE public.repair_damage_tool_kits IS 'Kit de herramientas que el técnico confirmó en un daño. Al guardarlo se llena repair_damage_tools.';
COMMENT ON COLUMN public.repair_damage_tool_kits.tool_ids IS 'Herramientas confirmadas, como estaban ese día. NULL al guardar: se toman del kit.';

CREATE FUNCTION private.prepare_damage_tool_kit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  NEW.confirmed_at := least(NEW.confirmed_at, now()); -- un teléfono adelantado no bloquea las correcciones siguientes
  IF TG_OP = 'UPDATE' THEN
    IF NEW.confirmed_at < OLD.confirmed_at THEN RETURN OLD; END IF; -- envío atrasado de un teléfono: ya hay algo más nuevo
    IF NEW.tool_ids IS NOT DISTINCT FROM OLD.tool_ids
       AND (NEW.kit_code, NEW.includes_optional) IS DISTINCT FROM (OLD.kit_code, OLD.includes_optional) THEN
      NEW.tool_ids := NULL; -- cambió el kit sin mandar la lista: se vuelve a tomar
    END IF;
  END IF;
  IF NEW.includes_optional
     AND NOT EXISTS (SELECT 1 FROM public.field_tool_kits k WHERE k.code = NEW.kit_code AND k.optional_label IS NOT NULL) THEN
    RAISE EXCEPTION 'El kit % no tiene herramientas opcionales', NEW.kit_code USING ERRCODE = '23514';
  END IF;
  IF NEW.tool_ids IS NULL THEN
    NEW.tool_ids := (SELECT array_agg(i.tool_id ORDER BY i.tool_id) FROM public.field_tool_kit_items i
                      WHERE i.kit_code = NEW.kit_code AND (NEW.includes_optional OR NOT i.is_optional));
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE FUNCTION private.apply_damage_tool_kit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.kit_code, NEW.includes_optional, NEW.tool_ids)
                          IS NOT DISTINCT FROM (OLD.kit_code, OLD.includes_optional, OLD.tool_ids) THEN
    RETURN NULL; -- reenvío de lo mismo: no deshace lo que se corrigió después
  END IF;
  UPDATE public.repair_damage_tools
     SET is_used = false, marked_by = NEW.confirmed_by, marked_at = NEW.confirmed_at, updated_at = now()
   WHERE damage_id = NEW.damage_id AND is_used AND tool_id <> ALL (NEW.tool_ids);
  INSERT INTO public.repair_damage_tools AS u (damage_id, tool_id, is_used, marked_by, marked_at)
  SELECT NEW.damage_id, t.id, true, NEW.confirmed_by, NEW.confirmed_at FROM (SELECT DISTINCT unnest(NEW.tool_ids) AS id) t
  ON CONFLICT (damage_id, tool_id) DO UPDATE
     SET is_used = true, marked_by = EXCLUDED.marked_by, marked_at = EXCLUDED.marked_at, updated_at = now()
   WHERE NOT u.is_used;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.prepare_damage_tool_kit(), private.apply_damage_tool_kit() FROM PUBLIC, anon, authenticated;

-- El candado va antes (los disparadores corren por orden alfabético) y con el usuario real, no como dueño.
CREATE TRIGGER a_guard_released_damage BEFORE INSERT OR UPDATE ON public.repair_damage_tool_kits
  FOR EACH ROW EXECUTE FUNCTION private.guard_released_damage_tools();
CREATE TRIGGER b_prepare_damage_tool_kit BEFORE INSERT OR UPDATE ON public.repair_damage_tool_kits
  FOR EACH ROW EXECUTE FUNCTION private.prepare_damage_tool_kit();
CREATE TRIGGER apply_damage_tool_kit AFTER INSERT OR UPDATE ON public.repair_damage_tool_kits
  FOR EACH ROW EXECUTE FUNCTION private.apply_damage_tool_kit();

-- 3) RLS, privilegios y auditoría ----------------------------------------------------------------------------------------------------
ALTER TABLE public.field_tool_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_tool_kit_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repair_damage_tool_kits ENABLE ROW LEVEL SECURITY;

CREATE POLICY field_tool_kits_select ON public.field_tool_kits FOR SELECT TO authenticated USING ((SELECT private.is_staff()));
CREATE POLICY field_tool_kits_write ON public.field_tool_kits FOR ALL TO authenticated
  USING ((SELECT private.has_permission('warehouse', 'write'))) WITH CHECK ((SELECT private.has_permission('warehouse', 'write')));
CREATE POLICY field_tool_kit_items_select ON public.field_tool_kit_items FOR SELECT TO authenticated USING ((SELECT private.is_staff()));
CREATE POLICY field_tool_kit_items_write ON public.field_tool_kit_items FOR ALL TO authenticated
  USING ((SELECT private.has_permission('warehouse', 'write'))) WITH CHECK ((SELECT private.has_permission('warehouse', 'write')));

CREATE POLICY repair_damage_tool_kits_select ON public.repair_damage_tool_kits FOR SELECT TO authenticated
  USING (NOT (SELECT private.has_role('client'))
         AND (private.is_damage_member(damage_id) OR damage_id IN (SELECT private.visible_damage_ids())));
CREATE POLICY repair_damage_tool_kits_insert ON public.repair_damage_tool_kits FOR INSERT TO authenticated
  WITH CHECK (private.is_damage_member(damage_id));
CREATE POLICY repair_damage_tool_kits_update ON public.repair_damage_tool_kits FOR UPDATE TO authenticated
  USING (private.is_damage_member(damage_id)) WITH CHECK (private.is_damage_member(damage_id));

REVOKE ALL ON public.field_tool_kits, public.field_tool_kit_items, public.repair_damage_tool_kits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.field_tool_kits, public.field_tool_kit_items TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.repair_damage_tool_kits TO authenticated;

CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.field_tool_kits
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.field_tool_kit_items
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.repair_damage_tool_kits
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- Seguros ----------------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT array_agg(n ORDER BY kit_code) FROM (SELECT kit_code, count(*) FILTER (WHERE NOT is_optional) AS n
            FROM public.field_tool_kit_items GROUP BY kit_code) x) = ARRAY[13, 27, 30]::bigint[], 'app_08: los kits no traen 13, 27 y 30';
  ASSERT (SELECT count(*) FROM public.field_tool_kit_items WHERE is_optional) = 9
     AND NOT EXISTS (SELECT 1 FROM public.field_tool_kit_items WHERE is_optional AND kit_code <> 'C'), 'app_08: las de pararrayos deben ser 9, solo del C';
  ASSERT (SELECT min(sort_order) FROM public.tools WHERE name IN ('Manta calefactora 1300 * 1300 mm 230v')) = 14
     AND (SELECT sort_order FROM public.tools WHERE name = 'MARTILLO, MADERA DE NYLON HNDL 50X340MM 898G') = 27
     AND (SELECT sort_order FROM public.tools WHERE name = 'Llave de 17 mm') = 31, 'app_08: cambió el orden de cal_06, revisar los kits';
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Reversa (solo Docker):
-- BEGIN; DROP TABLE public.repair_damage_tool_kits, public.field_tool_kit_items, public.field_tool_kits;
-- DROP FUNCTION private.prepare_damage_tool_kit(), private.apply_damage_tool_kit(); NOTIFY pgrst, 'reload schema'; COMMIT;
