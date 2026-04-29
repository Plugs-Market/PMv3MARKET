ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS backup_captcha_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS backup_welcome_enabled boolean NOT NULL DEFAULT true;