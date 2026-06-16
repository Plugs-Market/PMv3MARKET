-- 1) Toggle "lien de vérification de connexion application"
ALTER TABLE public.discord_verification_links
  ADD COLUMN IF NOT EXISTS is_login_verifier boolean NOT NULL DEFAULT false;

-- 2) Unicité : un compte Discord ne peut être lié qu'à un seul utilisateur app
CREATE UNIQUE INDEX IF NOT EXISTS uniq_dvu_app_user_id
  ON public.discord_verified_users(app_user_id)
  WHERE app_user_id IS NOT NULL;

-- 3) Table d'intentions de liaison Discord ↔ compte app (one-shot, 15 min)
CREATE TABLE IF NOT EXISTS public.discord_link_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_user_id uuid NOT NULL,
  link_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  consumed_at timestamptz
);
GRANT ALL ON public.discord_link_intents TO service_role;
ALTER TABLE public.discord_link_intents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_dli" ON public.discord_link_intents;
CREATE POLICY "deny_all_dli" ON public.discord_link_intents
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);
CREATE INDEX IF NOT EXISTS idx_dli_expires ON public.discord_link_intents(expires_at);