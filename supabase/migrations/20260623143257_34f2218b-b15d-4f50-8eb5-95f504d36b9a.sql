
-- 1. Add Kinguin columns to products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS kinguin_product_id text,
  ADD COLUMN IF NOT EXISTS kinguin_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_products_kinguin_product_id
  ON public.products (kinguin_product_id) WHERE kinguin_product_id IS NOT NULL;

-- 2. Add Kinguin fulfillment tracking to order_items
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS kinguin_order_id text,
  ADD COLUMN IF NOT EXISTS kinguin_status text,
  ADD COLUMN IF NOT EXISTS kinguin_delivery jsonb;

-- 3. Kinguin orders log table (mirror of bitrefill_invoices)
CREATE TABLE IF NOT EXISTS public.kinguin_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  kinguin_order_id text UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  amount_eur numeric,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.kinguin_orders TO service_role;

ALTER TABLE public.kinguin_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "kinguin_orders_deny_all" ON public.kinguin_orders
  AS RESTRICTIVE
  FOR ALL
  USING (false) WITH CHECK (false);

CREATE TRIGGER kinguin_orders_updated_at
  BEFORE UPDATE ON public.kinguin_orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
