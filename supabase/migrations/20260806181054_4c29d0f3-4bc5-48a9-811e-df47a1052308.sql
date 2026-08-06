ALTER TABLE public.telegram_support_messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id BIGINT,
  ADD COLUMN IF NOT EXISTS reply_to_text TEXT,
  ADD COLUMN IF NOT EXISTS reply_to_author TEXT;