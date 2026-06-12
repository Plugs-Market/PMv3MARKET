
CREATE TABLE public.discord_automod_invite_filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT false,
  allowed_invites text[] NOT NULL DEFAULT '{}',
  allowed_guild_ids text[] NOT NULL DEFAULT '{}',
  ignored_role_ids text[] NOT NULL DEFAULT '{}',
  ignored_channel_ids text[] NOT NULL DEFAULT '{}',
  censor boolean NOT NULL DEFAULT false,
  silent boolean NOT NULL DEFAULT false,
  block_before_send boolean NOT NULL DEFAULT true,
  alert_channel_id text,
  timeout_enabled boolean NOT NULL DEFAULT false,
  timeout_seconds integer NOT NULL DEFAULT 600,
  kick_enabled boolean NOT NULL DEFAULT false,
  ban_enabled boolean NOT NULL DEFAULT false,
  ban_seconds integer NOT NULL DEFAULT 0,
  custom_block_message text,
  discord_rule_id text,
  last_synced_at timestamptz,
  last_sync_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_automod_invite_filters TO service_role;

ALTER TABLE public.discord_automod_invite_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all client access"
  ON public.discord_automod_invite_filters
  AS RESTRICTIVE
  FOR ALL
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER update_discord_automod_invite_filters_updated_at
  BEFORE UPDATE ON public.discord_automod_invite_filters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
