ALTER TABLE public.telegram_config
ADD COLUMN IF NOT EXISTS backup_bot_enabled boolean NOT NULL DEFAULT false;