import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

async function sha256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await sha256(token);
  const { data: session } = await supabase
    .from("session_tokens").select("user_id, expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users").select("id, grade").eq("id", session.user_id).maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

const ALLOWED_SYMBOLS = ["🍒", "🍋", "🍇", "🔔", "⭐", "💎", "7️⃣"];

function sanitizePayouts(input: unknown): Record<string, number> | null {
  if (!input || typeof input !== "object") return null;
  const out: Record<string, number> = {};
  for (const sym of ALLOWED_SYMBOLS) {
    const v = Number((input as Record<string, unknown>)[sym]);
    if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return null;
    out[sym] = Math.floor(v);
  }
  return out;
}

function sanitizePacks(input: unknown): Record<string, { plays: number; price_eur: number }> | null {
  if (!input || typeof input !== "object") return null;
  const out: Record<string, { plays: number; price_eur: number }> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[a-z0-9_]{2,40}$/i.test(key)) return null;
    const v = val as { plays?: unknown; price_eur?: unknown };
    const plays = Math.floor(Number(v?.plays));
    const price = Number(v?.price_eur);
    if (!Number.isFinite(plays) || plays < 1 || plays > 100000) return null;
    if (!Number.isFinite(price) || price <= 0 || price > 100000) return null;
    out[key] = { plays, price_eur: Number(price.toFixed(2)) };
  }
  if (Object.keys(out).length === 0) return null;
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    const action = body?.action as string;
    const token = typeof body?.session_token === "string" ? body.session_token : null;

    const admin = await validateAdmin(supabase, token);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    if (action === "get_admin_state") {
      const [{ data: cfg }, { data: pool }] = await Promise.all([
        supabase.from("casino_config").select("*").eq("id", 1).maybeSingle(),
        supabase.from("casino_pool").select("*").eq("id", 1).maybeSingle(),
      ]);

      const { count: totalUsers } = await supabase
        .from("casino_state").select("*", { count: "exact", head: true });
      const { count: spinsCount } = await supabase
        .from("casino_spins").select("*", { count: "exact", head: true });

      // Recent spins for chart / aggregates
      const { data: aggSpins } = await supabase
        .from("casino_spins").select("win, net, created_at")
        .order("created_at", { ascending: false }).limit(1000);

      const sumWon = (aggSpins || []).reduce((a, r) => a + (Number(r.win) || 0), 0);

      return json({
        success: true,
        config: cfg,
        pool: pool || { total_revenue_tokens: 0, total_distributed_tokens: 0, payout_ratio: 0.5 },
        stats: {
          total_users: totalUsers || 0,
          total_spins: spinsCount || 0,
          recent_won_tokens: sumWon,
        },
      });
    }

    if (action === "update_config") {
      const updates: Record<string, unknown> = {};
      const c = body?.config || {};

      if (c.tokens_per_eur !== undefined) {
        const v = Math.floor(Number(c.tokens_per_eur));
        if (!Number.isFinite(v) || v < 1 || v > 100000) return json({ error: "tokens_per_eur invalide" }, 400);
        updates.tokens_per_eur = v;
      }
      if (c.min_convert_tokens !== undefined) {
        const v = Math.floor(Number(c.min_convert_tokens));
        if (!Number.isFinite(v) || v < 1 || v > 10_000_000) return json({ error: "min_convert_tokens invalide" }, 400);
        updates.min_convert_tokens = v;
      }
      if (c.daily_bonus_winnings !== undefined) {
        const v = Math.floor(Number(c.daily_bonus_winnings));
        if (!Number.isFinite(v) || v < 0 || v > 1_000_000) return json({ error: "daily_bonus_winnings invalide" }, 400);
        updates.daily_bonus_winnings = v;
      }
      if (c.max_plays_per_day !== undefined) {
        const v = Math.floor(Number(c.max_plays_per_day));
        if (!Number.isFinite(v) || v < 0 || v > 1000) return json({ error: "max_plays_per_day invalide" }, 400);
        updates.max_plays_per_day = v;
      }
      if (c.payouts_3 !== undefined) {
        const p = sanitizePayouts(c.payouts_3);
        if (!p) return json({ error: "payouts_3 invalide" }, 400);
        updates.payouts_3 = p;
      }
      if (c.payouts_2 !== undefined) {
        const p = sanitizePayouts(c.payouts_2);
        if (!p) return json({ error: "payouts_2 invalide" }, 400);
        updates.payouts_2 = p;
      }
      if (c.play_packs !== undefined) {
        const p = sanitizePacks(c.play_packs);
        if (!p) return json({ error: "play_packs invalide" }, 400);
        updates.play_packs = p;
      }

      if (Object.keys(updates).length === 0) return json({ error: "Rien à modifier" }, 400);
      updates.updated_at = new Date().toISOString();
      const { error } = await supabase.from("casino_config").update(updates).eq("id", 1);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "update_payout_ratio") {
      const v = Number(body?.payout_ratio);
      if (!Number.isFinite(v) || v < 0 || v > 1) return json({ error: "payout_ratio doit être entre 0 et 1" }, 400);
      const { error } = await supabase.from("casino_pool").update({
        payout_ratio: v,
        updated_at: new Date().toISOString(),
      }).eq("id", 1);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "reset_pool") {
      const { error } = await supabase.from("casino_pool").update({
        total_revenue_tokens: 0,
        total_distributed_tokens: 0,
        updated_at: new Date().toISOString(),
      }).eq("id", 1);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "list_users") {
      const [{ data: states }, { data: spins }, { data: purchases }, { data: convs }, { data: cfgRow }, { data: poolRow }] = await Promise.all([
        supabase.from("casino_state").select("user_id, credits, winnings, total_won, total_lost, plays_today, updated_at"),
        supabase.from("casino_spins").select("user_id, bet, win, net"),
        supabase.from("casino_purchases").select("user_id, price_eur, plays, tokens_added"),
        supabase.from("casino_conversions").select("user_id, tokens_converted, eur_credited"),
        supabase.from("casino_config").select("max_plays_per_day, tokens_per_eur").eq("id", 1).maybeSingle(),
        supabase.from("casino_pool").select("total_revenue_tokens").eq("id", 1).maybeSingle(),
      ]);

      const maxFree = Number(cfgRow?.max_plays_per_day ?? 10);
      const tokensPerEur = Number(cfgRow?.tokens_per_eur ?? 250);
      const poolRevenueTokens = Number(poolRow?.total_revenue_tokens ?? 0);

      const userIds = Array.from(new Set([
        ...(states || []).map((s: any) => s.user_id),
        ...(purchases || []).map((p: any) => p.user_id),
        ...(convs || []).map((c: any) => c.user_id),
      ]));
      const { data: users } = await supabase
        .from("app_users").select("id, username, balance_eur, grade").in("id", userIds.length ? userIds : ["00000000-0000-0000-0000-000000000000"]);
      const userMap = new Map((users || []).map((u: any) => [u.id, u]));

      const agg = new Map<string, any>();
      for (const id of userIds) {
        const u = userMap.get(id) || {};
        agg.set(id, {
          user_id: id,
          username: u.username || "—",
          grade: u.grade || "membre",
          balance_eur: Number(u.balance_eur || 0),
          credits: 0, winnings: 0, total_won: 0, total_lost: 0, plays_today: 0,
          spins_count: 0, total_bet: 0, total_win: 0, total_net: 0,
          purchases_count: 0, eur_spent: 0, plays_bought: 0, tokens_purchased: 0,
          conversions_count: 0, tokens_withdrawn: 0, eur_withdrawn: 0,
          eur_spent_estimated: 0, eur_withdrawn_estimated: 0,
          has_legacy_estimate: false,
          last_activity: null as string | null,
        });
      }
      for (const s of states || []) {
        const a = agg.get(s.user_id); if (!a) continue;
        a.credits = s.credits; a.winnings = s.winnings; a.total_won = s.total_won;
        a.total_lost = s.total_lost; a.plays_today = s.plays_today;
        a.last_activity = s.updated_at;
      }
      for (const sp of spins || []) {
        const a = agg.get(sp.user_id); if (!a) continue;
        a.spins_count++; a.total_bet += Number(sp.bet); a.total_win += Number(sp.win); a.total_net += Number(sp.net);
      }
      for (const p of purchases || []) {
        const a = agg.get(p.user_id); if (!a) continue;
        a.purchases_count++; a.eur_spent += Number(p.price_eur);
        a.plays_bought += Number(p.plays); a.tokens_purchased += Number(p.tokens_added);
      }
      for (const c of convs || []) {
        const a = agg.get(c.user_id); if (!a) continue;
        a.conversions_count++; a.tokens_withdrawn += Number(c.tokens_converted); a.eur_withdrawn += Number(c.eur_credited);
      }

      // Estimation héritée (avant journalisation détaillée)
      // Retraits exacts: tokens_converted = total_won - winnings_restantes - tokens_withdrawn_déjà_loggués
      const list = Array.from(agg.values());
      let totalPaidSpins = 0;
      for (const u of list) {
        const paid = Math.max(0, u.spins_count - maxFree);
        totalPaidSpins += paid;
      }
      for (const u of list) {
        // Conversions: si pas d'historique loggé, estimer depuis casino_state
        const tokensImpliedConverted = Math.max(0, u.total_won - u.winnings - u.tokens_withdrawn);
        if (tokensImpliedConverted > 0 && tokensPerEur > 0) {
          u.eur_withdrawn_estimated = Number((tokensImpliedConverted / tokensPerEur).toFixed(2));
          u.tokens_withdrawn_estimated = tokensImpliedConverted;
          u.has_legacy_estimate = true;
        }
        // Achats: répartir poolRevenueTokens (hors achats déjà loggés) au prorata des spins payants
        if (totalPaidSpins > 0 && tokensPerEur > 0) {
          const loggedTokens = list.reduce((s, x) => s + x.tokens_purchased, 0);
          const legacyTokens = Math.max(0, poolRevenueTokens - loggedTokens);
          if (legacyTokens > 0) {
            const paid = Math.max(0, u.spins_count - maxFree);
            const share = paid / totalPaidSpins;
            const userTokens = Math.round(legacyTokens * share);
            if (userTokens > 0) {
              u.eur_spent_estimated = Number((userTokens / tokensPerEur).toFixed(2));
              u.has_legacy_estimate = true;
            }
          }
        }
      }

      list.sort((a, b) => (b.eur_spent + b.eur_spent_estimated) - (a.eur_spent + a.eur_spent_estimated));
      const totals = list.reduce((acc, u) => {
        acc.eur_spent += u.eur_spent + u.eur_spent_estimated;
        acc.eur_withdrawn += u.eur_withdrawn + u.eur_withdrawn_estimated;
        acc.spins_count += u.spins_count;
        acc.purchases_count += u.purchases_count;
        acc.conversions_count += u.conversions_count;
        return acc;
      }, { eur_spent: 0, eur_withdrawn: 0, spins_count: 0, purchases_count: 0, conversions_count: 0 });

      return json({ success: true, users: list, totals });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
