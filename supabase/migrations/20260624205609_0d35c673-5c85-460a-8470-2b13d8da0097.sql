
-- CBD'EAU integration: add columns mirroring Kinguin pattern
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cbdeau_product_id text,
  ADD COLUMN IF NOT EXISTS cbdeau_reference text,
  ADD COLUMN IF NOT EXISTS cbdeau_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_products_cbdeau_ref
  ON public.products(cbdeau_reference)
  WHERE cbdeau_reference IS NOT NULL;

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS cbdeau_product_id text,
  ADD COLUMN IF NOT EXISTS cbdeau_reference text,
  ADD COLUMN IF NOT EXISTS cbdeau_margin_percent numeric,
  ADD COLUMN IF NOT EXISTS cbdeau_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_product_variants_cbdeau_ref
  ON public.product_variants(cbdeau_reference)
  WHERE cbdeau_reference IS NOT NULL;
