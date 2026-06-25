// Manage AES-encrypted third-party API tokens stored in `api_credentials`.
// Actions:
//   - list                : returns providers + masked tokens + source (db/env/none)
//   - set                 : { provider, token } — null/empty deletes
//   - import_from_env     : imports any env-fallback values into the DB
//   - test_connection     : pings the upstream API using the stored token

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import {
  ApiProvider,
  getApiToken,
  importAllFromEnv,
  listApiCredentials,
  setApiToken,
} from "../_shared/api-credentials.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const VALID_PROVIDERS: ApiProvider[] = ["bitrefill", "kinguin", "cbdeau"];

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
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

async function testConnection(provider: ApiProvider): Promise<{ ok: boolean; status?: number; message?: string }> {
  const key = await getApiToken(provider);
  if (!key) return { ok: false, message: "Aucun token configuré" };

  try {
    if (provider === "bitrefill") {
      const auth = key.includes(":") && !key.startsWith("sk_")
        ? "Basic " + btoa(key)
        : `Bearer ${key}`;
      const res = await fetch("https://api.bitrefill.com/v2/ping", {
        headers: { Authorization: auth },
      });
      return { ok: res.ok, status: res.status };
    }
    if (provider === "kinguin") {
      const res = await fetch("https://gateway.kinguin.net/esa/api/v1/products?limit=1", {
        headers: { "X-Api-Key": key },
      });
      return { ok: res.ok, status: res.status };
    }
    if (provider === "cbdeau") {
      const url = `https://www.cbdeau.fr/api-pro/feed.xml?key=${encodeURIComponent(key)}`;
      const res = await fetch(url);
      if (!res.ok) return { ok: false, status: res.status };
      const xml = await res.text();
      const ok = xml.includes("<lestock>") || xml.includes("<products>");
      return { ok, message: ok ? undefined : "Flux XML invalide" };
    }
    return { ok: false, message: "Provider inconnu" };
  } catch (e: any) {
    return { ok: false, message: e?.message || "Erreur réseau" };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    const { action, session_token } = body;

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    if (action === "list") {
      const items = await listApiCredentials();
      return json({ success: true, items });
    }

    if (action === "import_from_env") {
      const imported = await importAllFromEnv();
      const items = await listApiCredentials();
      return json({ success: true, imported, items });
    }

    if (action === "set") {
      const provider = String(body.provider || "").toLowerCase() as ApiProvider;
      if (!VALID_PROVIDERS.includes(provider)) return json({ error: "Provider invalide" }, 400);
      const raw = body.token;
      const token = typeof raw === "string" ? raw.trim() : null;
      if (token && token.length > 4096) return json({ error: "Token trop long" }, 400);
      await setApiToken(provider, token && token.length > 0 ? token : null, admin.id as string);
      const items = await listApiCredentials();
      return json({ success: true, items });
    }

    if (action === "test_connection") {
      const provider = String(body.provider || "").toLowerCase() as ApiProvider;
      if (!VALID_PROVIDERS.includes(provider)) return json({ error: "Provider invalide" }, 400);
      const result = await testConnection(provider);
      return json({ success: true, provider, ...result });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e: any) {
    console.error("[admin-api-credentials] error", e);
    return json({ error: e?.message || "Erreur interne" }, 500);
  }
});
