// Helpers partagés pour les clés d'API MCP administrateur.
import { hashSessionToken } from "./session-crypto.ts";

export const MCP_KEY_PREFIX = "pmv2_mcp_";

export function generateMcpKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${MCP_KEY_PREFIX}${hex}`;
}

export async function hashMcpKey(raw: string): Promise<string> {
  return await hashSessionToken(raw.trim());
}

export type McpKeyRow = {
  id: string;
  name: string;
  scopes: string[];
  is_active: boolean;
  created_by?: string | null;
};

/** Valide une clé MCP et met à jour last_used_at. Renvoie null si invalide. */
export async function validateMcpKey(
  supabase: any,
  rawKey: unknown,
  requiredScope?: string,
): Promise<McpKeyRow | null> {
  if (typeof rawKey !== "string" || !rawKey.trim().startsWith(MCP_KEY_PREFIX)) return null;
  const hash = await hashMcpKey(rawKey);
  const { data } = await supabase
    .from("mcp_api_keys")
    .select("id, name, scopes, is_active, created_by")
    .eq("key_hash", hash)
    .maybeSingle();
  if (!data || !data.is_active) return null;
  if (requiredScope && !(data.scopes || []).includes(requiredScope)) return null;
  await supabase
    .from("mcp_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);
  return data as McpKeyRow;
}
