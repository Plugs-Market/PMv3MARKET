// Configuration du serveur MCP privé, réservée aux administrateurs du panel.
// Renvoie uniquement l'endpoint direct OAuth 2.1 et les outils admin exposés.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { FALLBACK_TOOLS } from "./tools-fallback.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id as string)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabase = createClient(supabaseUrl, serviceKey);

    const body = await req.json().catch(() => ({}));
    const admin = await validateAdmin(supabase, body?.session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    const action = String(body?.action || "");

    // --- Comptes OAuth 2.1 autorisés à administrer via MCP ---
    const listOauthAdmins = async () => {
      const { data } = await supabase
        .from("mcp_oauth_admins")
        .select("id, email, note, created_at")
        .order("created_at", { ascending: false });
      return data || [];
    };

    if (action === "add_oauth_admin") {
      const email = String(body?.email || "").trim().toLowerCase().slice(0, 200);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({ error: "Adresse e-mail invalide" }, 400);
      }
      const note = String(body?.note || "").trim().slice(0, 200) || null;
      const { error } = await supabase
        .from("mcp_oauth_admins")
        .upsert({ email, note }, { onConflict: "email" });
      if (error) throw error;
      return json({ success: true, oauth_admins: await listOauthAdmins() });
    }

    if (action === "remove_oauth_admin") {
      const id = String(body?.id || "");
      if (!id) return json({ error: "ID manquant" }, 400);
      const { error } = await supabase.from("mcp_oauth_admins").delete().eq("id", id);
      if (error) throw error;
      return json({ success: true, oauth_admins: await listOauthAdmins() });
    }

    // --- Activation / désactivation des outils MCP ---
    const listToolSettings = async () => {
      const { data } = await supabase
        .from("mcp_tool_settings")
        .select("tool_name, enabled");
      const map: Record<string, boolean> = {};
      for (const row of data || []) map[row.tool_name as string] = row.enabled as boolean;
      return map;
    };

    if (action === "set_tool_enabled") {
      const toolName = String(body?.tool_name || "").trim().slice(0, 120);
      if (!/^[a-z0-9_]+$/i.test(toolName)) return json({ error: "Nom d'outil invalide" }, 400);
      const enabled = body?.enabled !== false;
      const { error } = await supabase
        .from("mcp_tool_settings")
        .upsert({ tool_name: toolName, enabled, updated_at: new Date().toISOString() }, { onConflict: "tool_name" });
      if (error) throw error;
      return json({ success: true, tool_settings: await listToolSettings() });
    }

    if (action === "set_tools_enabled") {
      const names = Array.isArray(body?.tool_names) ? body.tool_names : [];
      const enabled = body?.enabled !== false;
      const rows = names
        .map((n: unknown) => String(n || "").trim().slice(0, 120))
        .filter((n: string) => /^[a-z0-9_]+$/i.test(n))
        .map((n: string) => ({ tool_name: n, enabled, updated_at: new Date().toISOString() }));
      if (rows.length) {
        const { error } = await supabase
          .from("mcp_tool_settings")
          .upsert(rows, { onConflict: "tool_name" });
        if (error) throw error;
      }
      return json({ success: true, tool_settings: await listToolSettings() });
    }

    const directEndpoint = `${supabaseUrl}/functions/v1/mcp`;
    const projectRef = supabaseUrl.replace(/^https?:\/\//, "").split(".")[0];
    const issuer = `https://${projectRef}.supabase.co/auth/v1`;

    let tools: unknown[] = (FALLBACK_TOOLS as unknown as unknown[]).filter(
      (tool) => typeof tool === "object" && tool !== null && String((tool as { name?: unknown }).name || "").startsWith("admin_"),
    );
    let online = false;
    let statusMessage = "";
    try {
      const res = await fetch(`${directEndpoint}/.mcp/list-tools`, {
        headers: { Accept: "application/json" },
      });
      if (res.status === 401 || res.status === 403) {
        // Normal : le serveur est protégé par OAuth 2.1, la liste vient du manifeste.
        online = true;
        statusMessage = "Serveur privé en ligne et protégé par OAuth 2.1";
      } else {
        const payload = await res.json().catch(() => null);
        online = res.ok;
        if (res.ok && Array.isArray(payload?.tools) && payload.tools.length) {
          tools = payload.tools.filter((tool: unknown) =>
            typeof tool === "object" && tool !== null && String((tool as { name?: unknown }).name || "").startsWith("admin_"),
          );
        }
        if (!res.ok) statusMessage = `Le serveur MCP a répondu ${res.status}`;
      }
    } catch (e) {
      statusMessage = e instanceof Error ? e.message : "Serveur MCP injoignable";
    }



    return json({
      success: true,
      online,
      status_message: statusMessage,
      direct_endpoint: directEndpoint,
      auth: "oauth2.1",
      oauth_issuer: issuer,
      tools,
      tool_settings: await listToolSettings(),
      oauth_admins: await listOauthAdmins(),
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erreur inconnue" }, 500);
  }
});
