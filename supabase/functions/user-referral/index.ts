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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const payload = await req.json().catch(() => ({}));
    const action = payload?.action;
    const sessionToken = typeof payload?.session_token === "string" ? payload.session_token : "";

    if (!sessionToken) return json({ success: false, error: "Token manquant" }, 400);

    const tokenHash = await hashTokenSHA256(sessionToken);
    const { data: session } = await supabase
      .from("session_tokens")
      .select("user_id, expires_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (!session || new Date(session.expires_at) < new Date()) {
      return json({ success: false, error: "Session invalide" }, 401);
    }

    if (action === "get") {
      const { data: user } = await supabase
        .from("app_users")
        .select("referral_code")
        .eq("id", session.user_id)
        .maybeSingle();

      if (!user) return json({ success: false, error: "Utilisateur introuvable" }, 404);

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_username")
        .eq("id", 1)
        .maybeSingle();

      const botUsername = cfg?.bot_username || null;
      const referralCode = user.referral_code as string;
      const referralLink = botUsername
        ? `https://t.me/${botUsername}?start=${referralCode}`
        : null;

      const { count: referralCount } = await supabase
        .from("telegram_interactions")
        .select("chat_id", { count: "exact", head: true })
        .eq("referred_by_user_id", session.user_id);

      return json({
        success: true,
        referral_code: referralCode,
        bot_username: botUsername,
        referral_link: referralLink,
        referral_count: referralCount ?? 0,
      });
    }

    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e) {
    console.error("user-referral error:", e);
    return json({ success: false, error: (e as Error).message }, 500);
  }
});
