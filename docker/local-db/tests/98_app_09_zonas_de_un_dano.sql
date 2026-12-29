-- Pruebas de supabase/proposals/app_09_zonas_de_un_dano.sql. Todo se revierte (ROLLBACK).
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/98_app_09_zonas_de_un_dano.sql
-- JOSE = técnico dentro del equipo (se agrega dentro de la prueba) · FER = técnico fuera del proyecto
-- En este repo: JOSE = repairer@vindgroup.test (Técnico Demo Uno) y FER = auxiliar@vindgroup.test (Técnico Demo Dos), cuentas ficticias de Docker.
-- Ubicaciones: 1 a 12 de repair_locations. Cada caso usa la suya para no depender de los demás.

BEGIN;

SELECT set_config('t.dano', (SELECT d.id::text FROM public.repair_damages d
         WHERE d.status = 'en_proceso' AND d.turbine_id IS NOT NULL
           AND EXISTS (SELECT 1 FROM public.project_teams t WHERE t.project_id = d.project_id AND t.is_active)
           AND NOT EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = d.id)
           AND NOT EXISTS (SELECT 1 FROM public.repair_damage_zones z WHERE z.damage_id = d.id)
         ORDER BY d.id LIMIT 1), true);
SELECT set_config('t.proy', (SELECT project_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.torre', (SELECT turbine_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.otro_dano', (SELECT id::text FROM public.repair_damages WHERE id <> current_setting('t.dano')::uuid ORDER BY id LIMIT 1), true),
       set_config('t.zona_ajena', 'aaaaaaaa-0000-5000-8000-0000000000d1', true),
       set_config('t.material', (SELECT id::text FROM public.materials ORDER BY id LIMIT 1), true),
       set_config('t.tipo_foto', (SELECT id::text FROM public.repair_photo_types ORDER BY id LIMIT 1), true),
       set_config('t.jose', (SELECT id::text FROM public.collaborators WHERE user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'), true),
       set_config('t.fer', (SELECT id::text FROM public.collaborators WHERE user_id = '839c5623-7541-8448-5b7e-e50b11bba8d3'), true);
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, is_active)
VALUES (current_setting('t.proy')::uuid, current_setting('t.jose')::uuid,
        (SELECT id FROM public.project_teams WHERE project_id = current_setting('t.proy')::uuid AND is_active ORDER BY id LIMIT 1), true)
ON CONFLICT (project_id, collaborator_id) DO UPDATE SET team_id = EXCLUDED.team_id, is_active = true;
UPDATE public.project_technicians SET is_active = false
 WHERE project_id = current_setting('t.proy')::uuid AND collaborator_id = current_setting('t.fer')::uuid;
INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at)
VALUES (current_setting('t.zona_ajena')::uuid, current_setting('t.otro_dano')::uuid, 1, current_setting('t.jose')::uuid, now());

-- Lo que manda el teléfono, siempre como upsert -----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.zona(p_ubicacion int, p_activa boolean DEFAULT true, p_agregada timestamptz DEFAULT now() - interval '1 hour')
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at, is_active)
  VALUES (md5(current_setting('t.dano') || p_ubicacion)::uuid, current_setting('t.dano')::uuid, p_ubicacion, current_setting('t.jose')::uuid, p_agregada, p_activa)
  ON CONFLICT (id) DO UPDATE SET damage_id = EXCLUDED.damage_id, location_id = EXCLUDED.location_id, added_by = EXCLUDED.added_by,
    added_at = EXCLUDED.added_at, is_active = EXCLUDED.is_active
  RETURNING id $$;
CREATE FUNCTION pg_temp.proceso(p_zona uuid, p_proceso int, p_params jsonb DEFAULT '{}', p_estado text DEFAULT 'BORRADOR')
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.process_runs (id, damage_id, zone_id, process_id, collaborator_id, status, params)
  VALUES (gen_random_uuid(), current_setting('t.dano')::uuid, p_zona, p_proceso, current_setting('t.jose')::uuid, p_estado, p_params)
  ON CONFLICT (damage_id, zone_id, process_id) DO UPDATE SET status = EXCLUDED.status, params = EXCLUDED.params $$;
