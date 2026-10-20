ALTER TABLE public.telegram_groups ADD COLUMN IF NOT EXISTS welcome_last_status jsonb;
CREATE TABLE IF NOT EXISTS public.telegram_group_welcome_log (
  chat_id bigint NOT NULL,
  telegram_id bigint NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, telegram_id)
);
GRANT ALL ON public.telegram_group_welcome_log TO service_role;
ALTER TABLE public.telegram_group_welcome_log ENABLE ROW LEVEL SECURITY;