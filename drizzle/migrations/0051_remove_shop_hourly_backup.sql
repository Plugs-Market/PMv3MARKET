-- Sauvegardes gérées par PMV3 KEY (Google Drive, via le pont) : la tâche de
-- sauvegarde horaire locale de la boutique et sa file de travail sont retirées.
-- Les réglages (backup_settings) et l'historique (backup_history) sont conservés.

DO $$
DECLARE
  v_job record;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR v_job IN SELECT jobid FROM cron.job
      WHERE jobname IN ('app-backup-run', 'app-backup-queue', 'backup-run-hourly')
    LOOP
      PERFORM cron.unschedule(v_job.jobid);
    END LOOP;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.backup_queue_schedule();
DROP FUNCTION IF EXISTS public.backup_queue_unschedule();
DROP FUNCTION IF EXISTS public.backup_claim_job(integer, uuid);
DROP FUNCTION IF EXISTS public.backup_defer_job(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public.backup_finish_job(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.backup_renew_lease(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public.backup_start_job(text, uuid);

NOTIFY pgrst, 'reload schema';
