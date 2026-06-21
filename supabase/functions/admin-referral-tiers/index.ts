import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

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
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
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
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json();
    const { action, session_token } = body;

    if (action === "list") {
      const { data, error } = await supabase
        .from("referral_tiers")
        .select("id, label, min_referrals, icon, sort_order, points_reward")
        .order("sort_order");
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, tiers: data });
    }

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    if (action === "create") {
      const { label, min_referrals, icon, points_reward } = body;
      if (!label?.trim()) return json({ error: "Label requis" }, 400);
      const { data: maxOrder } = await supabase
        .from("referral_tiers")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { error } = await supabase.from("referral_tiers").insert({
        label: String(label).trim(),
        min_referrals: Math.max(0, Number(min_referrals) || 0),
        icon: String(icon || "Trophy").trim(),
        points_reward: Math.max(0, Number(points_reward) || 0),
        sort_order: (maxOrder?.sort_order ?? -1) + 1,
      });
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "update") {
      const { id, label, min_referrals, icon, points_reward } = body;
      if (!id) return json({ error: "ID manquant" }, 400);
      const updates: Record<string, unknown> = {};
      if (typeof label === "string" && label.trim()) updates.label = label.trim();
      if (min_referrals !== undefined) updates.min_referrals = Math.max(0, Number(min_referrals) || 0);
      if (typeof icon === "string" && icon.trim()) updates.icon = icon.trim();
      if (points_reward !== undefined) updates.points_reward = Math.max(0, Number(points_reward) || 0);
      if (Object.keys(updates).length === 0) return json({ error: "Rien à modifier" }, 400);
      const { error } = await supabase.from("referral_tiers").update(updates).eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "delete") {
      const { id } = body;
      if (!id) return json({ error: "ID manquant" }, 400);
      const { error } = await supabase.from("referral_tiers").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "reorder") {
      const { items } = body;
      if (!Array.isArray(items)) return json({ error: "Items requis" }, 400);
      for (let i = 0; i < items.length; i++) {
        await supabase.from("referral_tiers").update({ sort_order: i }).eq("id", items[i]);
      }
      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Erreur serveur" }, 500);
  }
});
