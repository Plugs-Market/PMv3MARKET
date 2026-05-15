
CREATE TABLE public.casino_purchases (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  pack_id text NOT NULL,
  plays integer NOT NULL,
  price_eur numeric NOT NULL,
  tokens_added bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_casino_purchases_user ON public.casino_purchases(user_id, created_at DESC);
ALTER TABLE public.casino_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_casino_purchases ON public.casino_purchases AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.casino_conversions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  tokens_converted bigint NOT NULL,
  eur_credited numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_casino_conversions_user ON public.casino_conversions(user_id, created_at DESC);
ALTER TABLE public.casino_conversions ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_casino_conversions ON public.casino_conversions AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
