
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS bitrefill_product_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_package_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_currency text,
  ADD COLUMN IF NOT EXISTS bitrefill_country text,
  ADD COLUMN IF NOT EXISTS bitrefill_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_products_bitrefill_product_id
  ON public.products (bitrefill_product_id)
  WHERE bitrefill_product_id IS NOT NULL;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS bitrefill_invoice_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_order_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_status text,
  ADD COLUMN IF NOT EXISTS bitrefill_delivery jsonb;

CREATE TABLE IF NOT EXISTS public.bitrefill_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  invoice_id text UNIQUE,
  order_id text,
  status text NOT NULL DEFAULT 'pending',
  amount_eur numeric,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.bitrefill_invoices TO service_role;

ALTER TABLE public.bitrefill_invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bitrefill_invoices_deny_all"
  ON public.bitrefill_invoices
  AS RESTRICTIVE
  FOR ALL
  TO public
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER bitrefill_invoices_updated_at
  BEFORE UPDATE ON public.bitrefill_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
