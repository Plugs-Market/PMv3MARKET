ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS captcha_button_text text;
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS captcha_validity_days integer DEFAULT 7;
ALTER TABLE public.telegram_captcha ADD COLUMN IF NOT EXISTS bot_kind text DEFAULT 'main';
CREATE TABLE IF NOT EXISTS public.telegram_captcha_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  correct_x integer NOT NULL,
  decoy_x integer NOT NULL,
  piece_y integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '2 minutes'),
  used_at timestamptz,
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tg_captcha_challenges_chat ON public.telegram_captcha_challenges (chat_id, created_at DESC);
GRANT ALL ON public.telegram_captcha_challenges TO service_role;
ALTER TABLE public.telegram_captcha_challenges ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='telegram_captcha_challenges' AND policyname='deny_all_captcha_challenges') THEN
    CREATE POLICY deny_all_captcha_challenges ON public.telegram_captcha_challenges AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;