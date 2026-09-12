CREATE TABLE IF NOT EXISTS public.telegram_saved_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  name text NOT NULL,
  body text NOT NULL DEFAULT '',
  photo_file_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chat_id, name)
);

GRANT ALL ON public.telegram_saved_messages TO service_role;

ALTER TABLE public.telegram_saved_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tg_saved_messages_no_public_access"
  ON public.telegram_saved_messages
  AS RESTRICTIVE
  FOR ALL
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER trg_telegram_saved_messages_updated_at
BEFORE UPDATE ON public.telegram_saved_messages
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_telegram_saved_messages_chat_name
  ON public.telegram_saved_messages (chat_id, name);