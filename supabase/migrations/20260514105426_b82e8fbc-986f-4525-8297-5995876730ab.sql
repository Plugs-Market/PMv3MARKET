
-- Stock par groupe de variantes (type) au lieu de par variante (déclinaison de prix)

-- 1. Ajouter colonne variant_group_id
ALTER TABLE public.product_stocks ADD COLUMN IF NOT EXISTS variant_group_id uuid;
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS variant_group_id uuid;

-- 2. FK + index
ALTER TABLE public.product_stocks
  ADD CONSTRAINT product_stocks_variant_group_fkey
  FOREIGN KEY (variant_group_id) REFERENCES public.product_variant_groups(id) ON DELETE CASCADE;

ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_variant_group_fkey
  FOREIGN KEY (variant_group_id) REFERENCES public.product_variant_groups(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_product_stocks_group ON public.product_stocks(product_id, variant_group_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_group ON public.stock_movements(variant_group_id, created_at DESC);

-- 3. Unicité pour stock par groupe
CREATE UNIQUE INDEX IF NOT EXISTS product_stocks_product_group_uniq
  ON public.product_stocks(product_id, variant_group_id)
  WHERE variant_group_id IS NOT NULL;

-- 4. Migration des données existantes : agréger les stocks par variante en stocks par groupe
INSERT INTO public.product_stocks (product_id, variant_group_id, quantity)
SELECT ps.product_id, pv.group_id, SUM(ps.quantity)
FROM public.product_stocks ps
JOIN public.product_variants pv ON pv.id = ps.variant_id
WHERE ps.variant_id IS NOT NULL AND pv.group_id IS NOT NULL
GROUP BY ps.product_id, pv.group_id
ON CONFLICT (product_id, variant_group_id) WHERE variant_group_id IS NOT NULL
DO UPDATE SET quantity = product_stocks.quantity + EXCLUDED.quantity;

-- Supprimer les anciens stocks par variante (remplacés par stocks par groupe)
DELETE FROM public.product_stocks WHERE variant_id IS NOT NULL;

-- 5. Unité de stock par groupe (override produit)
ALTER TABLE public.product_variant_groups ADD COLUMN IF NOT EXISTS stock_unit text;
ALTER TABLE public.product_variant_groups
  ADD CONSTRAINT product_variant_groups_stock_unit_check
  CHECK (stock_unit IS NULL OR stock_unit IN ('unit', 'g'));
