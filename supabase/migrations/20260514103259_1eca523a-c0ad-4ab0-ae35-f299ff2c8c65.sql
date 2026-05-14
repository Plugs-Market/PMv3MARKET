-- Stock par produit (et par variante si applicable)
CREATE TABLE IF NOT EXISTS public.product_stocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  variant_id uuid,
  quantity integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Unicité: une ligne par (product, variant). Pour les produits sans variante, une ligne unique avec variant_id NULL.
CREATE UNIQUE INDEX IF NOT EXISTS product_stocks_product_variant_uniq
  ON public.product_stocks (product_id, variant_id)
  WHERE variant_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS product_stocks_product_only_uniq
  ON public.product_stocks (product_id)
  WHERE variant_id IS NULL;

ALTER TABLE public.product_stocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_product_stocks"
  ON public.product_stocks
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER update_product_stocks_updated_at
  BEFORE UPDATE ON public.product_stocks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();