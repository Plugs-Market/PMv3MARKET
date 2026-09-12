ALTER TABLE public.telegram_groups
  ADD COLUMN IF NOT EXISTS moderation_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_welcome_message_id bigint;

GRANT ALL ON public.telegram_groups TO service_role;