CREATE TABLE public.discord_automod_spam_filters (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  guild_id TEXT NOT NULL UNIQUE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  interval_seconds INTEGER NOT NULL DEFAULT 5,
  message_limit INTEGER NOT NULL DEFAULT 5,
  ignored_role_ids TEXT[] NOT NULL DEFAULT '{}',
  ignored_channel_ids TEXT[] NOT NULL DEFAULT '{}',
  alert_channel_id TEXT,
  censor BOOLEAN NOT NULL DEFAULT false,
  silent BOOLEAN NOT NULL DEFAULT false,
  timeout_enabled BOOLEAN NOT NULL DEFAULT true,
  timeout_seconds INTEGER NOT NULL DEFAULT 600,
  kick_enabled BOOLEAN NOT NULL DEFAULT false,
  ban_enabled BOOLEAN NOT NULL DEFAULT false,
  ban_seconds INTEGER NOT NULL DEFAULT 0,
  delete_messages BOOLEAN NOT NULL DEFAULT true,
  custom_block_message TEXT,
  last_sync_error TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_automod_spam_filters TO service_role;
ALTER TABLE public.discord_automod_spam_filters ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role only" ON public.discord_automod_spam_filters FOR ALL USING (false) WITH CHECK (false);
CREATE TRIGGER update_discord_automod_spam_filters_updated_at BEFORE UPDATE ON public.discord_automod_spam_filters FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_automod_spam_seen (
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, user_id, message_id)
);
CREATE INDEX idx_automod_spam_seen_lookup ON public.discord_automod_spam_seen (guild_id, user_id, created_at DESC);
GRANT ALL ON public.discord_automod_spam_seen TO service_role;
ALTER TABLE public.discord_automod_spam_seen ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role only" ON public.discord_automod_spam_seen FOR ALL USING (false) WITH CHECK (false);