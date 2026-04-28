ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS used_main_bot boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS used_backup_bot boolean NOT NULL DEFAULT false;

UPDATE public.telegram_interactions
SET used_main_bot = true
WHERE bot_source IS NULL OR bot_source = 'main';

UPDATE public.telegram_interactions
SET used_backup_bot = true
WHERE bot_source = 'backup';