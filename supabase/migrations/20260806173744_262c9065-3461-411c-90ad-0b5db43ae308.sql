ALTER TABLE public.telegram_secretary_profiles
  ADD COLUMN IF NOT EXISTS bot_token_encrypted text,
  ADD COLUMN IF NOT EXISTS bot_username text,
  ADD COLUMN IF NOT EXISTS bot_name text,
  ADD COLUMN IF NOT EXISTS bot_webhook_ok boolean NOT NULL DEFAULT false;