import { createClient } from "@supabase/supabase-js";

type RuntimeGlobals = typeof globalThis & {
  Deno?: { env?: { get?: (name: string) => string | undefined } };
  process?: { env?: Record<string, string | undefined> };
};

function runtimeEnv(name: string): string | undefined {
  const runtime = globalThis as RuntimeGlobals;
  return runtime.Deno?.env?.get?.(name) ?? runtime.process?.env?.[name];
}

function requiredRuntimeEnv(names: readonly string[]): string {
  for (const name of names) {
    const value = runtimeEnv(name)?.trim();
    if (value) return value;
  }
  throw new Error(`${names.join(" ou ")} est requis`);
}

function createMcpAdminClient() {
  const url = requiredRuntimeEnv(["SUPABASE_URL", "VITE_SUPABASE_URL"]);
  const serviceKey = requiredRuntimeEnv(["SUPABASE_SERVICE_ROLE_KEY"]);
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * MCP runtime helper. The MCP server is generated as an autonomous function,
 * so it cannot import TanStack's client.server boundary. This narrowly scoped
 * read uses the service role only for the deny-all tool-settings table and
 * returns no database data beyond disabled tool names.
 */
export async function getDisabledMcpTools(): Promise<Set<string>> {
  const supabase = createMcpAdminClient();
  const { data, error } = await supabase
    .from("mcp_tool_settings")
    .select("tool_name, enabled")
    .eq("enabled", false);

  if (error) throw error;

  return new Set(
    (data ?? [])
      .map((row) => row.tool_name)
      .filter((name): name is string => typeof name === "string" && name.length > 0),
  );
}
