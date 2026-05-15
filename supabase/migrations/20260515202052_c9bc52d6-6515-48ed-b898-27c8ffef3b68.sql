CREATE TABLE public.telegram_review_sessions (
  chat_id BIGINT PRIMARY KEY,
  step TEXT NOT NULL DEFAULT 'select_product',
  product_id UUID,
  rating INTEGER,
  page INTEGER NOT NULL DEFAULT 0,
  message_id BIGINT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '15 minutes'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_review_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_review_sessions"
ON public.telegram_review_sessions
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE INDEX idx_telegram_review_sessions_expires ON public.telegram_review_sessions(expires_at);
