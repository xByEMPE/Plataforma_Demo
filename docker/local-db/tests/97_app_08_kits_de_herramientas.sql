-- Pruebas de supabase/proposals/app_08_kits_de_herramientas.sql. Todo se revierte (ROLLBACK).
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/97_app_08_kits_de_herramientas.sql
-- JOSE = técnico dentro del equipo (se agrega dentro de la prueba) · FER = técnico fuera del proyecto
-- En este repo: JOSE = repairer@vindgroup.test (Técnico Demo Uno) y FER = auxiliar@vindgroup.test (Técnico Demo Dos), cuentas ficticias de Docker.

BEGIN;

SELECT set_config('t.dano', (SELECT d.id::text FROM public.repair_damages d
         WHERE d.status = 'en_proceso' AND d.turbine_id IS NOT NULL
           AND EXISTS (SELECT 1 FROM public.project_teams t WHERE t.project_id = d.project_id AND t.is_active)
           AND NOT EXISTS (SELECT 1 FROM public.repair_damage_tool_kits k WHERE k.damage_id = d.id)
         ORDER BY d.id LIMIT 1), true);
SELECT set_config('t.proy', (SELECT project_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.jose', (SELECT id::text FROM public.collaborators WHERE user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'), true),
       set_config('t.fer', (SELECT id::text FROM public.collaborators WHERE user_id = '839c5623-7541-8448-5b7e-e50b11bba8d3'), true);
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, is_active)
VALUES (current_setting('t.proy')::uuid, current_setting('t.jose')::uuid,
        (SELECT id FROM public.project_teams WHERE project_id = current_setting('t.proy')::uuid AND is_active ORDER BY id LIMIT 1), true)
ON CONFLICT (project_id, collaborator_id) DO UPDATE SET team_id = EXCLUDED.team_id, is_active = true;
UPDATE public.project_technicians SET is_active = false
 WHERE project_id = current_setting('t.proy')::uuid AND collaborator_id = current_setting('t.fer')::uuid;
SELECT set_config('t.taladro', (SELECT id::text FROM public.tools WHERE name = 'Taladro 230 V Bosch'), true),
       set_config('t.megger', (SELECT id::text FROM public.tools WHERE name = 'MEGGER miliohmetro'), true);

CREATE FUNCTION pg_temp.usadas() RETURNS bigint LANGUAGE sql AS
  $$ SELECT count(*) FROM public.repair_damage_tools WHERE damage_id = current_setting('t.dano')::uuid AND is_used $$;

-- T1 JOSE ve los tres kits y confirma el B sin mandar la lista: la base la toma del kit y llena las herramientas usadas
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE d uuid := current_setting('t.dano')::uuid; j uuid := current_setting('t.jose')::uuid; BEGIN
  ASSERT (SELECT string_agg(code, '' ORDER BY sort_order) FROM public.field_tool_kits WHERE is_active) = 'ABC', 'T1 no ve los tres kits';
  INSERT INTO public.repair_damage_tool_kits (damage_id, kit_code, tool_ids, confirmed_by, confirmed_at) VALUES (d, 'B', NULL, j, now() - interval '5 hours');
  ASSERT (SELECT cardinality(tool_ids) FROM public.repair_damage_tool_kits WHERE damage_id = d) = 27, 'T1 el kit B no guardó 27';
  ASSERT pg_temp.usadas() = 27, 'T1 no llenó 27 herramientas usadas';
END $$;

-- T2 cambia a C con pararrayos (39), luego a A (13): lo que ya no está queda en false, no se borra
DO $$ DECLARE d uuid := current_setting('t.dano')::uuid; BEGIN
  UPDATE public.repair_damage_tool_kits SET kit_code = 'C', includes_optional = true, confirmed_at = now() - interval '4 hours' WHERE damage_id = d;
  ASSERT pg_temp.usadas() = 39, 'T2 C con pararrayos no son 39';
  UPDATE public.repair_damage_tool_kits SET includes_optional = false, confirmed_at = now() - interval '3 hours' WHERE damage_id = d;
  ASSERT pg_temp.usadas() = 30, 'T2 C sin pararrayos no son 30';
  ASSERT NOT (SELECT is_used FROM public.repair_damage_tools WHERE damage_id = d AND tool_id = current_setting('t.megger')::smallint), 'T2 el Megger sigue usado';
  UPDATE public.repair_damage_tool_kits SET kit_code = 'A', confirmed_at = now() - interval '2 hours' WHERE damage_id = d;
  ASSERT pg_temp.usadas() = 13 AND (SELECT count(*) FROM public.repair_damage_tools WHERE damage_id = d) = 39, 'T2 A no son 13 usadas de 39 filas';
END $$;

