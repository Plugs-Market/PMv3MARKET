CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS public.pmv2_blacklist_sync_bans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id text UNIQUE NOT NULL,
  state text NOT NULL DEFAULT 'pending',
  applied_at timestamptz,
  removed_at timestamptz,
  last_error text,
  updated_at timestamptz DEFAULT now()
);
GRANT ALL ON public.pmv2_blacklist_sync_bans TO service_role;
ALTER TABLE public.pmv2_blacklist_sync_bans ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.pmv2_blacklist_sync_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean DEFAULT false,
  last_synced_at timestamptz,
  next_run_at timestamptz,
  feed_version text,
  lease_until timestamptz,
  last_error text,
  site_host text,
  updated_at timestamptz DEFAULT now()
);
GRANT ALL ON public.pmv2_blacklist_sync_state TO service_role;
ALTER TABLE public.pmv2_blacklist_sync_state ENABLE ROW LEVEL SECURITY;
INSERT INTO public.pmv2_blacklist_sync_state (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.pmv2_blacklist_schedule(p_domain text, p_api_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_min int; v_host text;
BEGIN
  v_host := regexp_replace(lower(trim(coalesce(p_domain,''))), '^https?://|/.*$', '', 'g');
  IF v_host = '' OR coalesce(p_api_key,'') = '' THEN RAISE EXCEPTION 'domain_and_key_required'; END IF;
  v_min := abs(hashtext(v_host)) % 60;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pmv2_blacklist_sync';
  PERFORM cron.schedule('pmv2_blacklist_sync', v_min || ' * * * *',
    format($c$select net.http_post(url:=%L, headers:=%L::jsonb, body:='{}'::jsonb)$c$,
      'https://' || v_host || '/api/public/pmv2-blacklist-sync',
      jsonb_build_object('Content-Type','application/json','x-api-key',p_api_key)::text));
  UPDATE public.pmv2_blacklist_sync_state SET site_host = v_host, updated_at = now() WHERE id;
  RETURN jsonb_build_object('scheduled', true, 'minute', v_min);
END $$;

CREATE OR REPLACE FUNCTION public.pmv2_blacklist_unschedule()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pmv2_blacklist_sync';
  RETURN jsonb_build_object('scheduled', false);
END $$;

CREATE OR REPLACE FUNCTION public.pmv2_blacklist_claim(p_lease int)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  INSERT INTO public.pmv2_blacklist_sync_state (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
  UPDATE public.pmv2_blacklist_sync_state
     SET lease_until = now() + make_interval(secs => greatest(10, coalesce(p_lease,120))), updated_at = now()
   WHERE id AND (lease_until IS NULL OR lease_until < now());
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n = 1;
END $$;

CREATE OR REPLACE FUNCTION public.pmv2_blacklist_release()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.pmv2_blacklist_sync_state SET lease_until = NULL, updated_at = now() WHERE id;
$$;

REVOKE ALL ON FUNCTION public.pmv2_blacklist_schedule(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pmv2_blacklist_unschedule() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pmv2_blacklist_claim(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pmv2_blacklist_release() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pmv2_blacklist_schedule(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pmv2_blacklist_unschedule() TO service_role;
GRANT EXECUTE ON FUNCTION public.pmv2_blacklist_claim(int) TO service_role;
GRANT EXECUTE ON FUNCTION public.pmv2_blacklist_release() TO service_role;
NOTIFY pgrst, 'reload schema';