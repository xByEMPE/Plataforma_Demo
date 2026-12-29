-- Pruebas de supabase/proposals/app_07_herramientas_usadas.sql y del catálogo de cal_06. Todo se revierte (ROLLBACK).
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/96_app_07_herramientas_usadas.sql
-- JOSE = técnico dentro del equipo (se agrega dentro de la prueba) · FER = técnico fuera del proyecto
-- En este repo: JOSE = repairer@vindgroup.test (Técnico Demo Uno) y FER = auxiliar@vindgroup.test (Técnico Demo Dos), cuentas ficticias de Docker.

BEGIN;

SELECT set_config('t.dano', (SELECT d.id::text FROM public.repair_damages d
         WHERE d.status = 'en_proceso' AND d.turbine_id IS NOT NULL
           AND EXISTS (SELECT 1 FROM public.project_teams t WHERE t.project_id = d.project_id AND t.is_active)
         ORDER BY d.id LIMIT 1), true);
SELECT set_config('t.proy', (SELECT project_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.torre', (SELECT turbine_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.jose', (SELECT id::text FROM public.collaborators WHERE user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'), true),
       set_config('t.fer', (SELECT id::text FROM public.collaborators WHERE user_id = '839c5623-7541-8448-5b7e-e50b11bba8d3'), true);
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, is_active)
VALUES (current_setting('t.proy')::uuid, current_setting('t.jose')::uuid,
        (SELECT id FROM public.project_teams WHERE project_id = current_setting('t.proy')::uuid AND is_active ORDER BY id LIMIT 1), true)
ON CONFLICT (project_id, collaborator_id) DO UPDATE SET team_id = EXCLUDED.team_id, is_active = true;
UPDATE public.project_technicians SET is_active = false
 WHERE project_id = current_setting('t.proy')::uuid AND collaborator_id = current_setting('t.fer')::uuid;
SELECT set_config('t.h1', (SELECT id::text FROM public.tools WHERE name = 'Taladro 230 V Bosch'), true),
       set_config('t.h2', (SELECT id::text FROM public.tools WHERE name = 'Llave de 17 mm'), true);

-- T1 JOSE ve el catálogo, marca, desmarca y vuelve a mandar lo mismo
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE d uuid := current_setting('t.dano')::uuid; j uuid := current_setting('t.jose')::uuid; h smallint := current_setting('t.h1')::smallint; BEGIN
  ASSERT (SELECT count(*) FROM public.tools WHERE is_active) = 39, 'T1 no ve las 39 herramientas';
  INSERT INTO public.repair_damage_tools (damage_id, tool_id, marked_by, marked_at) VALUES (d, h, j, now()), (d, current_setting('t.h2')::smallint, j, now());
  INSERT INTO public.repair_damage_tools (damage_id, tool_id, is_used, marked_by, marked_at) VALUES (d, h, false, j, now())
    ON CONFLICT (damage_id, tool_id) DO UPDATE SET is_used = EXCLUDED.is_used, marked_by = EXCLUDED.marked_by, marked_at = EXCLUDED.marked_at;
  ASSERT (SELECT count(*) FROM public.repair_damage_tools WHERE damage_id = d) = 2, 'T1 duplicó la herramienta';
  ASSERT (SELECT NOT is_used FROM public.repair_damage_tools WHERE damage_id = d AND tool_id = h), 'T1 no se desmarcó';
  BEGIN
    INSERT INTO public.repair_damage_tools (damage_id, tool_id, marked_by, marked_at) VALUES (d, 9999, j, now());
    ASSERT false, 'T1 aceptó una herramienta que no existe';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    DELETE FROM public.repair_damage_tools WHERE damage_id = d;
    ASSERT false, 'T1 pudo borrar';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- T2 FER, fuera del equipo, ni ve ni marca
SELECT set_config('request.jwt.claims', '{"sub":"839c5623-7541-8448-5b7e-e50b11bba8d3","role":"authenticated"}', true);
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_tools), 'T2 FER ve lo marcado';
  BEGIN
    INSERT INTO public.repair_damage_tools (damage_id, tool_id, marked_by, marked_at) VALUES (current_setting('t.dano')::uuid, current_setting('t.h1')::smallint, current_setting('t.fer')::uuid, now());
    ASSERT false, 'T2 FER marcó';
  EXCEPTION WHEN insufficient_privilege OR unique_violation THEN NULL; END;
END $$;
RESET ROLE;

-- T3 el cliente no ve ni el catálogo ni lo marcado
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'client@vindgroup.test'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_tools) AND NOT EXISTS (SELECT 1 FROM public.tools), 'T3 el cliente ve herramientas';
END $$;
RESET ROLE;

-- T4 finalizado: el técnico todavía corrige (decisión del usuario, 24-dic)
UPDATE public.repair_damages SET status = 'finalizado' WHERE id = current_setting('t.dano')::uuid;
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; BEGIN
  UPDATE public.repair_damage_tools SET is_used = true WHERE damage_id = current_setting('t.dano')::uuid AND tool_id = current_setting('t.h1')::smallint;
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'T4 no pudo corregir un daño finalizado';
END $$;
RESET ROLE;

-- T5 liberado por Calidad: ya no se cambia ni se agrega
INSERT INTO public.repair_damage_signoffs (damage_id, signer_role, legacy_signer_id) VALUES (current_setting('t.dano')::uuid, 'calidad', 'prueba 96') ON CONFLICT DO NOTHING;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    UPDATE public.repair_damage_tools SET is_used = false WHERE damage_id = current_setting('t.dano')::uuid;
    RAISE EXCEPTION 'T5 cambió un daño liberado';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE '%liberado%', SQLERRM; END;
  BEGIN
    INSERT INTO public.repair_damage_tools (damage_id, tool_id, marked_by, marked_at) SELECT current_setting('t.dano')::uuid, max(id), current_setting('t.jose')::uuid, now() FROM public.tools;
    RAISE EXCEPTION 'T5 agregó a un daño liberado';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE '%liberado%', SQLERRM; END;
END $$;
RESET ROLE;

\echo '96_app_07: OK'
ROLLBACK;
