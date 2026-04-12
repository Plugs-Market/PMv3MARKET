
-- Create social_links table
CREATE TABLE IF NOT EXISTS public.social_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  icon_url text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.social_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read social_links" ON public.social_links FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_social_links" ON public.social_links AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_social_links" ON public.social_links AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_social_links" ON public.social_links AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Create category_shipping_methods table
CREATE TABLE IF NOT EXISTS public.category_shipping_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  shipping_method_id uuid NOT NULL REFERENCES public.shipping_methods(id) ON DELETE CASCADE,
  UNIQUE(category_id, shipping_method_id)
);

ALTER TABLE public.category_shipping_methods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read category_shipping_methods" ON public.category_shipping_methods FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_csm" ON public.category_shipping_methods AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_csm" ON public.category_shipping_methods AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_csm" ON public.category_shipping_methods AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
