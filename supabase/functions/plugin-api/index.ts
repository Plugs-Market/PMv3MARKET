import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-api-key, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// --- Auth helpers (same pattern as other functions) ---
async function hashSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens").select("user_id, expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users").select("id, username, grade").eq("id", session.user_id).maybeSingle();
  if (!user || (user.grade !== "Admin")) return null;
  return user;
}

// --- HMAC signature for webhook payloads ---
async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, "0")).join("");
}

// --- SSRF protection ---
function isPrivateIp(ip: string): boolean {
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = parseInt(v4[1]), b = parseInt(v4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("fe80")) return true;
  if (lower.startsWith("ff")) return true;
  return false;
}

async function isSafeWebhookUrl(rawUrl: string): Promise<{ ok: boolean; reason?: string }> {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return { ok: false, reason: "URL invalide" }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, reason: "Protocole non autorisé" };
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return { ok: false, reason: "Hôte invalide" };
  const blocked = ["localhost", "metadata", "metadata.google.internal", "metadata.goog"];
  if (blocked.includes(host)) return { ok: false, reason: "Hôte interdit" };
  if (host.endsWith(".local") || host.endsWith(".internal")) return { ok: false, reason: "Hôte interdit" };
  if (/^[\d.]+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host)) return { ok: false, reason: "IP privée interdite" };
    return { ok: true };
  }
  try {
    const records = await Promise.allSettled([
      Deno.resolveDns(host, "A"),
      Deno.resolveDns(host, "AAAA"),
    ]);
    const ips: string[] = [];
    for (const r of records) if (r.status === "fulfilled") ips.push(...r.value);
    if (ips.length === 0) return { ok: false, reason: "DNS introuvable" };
    for (const ip of ips) if (isPrivateIp(ip)) return { ok: false, reason: "Résout vers IP privée" };
  } catch {
    return { ok: false, reason: "Échec résolution DNS" };
  }
  return { ok: true };
}

async function safeFetch(url: string, init: RequestInit & { signal?: AbortSignal }, maxRedirects = 3): Promise<Response> {
  let current = url;
  for (let i = 0; i <= maxRedirects; i++) {
    const check = await isSafeWebhookUrl(current);
    if (!check.ok) throw new Error(`URL bloquée (SSRF): ${check.reason}`);
    const resp = await fetch(current, { ...init, redirect: "manual" });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get("location");
      if (!loc) return resp;
      current = new URL(loc, current).toString();
      continue;
    }
    return resp;
  }
  throw new Error("Trop de redirections");
}

// --- Fire webhooks for an event ---
async function fireWebhooks(supabase: ReturnType<typeof createClient>, eventName: string, payload: Record<string, unknown>) {
  const { data: webhooks } = await supabase
    .from("plugin_webhooks")
    .select("id, url, secret, plugin_id")
    .eq("event_name", eventName)
    .eq("is_active", true);

  if (!webhooks || webhooks.length === 0) return;

  // Check plugin is active
  const pluginIds = [...new Set(webhooks.map(w => w.plugin_id))];
  const { data: plugins } = await supabase.from("plugins").select("id").in("id", pluginIds).eq("is_active", true);
  const activePluginIds = new Set((plugins || []).map(p => p.id));

  const body = JSON.stringify({ event: eventName, data: payload, timestamp: new Date().toISOString() });

  for (const wh of webhooks) {
    if (!activePluginIds.has(wh.plugin_id)) continue;
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (wh.secret) {
        headers["X-Webhook-Signature"] = await signPayload(body, wh.secret);
      }
      const resp = await safeFetch(wh.url, { method: "POST", headers, body, signal: AbortSignal.timeout(10000) });
      const respBody = await resp.text().catch(() => "");
      
      await supabase.from("plugin_webhook_logs").insert({
        webhook_id: wh.id, event_name: eventName, payload, response_status: resp.status, response_body: respBody.slice(0, 1000),
      });
      await supabase.from("plugin_webhooks").update({
        last_triggered_at: new Date().toISOString(), last_status: resp.status,
        failure_count: resp.ok ? 0 : undefined,
      }).eq("id", wh.id);
      if (!resp.ok) {
        await supabase.rpc("increment_webhook_failure", { webhook_id: wh.id }).catch(() => {});
        // Simple increment fallback
        const { data: current } = await supabase.from("plugin_webhooks").select("failure_count").eq("id", wh.id).single();
        if (current) {
          await supabase.from("plugin_webhooks").update({ failure_count: (current.failure_count || 0) + 1 }).eq("id", wh.id);
        }
      }
    } catch (e) {
      await supabase.from("plugin_webhook_logs").insert({
        webhook_id: wh.id, event_name: eventName, payload, response_status: 0, response_body: (e as Error).message,
      });
    }
  }
}

