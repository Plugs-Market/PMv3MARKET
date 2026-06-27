
-- 1) Table themes (catalogue installé)
CREATE TABLE IF NOT EXISTS public.themes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  version text NOT NULL DEFAULT '1.0.0',
  kind text NOT NULL DEFAULT 'builtin' CHECK (kind IN ('builtin','remote')),
  description text,
  preview_url text,
  manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  source_url text,
  installed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.themes TO anon;
GRANT SELECT ON public.themes TO authenticated;
GRANT ALL ON public.themes TO service_role;

ALTER TABLE public.themes ENABLE ROW LEVEL SECURITY;

-- Lecture publique des thèmes activés (catalogue côté user)
CREATE POLICY "themes_public_read_enabled" ON public.themes
  FOR SELECT TO anon, authenticated
  USING (enabled = true);

-- Trigger updated_at
CREATE TRIGGER themes_set_updated_at
  BEFORE UPDATE ON public.themes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2) Colonne default_theme_slug sur site_settings
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS default_theme_slug text NOT NULL DEFAULT 'neon';

-- 3) Seed des builtins (idempotent)
INSERT INTO public.themes (slug, name, version, kind, description, manifest, enabled)
VALUES
  ('neon', 'Neon Cyber', '1.0.0', 'builtin',
   'Thème original PMv2 — néon cyan/violet, glassmorphism, mobile-first.',
   '{"extends":null,"layouts":{"home":"grid-2col","product":"stacked"}}'::jsonb,
   true),
  ('minimal', 'Apple Minimal', '1.0.0', 'builtin',
   'Interface épurée inspirée Apple — fond clair, typographie serif élégante, focus produit.',
   '{"extends":null,"layouts":{"home":"editorial","product":"side-by-side"}}'::jsonb,
   true)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  version = EXCLUDED.version,
  description = EXCLUDED.description,
  manifest = EXCLUDED.manifest,
  updated_at = now();
