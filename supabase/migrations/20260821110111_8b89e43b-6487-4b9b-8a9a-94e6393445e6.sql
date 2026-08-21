CREATE TABLE IF NOT EXISTS public.app_cron_config (
  id integer PRIMARY KEY DEFAULT 1,
  site_base_url text,
  functions_base_url text,
  anon_key text,
  cron_secret text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex'),
  last_ensured_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_cron_config_singleton CHECK (id = 1)
);

GRANT ALL ON public.app_cron_config TO service_role;
ALTER TABLE public.app_cron_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "No client access to app_cron_config" ON public.app_cron_config;
CREATE POLICY "No client access to app_cron_config"
  ON public.app_cron_config
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

DROP TRIGGER IF EXISTS trg_app_cron_config_updated_at ON public.app_cron_config;
CREATE TRIGGER trg_app_cron_config_updated_at
BEFORE UPDATE ON public.app_cron_config
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.app_cron_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.automation_secrets (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.ensure_app_cron_jobs(
  _site_url text DEFAULT NULL,
  _functions_url text DEFAULT NULL,
  _anon_key text DEFAULT NULL
)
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
    'backup-run-hourly',
    'auto-confirm-invoices-2min',
    'expire-stale-pending-invoices',
    'purge-old-chat-media-daily',
    'discord-announcements-tick',
    'discord-automod-scan-1min',
    'discord-members-tick-1min',
    'discord-stats-tick-10min'
  ];
  v_managed text[] := ARRAY[
    'app-backup-run',
    'app-auto-confirm-invoices',
    'app-expire-stale-invoices',
    'app-purge-chat-media',
    'app-discord-announcements-tick',
    'app-discord-automod-scan',
    'app-discord-members-tick',
    'app-discord-stats-tick'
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

  -- Purge des anciens jobs (y compris ceux hérités du projet source après un remix)
  FOR v_job IN
    SELECT jobid, jobname FROM cron.job
     WHERE jobname = ANY(v_legacy) OR jobname = ANY(v_managed)
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
  END LOOP;

  -- Tâche purement SQL : toujours planifiée
  PERFORM cron.schedule(
    'app-expire-stale-invoices',
    '*/5 * * * *',
    $q$SELECT public.expire_stale_pending_invoices();$q$
  );
  v_scheduled := v_scheduled || jsonb_build_array('app-expire-stale-invoices');

  -- Tâches HTTP vers l'application (routes /api/public/cron/*)
  IF v_site <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-backup-run', '0 * * * *', 'backup'),
      jsonb_build_array('app-auto-confirm-invoices', '*/2 * * * *', 'auto-confirm-invoices')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', (SELECT cron_secret FROM public.app_cron_config WHERE id = 1)
          ),
          body := '{}'::jsonb
        );$q$,
        v_site || '/api/public/cron/' || (v_item->>2)
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  -- Tâches HTTP vers les fonctions serveur héritées
  IF v_fn <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-purge-chat-media', '0 4 * * *', 'purge-old-chat-media'),
      jsonb_build_array('app-discord-announcements-tick', '* * * * *', 'discord-announcements-tick'),
      jsonb_build_array('app-discord-automod-scan', '* * * * *', 'discord-automod-scan'),
      jsonb_build_array('app-discord-members-tick', '*/5 * * * *', 'discord-members-tick'),
      jsonb_build_array('app-discord-stats-tick', '*/10 * * * *', 'discord-stats-tick')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'apikey', %L,
            'x-automation-secret', (SELECT token FROM public.automation_secrets WHERE id = 1)
          ),
          body := '{}'::jsonb
        );$q$,
        v_fn || '/functions/v1/' || (v_item->>2),
        COALESCE(v_key, '')
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  UPDATE public.app_cron_config SET last_ensured_at = now() WHERE id = 1;

  RETURN jsonb_build_object(
    'ok', true,
    'site_base_url', NULLIF(v_site, ''),
    'functions_base_url', NULLIF(v_fn, ''),
    'scheduled', v_scheduled
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_app_cron_jobs(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_app_cron_jobs(text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.app_cron_jobs_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_jobs jsonb;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pg_cron_unavailable', 'jobs', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'jobname'), '[]'::jsonb) INTO v_jobs
  FROM (
    SELECT jsonb_build_object(
      'jobname', j.jobname,
      'schedule', j.schedule,
      'active', j.active,
      'target', substring(j.command from '(https?://[^'']+)'),
      'last_run', r.start_time,
      'last_status', r.status
    ) AS x
    FROM cron.job j
    LEFT JOIN LATERAL (
      SELECT start_time, status FROM cron.job_run_details d
       WHERE d.jobid = j.jobid ORDER BY start_time DESC LIMIT 1
    ) r ON true
  ) s;

  RETURN jsonb_build_object(
    'ok', true,
    'jobs', v_jobs,
    'config', (
      SELECT jsonb_build_object(
        'site_base_url', site_base_url,
        'functions_base_url', functions_base_url,
        'last_ensured_at', last_ensured_at
      ) FROM public.app_cron_config WHERE id = 1
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.app_cron_jobs_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_cron_jobs_status() TO service_role;