CREATE TABLE IF NOT EXISTS public.payment_methods (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  code text NOT NULL UNIQUE,
  label text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read payment_methods" ON public.payment_methods FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_payment_methods" ON public.payment_methods AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_payment_methods" ON public.payment_methods AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_payment_methods" ON public.payment_methods AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

INSERT INTO public.payment_methods (code, label, sort_order) VALUES
  ('btc', 'Bitcoin (BTC)', 1),
  ('ltc', 'Litecoin (LTC)', 2),
  ('eth', 'Ethereum (ETH)', 3),
  ('pcs', 'Coupon PCS', 4)
ON CONFLICT (code) DO NOTHING;