CREATE FUNCTION pg_temp.foto(p_zona uuid, p_contexto text DEFAULT 'REPAIR', p_dano uuid DEFAULT current_setting('t.dano')::uuid)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.photos (id, context, project_id, damage_id, zone_id, process_id, photo_type_id, taken_by, captured_at,
    capture_elapsed_ms, storage_path, sha256, width_px, height_px, size_bytes, watermark_applied, watermark_text)
  VALUES (gen_random_uuid(), p_contexto, current_setting('t.proy')::uuid, p_dano, p_zona, 1, current_setting('t.tipo_foto')::smallint,
    current_setting('t.jose')::uuid, now(), 1, 'prueba98/' || gen_random_uuid(), repeat('a', 64), 10, 10, 10, true, 'prueba 98') $$;
CREATE FUNCTION pg_temp.consumo(p_zona uuid, p_paso int DEFAULT 6, p_anulado boolean DEFAULT false) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, zone_id, process_id, material_id, quantity, unit,
    recorded_by, recorded_at, voided)
  VALUES (gen_random_uuid(), current_setting('t.proy')::uuid, current_setting('t.torre')::uuid, current_setting('t.dano')::uuid, p_zona, p_paso,
    current_setting('t.material')::uuid, 1, 'kg', current_setting('t.jose')::uuid, now(), p_anulado)
  RETURNING id $$;
CREATE FUNCTION pg_temp.quitar(p_zona uuid) RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int; BEGIN
  UPDATE public.repair_damage_zones SET is_active = false WHERE id = p_zona;
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;
CREATE FUNCTION pg_temp.activa(p_zona uuid) RETURNS boolean LANGUAGE sql AS
  $$ SELECT is_active FROM public.repair_damage_zones WHERE id = p_zona $$;

-- T1 JOSE agrega una zona y captura el proceso 1 en ella y en la principal; reenviar no duplica
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE d uuid := current_setting('t.dano')::uuid; z uuid; BEGIN
  z := pg_temp.zona(1);
  PERFORM pg_temp.proceso(NULL, 1, '{"a": 1}'), pg_temp.proceso(z, 1, '{"a": 2}');
  PERFORM pg_temp.zona(1), pg_temp.proceso(NULL, 1, '{"a": 3}'), pg_temp.proceso(z, 1, '{"a": 4}');
  ASSERT (SELECT array_agg(params ->> 'a' ORDER BY zone_id NULLS FIRST) FROM public.process_runs WHERE damage_id = d AND process_id = 1) = '{3,4}',
    'T1 la principal y la zona no tienen cada una su proceso 1';
  ASSERT (SELECT count(*) FROM public.repair_damage_zones WHERE damage_id = d) = 1, 'T1 el reenvío duplicó la zona';
  BEGIN
    INSERT INTO public.process_runs (id, damage_id, process_id, status, params) VALUES (gen_random_uuid(), d, 1, 'BORRADOR', '{}');
    ASSERT false, 'T1 aceptó dos veces el proceso 1 en la principal';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at) VALUES (gen_random_uuid(), d, 1, current_setting('t.jose')::uuid, now());
    ASSERT false, 'T1 aceptó dos veces la misma ubicación';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE public.repair_damage_zones SET location_id = 2 WHERE id = z;
    ASSERT false, 'T1 pasó lo capturado a otra ubicación';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;

-- T2 la zona es del mismo daño en las tres tablas, y un consumo con zona lleva paso
DO $$ DECLARE ajena uuid := current_setting('t.zona_ajena')::uuid; z uuid := pg_temp.zona(1); q text; BEGIN
  FOREACH q IN ARRAY ARRAY['proceso($1, 2)', 'foto($1)', 'consumo($1)'] LOOP
    BEGIN
      EXECUTE 'SELECT pg_temp.' || q USING ajena;
      ASSERT false, 'T2 aceptó la zona de otro daño en ' || q;
    EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM LIKE '%zone_id%', SQLERRM; END;
  END LOOP;
  BEGIN
    PERFORM pg_temp.foto(ajena, 'HELPER_ASSIST', NULL);
    ASSERT false, 'T2 aceptó una foto con zona y sin daño';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.consumo(z, NULL);
    ASSERT false, 'T2 aceptó un consumo con zona y sin paso';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM pg_temp.consumo(NULL, NULL), pg_temp.consumo(NULL, 6);
