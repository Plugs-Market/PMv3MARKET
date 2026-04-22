
-- Ethereum wallet config (single row, like bitcoin_wallet / litecoin_wallet)
CREATE TABLE public.ethereum_wallet (
  id integer NOT NULL DEFAULT 1 PRIMARY KEY,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  next_derivation_index integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ethereum_wallet ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_ethereum_wallet"
  ON public.ethereum_wallet
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ETH invoices
CREATE TABLE public.eth_invoices (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  amount_eur numeric NOT NULL,
  eth_amount text NOT NULL DEFAULT '0',
  eth_address text NOT NULL,
  derivation_index integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  confirmed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour'),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.eth_invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_eth_invoices"
  ON public.eth_invoices
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);
