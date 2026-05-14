ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_products_pinned ON public.products(is_pinned) WHERE is_pinned = true;