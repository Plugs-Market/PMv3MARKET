ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS announcements_reception boolean NOT NULL DEFAULT false;
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS announcements_captcha boolean NOT NULL DEFAULT false;
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS support_reception boolean NOT NULL DEFAULT false;
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS support_captcha boolean NOT NULL DEFAULT false;