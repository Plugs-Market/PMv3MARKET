
ALTER TABLE public.discord_verified_users
  ADD COLUMN IF NOT EXISTS last_ip text,
  ADD COLUMN IF NOT EXISTS last_ip_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_user_agent text,
  ADD COLUMN IF NOT EXISTS last_accept_language text,
  ADD COLUMN IF NOT EXISTS last_country text;

ALTER TABLE public.discord_verification_uses
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS accept_language text,
  ADD COLUMN IF NOT EXISTS country text;
