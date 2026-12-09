-- Les 5 tâches planifiées qui appelaient les anciennes fonctions Supabase
-- (/functions/v1/*, absentes du VPS) passent par la route de la boutique
-- /api/public/cron/<tâche>, protégée par app_cron_config.cron_secret.
-- La sauvegarde horaire locale n'est plus programmée : PMV3 KEY gère les sauvegardes.

CREATE OR REPLACE FUNCTION public.ensure_app_cron_jobs(_site_url text DEFAULT NULL::text, _functions_url text DEFAULT NULL::text, _anon_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_site text;
  v_fn text;
  v_key text;
  v_secret text;
  v_job record;
  v_name text;
  v_cmd text;
  v_scheduled jsonb := '[]'::jsonb;
  v_legacy text[] := ARRAY[
    'backup-run-hourly','auto-confirm-invoices-2min','expire-stale-pending-invoices',
    'purge-old-chat-media-daily','discord-announcements-tick','discord-automod-scan-1min',
    'discord-members-tick-1min','discord-stats-tick-10min'
  ];
  v_managed text[] := ARRAY[
    'app-backup-run','app-auto-confirm-invoices','app-lottery-draw','app-expire-stale-invoices',
    'app-purge-chat-media','app-discord-announcements-tick','app-discord-automod-scan',
    'app-discord-members-tick','app-discord-stats-tick','app-cleanup-technical-logs'
  ];
  v_jobs jsonb;
  v_item jsonb;
BEGIN
  UPDATE public.app_cron_config
     SET site_base_url = COALESCE(NULLIF(btrim(_site_url), ''), site_base_url),
         functions_base_url = COALESCE(NULLIF(btrim(_functions_url), ''), functions_base_url),
         anon_key = COALESCE(NULLIF(btrim(_anon_key), ''), anon_key)
   WHERE id = 1
  RETURNING site_base_url, functions_base_url, anon_key, cron_secret
       INTO v_site, v_fn, v_key, v_secret;

  IF v_secret IS NULL THEN
    INSERT INTO public.app_cron_config (id, site_base_url, functions_base_url, anon_key)
    VALUES (1, NULLIF(btrim(_site_url), ''), NULLIF(btrim(_functions_url), ''), NULLIF(btrim(_anon_key), ''))
    ON CONFLICT (id) DO NOTHING;
    SELECT site_base_url, functions_base_url, anon_key, cron_secret
      INTO v_site, v_fn, v_key, v_secret
      FROM public.app_cron_config WHERE id = 1;
  END IF;

  v_site := rtrim(COALESCE(v_site, ''), '/');
  v_fn := rtrim(COALESCE(v_fn, ''), '/');
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pg_cron_unavailable');
  END IF;

  FOR v_job IN SELECT jobid FROM cron.job WHERE jobname = ANY(v_legacy) OR jobname = ANY(v_managed)
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
  END LOOP;

  PERFORM cron.schedule('app-cleanup-technical-logs','17 1 * * *',$q$
DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';
DELETE FROM net._http_response WHERE created < now() - interval '2 days';
$q$);
  v_scheduled := v_scheduled || jsonb_build_array('app-cleanup-technical-logs');

  IF v_site <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-auto-confirm-invoices','*/2 * * * *','auto-confirm-invoices'),
      jsonb_build_array('app-lottery-draw','*/5 * * * *','lottery-draw'),
      jsonb_build_array('app-purge-chat-media','0 4 * * *','purge-old-chat-media'),
      jsonb_build_array('app-discord-announcements-tick','* * * * *','discord-announcements-tick'),
      jsonb_build_array('app-discord-automod-scan','* * * * *','discord-automod-scan'),
      jsonb_build_array('app-discord-members-tick','*/5 * * * *','discord-members-tick'),
      jsonb_build_array('app-discord-stats-tick','*/10 * * * *','discord-stats-tick')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT cron_secret FROM public.app_cron_config WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 55000);$q$,
        v_site || '/api/public/cron/' || (v_item->>2)
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  UPDATE public.app_cron_config SET last_ensured_at = now() WHERE id = 1;
  RETURN jsonb_build_object('ok', true,'site_base_url',NULLIF(v_site,''),'functions_base_url',NULLIF(v_fn,''),'scheduled',v_scheduled);
END;
$function$;

-- Reprogramme immédiatement les tâches avec l'adresse déjà enregistrée.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.app_cron_config WHERE id = 1 AND COALESCE(site_base_url, '') <> '') THEN
    PERFORM public.ensure_app_cron_jobs();
  END IF;
END $$;
