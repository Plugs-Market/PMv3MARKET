ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS photo_url TEXT,
  ADD COLUMN IF NOT EXISTS photo_fetched_at TIMESTAMPTZ;