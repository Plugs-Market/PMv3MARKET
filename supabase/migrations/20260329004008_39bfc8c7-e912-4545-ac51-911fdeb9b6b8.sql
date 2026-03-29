
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount_eur numeric NOT NULL,
  btc_amount text NOT NULL DEFAULT '0',
  btc_address text NOT NULL,
  derivation_index integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour')
);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_invoices" ON public.invoices AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Track next derivation index on bitcoin_wallet
ALTER TABLE public.bitcoin_wallet ADD COLUMN IF NOT EXISTS next_derivation_index integer NOT NULL DEFAULT 1;

-- Enable realtime for invoices
ALTER PUBLICATION supabase_realtime ADD TABLE public.invoices;
