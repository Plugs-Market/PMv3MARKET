ALTER TABLE public.telegram_support_conversations
  ADD COLUMN IF NOT EXISTS business_connection_id text,
  ADD COLUMN IF NOT EXISTS owner_telegram_id bigint;