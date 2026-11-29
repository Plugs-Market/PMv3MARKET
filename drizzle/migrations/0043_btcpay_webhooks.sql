CREATE TABLE IF NOT EXISTS public.btcpay_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id text UNIQUE,
  event_type text,
  btcpay_invoice_id text,
  is_redelivery boolean NOT NULL DEFAULT false,
  signature_ok boolean NOT NULL DEFAULT false,
  result text,
  error text,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS btcpay_webhook_events_received_idx ON public.btcpay_webhook_events (received_at DESC);
CREATE INDEX IF NOT EXISTS btcpay_webhook_events_invoice_idx ON public.btcpay_webhook_events (btcpay_invoice_id, received_at DESC);
GRANT ALL ON public.btcpay_webhook_events TO service_role;
ALTER TABLE public.btcpay_webhook_events ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='btcpay_webhook_events' AND policyname='btcpay_webhook_events_deny_all') THEN
    CREATE POLICY btcpay_webhook_events_deny_all ON public.btcpay_webhook_events AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;
ALTER TABLE public.btcpay_invoices ADD COLUMN IF NOT EXISTS payment_flag text;
ALTER TABLE public.btcpay_invoices ADD COLUMN IF NOT EXISTS amount_paid_crypto text;
ALTER TABLE public.btcpay_invoices ADD COLUMN IF NOT EXISTS notified_at timestamptz;