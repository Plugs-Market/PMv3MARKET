CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS public.pmv2_chat_ban_sync (
  chat_id text PRIMARY KEY,
  enabled boolean DEFAULT false,
  can_restrict boolean,
  last_synced_at timestamptz,
  next_run_at timestamptz,
  lease_until timestamptz,
  last_error text,
  updated_at timestamptz DEFAULT now()
);
GRANT ALL ON public.pmv2_chat_ban_sync TO service_role;
ALTER TABLE public.pmv2_chat_ban_sync ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.pmv2_chat_ban_sync_bans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id text NOT NULL,
  telegram_id text NOT NULL,
  state text NOT NULL DEFAULT 'pending',
  last_error text,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (chat_id, telegram_id)
);
GRANT ALL ON public.pmv2_chat_ban_sync_bans TO service_role;
ALTER TABLE public.pmv2_chat_ban_sync_bans ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.pmv2_chat_ban_schedule(p_domain text, p_api_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_min int; v_host text;
BEGIN
  v_host := regexp_replace(lower(trim(coalesce(p_domain,''))), '^https?://|/.*$', '', 'g');
  IF v_host = '' OR coalesce(p_api_key,'') = '' THEN RAISE EXCEPTION 'domain_and_key_required'; END IF;
  v_min := (abs(hashtext(v_host)) + 30) % 60;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pmv2_chat_ban_sync';
  PERFORM cron.schedule('pmv2_chat_ban_sync', v_min || ' * * * *',
    format($c$select net.http_post(url:=%L, headers:=%L::jsonb, body:='{}'::jsonb)$c$,
      'https://' || v_host || '/api/public/pmv2-chat-ban-sync',
      jsonb_build_object('Content-Type','application/json','x-api-key',p_api_key)::text));
  RETURN jsonb_build_object('scheduled', true, 'minute', v_min);
END $$;

CREATE OR REPLACE FUNCTION public.pmv2_chat_ban_unschedule()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pmv2_chat_ban_sync';
  RETURN jsonb_build_object('scheduled', false);
END $$;

CREATE OR REPLACE FUNCTION public.pmv2_chat_ban_claim(p_chat_id text, p_lease int)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  INSERT INTO public.pmv2_chat_ban_sync (chat_id) VALUES (p_chat_id) ON CONFLICT (chat_id) DO NOTHING;
  UPDATE public.pmv2_chat_ban_sync
     SET lease_until = now() + make_interval(secs => greatest(10, coalesce(p_lease,120))), updated_at = now()
   WHERE chat_id = p_chat_id AND (lease_until IS NULL OR lease_until < now());
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n = 1;
END $$;

CREATE OR REPLACE FUNCTION public.pmv2_chat_ban_release(p_chat_id text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.pmv2_chat_ban_sync SET lease_until = NULL, updated_at = now() WHERE chat_id = p_chat_id;
$$;

REVOKE ALL ON FUNCTION public.pmv2_chat_ban_schedule(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pmv2_chat_ban_unschedule() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pmv2_chat_ban_claim(text,int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pmv2_chat_ban_release(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pmv2_chat_ban_schedule(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pmv2_chat_ban_unschedule() TO service_role;
GRANT EXECUTE ON FUNCTION public.pmv2_chat_ban_claim(text,int) TO service_role;
GRANT EXECUTE ON FUNCTION public.pmv2_chat_ban_release(text) TO service_role;
NOTIFY pgrst, 'reload schema';