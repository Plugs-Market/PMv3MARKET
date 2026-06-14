CREATE TABLE IF NOT EXISTS public.meetup_order_forms (
  product_type text PRIMARY KEY,
  title text NOT NULL DEFAULT '',
  form_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.meetup_order_forms TO anon, authenticated;
GRANT ALL ON public.meetup_order_forms TO service_role;

ALTER TABLE public.meetup_order_forms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Forms readable by everyone" ON public.meetup_order_forms;
CREATE POLICY "Forms readable by everyone"
  ON public.meetup_order_forms
  FOR SELECT
  TO anon, authenticated
  USING (true);