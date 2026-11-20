CREATE OR REPLACE FUNCTION public.kit_retarget_cron_jobs(p_base_url text, p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE j record; newcmd text; changed jsonb := '[]'::jsonb; base text;
BEGIN
  base := rtrim(coalesce(p_base_url, ''), '/');
  IF base !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' THEN
    RAISE EXCEPTION 'invalid_base_url';
  END IF;
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'cron', false, 'changed', changed);
  END IF;
  FOR j IN EXECUTE 'SELECT jobid, jobname, command FROM cron.job WHERE command LIKE ''%/functions/v1/%''' LOOP
    newcmd := regexp_replace(j.command, 'https://[A-Za-z0-9.:-]+/functions/v1/', base || '/functions/v1/', 'g');
    IF newcmd <> j.command THEN
      changed := changed || jsonb_build_object('job', j.jobname);
      IF NOT p_dry_run THEN
        EXECUTE 'SELECT cron.alter_job($1, command := $2)' USING j.jobid, newcmd;
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'cron', true, 'dry_run', p_dry_run, 'changed', changed);
END $fn$;

CREATE OR REPLACE FUNCTION public.kit_install_report(p_base_url text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE base text := rtrim(coalesce(p_base_url, ''), '/'); bad jsonb := '[]'::jsonb; demo jsonb := '{}'::jsonb; t text; n bigint;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(jobname), ''[]''::jsonb) FROM cron.job WHERE command LIKE ''%/functions/v1/%'' AND position($1 || ''/functions/v1/'' in command) = 0'
      INTO bad USING base;
  END IF;
  FOREACH t IN ARRAY ARRAY['categories','subcategories','farms','faq_items','blog_posts'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
      demo := demo || jsonb_build_object(t, n);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('ok', jsonb_array_length(bad) = 0, 'misdirected_cron_jobs', bad, 'content_rows', demo,
    'public_tables', (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'));
END $fn$;

REVOKE ALL ON FUNCTION public.kit_retarget_cron_jobs(text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kit_install_report(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kit_retarget_cron_jobs(text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.kit_install_report(text) TO service_role;