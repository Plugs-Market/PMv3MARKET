
CREATE TABLE public.shipping_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  price numeric NOT NULL DEFAULT 0,
  delivery_time text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.shipping_methods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read shipping_methods" ON public.shipping_methods
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "deny_write_shipping_methods" ON public.shipping_methods
  FOR INSERT TO anon, authenticated WITH CHECK (false);

CREATE POLICY "deny_update_shipping_methods" ON public.shipping_methods
  FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_shipping_methods" ON public.shipping_methods
  FOR DELETE TO anon, authenticated USING (false);
