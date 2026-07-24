CREATE TABLE IF NOT EXISTS public.theme_palettes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  is_builtin boolean NOT NULL DEFAULT false,
  background text NOT NULL,
  foreground text NOT NULL,
  primary_color text NOT NULL,
  primary_foreground text NOT NULL,
  secondary text NOT NULL,
  accent text NOT NULL,
  muted text NOT NULL,
  muted_foreground text NOT NULL,
  border text NOT NULL,
  glow_violet text NOT NULL,
  glow_blue text NOT NULL,
  gradient_from text NOT NULL,
  gradient_to text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS theme_palettes_name_ci_idx
  ON public.theme_palettes (lower(name));

CREATE UNIQUE INDEX IF NOT EXISTS theme_palettes_one_default_idx
  ON public.theme_palettes (is_default) WHERE is_default;

GRANT SELECT ON public.theme_palettes TO anon, authenticated;
GRANT ALL ON public.theme_palettes TO service_role;

ALTER TABLE public.theme_palettes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public_read_theme_palettes"
  ON public.theme_palettes FOR SELECT
  USING (true);

CREATE POLICY "deny_write_theme_palettes"
  ON public.theme_palettes AS RESTRICTIVE FOR INSERT
  TO anon, authenticated WITH CHECK (false);

CREATE POLICY "deny_update_theme_palettes"
  ON public.theme_palettes AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_theme_palettes"
  ON public.theme_palettes AS RESTRICTIVE FOR DELETE
  TO anon, authenticated USING (false);

INSERT INTO public.theme_palettes (
  name, is_default, is_builtin,
  background, foreground, primary_color, primary_foreground,
  secondary, accent, muted, muted_foreground, border,
  glow_violet, glow_blue, gradient_from, gradient_to
)
SELECT
  'Cyan & Violet', true, true,
  COALESCE(t.background, '210 25% 8%'),
  COALESCE(t.foreground, '0 0% 95%'),
  COALESCE(t.primary_color, '265 85% 65%'),
  COALESCE(t.primary_foreground, '0 0% 100%'),
  COALESCE(t.secondary, '210 20% 16%'),
  COALESCE(t.accent, '280 70% 60%'),
  COALESCE(t.muted, '210 15% 20%'),
  COALESCE(t.muted_foreground, '210 10% 55%'),
  COALESCE(t.border, '265 30% 22%'),
  COALESCE(t.glow_violet, '265 90% 70%'),
  COALESCE(t.glow_blue, '220 85% 60%'),
  COALESCE(t.gradient_from, '265 85% 65%'),
  COALESCE(t.gradient_to, '220 85% 60%')
FROM (SELECT * FROM public.theme_settings WHERE id = 1) t
ON CONFLICT DO NOTHING;

INSERT INTO public.theme_palettes (
  name, is_default, is_builtin,
  background, foreground, primary_color, primary_foreground,
  secondary, accent, muted, muted_foreground, border,
  glow_violet, glow_blue, gradient_from, gradient_to
)
SELECT 'Cyan & Violet', true, true,
  '210 25% 8%','0 0% 95%','265 85% 65%','0 0% 100%',
  '210 20% 16%','280 70% 60%','210 15% 20%','210 10% 55%','265 30% 22%',
  '265 90% 70%','220 85% 60%','265 85% 65%','220 85% 60%'
WHERE NOT EXISTS (SELECT 1 FROM public.theme_palettes);

INSERT INTO public.theme_palettes (
  name, is_builtin,
  background, foreground, primary_color, primary_foreground,
  secondary, accent, muted, muted_foreground, border,
  glow_violet, glow_blue, gradient_from, gradient_to
) VALUES
  ('Néon Cyber', true,
   '210 25% 8%','0 0% 95%','280 100% 60%','0 0% 100%',
   '210 20% 16%','190 100% 55%','210 15% 20%','210 10% 55%','280 60% 30%',
   '280 100% 65%','190 100% 55%','280 100% 60%','190 100% 55%'),
  ('Magie Noire', true,
   '0 0% 4%','0 5% 92%','0 75% 45%','0 0% 100%',
   '210 20% 16%','285 60% 40%','0 10% 14%','210 10% 55%','0 40% 18%',
   '285 70% 50%','0 80% 50%','0 80% 45%','285 60% 35%'),
  ('Océan Profond', true,
   '215 50% 8%','0 0% 95%','200 100% 50%','0 0% 100%',
   '210 20% 16%','180 90% 50%','210 15% 20%','210 10% 55%','200 50% 25%',
   '220 100% 60%','180 100% 55%','200 100% 50%','180 90% 55%')
ON CONFLICT DO NOTHING;

CREATE TRIGGER update_theme_palettes_updated_at
  BEFORE UPDATE ON public.theme_palettes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();