// --- Developer API key validation ---
async function validateApiKey(supabase: ReturnType<typeof createClient>, apiKey: string | null) {
  if (!apiKey) return null;
  const keyHash = await hashSHA256(apiKey);
  const { data: ak } = await supabase
    .from("plugin_api_keys").select("id, plugin_id, permissions, is_active").eq("key_hash", keyHash).maybeSingle();
  if (!ak || !ak.is_active) return null;
  // Check plugin active
  const { data: plugin } = await supabase.from("plugins").select("id, is_active").eq("id", ak.plugin_id).maybeSingle();
  if (!plugin || !plugin.is_active) return null;
  // Update last used
  await supabase.from("plugin_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", ak.id);
  return { ...ak, permissions: Array.isArray(ak.permissions) ? ak.permissions : [] };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json().catch(() => ({}));
    const { action, token } = body;

    // ========== ADMIN ACTIONS ==========
    
    // LIST PLUGINS
    if (action === "list_plugins") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);

      const { data: plugins } = await supabase.from("plugins").select("*").order("created_at", { ascending: false });
      
      // Get webhook counts per plugin
      const pluginIds = (plugins || []).map(p => p.id);
      let webhookCounts: Record<string, number> = {};
      let apiKeyCounts: Record<string, number> = {};
      if (pluginIds.length > 0) {
        const { data: whs } = await supabase.from("plugin_webhooks").select("plugin_id").in("plugin_id", pluginIds);
        for (const w of whs || []) webhookCounts[w.plugin_id] = (webhookCounts[w.plugin_id] || 0) + 1;
        const { data: aks } = await supabase.from("plugin_api_keys").select("plugin_id").in("plugin_id", pluginIds);
        for (const a of aks || []) apiKeyCounts[a.plugin_id] = (apiKeyCounts[a.plugin_id] || 0) + 1;
      }

      return json({
        success: true,
        plugins: (plugins || []).map(p => ({
          ...p, webhook_count: webhookCounts[p.id] || 0, api_key_count: apiKeyCounts[p.id] || 0,
        })),
      });
    }

    // CREATE PLUGIN
    if (action === "create_plugin") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { name, description, plugin_type } = body;
      if (!name?.trim()) return json({ success: false, error: "Nom requis" }, 400);
      const { data, error } = await supabase.from("plugins").insert({
        name: name.trim(), description: description?.trim() || "", plugin_type: plugin_type || "webhook",
      }).select("id").single();
      if (error) throw error;
      return json({ success: true, plugin_id: data.id });
    }

    // UPDATE PLUGIN
    if (action === "update_plugin") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { plugin_id, name, description, is_active, plugin_type } = body;
      if (!plugin_id) return json({ success: false, error: "ID requis" }, 400);
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (name !== undefined) updates.name = name.trim();
      if (description !== undefined) updates.description = description.trim();
      if (is_active !== undefined) updates.is_active = is_active;
      if (plugin_type !== undefined) updates.plugin_type = plugin_type;
      const { error } = await supabase.from("plugins").update(updates).eq("id", plugin_id);
      if (error) throw error;
      return json({ success: true });
    }

    // DELETE PLUGIN
    if (action === "delete_plugin") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { plugin_id } = body;
      if (!plugin_id) return json({ success: false, error: "ID requis" }, 400);
      const { error } = await supabase.from("plugins").delete().eq("id", plugin_id);
      if (error) throw error;
      return json({ success: true });
    }

    // --- WEBHOOKS CRUD ---
    if (action === "list_webhooks") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { plugin_id } = body;
      let query = supabase.from("plugin_webhooks").select("*").order("created_at", { ascending: false });
      if (plugin_id) query = query.eq("plugin_id", plugin_id);
      const { data } = await query;
      return json({ success: true, webhooks: data || [] });
    }

    if (action === "create_webhook") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { plugin_id, event_name, url, secret } = body;
      if (!plugin_id || !event_name || !url) return json({ success: false, error: "Données manquantes" }, 400);
      const urlCheck = await isSafeWebhookUrl(String(url));
      if (!urlCheck.ok) return json({ success: false, error: `URL refusée: ${urlCheck.reason}` }, 400);
      const { error } = await supabase.from("plugin_webhooks").insert({
        plugin_id, event_name, url, secret: secret || null,
      });
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "update_webhook") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { webhook_id, url, event_name, secret, is_active } = body;
      if (!webhook_id) return json({ success: false, error: "ID requis" }, 400);
      const updates: Record<string, unknown> = {};
      if (url !== undefined) {
        const urlCheck = await isSafeWebhookUrl(String(url));
        if (!urlCheck.ok) return json({ success: false, error: `URL refusée: ${urlCheck.reason}` }, 400);
        updates.url = url;
      }
      if (event_name !== undefined) updates.event_name = event_name;
      if (secret !== undefined) updates.secret = secret;
      if (is_active !== undefined) updates.is_active = is_active;
      const { error } = await supabase.from("plugin_webhooks").update(updates).eq("id", webhook_id);
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "delete_webhook") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { webhook_id } = body;
      const { error } = await supabase.from("plugin_webhooks").delete().eq("id", webhook_id);
      if (error) throw error;
      return json({ success: true });
    }

    // --- API KEYS ---
    if (action === "generate_api_key") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { plugin_id, label, permissions } = body;
      if (!plugin_id) return json({ success: false, error: "Plugin ID requis" }, 400);
      
      // Generate a random API key
      const rawKey = "plg_" + Array.from(crypto.getRandomValues(new Uint8Array(32)))
        .map(b => b.toString(16).padStart(2, "0")).join("");
      const keyHash = await hashSHA256(rawKey);
      const keyPrefix = rawKey.slice(0, 12);

      const { error } = await supabase.from("plugin_api_keys").insert({
        plugin_id, key_hash: keyHash, key_prefix: keyPrefix,
        label: label || "Default", permissions: permissions || ["read:products", "read:orders"],
      });
      if (error) throw error;
      // Return the raw key ONCE — it won't be recoverable
      return json({ success: true, api_key: rawKey, prefix: keyPrefix });
    }

    if (action === "list_api_keys") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { plugin_id } = body;
      let query = supabase.from("plugin_api_keys").select("id, plugin_id, key_prefix, label, permissions, is_active, last_used_at, created_at");
      if (plugin_id) query = query.eq("plugin_id", plugin_id);
      const { data } = await query.order("created_at", { ascending: false });
      return json({ success: true, api_keys: data || [] });
    }

    if (action === "delete_api_key") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { api_key_id } = body;
      const { error } = await supabase.from("plugin_api_keys").delete().eq("id", api_key_id);
      if (error) throw error;
      return json({ success: true });
    }

    // --- WEBHOOK LOGS ---
    if (action === "webhook_logs") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { webhook_id, plugin_id } = body;
      let query = supabase.from("plugin_webhook_logs").select("*").order("created_at", { ascending: false }).limit(50);
      if (webhook_id) query = query.eq("webhook_id", webhook_id);
      const { data } = await query;
      return json({ success: true, logs: data || [] });
    }

    // --- TEST WEBHOOK ---
    if (action === "test_webhook") {
      const admin = await validateAdmin(supabase, token);
      if (!admin) return json({ success: false, error: "Non autorisé" }, 401);
      const { webhook_id } = body;
      if (!webhook_id) return json({ success: false, error: "ID requis" }, 400);
      const { data: wh } = await supabase.from("plugin_webhooks").select("*").eq("id", webhook_id).single();
      if (!wh) return json({ success: false, error: "Webhook introuvable" }, 404);

      const testPayload = { event: wh.event_name, data: { test: true, message: "Test webhook from Plugs Market" }, timestamp: new Date().toISOString() };
      const bodyStr = JSON.stringify(testPayload);
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (wh.secret) headers["X-Webhook-Signature"] = await signPayload(bodyStr, wh.secret);

      try {
        const resp = await safeFetch(wh.url, { method: "POST", headers, body: bodyStr, signal: AbortSignal.timeout(10000) });
        const respBody = await resp.text().catch(() => "");
        await supabase.from("plugin_webhook_logs").insert({
          webhook_id: wh.id, event_name: wh.event_name + ".test", payload: testPayload, response_status: resp.status, response_body: respBody.slice(0, 1000),
        });
        return json({ success: true, status: resp.status, response: respBody.slice(0, 500) });
      } catch (e) {
        return json({ success: false, error: (e as Error).message });
      }
    }

    // --- FIRE WEBHOOKS (internal, called by other edge functions) ---
    if (action === "fire_event") {
      // Only callable with service role key (internal)
      const authHeader = req.headers.get("authorization") || "";
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      if (!authHeader.includes(serviceKey)) {
        return json({ success: false, error: "Non autorisé" }, 401);
      }
      const { event_name, payload } = body;
      if (!event_name) return json({ success: false, error: "event_name requis" }, 400);
      await fireWebhooks(supabase, event_name, payload || {});
      return json({ success: true });
    }

    // ========== DEVELOPER API (authenticated by API key) ==========
    const apiKey = req.headers.get("x-api-key");
    if (apiKey) {
      const keyData = await validateApiKey(supabase, apiKey);
      if (!keyData) return json({ success: false, error: "Clé API invalide" }, 401);
      const perms = keyData.permissions as string[];

      // GET PRODUCTS (public data)
      if (action === "dev:list_products") {
        if (!perms.includes("read:products")) return json({ success: false, error: "Permission refusée" }, 403);
        const { data } = await supabase.from("products").select("id, name, price, product_type, image_url, created_at").order("sort_order");
        return json({ success: true, products: data || [] });
      }

      // GET ORDERS (sensitive)
      if (action === "dev:list_orders") {
        if (!perms.includes("read:orders")) return json({ success: false, error: "Permission refusée" }, 403);
        const { limit: lim } = body;
        const { data } = await supabase.from("orders").select("id, user_id, total, status, created_at")
          .order("created_at", { ascending: false }).limit(lim || 50);
        return json({ success: true, orders: data || [] });
      }

      // GET USERS (sensitive)
      if (action === "dev:list_users") {
        if (!perms.includes("read:users")) return json({ success: false, error: "Permission refusée" }, 403);
        const { data } = await supabase.from("app_users").select("id, username, grade, created_at")
          .order("created_at", { ascending: false }).limit(50);
        return json({ success: true, users: data || [] });
      }

      // GET AVAILABLE EVENTS
      if (action === "dev:list_events") {
        return json({
          success: true,
          events: [
            { name: "order.created", description: "Déclenché après un achat réussi" },
            { name: "user.registered", description: "Déclenché après une inscription" },
            { name: "cart.checkout", description: "Déclenché au début du checkout" },
            { name: "user.login", description: "Déclenché après une connexion" },
          ],
        });
      }

      return json({ success: false, error: "Action inconnue pour l'API développeur" }, 400);
    }

    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ success: false, error: (e as Error).message }, 500);
  }
});
