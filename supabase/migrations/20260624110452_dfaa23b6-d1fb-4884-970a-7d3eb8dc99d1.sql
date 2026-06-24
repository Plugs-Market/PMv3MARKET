ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS kinguin_product_id text,
  ADD COLUMN IF NOT EXISTS kinguin_margin_percent numeric,
  ADD COLUMN IF NOT EXISTS kinguin_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_product_variants_kinguin_product_id
  ON public.product_variants (kinguin_product_id)
  WHERE kinguin_product_id IS NOT NULL;