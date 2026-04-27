CREATE TABLE public.theme_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  background TEXT NOT NULL DEFAULT '210 25% 8%',
  foreground TEXT NOT NULL DEFAULT '0 0% 95%',
  primary_color TEXT NOT NULL DEFAULT '265 85% 65%',
  primary_foreground TEXT NOT NULL DEFAULT '0 0% 100%',
  secondary TEXT NOT NULL DEFAULT '210 20% 16%',
  accent TEXT NOT NULL DEFAULT '280 70% 60%',
  muted TEXT NOT NULL DEFAULT '210 15% 20%',
  muted_foreground TEXT NOT NULL DEFAULT '210 10% 55%',
  border TEXT NOT NULL DEFAULT '265 30% 22%',
  glow_violet TEXT NOT NULL DEFAULT '265 90% 70%',
  glow_blue TEXT NOT NULL DEFAULT '220 85% 60%',
  gradient_from TEXT NOT NULL DEFAULT '265 85% 65%',
  gradient_to TEXT NOT NULL DEFAULT '220 85% 60%',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.theme_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read theme_settings"
ON public.theme_settings FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "deny_write_theme_settings"
ON public.theme_settings FOR INSERT
TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "deny_update_theme_settings"
ON public.theme_settings FOR UPDATE
TO anon, authenticated
USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_theme_settings"
ON public.theme_settings FOR DELETE
TO anon, authenticated
USING (false);

INSERT INTO public.theme_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER update_theme_settings_updated_at
BEFORE UPDATE ON public.theme_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
