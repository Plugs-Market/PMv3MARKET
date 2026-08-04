// Configuration du serveur MCP (lecture seule, réservée aux admins).
// Renvoie l'endpoint de marque (NAME_DOMAINE), l'endpoint direct et la liste
// des outils exposés, interrogée en direct sur la fonction `mcp`.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { SITE_BASE_URL } from "../_shared/site-url.ts";
import { generateMcpKey, hashMcpKey, MCP_KEY_PREFIX } from "../_shared/mcp-keys.ts";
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

    // --- Gestion des clés d'API MCP administrateur ---
    const listKeys = async () => {
      const { data } = await supabase
        .from("mcp_api_keys")
        .select("id, name, key_prefix, scopes, is_active, last_used_at, created_at")
        .order("created_at", { ascending: false });
      return data || [];
    };

    if (action === "list_keys") {
      return json({ success: true, keys: await listKeys() });
    }

    if (action === "create_key") {
      const name = String(body?.name || "").trim().slice(0, 80) || "Clé MCP admin";
      const canWrite = body?.can_write !== false;
      const scopes = canWrite
        ? ["products:read", "products:write", "admin:full"]
        : ["products:read"];

      const raw = generateMcpKey();
      const { error } = await supabase.from("mcp_api_keys").insert({
        name,
        key_prefix: raw.slice(0, MCP_KEY_PREFIX.length + 6),
        key_hash: await hashMcpKey(raw),
        scopes,
        created_by: admin.id,
      });
      if (error) throw error;
      return json({ success: true, api_key: raw, keys: await listKeys() });
    }

    if (action === "toggle_key") {
      const id = String(body?.id || "");
      if (!id) return json({ error: "ID manquant" }, 400);
      const { error } = await supabase
        .from("mcp_api_keys")
        .update({ is_active: !!body?.is_active })
        .eq("id", id);
      if (error) throw error;
      return json({ success: true, keys: await listKeys() });
    }

    if (action === "delete_key") {
      const id = String(body?.id || "");
      if (!id) return json({ error: "ID manquant" }, 400);
      const { error } = await supabase.from("mcp_api_keys").delete().eq("id", id);
      if (error) throw error;
      return json({ success: true, keys: await listKeys() });
    }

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

    const directEndpoint = `${supabaseUrl}/functions/v1/mcp`;
    const brandedEndpoint = `${SITE_BASE_URL}/mcp`;
    const projectRef = supabaseUrl.replace(/^https?:\/\//, "").split(".")[0];
    const issuer = `https://${projectRef}.supabase.co/auth/v1`;

    let tools: unknown[] = FALLBACK_TOOLS as unknown as unknown[];
    let online = false;
    let statusMessage = "";
    try {
      const res = await fetch(`${directEndpoint}/.mcp/list-tools`, {
        headers: { Accept: "application/json" },
      });
      if (res.status === 401 || res.status === 403) {
        // Normal : le serveur est protégé par OAuth 2.1, la liste vient du manifeste.
        online = true;
        statusMessage = "Serveur en ligne et protégé par OAuth 2.1";
      } else {
        const payload = await res.json().catch(() => null);
        online = res.ok;
        if (res.ok && Array.isArray(payload?.tools) && payload.tools.length) {
          tools = payload.tools;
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
      api_base: SITE_BASE_URL,
      branded_endpoint: brandedEndpoint,
      direct_endpoint: directEndpoint,
      auth: "oauth2.1",
      oauth_issuer: issuer,
      consent_url: `${SITE_BASE_URL}/.lovable/oauth/consent`,
      tools,
      keys: await listKeys(),
      oauth_admins: await listOauthAdmins(),
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erreur inconnue" }, 500);
  }
});
