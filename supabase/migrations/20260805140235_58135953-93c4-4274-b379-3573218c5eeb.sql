CREATE TABLE IF NOT EXISTS public.mcp_tool_settings (
  tool_name text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.mcp_tool_settings TO service_role;
ALTER TABLE public.mcp_tool_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mcp_tool_settings_deny_all" ON public.mcp_tool_settings AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);