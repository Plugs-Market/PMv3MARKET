ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS subscription_targets jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS subscription_require_all boolean NOT NULL DEFAULT true;