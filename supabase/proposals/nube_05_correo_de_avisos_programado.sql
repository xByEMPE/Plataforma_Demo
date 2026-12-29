-- nube_05_correo_de_avisos_programado.sql
-- Solo Supabase (pruebas: aplicado el 29-dic; producción: repetir con su URL y su llave). En Docker no (sin pg_cron/pg_net).
-- Correo de los avisos de la campana: cada 10 minutos pg_cron llama a la Edge Function send-notification-emails con la
-- service_role (docs/PLAN_PRODUCCION.md §8). La función manda un correo por persona con sus avisos SIN LEER de las
-- últimas 48 h y marca emailed_at.
--
-- Antes, a mano y fuera del repo: guardar la llave service_role (legacy, empieza con eyJ) en Vault con el nombre
-- `service_role_key` (panel → Integrations → Vault). Nunca en este archivo ni en el chat.
-- Probado el 29-dic en pruebas: la vuelta programada responde 200 y un aviso nuevo salió por correo
-- ({"pending":1,"emails":1,"sent":1}, emailed_at lleno).
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT vault.create_secret('https://tddtfhmkjlpbcqtahcgf.supabase.co', 'project_url',
                           'URL del proyecto de pruebas, para pg_net (correo-avisos)')
 WHERE NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'project_url');

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'correo-avisos';
SELECT cron.schedule('correo-avisos', '*/10 * * * *', $job$SELECT net.http_post(
  url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url') || '/functions/v1/send-notification-emails',
  headers := jsonb_build_object('Content-Type', 'application/json',
                                'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key')),
  body := '{}'::jsonb,
  timeout_milliseconds := 60000)$job$);
