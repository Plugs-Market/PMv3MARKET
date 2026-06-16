import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function verifyAdmin(supabase: any, sessionToken: string) {
  const data = new TextEncoder().encode(sessionToken);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const tokenHash = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .eq("token_hash", tokenHash)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (!session) return null;

  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();

  if (!user || user.grade !== "Admin") return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await req.json();
    const { action, session_token, key, ordered_ids } = body || {};

    if (!session_token) return json({ success: false, error: "Non authentifié" }, 401);
    if (typeof key !== "string" || !key) return json({ success: false, error: "Clé invalide" }, 400);

    const user = await verifyAdmin(supabase, session_token);
    if (!user) return json({ success: false, error: "Accès refusé" }, 403);

    if (action === "get") {
      const { data, error } = await supabase
        .from("admin_widget_orders")
        .select("ordered_ids")
        .eq("key", key)
        .maybeSingle();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, ordered_ids: data?.ordered_ids ?? [] });
    }

    if (!Array.isArray(ordered_ids) || !ordered_ids.every((x) => typeof x === "string")) {
      return json({ success: false, error: "ordered_ids invalide" }, 400);
    }
    if (ordered_ids.length > 100) return json({ success: false, error: "Trop d'éléments" }, 400);

    const { error } = await supabase
      .from("admin_widget_orders")
      .upsert({ key, ordered_ids, updated_at: new Date().toISOString() }, { onConflict: "key" });

    if (error) return json({ success: false, error: error.message }, 500);
    return json({ success: true });
  } catch (e) {
    return json({ success: false, error: (e as Error).message }, 500);
  }
});
