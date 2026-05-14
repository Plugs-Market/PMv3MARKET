-- 1) Unité de mesure
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stock_unit text NOT NULL DEFAULT 'unit';

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS stock_unit text;

-- 2) product_stocks.quantity -> numeric pour supporter les grammes
ALTER TABLE public.product_stocks
  ALTER COLUMN quantity TYPE numeric USING quantity::numeric,
  ALTER COLUMN quantity SET DEFAULT 0;

-- 3) Table des mouvements
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id uuid NOT NULL,
  variant_id uuid,
  movement_type text NOT NULL, -- 'add' | 'remove' | 'adjust'
  delta numeric NOT NULL,      -- signé (>0 entrée, <0 sortie, 0 possible si adjust set)
  total_price numeric,         -- prix total (achat si add, vente si remove), null si adjust
  unit text NOT NULL DEFAULT 'unit',
  note text,
  admin_user_id uuid,
  admin_username text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON public.stock_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_variant ON public.stock_movements(variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON public.stock_movements(created_at DESC);

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_stock_movements"
  ON public.stock_movements
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);