END $$;

-- T3 quitar: vacía, con «No se realizó», con borrador vacío o con un consumo anulado queda inactiva; agregarla otra vez la recupera
DO $$ DECLARE z uuid := pg_temp.zona(2); c uuid; BEGIN
  ASSERT pg_temp.quitar(z) = 1 AND NOT pg_temp.activa(z), 'T3 no quitó una zona vacía';
  PERFORM pg_temp.zona(2);
  ASSERT pg_temp.activa(z), 'T3 agregarla otra vez no la recuperó';
  PERFORM pg_temp.proceso(z, 1, '{}', 'NO_REALIZADO'), pg_temp.proceso(z, 2);
  c := pg_temp.consumo(z);
  UPDATE public.repair_material_consumptions SET voided = true WHERE id = c;
  PERFORM pg_temp.quitar(z);
  ASSERT NOT pg_temp.activa(z), 'T3 lo que no es captura impidió quitarla';
  -- y tampoco la reactiva
  PERFORM pg_temp.proceso(z, 3, '{}', 'NO_REALIZADO'), pg_temp.proceso(z, 2), pg_temp.consumo(z, 6, true);
  ASSERT NOT pg_temp.activa(z), 'T3 lo que no es captura la reactivó';
END $$;

-- T4 quitar una zona con captura la deja activa, sin error: parámetros, proceso enviado, foto o consumo
DO $$ DECLARE z uuid; BEGIN
  z := pg_temp.zona(3); PERFORM pg_temp.proceso(z, 1, '{"a": 1}');
  ASSERT pg_temp.quitar(z) = 1 AND pg_temp.activa(z), 'T4 quitó una zona con parámetros';
  PERFORM pg_temp.zona(3, false);
  ASSERT pg_temp.activa(z), 'T4 quitó por upsert una zona con parámetros';
  z := pg_temp.zona(4); PERFORM pg_temp.proceso(z, 1, '{}', 'ENVIADO_A_CALIDAD');
  ASSERT pg_temp.quitar(z) = 1 AND pg_temp.activa(z), 'T4 quitó una zona con un proceso enviado';
  z := pg_temp.zona(5); PERFORM pg_temp.foto(z);
  ASSERT pg_temp.quitar(z) = 1 AND pg_temp.activa(z), 'T4 quitó una zona con foto';
  z := pg_temp.zona(6); PERFORM pg_temp.consumo(z);
  ASSERT pg_temp.quitar(z) = 1 AND pg_temp.activa(z), 'T4 quitó una zona con un consumo vigente';
END $$;

-- T5 capturar en una zona quitada la reactiva: proceso nuevo, proceso vacío que se llena, foto y consumo (nuevo o que cambia de zona)
DO $$ DECLARE z uuid; c uuid; BEGIN
  z := pg_temp.zona(7, false); PERFORM pg_temp.proceso(z, 1, '{"a": 1}');
  ASSERT pg_temp.activa(z), 'T5 un proceso con captura no la reactivó';
  z := pg_temp.zona(8); PERFORM pg_temp.proceso(z, 1), pg_temp.quitar(z);
  ASSERT NOT pg_temp.activa(z), 'T5 la zona 8 debía quedar quitada';
  UPDATE public.process_runs SET params = '{"a": 1}' WHERE zone_id = z;
  ASSERT pg_temp.activa(z), 'T5 llenar un proceso vacío no la reactivó';
  z := pg_temp.zona(9, false); PERFORM pg_temp.foto(z);
  ASSERT pg_temp.activa(z), 'T5 una foto no la reactivó';
  z := pg_temp.zona(10, false); c := pg_temp.consumo(z);
  ASSERT pg_temp.activa(z), 'T5 un consumo no la reactivó';
  z := pg_temp.zona(11, false);
  UPDATE public.repair_material_consumptions SET zone_id = z WHERE id = c;
  ASSERT pg_temp.activa(z), 'T5 un consumo que cambió de zona no la reactivó';
