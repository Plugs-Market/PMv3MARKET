ALTER TABLE public.reseller_sources
  ADD COLUMN IF NOT EXISTS payout_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS payout_addresses jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS payout_addresses_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_max_eur numeric NOT NULL DEFAULT 500;

CREATE TABLE IF NOT EXISTS public.reseller_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  source_id uuid REFERENCES public.reseller_sources(id) ON DELETE SET NULL,
  source_label text,
  amount_eur numeric NOT NULL DEFAULT 0,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  currency text,
  destination_address text,
  crypto_amount numeric,
  fee_eur numeric,
  txid text,
  status text NOT NULL DEFAULT 'pending',
  error text,
  attempts integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reseller_payouts_order_source_uniq
  ON public.reseller_payouts (order_id, source_id);
CREATE INDEX IF NOT EXISTS reseller_payouts_status_idx
  ON public.reseller_payouts (status, created_at DESC);

GRANT ALL ON public.reseller_payouts TO service_role;

ALTER TABLE public.reseller_payouts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_client_access" ON public.reseller_payouts
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TRIGGER reseller_payouts_set_updated_at
  BEFORE UPDATE ON public.reseller_payouts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.queue_reseller_payouts_on_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
BEGIN
  IF NEW.status <> 'livree' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'livree' THEN RETURN NEW; END IF;

  FOR r IN
    SELECT s.id AS source_id,
           s.label AS source_label,
           round(SUM(
             (oi.price * oi.quantity)
             / (1 + (COALESCE((p.reseller_meta->>'markup_percent')::numeric, s.default_markup_percent, 0) / 100.0))
           )::numeric, 2) AS amount_eur,
           jsonb_agg(jsonb_build_object(
             'order_item_id', oi.id,
             'product_id', p.id,
             'product_name', COALESCE(p.reseller_meta->>'supplier_name', oi.product_name),
             'variant_label', oi.variant_label,
             'quantity', oi.quantity,
             'sale_price', oi.price
           )) AS items
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      JOIN public.reseller_sources s ON s.id = p.reseller_source_id
     WHERE oi.order_id = NEW.id
       AND s.is_active = true
       AND s.payout_enabled = true
       AND (p.product_type ILIKE '%ENVOIE POSTAL%' OR p.product_type ILIKE '%SERVICES%')
     GROUP BY s.id, s.label
  LOOP
    IF r.amount_eur > 0 THEN
      INSERT INTO public.reseller_payouts (order_id, source_id, source_label, amount_eur, items, status)
      VALUES (NEW.id, r.source_id, r.source_label, r.amount_eur, r.items, 'pending')
      ON CONFLICT (order_id, source_id) DO NOTHING;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS queue_reseller_payouts ON public.orders;
CREATE TRIGGER queue_reseller_payouts
  AFTER INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.queue_reseller_payouts_on_delivery();