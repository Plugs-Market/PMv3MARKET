CREATE TABLE public.mcp_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT ARRAY['products:read','products:write']::text[],
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.mcp_api_keys TO service_role;
ALTER TABLE public.mcp_api_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mcp_api_keys deny all" ON public.mcp_api_keys AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);