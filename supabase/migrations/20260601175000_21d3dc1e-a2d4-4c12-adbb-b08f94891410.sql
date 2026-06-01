ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS photo_url text,
  ADD COLUMN IF NOT EXISTS photo_fetched_at timestamptz;