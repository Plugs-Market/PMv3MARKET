ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS subscription_miniapp_enabled boolean NOT NULL DEFAULT false;