END $$;

-- T6 un teléfono adelantado no manda la zona al futuro; quién y cuándo la agregó no cambian después; nadie borra zonas
DO $$ DECLARE z uuid := pg_temp.zona(12, true, now() + interval '3 days'); BEGIN
  ASSERT (SELECT added_at FROM public.repair_damage_zones WHERE id = z) = now(), 'T6 guardó una fecha futura';
  UPDATE public.repair_damage_zones SET added_at = now() - interval '9 days', added_by = current_setting('t.fer')::uuid, updated_at = now() + interval '3 days' WHERE id = z;
  ASSERT (SELECT (added_at, added_by, updated_at) = (now(), current_setting('t.jose')::uuid, now()) FROM public.repair_damage_zones WHERE id = z),
    'T6 cambió quién o cuándo se agregó, o guardó un updated_at futuro';
  BEGIN
    DELETE FROM public.repair_damage_zones WHERE id = z;
    ASSERT false, 'T6 pudo borrar una zona';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T7 FER, fuera del equipo, ni ve ni escribe, y su intento no reactiva
SELECT set_config('request.jwt.claims', '{"sub":"839c5623-7541-8448-5b7e-e50b11bba8d3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE quitada uuid := md5(current_setting('t.dano') || 2)::uuid; q text; BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_zones WHERE damage_id = current_setting('t.dano')::uuid), 'T7 FER ve las zonas';
  ASSERT pg_temp.quitar(md5(current_setting('t.dano') || 12)::uuid) = 0, 'T7 FER quitó una zona';
  BEGIN
    INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at)
    VALUES (gen_random_uuid(), current_setting('t.otro_dano')::uuid, 5, current_setting('t.fer')::uuid, now());
    ASSERT false, 'T7 FER agregó una zona';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  FOREACH q IN ARRAY ARRAY['proceso($1, 5, ''{"a": 1}'')', 'foto($1)', 'consumo($1)'] LOOP
    BEGIN
      EXECUTE 'SELECT pg_temp.' || q USING quitada;
      ASSERT false, 'T7 FER capturó con ' || q;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT NOT pg_temp.activa(md5(current_setting('t.dano') || 2)::uuid), 'T7 el intento de FER reactivó la zona';
  ASSERT pg_temp.activa(md5(current_setting('t.dano') || 12)::uuid), 'T7 FER quitó la zona 12';
END $$;

-- T8 el cliente no ve zonas de una reparación sin liberar ni agrega
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'client@vindgroup.test'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_zones), 'T8 el cliente ve zonas';
  BEGIN
    PERFORM pg_temp.zona(1);
    ASSERT false, 'T8 el cliente agregó una zona';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T9 Almacén corrige un consumo sin ser del equipo: no puede tocar la zona, pero su captura la reactiva
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'almacen@vindgroup.test'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE z uuid := md5(current_setting('t.dano') || 2)::uuid; n int; BEGIN -- la 2 quedó quitada en T3
  UPDATE public.repair_damage_zones SET is_active = true WHERE id = z;
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'T9 Almacén cambió una zona';
  INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, zone_id, process_id, material_id, quantity, unit, recorded_by, recorded_at)
  VALUES (gen_random_uuid(), current_setting('t.proy')::uuid, current_setting('t.torre')::uuid, current_setting('t.dano')::uuid, z, 6,
          current_setting('t.material')::uuid, 1, 'kg', current_setting('t.jose')::uuid, now());
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT pg_temp.activa(md5(current_setting('t.dano') || 2)::uuid), 'T9 el consumo de Almacén no reactivó la zona';
END $$;

