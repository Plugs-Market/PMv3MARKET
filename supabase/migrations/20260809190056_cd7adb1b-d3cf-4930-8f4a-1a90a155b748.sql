CREATE TABLE public.seo_settings (
  id integer PRIMARY KEY DEFAULT 1,
  site_title text NOT NULL DEFAULT '',
  title_template text NOT NULL DEFAULT '%page% — %site%',
  description text NOT NULL DEFAULT '',
  author text NOT NULL DEFAULT '',
  og_image text NOT NULL DEFAULT '',
  og_type text NOT NULL DEFAULT 'website',
  twitter_site text NOT NULL DEFAULT '',
  canonical_base text NOT NULL DEFAULT '',
  index_enabled boolean NOT NULL DEFAULT true,
  follow_enabled boolean NOT NULL DEFAULT true,
  noarchive boolean NOT NULL DEFAULT true,
  noimageindex boolean NOT NULL DEFAULT true,
  max_image_preview text NOT NULL DEFAULT 'large',
  max_snippet integer NOT NULL DEFAULT -1,
  verif_google text NOT NULL DEFAULT '',
  verif_bing text NOT NULL DEFAULT '',
  verif_yandex text NOT NULL DEFAULT '',
  verif_pinterest text NOT NULL DEFAULT '',
  jsonld_enabled boolean NOT NULL DEFAULT true,
  organization_name text NOT NULL DEFAULT '',
  organization_logo text NOT NULL DEFAULT '',
  sitemap_enabled boolean NOT NULL DEFAULT true,
  sitemap_include_blog boolean NOT NULL DEFAULT true,
  sitemap_include_pages boolean NOT NULL DEFAULT true,
  sitemap_include_products boolean NOT NULL DEFAULT false,
  robots_extra text NOT NULL DEFAULT '',
  stealth_mode boolean NOT NULL DEFAULT false,
  block_ai_bots boolean NOT NULL DEFAULT false,
  block_social_bots boolean NOT NULL DEFAULT false,
  stealth_exceptions text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seo_settings_single_row CHECK (id = 1)
);

GRANT ALL ON public.seo_settings TO service_role;

ALTER TABLE public.seo_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "seo_settings_service_role_only"
ON public.seo_settings
AS RESTRICTIVE
FOR ALL
USING (false)
WITH CHECK (false);

CREATE TRIGGER update_seo_settings_updated_at
BEFORE UPDATE ON public.seo_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.seo_settings (id, site_title, description, author, og_image, twitter_site, canonical_base)
VALUES (1, 'PMv2 MARKET', 'WEB APPLICATION', 'Lovable', 'https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/6f880688-0929-4186-ad90-a9c28455fac5', '@Lovable', 'https://v2.plugs-market.fr')
ON CONFLICT (id) DO NOTHING;