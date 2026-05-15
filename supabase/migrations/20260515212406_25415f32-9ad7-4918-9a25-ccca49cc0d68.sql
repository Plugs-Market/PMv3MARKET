ALTER TABLE public.product_reviews
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'app',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS telegram_chat_id BIGINT,
  ADD COLUMN IF NOT EXISTS telegram_username TEXT,
  ADD COLUMN IF NOT EXISTS telegram_first_name TEXT;

ALTER TABLE public.product_reviews
  ALTER COLUMN user_id DROP NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_reviews_source_check') THEN
    ALTER TABLE public.product_reviews
      ADD CONSTRAINT product_reviews_source_check CHECK (source IN ('app','telegram'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_reviews_status_check') THEN
    ALTER TABLE public.product_reviews
      ADD CONSTRAINT product_reviews_status_check CHECK (status IN ('approved','pending','rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_product_reviews_status ON public.product_reviews (status);
CREATE INDEX IF NOT EXISTS idx_product_reviews_source ON public.product_reviews (source);