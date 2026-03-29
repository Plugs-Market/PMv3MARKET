
CREATE TABLE IF NOT EXISTS public.bitcoin_wallet (
  id integer PRIMARY KEY DEFAULT 1,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.bitcoin_wallet ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_bitcoin_wallet"
ON public.bitcoin_wallet
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);
