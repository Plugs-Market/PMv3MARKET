CREATE TABLE public.social_icon_presets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  icon_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.social_icon_presets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view icon presets"
ON public.social_icon_presets
FOR SELECT
USING (true);
