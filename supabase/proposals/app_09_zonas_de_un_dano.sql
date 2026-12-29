-- app_09_zonas_de_un_dano.sql  (propuesta; SOLO Docker, ensayo en avances-norm-db)
-- App de campo, parte 9: un daño se puede trabajar en varias zonas de la pala (aprobado por el usuario, 2026-12-28).
-- Nunca se aplica en Supabase nube sin su autorización. Necesita app_08 y PostgreSQL 15 o posterior (NULLS NOT DISTINCT).
--
-- Qué hace:
--   • `repair_damage_zones`: las zonas AGREGADAS a un daño (sección y lado de `repair_locations`). La principal no se guarda: es la
--     ubicación con la que llegó el daño.
--   • `zone_id` en `process_runs`, `photos` y `repair_material_consumptions`. Nulo = zona principal; así lo que ya existe no cambia.
--     La zona debe ser del mismo daño. Un consumo con zona exige paso: «General» es de todo el daño.
--   • `process_runs` pasa de único por (daño, proceso) a único por (daño, zona, proceso); el nulo cuenta como un valor.
--   • `damage_day_progress.zones_at_close`: avance de cada zona al cerrar el día.
--   • Capturar siempre gana a quitar: quitar una zona con captura la deja activa, sin error, y una captura en una zona quitada la
--     reactiva. Captura = proceso con datos o ya enviado, cualquier foto o consumo sin anular.
--   • Permisos, auditoría y candado de daño finalizado: los de `process_runs`. Las zonas no se borran.
--   • Una zona con la misma ubicación que el daño se acepta: rechazarla podría dejar capturas sin poder enviarse.
--
-- Diseño: docs/superpowers/specs/2026-12-28-danos-en-varias-zonas-design.md
-- Pruebas: docker/local-db/tests/98_app_09_zonas_de_un_dano.sql

BEGIN;

DO $$ BEGIN
  IF to_regclass('public.repair_damage_tool_kits') IS NULL THEN RAISE EXCEPTION 'Falta app_08'; END IF;
END $$;

-- 1) Zonas agregadas ------------------------------------------------------------------------------------------------------------------
CREATE TABLE public.repair_damage_zones (
  id          uuid PRIMARY KEY,
  damage_id   uuid NOT NULL REFERENCES public.repair_damages (id),
  location_id smallint NOT NULL REFERENCES public.repair_locations (id),
  added_by    uuid NOT NULL REFERENCES public.collaborators (id),
  added_at    timestamptz NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (damage_id, location_id),
  UNIQUE (id, damage_id)
);
CREATE INDEX repair_damage_zones_location_id_idx ON public.repair_damage_zones (location_id);
CREATE INDEX repair_damage_zones_added_by_idx ON public.repair_damage_zones (added_by);
COMMENT ON TABLE public.repair_damage_zones IS 'Zonas de la pala agregadas a un daño. La principal no está aquí: es repair_damages.location_id. Para contar daños, usar repair_damages.';
COMMENT ON COLUMN public.repair_damage_zones.is_active IS 'false = zona quitada. Una zona con captura siempre está activa.';

-- 2) La zona de cada captura -----------------------------------------------------------------------------------------------------------
ALTER TABLE public.process_runs
  ADD COLUMN zone_id uuid,
  ADD FOREIGN KEY (zone_id, damage_id) REFERENCES public.repair_damage_zones (id, damage_id),
  DROP CONSTRAINT process_runs_damage_id_process_id_key,
  ADD UNIQUE NULLS NOT DISTINCT (damage_id, zone_id, process_id);
ALTER TABLE public.photos
  ADD COLUMN zone_id uuid,
  ADD FOREIGN KEY (zone_id, damage_id) REFERENCES public.repair_damage_zones (id, damage_id),
  ADD CONSTRAINT photos_zone_needs_damage_check CHECK (zone_id IS NULL OR damage_id IS NOT NULL); -- sin daño, la llave no se revisa