-- T3 corregida una herramienta en el portal, reenviar lo mismo no la deshace; una confirmación más vieja se ignora sin error
DO $$ DECLARE d uuid := current_setting('t.dano')::uuid; j uuid := current_setting('t.jose')::uuid; k public.repair_damage_tool_kits; BEGIN
  UPDATE public.repair_damage_tools SET is_used = true WHERE damage_id = d AND tool_id = current_setting('t.taladro')::smallint;
  SELECT * INTO k FROM public.repair_damage_tool_kits WHERE damage_id = d;
  INSERT INTO public.repair_damage_tool_kits (damage_id, kit_code, includes_optional, tool_ids, confirmed_by, confirmed_at)
  VALUES (d, k.kit_code, k.includes_optional, k.tool_ids, k.confirmed_by, k.confirmed_at)
  ON CONFLICT (damage_id) DO UPDATE SET kit_code = EXCLUDED.kit_code, includes_optional = EXCLUDED.includes_optional,
    tool_ids = EXCLUDED.tool_ids, confirmed_by = EXCLUDED.confirmed_by, confirmed_at = EXCLUDED.confirmed_at;
  ASSERT pg_temp.usadas() = 14, 'T3 el reenvío deshizo la corrección';
  UPDATE public.repair_damage_tool_kits SET kit_code = 'B', tool_ids = NULL, confirmed_at = now() - interval '6 hours' WHERE damage_id = d;
  ASSERT (SELECT kit_code FROM public.repair_damage_tool_kits WHERE damage_id = d) = 'A' AND pg_temp.usadas() = 14, 'T3 una confirmación vieja pisó la nueva';
END $$;

-- T4 la lista que manda el teléfono es la que cuenta, y se rechaza lo que no existe
DO $$ DECLARE d uuid := current_setting('t.dano')::uuid; BEGIN
  UPDATE public.repair_damage_tool_kits SET kit_code = 'B', tool_ids = ARRAY[current_setting('t.taladro')::smallint], confirmed_at = now() - interval '1 hour' WHERE damage_id = d;
  ASSERT pg_temp.usadas() = 1, 'T4 no respetó la lista confirmada';
  BEGIN
    UPDATE public.repair_damage_tool_kits SET tool_ids = ARRAY[9999]::smallint[], confirmed_at = now() WHERE damage_id = d;
    ASSERT false, 'T4 aceptó una herramienta que no existe';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE public.repair_damage_tool_kits SET includes_optional = true, confirmed_at = now() WHERE damage_id = d;
    ASSERT false, 'T4 aceptó pararrayos en el kit B';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM public.repair_damage_tool_kits WHERE damage_id = d;
    ASSERT false, 'T4 pudo borrar';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.field_tool_kits (code, name, sort_order) VALUES ('Z', 'Kit Z', 9);
    ASSERT false, 'T4 un técnico creó un kit';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- T5 FER, fuera del equipo, ni ve ni confirma
SELECT set_config('request.jwt.claims', '{"sub":"839c5623-7541-8448-5b7e-e50b11bba8d3","role":"authenticated"}', true);
DO $$ DECLARE n int; BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_tool_kits WHERE damage_id = current_setting('t.dano')::uuid), 'T5 FER ve el kit';
  UPDATE public.repair_damage_tool_kits SET kit_code = 'A', confirmed_at = now() WHERE damage_id = current_setting('t.dano')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'T5 FER cambió el kit';
END $$;
RESET ROLE;

-- T6 el cliente no ve nada
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'client@vindgroup.test'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_tool_kits) AND NOT EXISTS (SELECT 1 FROM public.field_tool_kits)
     AND NOT EXISTS (SELECT 1 FROM public.field_tool_kit_items), 'T6 el cliente ve kits';
END $$;
RESET ROLE;

-- T7 finalizado todavía se corrige; liberado por Calidad ya no
UPDATE public.repair_damages SET status = 'finalizado' WHERE id = current_setting('t.dano')::uuid;
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  UPDATE public.repair_damage_tool_kits SET kit_code = 'A', tool_ids = NULL, confirmed_at = now() + interval '3 days' WHERE damage_id = current_setting('t.dano')::uuid;
  ASSERT pg_temp.usadas() = 13, 'T7 no pudo corregir un daño finalizado';
  ASSERT (SELECT confirmed_at FROM public.repair_damage_tool_kits WHERE damage_id = current_setting('t.dano')::uuid) = now(), 'T7 guardó una fecha futura';
END $$;
RESET ROLE;
INSERT INTO public.repair_damage_signoffs (damage_id, signer_role, legacy_signer_id) VALUES (current_setting('t.dano')::uuid, 'calidad', 'prueba 97') ON CONFLICT DO NOTHING;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    UPDATE public.repair_damage_tool_kits SET kit_code = 'B', confirmed_at = now() + interval '1 minute' WHERE damage_id = current_setting('t.dano')::uuid;
    RAISE EXCEPTION 'T7 cambió un daño liberado';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE '%liberado%', SQLERRM; END;
END $$;
RESET ROLE;

\echo '97_app_08: OK'
ROLLBACK;
