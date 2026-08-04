CREATE TABLE IF NOT EXISTS public.mcp_oauth_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.mcp_oauth_admins TO service_role;

ALTER TABLE public.mcp_oauth_admins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "mcp_oauth_admins_deny_all"
ON public.mcp_oauth_admins
AS RESTRICTIVE
FOR ALL
USING (false)
WITH CHECK (false);