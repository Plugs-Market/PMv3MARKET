ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS announcements_token text;
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS announcements_username text;
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS announcements_webhook_secret text;
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS used_announcements_bot boolean NOT NULL DEFAULT false;
ALTER TABLE public.telegram_groups ADD COLUMN IF NOT EXISTS announcements_present boolean NOT NULL DEFAULT false;
ALTER TABLE public.telegram_groups ADD COLUMN IF NOT EXISTS announcements_status text;
ALTER TABLE public.telegram_groups ADD COLUMN IF NOT EXISTS announcements_is_admin boolean NOT NULL DEFAULT false;
ALTER TABLE public.telegram_groups ADD COLUMN IF NOT EXISTS announcements_updated_at timestamptz;