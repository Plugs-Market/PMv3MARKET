// Public endpoint — exposes whether Telegram / Discord login buttons should
// be displayed on the auth screen. Returns booleans only (no secrets).
//
// - telegram_enabled : true if telegram_config row id=1 has a bot configured
//   (bot_token_encrypted non null AND is_connected=true)
// - discord_login_enabled : true if at least one discord_verification_links row
//   is active AND flagged as login verifier (is_login_verifier=true)
//
// Both tables are RLS-locked (deny-all) — we use service_role here and only
// leak boolean signals, so this is safe to expose publicly.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let telegram_enabled = false;
  let discord_login_enabled = false;

  try {
    const { data: tg } = await supabase
      .from("telegram_config")
      .select("is_connected, bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();
    telegram_enabled = !!(tg && tg.is_connected && tg.bot_token_encrypted);
  } catch (_) { /* table missing on legacy remix → keep false */ }

  try {
    const { count } = await supabase
      .from("discord_verification_links")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true)
      .eq("is_login_verifier", true);
    discord_login_enabled = (count || 0) > 0;
  } catch (_) { /* table missing on legacy remix → keep false */ }

  return new Response(
    JSON.stringify({ telegram_enabled, discord_login_enabled }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
