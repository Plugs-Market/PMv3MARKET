
-- Litecoin wallet table (mirrors bitcoin_wallet)
CREATE TABLE public.litecoin_wallet (
  id integer NOT NULL DEFAULT 1 PRIMARY KEY,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  next_derivation_index integer NOT NULL DEFAULT 1,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.litecoin_wallet ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_litecoin_wallet" ON public.litecoin_wallet
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- LTC invoices table (mirrors invoices)
CREATE TABLE public.ltc_invoices (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  amount_eur numeric NOT NULL,
  ltc_amount text NOT NULL DEFAULT '0',
  ltc_address text NOT NULL,
  derivation_index integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  confirmed_at timestamp with time zone,
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + interval '1 hour'),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.ltc_invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_ltc_invoices" ON public.ltc_invoices
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
