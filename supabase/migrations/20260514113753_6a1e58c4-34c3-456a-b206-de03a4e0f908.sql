DROP INDEX IF EXISTS public.product_stocks_product_only_uniq;
CREATE UNIQUE INDEX product_stocks_product_only_uniq
  ON public.product_stocks (product_id)
  WHERE (variant_id IS NULL AND variant_group_id IS NULL);