
-- Track verification source on orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paypal_ff_verified_via text;

-- Sandbox toggle on settings
ALTER TABLE public.paypal_ff_settings
  ADD COLUMN IF NOT EXISTS sandbox boolean NOT NULL DEFAULT false;

-- IPN log table
CREATE TABLE IF NOT EXISTS public.paypal_ipn_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_id text,
  normalized_txn_id text,
  parent_txn_id text,
  payer_email text,
  receiver_email text,
  mc_gross numeric,
  mc_currency text,
  payment_status text,
  txn_type text,
  memo text,
  custom text,
  payment_date text,
  matched_order_id uuid,
  verification_result text NOT NULL,
  reason text,
  raw_payload jsonb,
  source_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.paypal_ipn_logs TO service_role;

ALTER TABLE public.paypal_ipn_logs ENABLE ROW LEVEL SECURITY;

-- Deny-all by default; access goes through edge functions with service role.
CREATE POLICY "ipn_logs_no_public_access"
  ON public.paypal_ipn_logs
  AS RESTRICTIVE
  FOR ALL
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_paypal_ipn_logs_norm_txn ON public.paypal_ipn_logs (normalized_txn_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ipn_logs_order ON public.paypal_ipn_logs (matched_order_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ipn_logs_created ON public.paypal_ipn_logs (created_at DESC);
