
-- shipping_methods: convert PERMISSIVE deny → RESTRICTIVE
DROP POLICY IF EXISTS deny_delete_shipping_methods ON public.shipping_methods;
DROP POLICY IF EXISTS deny_update_shipping_methods ON public.shipping_methods;
DROP POLICY IF EXISTS deny_write_shipping_methods ON public.shipping_methods;

CREATE POLICY deny_delete_shipping_methods ON public.shipping_methods
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
CREATE POLICY deny_update_shipping_methods ON public.shipping_methods
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY deny_write_shipping_methods ON public.shipping_methods
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- theme_settings: same hardening
DROP POLICY IF EXISTS deny_delete_theme_settings ON public.theme_settings;
DROP POLICY IF EXISTS deny_update_theme_settings ON public.theme_settings;
DROP POLICY IF EXISTS deny_write_theme_settings ON public.theme_settings;

CREATE POLICY deny_delete_theme_settings ON public.theme_settings
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
CREATE POLICY deny_update_theme_settings ON public.theme_settings
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY deny_write_theme_settings ON public.theme_settings
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
