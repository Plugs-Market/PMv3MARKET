CREATE TABLE public.site_subdomains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '',
  mode text NOT NULL DEFAULT 'home',
  target_page_slug text,
  target_menu_id uuid,
  theme_key text,
  nav_menu_id uuid,
  redirect_url text,
  is_active boolean NOT NULL DEFAULT true,
  visits integer NOT NULL DEFAULT 0,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_subdomains_slug_format CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'),
  CONSTRAINT site_subdomains_mode_valid CHECK (mode IN ('home','page','menu','redirect'))
);

GRANT ALL ON public.site_subdomains TO service_role;

ALTER TABLE public.site_subdomains ENABLE ROW LEVEL SECURITY;

CREATE POLICY "site_subdomains_deny_all" ON public.site_subdomains
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TRIGGER site_subdomains_set_updated_at
  BEFORE UPDATE ON public.site_subdomains
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();