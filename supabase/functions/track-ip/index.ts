import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function getKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const combined = new Uint8Array(iv.length + new Uint8Array(cipher).length);
  combined.set(iv);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

function getClientIp(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for") || "";
  const first = xff.split(",")[0]?.trim();
  return first || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const ip = getClientIp(req);
    if (!ip) {
      return new Response(
        JSON.stringify({ success: true, tracked: false }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const sessionToken: string | undefined = typeof body?.session_token === "string" ? body.session_token : undefined;
    const tgChatRaw = body?.telegram_chat_id;
    let tgChatId = Number(tgChatRaw);

    // Fallback: parse Telegram initData if explicit chat id missing
    if ((!Number.isFinite(tgChatId) || tgChatId <= 0) && typeof body?.telegram_init_data === "string" && body.telegram_init_data.length > 0) {
      try {
        const params = new URLSearchParams(body.telegram_init_data);
        const userStr = params.get("user");
        if (userStr) {
          const parsed = JSON.parse(userStr);
          const idFromInit = Number(parsed?.id);
          if (Number.isFinite(idFromInit) && idFromInit > 0) {
            tgChatId = idFromInit;
          }
        }
      } catch (e) {
        console.error("parse initData error:", e);
      }
    }

    const encryptedIp = await encrypt(ip);
    const now = new Date().toISOString();
    let trackedSite = false;
    let trackedTg = false;

    // Site user via session token
    if (sessionToken) {
      const tokenHash = await hashTokenSHA256(sessionToken);
      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .eq("token_hash", tokenHash)
        .maybeSingle();

      if (session && new Date(session.expires_at) > new Date()) {
        await supabase
          .from("app_users")
          .update({ last_ip: encryptedIp, last_ip_at: now })
          .eq("id", session.user_id);
        trackedSite = true;
      }
    }

    // Telegram Mini App user via chat id
    if (Number.isFinite(tgChatId) && tgChatId > 0) {
      const { data: existing } = await supabase
        .from("telegram_interactions")
        .select("chat_id")
        .eq("chat_id", tgChatId)
        .maybeSingle();
      if (existing) {
        await supabase
          .from("telegram_interactions")
          .update({ last_ip: encryptedIp, last_ip_at: now })
          .eq("chat_id", tgChatId);
        trackedTg = true;
      }

      // Also update app_users if telegram_id is linked
      await supabase
        .from("app_users")
        .update({ last_ip: encryptedIp, last_ip_at: now })
        .eq("telegram_id", tgChatId);
    }

    return new Response(
      JSON.stringify({ success: true, trackedSite, trackedTg }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("track-ip error:", e);
    return new Response(
      JSON.stringify({ success: false, error: "internal" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
