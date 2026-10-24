-- 4.128.0 : compactage des journaux techniques gonflés (réponses d'appels + historique des tâches).
-- Une suppression ne rend pas la place disque ; le nettoyage interne relisait des centaines de Mo vides.
CREATE OR REPLACE FUNCTION public.compact_automation_logs(p_force boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_http_before bigint; v_http_after bigint;
  v_runs_before bigint; v_runs_after bigint;
  v_kept integer := 0;
BEGIN
  IF to_regclass('net._http_response') IS NOT NULL THEN
    v_http_before := pg_total_relation_size('net._http_response');
    IF p_force OR v_http_before > 50 * 1024 * 1024 THEN
      EXECUTE 'TRUNCATE net._http_response';
    END IF;
    v_http_after := pg_total_relation_size('net._http_response');
  END IF;

  IF to_regclass('cron.job_run_details') IS NOT NULL THEN
    v_runs_before := pg_total_relation_size('cron.job_run_details');
    IF p_force OR v_runs_before > 100 * 1024 * 1024 THEN
      CREATE TEMP TABLE _pm_keep_runs ON COMMIT DROP AS
        SELECT * FROM cron.job_run_details WHERE start_time > now() - interval '2 days';
      EXECUTE 'TRUNCATE cron.job_run_details';
      INSERT INTO cron.job_run_details SELECT * FROM _pm_keep_runs;
      GET DIAGNOSTICS v_kept = ROW_COUNT;
      DROP TABLE _pm_keep_runs;
    END IF;
    v_runs_after := pg_total_relation_size('cron.job_run_details');
  END IF;

  RETURN jsonb_build_object('ok', true,
    'http_before', v_http_before, 'http_after', v_http_after,
    'runs_before', v_runs_before, 'runs_after', v_runs_after, 'runs_kept', v_kept);
END;
$function$;

REVOKE ALL ON FUNCTION public.compact_automation_logs(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compact_automation_logs(boolean) TO service_role;

DO $do$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.schedule('app-compact-automation-logs', '37 1 * * *', 'SELECT public.compact_automation_logs(false);');
  END IF;
END
$do$;