ALTER TABLE public.repair_material_consumptions
  ADD COLUMN zone_id uuid,
  ADD FOREIGN KEY (zone_id, damage_id) REFERENCES public.repair_damage_zones (id, damage_id),
  ADD CONSTRAINT repair_material_consumptions_zone_needs_process_check CHECK (zone_id IS NULL OR process_id IS NOT NULL);
ALTER TABLE public.damage_day_progress
  ADD COLUMN zones_at_close jsonb CHECK (jsonb_typeof(zones_at_close) = 'array');
COMMENT ON COLUMN public.process_runs.zone_id IS 'Zona agregada (repair_damage_zones). Nulo = zona principal del daño.';
COMMENT ON COLUMN public.photos.zone_id IS 'Zona agregada (repair_damage_zones). Nulo = zona principal del daño.';
COMMENT ON COLUMN public.repair_material_consumptions.zone_id IS 'Zona agregada (repair_damage_zones). Nulo = zona principal; nulo y sin paso = General, de todo el daño.';
COMMENT ON COLUMN public.damage_day_progress.zones_at_close IS
  'Avance de cada zona al cerrar: [{"zone_id": uuid|null, "process_id": int|null, "done_count": int}]. process_id_at_close y done_count_at_close son de la principal.';

-- 3) Capturar gana a quitar --------------------------------------------------------------------------------------------------------------
CREATE FUNCTION private.prepare_damage_zone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    -- Dos teléfonos que mandan la misma zona a la vez: el segundo espera y actualiza. Sin esto, ON CONFLICT (id) podía chocar con la otra llave.
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.id::text, 0));
    NEW.added_at := least(NEW.added_at, now()); -- el informe ordena por esta fecha: un teléfono adelantado no la manda al final
    RETURN NEW;
  END IF;
  IF (NEW.damage_id, NEW.location_id) IS DISTINCT FROM (OLD.damage_id, OLD.location_id) THEN
    RAISE EXCEPTION 'Una zona no cambia de daño ni de ubicación' USING ERRCODE = '23514';
  END IF;
  NEW.added_by := OLD.added_by; -- cuenta quien la agregó primero, aunque otro teléfono la reenvíe
  NEW.added_at := OLD.added_at;
  IF NOT NEW.is_active THEN
    NEW.is_active := EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = NEW.damage_id AND r.zone_id = NEW.id
                                AND (r.params <> '{}' OR r.status NOT IN ('BORRADOR', 'NO_REALIZADO')))
                  OR EXISTS (SELECT 1 FROM public.photos p WHERE p.damage_id = NEW.damage_id AND p.zone_id = NEW.id)
                  OR EXISTS (SELECT 1 FROM public.repair_material_consumptions c WHERE c.damage_id = NEW.damage_id AND c.zone_id = NEW.id AND NOT c.voided);
  END IF;
  RETURN NEW;
END $$;

-- Como dueño: quien captura puede no tener permiso sobre la zona (Almacén), o el daño estar finalizado. La fila capturada ya pasó
-- sus permisos y su candado. Los WHEN de abajo deben decir lo mismo que «captura» arriba.
CREATE FUNCTION private.reactivate_captured_zone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  -- Primero se espera a quien la esté quitando en este momento; si no, aquí todavía se vería activa y quedaría quitada con captura.
  PERFORM 1 FROM public.repair_damage_zones z WHERE z.id = NEW.zone_id AND z.damage_id = NEW.damage_id FOR NO KEY UPDATE;
  UPDATE public.repair_damage_zones z SET is_active = true WHERE z.id = NEW.zone_id AND z.damage_id = NEW.damage_id AND NOT z.is_active;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.prepare_damage_zone(), private.reactivate_captured_zone() FROM PUBLIC, anon, authenticated;

-- El candado va antes (los disparadores corren por orden alfabético) y con el usuario real, no como dueño.
CREATE TRIGGER a_guard_finalized_damage BEFORE INSERT OR UPDATE ON public.repair_damage_zones
  FOR EACH ROW EXECUTE FUNCTION private.guard_finalized_damage_children();
CREATE TRIGGER b_prepare_damage_zone BEFORE INSERT OR UPDATE ON public.repair_damage_zones
  FOR EACH ROW EXECUTE FUNCTION private.prepare_damage_zone();

