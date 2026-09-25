-- Kit 4.98.3 : réglages Telegram Mini App réellement persistés (additif, idempotent).
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS subscription_miniapp boolean DEFAULT false;
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS subscription_miniapp_enabled boolean DEFAULT false;
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS captcha_mode text DEFAULT 'miniapp';
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS captcha_button_text text;
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS captcha_validity_days integer DEFAULT 7;
DO $$ BEGIN
  IF to_regclass('public.telegram_bot_settings') IS NOT NULL THEN
    ALTER TABLE public.telegram_bot_settings ADD COLUMN IF NOT EXISTS verify_miniapp boolean DEFAULT false;
    ALTER TABLE public.telegram_bot_settings ADD COLUMN IF NOT EXISTS captcha_mode text DEFAULT 'miniapp';
    ALTER TABLE public.telegram_bot_settings ADD COLUMN IF NOT EXISTS captcha_button_text text;
    ALTER TABLE public.telegram_bot_settings ADD COLUMN IF NOT EXISTS captcha_validity_days integer DEFAULT 7;
  END IF;
END $$;