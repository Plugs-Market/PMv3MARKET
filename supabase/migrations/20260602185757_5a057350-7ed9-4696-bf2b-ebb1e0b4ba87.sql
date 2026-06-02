
CREATE TABLE IF NOT EXISTS public.banned_visitors (
  visitor_id text PRIMARY KEY,
  reason text,
  ban_until timestamptz,
  banned_at timestamptz NOT NULL DEFAULT now(),
  banned_by uuid,
  last_ip_encrypted text,
  last_user_agent_encrypted text
);

GRANT ALL ON public.banned_visitors TO service_role;

ALTER TABLE public.banned_visitors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all banned_visitors" ON public.banned_visitors AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
