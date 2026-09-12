ALTER TABLE public.telegram_groups
  ADD COLUMN IF NOT EXISTS allowed_command_users bigint[] NOT NULL DEFAULT '{}'::bigint[],
  ADD COLUMN IF NOT EXISTS allowed_command_users_meta jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS enabled_chat_commands jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.telegram_group_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  user_id bigint NOT NULL,
  message_id bigint NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chat_id, message_id)
);

GRANT ALL ON public.telegram_group_messages TO service_role;

ALTER TABLE public.telegram_group_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tg_group_messages_no_public_access"
  ON public.telegram_group_messages
  AS RESTRICTIVE
  FOR ALL
  USING (false)
  WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_tg_group_messages_chat_user
  ON public.telegram_group_messages (chat_id, user_id);
CREATE INDEX IF NOT EXISTS idx_tg_group_messages_sent_at
  ON public.telegram_group_messages (sent_at);