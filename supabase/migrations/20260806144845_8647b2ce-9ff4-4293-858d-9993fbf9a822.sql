ALTER TABLE public.telegram_config
  ADD COLUMN IF NOT EXISTS support_bot_token_encrypted text,
  ADD COLUMN IF NOT EXISTS support_bot_username text,
  ADD COLUMN IF NOT EXISTS support_bot_name text,
  ADD COLUMN IF NOT EXISTS support_bot_enabled boolean NOT NULL DEFAULT false;

-- Profils "secrétariat" (comptes Telegram professionnels reliés au bot support)
CREATE TABLE IF NOT EXISTS public.telegram_secretary_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id bigint UNIQUE,
  username text,
  display_name text NOT NULL,
  code text UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  auto_reply text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.telegram_support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid REFERENCES public.telegram_secretary_profiles(id) ON DELETE SET NULL,
  contact_telegram_id bigint NOT NULL,
  contact_username text,
  contact_name text,
  chat_type text NOT NULL DEFAULT 'private',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_preview text,
  unread_count integer NOT NULL DEFAULT 0,
  is_archived boolean NOT NULL DEFAULT false,
  is_blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contact_telegram_id)
);

CREATE TABLE IF NOT EXISTS public.telegram_support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.telegram_support_conversations(id) ON DELETE CASCADE,
  telegram_message_id bigint,
  direction text NOT NULL CHECK (direction IN ('in','out')),
  body text,
  media_type text,
  media_file_id text,
  raw_update jsonb,
  is_read boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  sent_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tg_support_msgs_conv ON public.telegram_support_messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tg_support_conv_last ON public.telegram_support_conversations (last_message_at DESC);

GRANT ALL ON public.telegram_secretary_profiles TO service_role;
GRANT ALL ON public.telegram_support_conversations TO service_role;
GRANT ALL ON public.telegram_support_messages TO service_role;

ALTER TABLE public.telegram_secretary_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny all secretary profiles" ON public.telegram_secretary_profiles;
CREATE POLICY "deny all secretary profiles" ON public.telegram_secretary_profiles AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "deny all support conversations" ON public.telegram_support_conversations;
CREATE POLICY "deny all support conversations" ON public.telegram_support_conversations AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "deny all support messages" ON public.telegram_support_messages;
CREATE POLICY "deny all support messages" ON public.telegram_support_messages AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);