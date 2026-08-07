/**
 * Configuration du serveur MCP privé (portage de l'edge function `mcp-config`).
 * Réservée aux administrateurs du panel.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { FALLBACK_TOOLS } from "@/lib/mcp/tools-fallback";

const db = () => supabaseAdmin as any;

async function listOauthAdmins() {
  const { data } = await db()
    .from("mcp_oauth_admins")
    .select("id, email, note, created_at")
    .order("created_at", { ascending: false });
  return data || [];
}

async function listToolSettings() {
  const { data } = await db().from("mcp_tool_settings").select("tool_name, enabled");
  const map: Record<string, boolean> = {};
  for (const row of data || []) map[row.tool_name as string] = row.enabled as boolean;
  return map;
}

export async function handleMcpConfig(body: Record<string, any>): Promise<any> {
  try {
    await requireAdmin(body?.session_token);
  } catch {
    return { error: "Accès refusé" };
  }

  try {
    const action = String(body?.action || "");

    if (action === "add_oauth_admin") {
      const email = String(body?.email || "").trim().toLowerCase().slice(0, 200);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Adresse e-mail invalide" };
      const note = String(body?.note || "").trim().slice(0, 200) || null;
      const { error } = await db().from("mcp_oauth_admins").upsert({ email, note }, { onConflict: "email" });
      if (error) throw error;
      return { success: true, oauth_admins: await listOauthAdmins() };
    }

    if (action === "remove_oauth_admin") {
      const id = String(body?.id || "");
      if (!id) return { error: "ID manquant" };
      const { error } = await db().from("mcp_oauth_admins").delete().eq("id", id);
      if (error) throw error;
      return { success: true, oauth_admins: await listOauthAdmins() };
    }

    if (action === "set_tool_enabled") {
      const toolName = String(body?.tool_name || "").trim().slice(0, 120);
      if (!/^[a-z0-9_]+$/i.test(toolName)) return { error: "Nom d'outil invalide" };
      const enabled = body?.enabled !== false;
      const { error } = await db()
        .from("mcp_tool_settings")
        .upsert({ tool_name: toolName, enabled, updated_at: new Date().toISOString() }, { onConflict: "tool_name" });
      if (error) throw error;
      return { success: true, tool_settings: await listToolSettings() };
    }

    if (action === "set_tools_enabled") {
      const names = Array.isArray(body?.tool_names) ? body.tool_names : [];
      const enabled = body?.enabled !== false;
      const rows = names
        .map((n: unknown) => String(n || "").trim().slice(0, 120))
        .filter((n: string) => /^[a-z0-9_]+$/i.test(n))
        .map((n: string) => ({ tool_name: n, enabled, updated_at: new Date().toISOString() }));
      if (rows.length) {
        const { error } = await db().from("mcp_tool_settings").upsert(rows, { onConflict: "tool_name" });
        if (error) throw error;
      }
      return { success: true, tool_settings: await listToolSettings() };
    }

    const supabaseUrl = (process.env["SUPABASE_URL"] || "").replace(/\/+$/, "");
    const directEndpoint = `${supabaseUrl}/functions/v1/mcp`;
    const projectRef = supabaseUrl.replace(/^https?:\/\//, "").split(".")[0];
    const issuer = `https://${projectRef}.supabase.co/auth/v1`;

    let tools: any[] = (FALLBACK_TOOLS as unknown as any[]).filter(
      (tool) =>
        typeof tool === "object" &&
        tool !== null &&
        String((tool as { name?: unknown }).name || "").startsWith("admin_"),
    );
    let online = false;
    let statusMessage = "";
    try {
      const res = await fetch(`${directEndpoint}/.mcp/list-tools`, { headers: { Accept: "application/json" } });
      if (res.status === 401 || res.status === 403) {
        online = true;
        statusMessage = "Serveur privé en ligne et protégé par OAuth 2.1";
      } else {
        const payload: any = await res.json().catch(() => null);
        online = res.ok;
        if (res.ok && Array.isArray(payload?.tools) && payload.tools.length) {
          tools = payload.tools.filter(
            (tool: unknown) =>
              typeof tool === "object" &&
              tool !== null &&
              String((tool as { name?: unknown }).name || "").startsWith("admin_"),
          );
        }
        if (!res.ok) statusMessage = `Le serveur MCP a répondu ${res.status}`;
      }
    } catch (e) {
      statusMessage = e instanceof Error ? e.message : "Serveur MCP injoignable";
    }

    return {
      success: true,
      online,
      status_message: statusMessage,
      direct_endpoint: directEndpoint,
      auth: "oauth2.1",
      oauth_issuer: issuer,
      tools,
      tool_settings: await listToolSettings(),
      oauth_admins: await listOauthAdmins(),
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Erreur inconnue" };
  }
}
