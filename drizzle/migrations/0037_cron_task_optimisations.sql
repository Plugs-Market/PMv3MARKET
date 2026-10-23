-- 0037 - Optimisations des taches planifiees (kit 4.127.0)
-- Additive et idempotente : aucune suppression, aucun DROP. Remplace uniquement
-- la definition du planificateur auto-reparant pour que chaque boutique remixee
-- recoive les memes gardes que la boutique principale.
-- 1. app-expire-stale-invoices : le passage ne s'execute que s'il reste des
--    factures en attente (eth/ltc/cartes) de plus de 6 heures sans transaction.
-- 2. app-cleanup-technical-logs : purge nocturne des journaux techniques
--    (cron.job_run_details conserve 7 jours, net._http_response 2 jours).
-- Les autres taches (sauvegarde, confirmation, loteries, ticks Discord) sont
-- inchangees et restent reprogrammees avec leur garde existante.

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

  PERFORM cron.schedule('app-expire-stale-invoices','*/5 * * * *',$q$SELECT public.expire_stale_pending_invoices() WHERE EXISTS (SELECT 1 FROM public.invoices WHERE status='pending' AND txid IS NULL AND created_at < now() - interval '6 hours' UNION ALL SELECT 1 FROM public.ltc_invoices WHERE status='pending' AND txid IS NULL AND created_at < now() - interval '6 hours' UNION ALL SELECT 1 FROM public.eth_invoices WHERE status='pending' AND txid IS NULL AND created_at < now() - interval '6 hours');$q$);
  v_scheduled := v_scheduled || jsonb_build_array('app-expire-stale-invoices');

  PERFORM cron.schedule('app-cleanup-technical-logs','17 1 * * *',$q$
DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';
DELETE FROM net._http_response WHERE created < now() - interval '2 days';
$q$);
  v_scheduled := v_scheduled || jsonb_build_array('app-cleanup-technical-logs');

  IF v_site <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-backup-run','0 * * * *','backup'),
      jsonb_build_array('app-auto-confirm-invoices','*/2 * * * *','auto-confirm-invoices'),
      jsonb_build_array('app-lottery-draw','*/5 * * * *','lottery-draw')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT cron_secret FROM public.app_cron_config WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 50000);$q$,
        v_site || '/api/public/cron/' || (v_item->>2)
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  IF v_fn <> '' THEN
    v_jobs := jsonb_build_array(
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
        $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','apikey',%L,'x-automation-secret',(SELECT token FROM public.automation_secrets WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 50000);$q$,
        v_fn || '/functions/v1/' || (v_item->>2), COALESCE(v_key, '')
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  UPDATE public.app_cron_config SET last_ensured_at = now() WHERE id = 1;
  RETURN jsonb_build_object('ok', true,'site_base_url',NULLIF(v_site,''),'functions_base_url',NULLIF(v_fn,''),'scheduled',v_scheduled);
END;
$function$
;
