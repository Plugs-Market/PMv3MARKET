-- =====================================================================
-- SAFETY-NET: ensure all Discord-related tables exist on every remix.
-- Fully idempotent. Safe to re-run.
-- =====================================================================

-- 1. discord_config (singleton row id = 1) -----------------------------
CREATE TABLE IF NOT EXISTS public.discord_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bot_token_encrypted TEXT,
  application_id TEXT,
  bot_username TEXT,
  bot_name TEXT,
  bot_avatar TEXT,
  is_connected BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS oauth_client_id TEXT;
ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS oauth_client_secret_encrypted TEXT;
ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS public_key TEXT;

GRANT ALL ON public.discord_config TO service_role;
ALTER TABLE public.discord_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_discord_config" ON public.discord_config;
CREATE POLICY "deny_all_discord_config" ON public.discord_config
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

INSERT INTO public.discord_config (id) VALUES (1) ON CONFLICT DO NOTHING;

-- 2. discord_verification_links --------------------------------------
CREATE TABLE IF NOT EXISTS public.discord_verification_links (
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
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);

ALTER TABLE public.discord_verification_links
  ADD COLUMN IF NOT EXISTS embed_config JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.discord_verification_links
  ADD COLUMN IF NOT EXISTS is_login_verifier BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_dvl_token ON public.discord_verification_links(token);

GRANT ALL ON public.discord_verification_links TO service_role;
ALTER TABLE public.discord_verification_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_dvl" ON public.discord_verification_links;
CREATE POLICY "deny_all_dvl" ON public.discord_verification_links
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

-- 3. discord_verification_uses ---------------------------------------
CREATE TABLE IF NOT EXISTS public.discord_verification_uses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_user_id UUID,
  link_id UUID REFERENCES public.discord_verification_links(id) ON DELETE SET NULL,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  role_id TEXT,
  role_name TEXT,
  success BOOLEAN NOT NULL DEFAULT true,
  error_message TEXT,
  ip_encrypted TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_agent TEXT,
  accept_language TEXT,
  country TEXT
);

CREATE INDEX IF NOT EXISTS idx_dvuses_link ON public.discord_verification_uses(link_id);
CREATE INDEX IF NOT EXISTS idx_dvuses_user ON public.discord_verification_uses(verified_user_id);

GRANT ALL ON public.discord_verification_uses TO service_role;
ALTER TABLE public.discord_verification_uses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_dvuses" ON public.discord_verification_uses;
CREATE POLICY "deny_all_dvuses" ON public.discord_verification_uses
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

-- 4. discord_login_states (OAuth login state cache) ------------------
CREATE TABLE IF NOT EXISTS public.discord_login_states (
  state TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_login_states TO service_role;
ALTER TABLE public.discord_login_states ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_dls" ON public.discord_login_states;
CREATE POLICY "deny_all_dls" ON public.discord_login_states
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);
