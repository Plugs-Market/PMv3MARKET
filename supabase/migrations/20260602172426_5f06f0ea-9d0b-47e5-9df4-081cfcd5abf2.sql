ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS last_user_agent text;
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS last_user_agent text;