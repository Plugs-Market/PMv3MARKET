CREATE TABLE IF NOT EXISTS public.telegram_support_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.telegram_support_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tg_support_participants_user ON public.telegram_support_participants(user_id);
GRANT ALL ON public.telegram_support_participants TO service_role;
ALTER TABLE public.telegram_support_participants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deny_all_telegram_support_participants ON public.telegram_support_participants;
CREATE POLICY deny_all_telegram_support_participants ON public.telegram_support_participants AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);