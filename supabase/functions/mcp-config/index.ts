// Configuration du serveur MCP (lecture seule, réservée aux admins).
// Renvoie l'endpoint de marque (NAME_DOMAINE), l'endpoint direct et la liste
// des outils exposés, interrogée en direct sur la fonction `mcp`.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { SITE_BASE_URL } from "../_shared/site-url.ts";
import { generateMcpKey, hashMcpKey, MCP_KEY_PREFIX } from "../_shared/mcp-keys.ts";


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

    const directEndpoint = `${supabaseUrl}/functions/v1/mcp`;
    const brandedEndpoint = `${SITE_BASE_URL}/mcp`;

    let tools: unknown[] = [];
    let online = false;
    let statusMessage = "";
    try {
      const res = await fetch(`${directEndpoint}/.mcp/list-tools`, {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json().catch(() => null);
      online = res.ok;
      tools = payload?.tools || [];
      if (!res.ok) statusMessage = `Le serveur MCP a répondu ${res.status}`;
    } catch (e) {
      statusMessage = e instanceof Error ? e.message : "Serveur MCP injoignable";
    }

    return json({
      success: true,
      online,
      status_message: statusMessage,
      api_base: SITE_BASE_URL,
      branded_endpoint: brandedEndpoint,
      direct_endpoint: directEndpoint,
      auth: "none",
      tools,
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erreur inconnue" }, 500);
  }
});
