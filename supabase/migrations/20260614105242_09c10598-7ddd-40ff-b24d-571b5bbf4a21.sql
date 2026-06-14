
ALTER TABLE public.telegram_broadcast_jobs
  ADD COLUMN IF NOT EXISTS message_text text,
  ADD COLUMN IF NOT EXISTS buttons jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS media_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_telegram_broadcast_jobs_created_at
  ON public.telegram_broadcast_jobs (created_at DESC);
