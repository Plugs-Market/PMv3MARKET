CREATE TABLE IF NOT EXISTS public.reseller_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('sale', 'purchase')),
  ref text NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope, ref)
);

GRANT ALL ON public.reseller_archives TO service_role;

ALTER TABLE public.reseller_archives ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reseller_archives_deny_all"
ON public.reseller_archives
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);