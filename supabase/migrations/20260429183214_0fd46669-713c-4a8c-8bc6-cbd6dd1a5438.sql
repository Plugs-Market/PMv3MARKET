ALTER TABLE public.telegram_welcome
ADD COLUMN IF NOT EXISTS backup_subscription_enabled boolean NOT NULL DEFAULT true;