CREATE TABLE public.nav_menus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_default boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.nav_menus TO anon;
GRANT SELECT ON public.nav_menus TO authenticated;
GRANT ALL ON public.nav_menus TO service_role;

ALTER TABLE public.nav_menus ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Nav menus are publicly readable"
ON public.nav_menus FOR SELECT
USING (true);

CREATE UNIQUE INDEX nav_menus_single_default ON public.nav_menus (is_default) WHERE is_default;

CREATE TRIGGER update_nav_menus_updated_at
BEFORE UPDATE ON public.nav_menus
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.nav_menus (name, is_default, sort_order, items) VALUES (
  'Menu principal', true, 0,
  '[
    {"id":"menu","label":"Home","icon":"Home","kind":"tab","target":"menu"},
    {"id":"reviews","label":"Avis","icon":"Star","kind":"tab","target":"reviews"},
    {"id":"chat","label":"Tchat","icon":"MessageCircle","kind":"route","target":"/chat"},
    {"id":"faq","label":"Infos","icon":"HelpCircle","kind":"route","target":"/infos"},
    {"id":"contact","label":"Profil","icon":"User","kind":"tab","target":"contact"}
  ]'::jsonb
);