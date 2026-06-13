
CREATE TABLE public.discord_voice_hubs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL UNIQUE,
  guild_name TEXT,
  enabled BOOLEAN NOT NULL DEFAULT false,
  hub_channel_id TEXT,
  category_id TEXT,
  default_name_template TEXT NOT NULL DEFAULT '🔊 Salon de {username}',
  default_user_limit INT NOT NULL DEFAULT 0,
  default_bitrate INT NOT NULL DEFAULT 64000,
  allow_rename BOOLEAN NOT NULL DEFAULT true,
  allow_limit_change BOOLEAN NOT NULL DEFAULT true,
  allow_lock BOOLEAN NOT NULL DEFAULT true,
  allow_kick BOOLEAN NOT NULL DEFAULT true,
  delete_when_empty BOOLEAN NOT NULL DEFAULT true,
  webhook_secret TEXT NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_voice_hubs TO service_role;
ALTER TABLE public.discord_voice_hubs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "voice_hubs_service_only" ON public.discord_voice_hubs AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TRIGGER discord_voice_hubs_updated_at
  BEFORE UPDATE ON public.discord_voice_hubs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_voice_temp_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  hub_id UUID REFERENCES public.discord_voice_hubs(id) ON DELETE SET NULL,
  channel_id TEXT NOT NULL UNIQUE,
  channel_name TEXT,
  owner_discord_id TEXT NOT NULL,
  owner_username TEXT,
  locked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_voice_temp_channels TO service_role;
ALTER TABLE public.discord_voice_temp_channels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "voice_temp_service_only" ON public.discord_voice_temp_channels AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_voice_temp_guild ON public.discord_voice_temp_channels(guild_id);
CREATE INDEX idx_voice_temp_owner ON public.discord_voice_temp_channels(owner_discord_id);
