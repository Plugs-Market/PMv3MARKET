DROP TABLE IF EXISTS public.mcp_api_keys;

CREATE TABLE public.mcp_audit_log (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  ip TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
CREATE INDEX mcp_audit_log_actor_time_idx ON public.mcp_audit_log (actor_email, created_at DESC);
GRANT ALL ON public.mcp_audit_log TO service_role;
ALTER TABLE public.mcp_audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mcp_audit_log deny all" ON public.mcp_audit_log AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);