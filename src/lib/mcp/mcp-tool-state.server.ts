import type { Database } from "@/integrations/supabase/types";

type ToolStateRow = Pick<Database["public"]["Tables"]["mcp_tool_settings"]["Row"], "tool_name" | "enabled">;

/**
 * Reads MCP tool switches directly in the server runtime.
 * The table is deliberately deny-all for browser roles, so this read stays
 * server-only and only returns the names of disabled tools.
 */
export async function getDisabledMcpTools(): Promise<Set<string>> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("mcp_tool_settings")
    .select("tool_name, enabled")
    .eq("enabled", false);

  if (error) throw error;

  return new Set(
    ((data ?? []) as ToolStateRow[])
      .map((row) => row.tool_name)
      .filter((name): name is string => typeof name === "string" && name.length > 0),
  );
}
