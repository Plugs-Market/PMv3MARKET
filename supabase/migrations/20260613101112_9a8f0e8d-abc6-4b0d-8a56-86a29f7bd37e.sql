CREATE TABLE public.discord_stats_channels (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  channel_id TEXT NOT NULL,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('voice','text','category','stage')),
  stat_type TEXT NOT NULL CHECK (stat_type IN ('members_total','online','boosts','role_count','channel_count')),
  name_template TEXT NOT NULL DEFAULT '{count} membres',
  parent_id TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_rendered_name TEXT,
  last_value BIGINT,
  last_updated_at TIMESTAMPTZ,
  last_error TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_discord_stats_channels_guild ON public.discord_stats_channels(guild_id);
CREATE UNIQUE INDEX idx_discord_stats_channels_channel ON public.discord_stats_channels(channel_id);

GRANT ALL ON public.discord_stats_channels TO service_role;

ALTER TABLE public.discord_stats_channels ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all to anon/auth on discord_stats_channels"
ON public.discord_stats_channels AS RESTRICTIVE FOR ALL
TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER trg_discord_stats_channels_updated_at
BEFORE UPDATE ON public.discord_stats_channels
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();