CREATE TRIGGER process_runs_reactivate_zone AFTER INSERT OR UPDATE ON public.process_runs
  FOR EACH ROW WHEN (NEW.zone_id IS NOT NULL AND (NEW.params <> '{}' OR NEW.status NOT IN ('BORRADOR', 'NO_REALIZADO')))
  EXECUTE FUNCTION private.reactivate_captured_zone();
CREATE TRIGGER photos_reactivate_zone AFTER INSERT OR UPDATE ON public.photos
  FOR EACH ROW WHEN (NEW.zone_id IS NOT NULL) EXECUTE FUNCTION private.reactivate_captured_zone();
CREATE TRIGGER repair_material_consumptions_reactivate_zone AFTER INSERT OR UPDATE ON public.repair_material_consumptions
  FOR EACH ROW WHEN (NEW.zone_id IS NOT NULL AND NOT NEW.voided) EXECUTE FUNCTION private.reactivate_captured_zone();

-- 4) RLS, privilegios y auditoría: los de process_runs --------------------------------------------------------------------------------
ALTER TABLE public.repair_damage_zones ENABLE ROW LEVEL SECURITY;
CREATE POLICY repair_damage_zones_select ON public.repair_damage_zones FOR SELECT TO authenticated
  USING (private.is_damage_member(damage_id) OR damage_id IN (SELECT private.visible_damage_ids()));
CREATE POLICY repair_damage_zones_insert ON public.repair_damage_zones FOR INSERT TO authenticated
  WITH CHECK (private.is_damage_member(damage_id) OR (SELECT private.has_permission('repair_reviews', 'approve')));
CREATE POLICY repair_damage_zones_update ON public.repair_damage_zones FOR UPDATE TO authenticated
  USING (private.is_damage_member(damage_id) OR (SELECT private.has_permission('repair_reviews', 'approve')))
  WITH CHECK (private.is_damage_member(damage_id) OR (SELECT private.has_permission('repair_reviews', 'approve')));

REVOKE ALL ON public.repair_damage_zones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.repair_damage_zones TO authenticated;

CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.repair_damage_zones
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- Seguros ----------------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.repair_locations) = 12, 'app_09: repair_locations debe traer las 12 ubicaciones';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.repair_damage_zones'::regclass), 'app_09: falta RLS en las zonas';
  ASSERT (SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.repair_damage_zones'::regclass) = 3,
    'app_09: las tres tablas deben apuntar a la zona';
  ASSERT (SELECT array_agg(pg_get_constraintdef(oid)) FROM pg_constraint WHERE contype = 'u' AND conrelid = 'public.process_runs'::regclass)
         = ARRAY['UNIQUE NULLS NOT DISTINCT (damage_id, zone_id, process_id)'], 'app_09: process_runs quedó con otra llave única';
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Reversa (solo Docker). Con zonas guardadas se detiene: al quitar zone_id, lo capturado en ellas pasaría por ser de la principal.
-- BEGIN; DO $$ BEGIN ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_zones), 'Hay zonas guardadas'; END $$;
--   DROP TRIGGER process_runs_reactivate_zone ON public.process_runs; DROP TRIGGER photos_reactivate_zone ON public.photos;
--   DROP TRIGGER repair_material_consumptions_reactivate_zone ON public.repair_material_consumptions;
--   ALTER TABLE public.process_runs DROP CONSTRAINT process_runs_damage_id_zone_id_process_id_key,
--     ADD CONSTRAINT process_runs_damage_id_process_id_key UNIQUE (damage_id, process_id);
--   ALTER TABLE public.process_runs DROP COLUMN zone_id; ALTER TABLE public.photos DROP COLUMN zone_id;
--   ALTER TABLE public.repair_material_consumptions DROP COLUMN zone_id; ALTER TABLE public.damage_day_progress DROP COLUMN zones_at_close;
--   DROP TABLE public.repair_damage_zones; DROP FUNCTION private.prepare_damage_zone(), private.reactivate_captured_zone();
--   NOTIFY pgrst, 'reload schema';
-- COMMIT;
