
CREATE TABLE public.discord_automod_link_filters (
  guild_id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  allowed_links text[] NOT NULL DEFAULT '{}'::text[],
  ignored_role_ids text[] NOT NULL DEFAULT '{}'::text[],
  ignored_channel_ids text[] NOT NULL DEFAULT '{}'::text[],
  censor boolean NOT NULL DEFAULT false,
  silent boolean NOT NULL DEFAULT false,
  block_before_send boolean NOT NULL DEFAULT true,
  alert_channel_id text,
  timeout_enabled boolean NOT NULL DEFAULT false,
  timeout_seconds integer NOT NULL DEFAULT 0,
  kick_enabled boolean NOT NULL DEFAULT false,
  ban_enabled boolean NOT NULL DEFAULT false,
  ban_seconds integer NOT NULL DEFAULT 0,
  custom_block_message text,
  discord_rule_id text,
  last_sync_error text,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_automod_link_filters TO service_role;

ALTER TABLE public.discord_automod_link_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_automod_link_filters"
  ON public.discord_automod_link_filters
  AS RESTRICTIVE
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER trg_automod_link_filters_updated
  BEFORE UPDATE ON public.discord_automod_link_filters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