-- T10 avance del día por zona: una lista o nada
DO $$ BEGIN
  ASSERT (SELECT is_nullable = 'YES' AND udt_name = 'jsonb' FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'damage_day_progress' AND column_name = 'zones_at_close'), 'T10 falta zones_at_close';
  INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count, is_non_working_day, opened_by, opened_at)
  SELECT 'aaaaaaaa-0000-5000-8000-0000000000d2', t.project_id, t.id, '2031-07-01', 'REPARACION_PALAS', 'OPEN', 600, 2, false, current_setting('t.jose')::uuid, now()
    FROM public.project_teams t WHERE t.project_id = current_setting('t.proy')::uuid ORDER BY t.id LIMIT 1;
  INSERT INTO public.damage_day_progress (id, project_id, turbine_id, damage_id, report_id, report_date, done_count_at_close, state, recorded_by, recorded_at, zones_at_close)
  VALUES ('aaaaaaaa-0000-5000-8000-0000000000d3', current_setting('t.proy')::uuid, current_setting('t.torre')::uuid, current_setting('t.dano')::uuid,
          'aaaaaaaa-0000-5000-8000-0000000000d2', '2031-07-01', 5, 'CONCLUIDO', current_setting('t.jose')::uuid, now(),
          '[{"zone_id": null, "process_id": 6, "done_count": 5}]');
  BEGIN
    UPDATE public.damage_day_progress SET zones_at_close = '{}' WHERE id = 'aaaaaaaa-0000-5000-8000-0000000000d3';
    ASSERT false, 'T10 aceptó algo que no es una lista';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.damage_day_progress SET zones_at_close = NULL WHERE id = 'aaaaaaaa-0000-5000-8000-0000000000d3';
END $$;

-- T11 TI ve la zona porque ve el daño (visible_damage_ids), pero no la cambia
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'ti_dev@vindgroup.test'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE z uuid := md5(current_setting('t.dano') || 12)::uuid; BEGIN -- la 12 no tiene captura: si se pudiera, quedaría quitada
  ASSERT pg_temp.activa(z), 'T11 TI no ve la zona';
  ASSERT pg_temp.quitar(z) = 0 AND pg_temp.activa(z), 'T11 TI quitó una zona';
END $$;
RESET ROLE;

-- T12 Calidad, sin ser del equipo, ve las zonas, agrega una y la quita
DELETE FROM public.repair_damage_zones WHERE id = md5(current_setting('t.dano') || 12)::uuid;  -- como dueño, para poder agregarla de nuevo
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'quality@vindgroup.test'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE z uuid := md5(current_setting('t.dano') || 12)::uuid; BEGIN
  ASSERT pg_temp.activa(md5(current_setting('t.dano') || 1)::uuid), 'T12 Calidad no ve la zona';
  INSERT INTO public.repair_damage_zones (id, damage_id, location_id, added_by, added_at)
  VALUES (z, current_setting('t.dano')::uuid, 12, current_setting('t.jose')::uuid, now());
  ASSERT pg_temp.quitar(z) = 1 AND NOT pg_temp.activa(z), 'T12 Calidad no pudo quitar la zona';
END $$;
RESET ROLE;

-- T13 el alta de la zona queda en la auditoría, con quién la hizo
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.repair_damage_zones' AND action = 'INSERT'
                    AND record_id = md5(current_setting('t.dano') || 1)::uuid::text AND user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'),
    'T13 el alta de la zona no quedó en audit_logs';
END $$;

-- T14 daño finalizado: no se agrega ni se quita
UPDATE public.repair_damages SET status = 'finalizado' WHERE id = current_setting('t.dano')::uuid;
DELETE FROM public.repair_damage_zones WHERE id = md5(current_setting('t.dano') || 12)::uuid;  -- como dueño, para poder agregarla de nuevo
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM pg_temp.zona(12);
    RAISE EXCEPTION 'T14 agregó una zona a un daño finalizado';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE '%finalizado%', SQLERRM; END;
  BEGIN
    PERFORM pg_temp.quitar(md5(current_setting('t.dano') || 1)::uuid);
    RAISE EXCEPTION 'T14 quitó una zona de un daño finalizado';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE '%finalizado%', SQLERRM; END;
END $$;
RESET ROLE;

\echo '98_app_09: OK'
ROLLBACK;
