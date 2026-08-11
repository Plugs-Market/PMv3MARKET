ALTER TABLE public.telegram_broadcast_jobs
  ADD COLUMN IF NOT EXISTS cursor_index integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS payload jsonb;

CREATE INDEX IF NOT EXISTS telegram_broadcast_jobs_idem_idx
  ON public.telegram_broadcast_jobs (idempotency_key, created_at DESC);