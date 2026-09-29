ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS pwa_tg_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pwa_tg_title text,
  ADD COLUMN IF NOT EXISTS pwa_tg_text text,
  ADD COLUMN IF NOT EXISTS pwa_tg_button text,
  ADD COLUMN IF NOT EXISTS pwa_tg_delay_s integer NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS pwa_tg_redisplay_days integer NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS pwa_tg_auto boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pwa_tg_app_short_name text;