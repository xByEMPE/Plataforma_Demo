-- Paso 111 de docs/MIGRACION_NUBE_PRUEBAS.md (solo nube: la imagen de Docker no trae pg_cron).
-- Avisos diarios (avi_01): private.run_daily_alerts() todos los días a las 13:00 UTC (7:00 en el centro de México).
-- El correo de avisos (pg_net + Vault) queda para después (PLAN_PRODUCCION §8).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'avisos-diarios';
SELECT cron.schedule('avisos-diarios', '0 13 * * *', $$SELECT private.run_daily_alerts()$$);
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM cron.job WHERE jobname = 'avisos-diarios' AND active) = 1, 'paso 111: no quedó el trabajo avisos-diarios';
END $$;
COMMIT;
