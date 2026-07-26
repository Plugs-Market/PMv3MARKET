CREATE TABLE IF NOT EXISTS public.reseller_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key_id uuid REFERENCES public.reseller_api_keys(id) ON DELETE SET NULL,
  api_key_label text,
  remote_order_ref text,
  buyer_shop text,
  amount_eur numeric NOT NULL DEFAULT 0,
  currency text,
  crypto_amount numeric,
  destination_address text,
  txid text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'received',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
GRANT ALL ON public.reseller_sales TO service_role;
ALTER TABLE public.reseller_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_client_access" ON public.reseller_sales AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE UNIQUE INDEX IF NOT EXISTS reseller_sales_key_order_uniq ON public.reseller_sales (api_key_id, remote_order_ref) WHERE remote_order_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS reseller_sales_created_idx ON public.reseller_sales (created_at DESC);
CREATE TRIGGER reseller_sales_set_updated_at BEFORE UPDATE ON public.reseller_sales FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();