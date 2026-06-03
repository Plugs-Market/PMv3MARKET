
CREATE TABLE IF NOT EXISTS public.chat_members (
  subject_key text PRIMARY KEY,
  app_user_id uuid,
  telegram_chat_id bigint,
  encrypted_username text NOT NULL,
  message_count integer NOT NULL DEFAULT 0,
  first_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_members_app_user_id_idx ON public.chat_members(app_user_id) WHERE app_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_members_tg_chat_id_idx ON public.chat_members(telegram_chat_id) WHERE telegram_chat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_members_last_message_idx ON public.chat_members(last_message_at DESC);

GRANT ALL ON public.chat_members TO service_role;

ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_chat_members" ON public.chat_members AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Backfill from existing group_messages
INSERT INTO public.chat_members (subject_key, app_user_id, telegram_chat_id, encrypted_username, message_count, first_message_at, last_message_at)
SELECT
  CASE WHEN user_id IS NOT NULL THEN 'u:' || user_id::text
       WHEN telegram_chat_id IS NOT NULL THEN 'tg:' || telegram_chat_id::text
  END AS subject_key,
  user_id,
  telegram_chat_id,
  (array_agg(encrypted_username ORDER BY created_at DESC))[1] AS encrypted_username,
  count(*) AS message_count,
  min(created_at) AS first_message_at,
  max(created_at) AS last_message_at
FROM public.group_messages
WHERE user_id IS NOT NULL OR telegram_chat_id IS NOT NULL
GROUP BY 1, user_id, telegram_chat_id
ON CONFLICT (subject_key) DO NOTHING;
