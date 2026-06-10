
-- Extend discord_config with OAuth2 fields
ALTER TABLE public.discord_config
  ADD COLUMN IF NOT EXISTS oauth_client_id TEXT,
  ADD COLUMN IF NOT EXISTS oauth_client_secret_encrypted TEXT;

-- Verification links
CREATE TABLE public.discord_verification_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  label TEXT,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  role_id TEXT,
  role_name TEXT,
  max_uses INTEGER,
  uses_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX idx_dvl_token ON public.discord_verification_links(token);
GRANT ALL ON public.discord_verification_links TO service_role;
ALTER TABLE public.discord_verification_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_dvl" ON public.discord_verification_links AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);

-- Verified users
CREATE TABLE public.discord_verified_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  discord_id TEXT NOT NULL UNIQUE,
  discord_username TEXT,
  discord_global_name TEXT,
  avatar TEXT,
  email TEXT,
  access_token_encrypted TEXT,
  refresh_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  scopes TEXT,
  app_user_id UUID,
  first_verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dvu_discord_id ON public.discord_verified_users(discord_id);
GRANT ALL ON public.discord_verified_users TO service_role;
ALTER TABLE public.discord_verified_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_dvu" ON public.discord_verified_users AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);

-- History of guild joins
CREATE TABLE public.discord_verification_uses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_user_id UUID REFERENCES public.discord_verified_users(id) ON DELETE CASCADE,
  link_id UUID REFERENCES public.discord_verification_links(id) ON DELETE SET NULL,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  role_id TEXT,
  role_name TEXT,
  success BOOLEAN NOT NULL DEFAULT TRUE,
  error_message TEXT,
  ip TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dvuses_user ON public.discord_verification_uses(verified_user_id);
CREATE INDEX idx_dvuses_link ON public.discord_verification_uses(link_id);
GRANT ALL ON public.discord_verification_uses TO service_role;
ALTER TABLE public.discord_verification_uses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_dvuses" ON public.discord_verification_uses AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);
