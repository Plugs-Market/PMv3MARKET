ALTER TABLE public.telegram_welcome
ADD COLUMN IF NOT EXISTS subscription_bot_targets jsonb NOT NULL DEFAULT '[]'::jsonb;