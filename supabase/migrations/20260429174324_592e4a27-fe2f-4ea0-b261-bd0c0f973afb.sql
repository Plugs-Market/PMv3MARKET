CREATE TABLE public.telegram_announce_templates (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL UNIQUE,
  encrypted_payload text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_announce_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_announce_templates"
ON public.telegram_announce_templates
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE TRIGGER trg_telegram_announce_templates_updated_at
BEFORE UPDATE ON public.telegram_announce_templates
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();