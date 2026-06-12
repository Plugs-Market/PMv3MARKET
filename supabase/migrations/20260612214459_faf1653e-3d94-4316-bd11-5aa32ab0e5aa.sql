CREATE TABLE public.discord_automod_mention_filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT false,
  block_everyone boolean NOT NULL DEFAULT true,
  block_here boolean NOT NULL DEFAULT true,
  blocked_role_ids text[] NOT NULL DEFAULT '{}',
  ignored_role_ids text[] NOT NULL DEFAULT '{}',
  ignored_channel_ids text[] NOT NULL DEFAULT '{}',
  alert_channel_id text,
  censor boolean NOT NULL DEFAULT false,
  silent boolean NOT NULL DEFAULT false,
  timeout_enabled boolean NOT NULL DEFAULT true,
  timeout_seconds integer NOT NULL DEFAULT 600,
  kick_enabled boolean NOT NULL DEFAULT false,
  ban_enabled boolean NOT NULL DEFAULT false,
  ban_seconds integer NOT NULL DEFAULT 0,
  delete_messages boolean NOT NULL DEFAULT true,
  custom_block_message text,
  discord_rule_id text,
  last_synced_at timestamptz,
  last_sync_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_automod_mention_filters TO service_role;

ALTER TABLE public.discord_automod_mention_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all to anon and authenticated"
  ON public.discord_automod_mention_filters
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER update_discord_automod_mention_filters_updated_at
  BEFORE UPDATE ON public.discord_automod_mention_filters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();