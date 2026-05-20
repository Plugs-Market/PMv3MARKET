
ALTER TABLE public.group_messages
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS telegram_chat_id bigint,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app';

ALTER TABLE public.group_messages
  DROP CONSTRAINT IF EXISTS group_messages_author_check;
ALTER TABLE public.group_messages
  ADD CONSTRAINT group_messages_author_check
  CHECK (user_id IS NOT NULL OR telegram_chat_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_group_messages_tg ON public.group_messages (telegram_chat_id);

ALTER TABLE public.chat_bans
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS telegram_chat_id bigint;

CREATE INDEX IF NOT EXISTS idx_chat_bans_tg ON public.chat_bans (telegram_chat_id, is_active);
