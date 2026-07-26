ALTER TABLE public.reseller_sales
  ADD COLUMN IF NOT EXISTS shipping_info jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS fulfillment_status text;

CREATE TABLE IF NOT EXISTS public.reseller_order_forwards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  source_id uuid REFERENCES public.reseller_sources(id) ON DELETE SET NULL,
  source_label text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  shipping_included boolean NOT NULL DEFAULT false,
  amount_eur numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'sent',
  error text,
  sent_by uuid,
  sent_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reseller_order_forwards_uniq
  ON public.reseller_order_forwards (order_id, coalesce(source_id::text, source_label));

GRANT ALL ON public.reseller_order_forwards TO service_role;

ALTER TABLE public.reseller_order_forwards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_client_access" ON public.reseller_order_forwards
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TRIGGER reseller_order_forwards_set_updated_at
  BEFORE UPDATE ON public.reseller_order_forwards
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();