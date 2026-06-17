
CREATE TABLE IF NOT EXISTS public.discord_changelog_config (
  id smallint PRIMARY KEY DEFAULT 1,
  enabled boolean NOT NULL DEFAULT false,
  guild_id text,
  channel_id text,
  channel_type integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discord_changelog_config_single CHECK (id = 1)
);
GRANT ALL ON public.discord_changelog_config TO service_role;
ALTER TABLE public.discord_changelog_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_changelog_config AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

INSERT INTO public.discord_changelog_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.discord_changelog_posts (
  version text PRIMARY KEY,
  message_id text,
  channel_id text,
  posted_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_changelog_posts TO service_role;
ALTER TABLE public.discord_changelog_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_changelog_posts AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
