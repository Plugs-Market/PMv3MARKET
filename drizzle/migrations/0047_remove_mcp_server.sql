-- Suppression du serveur MCP (dépendant de Lovable, inopérant sur VPS).
-- mcp_audit_log est conservée : elle sert aussi au journal des réglages SEO.
DROP TABLE IF EXISTS public.mcp_tool_settings CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.mcp_oauth_admins CASCADE;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
