import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function sha256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const BET = 0; // Une partie ne coûte plus de jetons — coûte 1 partie quotidienne

// Valeurs par défaut (utilisées si la table casino_config est indisponible)
const DEFAULT_DAILY_BONUS_WINNINGS = 50;
const DEFAULT_MAX_PLAYS_PER_DAY = 10;
const DEFAULT_TOKENS_PER_EUR = 250;
const DEFAULT_MIN_CONVERT_TOKENS = 1250;

const DEFAULT_PLAY_PACKS: Record<string, { plays: number; price_eur: number }> = {
  pack_10: { plays: 10, price_eur: 5 },
  pack_50: { plays: 50, price_eur: 10 },
  pack_250: { plays: 250, price_eur: 20 },
};

// Symbols with weights (higher weight = more common)
const SYMBOLS = [
  { s: "🍒", w: 30 },
  { s: "🍋", w: 25 },
  { s: "🍇", w: 20 },
  { s: "🔔", w: 12 },
  { s: "⭐", w: 8 },
  { s: "💎", w: 4 },
  { s: "7️⃣", w: 1 },
];

const DEFAULT_PAYOUTS_3: Record<string, number> = {
  "🍒": 20, "🍋": 30, "🍇": 50, "🔔": 250, "⭐": 1000, "💎": 10000, "7️⃣": 50000,
};
const DEFAULT_PAYOUTS_2: Record<string, number> = {
  "🍒": 5, "🍋": 8, "🍇": 12, "🔔": 20, "⭐": 40, "💎": 80, "7️⃣": 150,
};

function spinReel(): string {
  const total = SYMBOLS.reduce((a, b) => a + b.w, 0);
  let r = Math.random() * total;
  for (const sym of SYMBOLS) {
    r -= sym.w;
    if (r <= 0) return sym.s;
  }
  return SYMBOLS[0].s;
}

function computeWin(
  reels: string[],
  payouts3: Record<string, number>,
  payouts2: Record<string, number>,
): { win: number; combo: string } {
  if (reels[0] === reels[1] && reels[1] === reels[2]) {
    return { win: payouts3[reels[0]] ?? 0, combo: "3-of-a-kind" };
  }
  if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) {
    const matched = reels[0] === reels[1] ? reels[0] : reels[1] === reels[2] ? reels[1] : reels[0];
    return { win: payouts2[matched] ?? 0, combo: "2-of-a-kind" };
  }
  return { win: 0, combo: "none" };
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const payload = await req.json().catch(() => ({}));
    const action = payload?.action as string;
    const sessionToken = typeof payload?.session_token === "string" ? payload.session_token : "";

    if (!sessionToken) {
      return new Response(JSON.stringify({ success: false, error: "Token manquant" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const tokenHash = await sha256(sessionToken);
    const { data: session } = await supabase
      .from("session_tokens").select("user_id, expires_at").eq("token_hash", tokenHash).maybeSingle();
    if (!session || new Date(session.expires_at as string) < new Date()) {
      return new Response(JSON.stringify({ success: false, error: "Session invalide" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = session.user_id as string;

    // Charge la configuration dynamique du casino
    const { data: cfg } = await supabase.from("casino_config").select("*").eq("id", 1).maybeSingle();
    const TOKENS_PER_EUR = Number(cfg?.tokens_per_eur ?? DEFAULT_TOKENS_PER_EUR);
    const MIN_CONVERT_TOKENS = Number(cfg?.min_convert_tokens ?? DEFAULT_MIN_CONVERT_TOKENS);
    const DAILY_BONUS_WINNINGS = Number(cfg?.daily_bonus_winnings ?? DEFAULT_DAILY_BONUS_WINNINGS);
    const MAX_PLAYS_PER_DAY = Number(cfg?.max_plays_per_day ?? DEFAULT_MAX_PLAYS_PER_DAY);
    const PAYOUTS_3 = (cfg?.payouts_3 as Record<string, number>) ?? DEFAULT_PAYOUTS_3;
    const PAYOUTS_2 = (cfg?.payouts_2 as Record<string, number>) ?? DEFAULT_PAYOUTS_2;
    const PLAY_PACKS = (cfg?.play_packs as Record<string, { plays: number; price_eur: number }>) ?? DEFAULT_PLAY_PACKS;

    // Load or create state
    let { data: state } = await supabase
      .from("casino_state").select("*").eq("user_id", userId).maybeSingle();
    const today = todayStr();

    if (!state) {
      const insertRes = await supabase.from("casino_state").insert({
        user_id: userId,
        credits: 0,
        winnings: 0,
        plays_today: 0,
        last_claim_date: null,
        last_play_date: null,
      }).select("*").single();
      state = insertRes.data;
    }

    // Reset daily free plays counter if new day (les parties achetées sont persistantes)
    if (state.last_play_date && state.last_play_date !== today) {
      state.plays_today = 0;
    }

    const canClaim = state.last_claim_date !== today;
    const maxPlays = MAX_PLAYS_PER_DAY + (state.extra_plays_today || 0);


    if (action === "get_state") {
      const { data: appUser } = await supabase
        .from("app_users").select("balance_eur").eq("id", userId).maybeSingle();
      return new Response(JSON.stringify({
        success: true,
        winnings: state.winnings || 0,
        plays_today: state.plays_today,
        max_plays: maxPlays,
        extra_plays_today: state.extra_plays_today || 0,
        bet: BET,
        can_claim_daily: canClaim,
        daily_amount: DAILY_BONUS_WINNINGS,
        total_won: state.total_won,
        total_lost: state.total_lost,
        balance_eur: Number(appUser?.balance_eur ?? 0),
        packs: PLAY_PACKS,
        tokens_per_eur: TOKENS_PER_EUR,
        min_convert_tokens: MIN_CONVERT_TOKENS,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "convert_winnings") {
      const tokens = Math.floor(Number(payload?.tokens));
      if (!Number.isFinite(tokens) || tokens < MIN_CONVERT_TOKENS) {
        return new Response(JSON.stringify({ success: false, error: `Minimum ${MIN_CONVERT_TOKENS} jetons` }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Doit être un multiple du taux pour éviter de perdre des fractions
      if (tokens % TOKENS_PER_EUR !== 0) {
        return new Response(JSON.stringify({ success: false, error: `Multiples de ${TOKENS_PER_EUR} jetons uniquement` }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const currentWinnings = state.winnings || 0;
      if (tokens > currentWinnings) {
        return new Response(JSON.stringify({ success: false, error: "Jetons insuffisants" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const eurAmount = Number((tokens / TOKENS_PER_EUR).toFixed(2));
      const newWinnings = currentWinnings - tokens;

      // Atomic claim gate: only deduct winnings if the row still has at least
      // `tokens` available. Concurrent calls cannot double-spend the same balance.
      const { data: claimedConv } = await supabase.from("casino_state").update({
        winnings: newWinnings, updated_at: new Date().toISOString(),
      })
        .eq("user_id", userId)
        .gte("winnings", tokens)
        .eq("winnings", currentWinnings)
        .select("user_id");

      if (!claimedConv || claimedConv.length === 0) {
        return new Response(JSON.stringify({ success: false, error: "Conversion concurrente, réessayez" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Re-read current balance to avoid stale-read overwrite race.
      const { data: appUser } = await supabase
        .from("app_users").select("balance_eur").eq("id", userId).maybeSingle();
      const newBalance = Number((Number(appUser?.balance_eur ?? 0) + eurAmount).toFixed(2));
      await supabase.from("app_users").update({
        balance_eur: newBalance, updated_at: new Date().toISOString(),
      }).eq("id", userId);

      await supabase.from("casino_conversions").insert({
        user_id: userId, tokens_converted: tokens, eur_credited: eurAmount,
      });

      return new Response(JSON.stringify({
        success: true,
        winnings: newWinnings,
        balance_eur: newBalance,
        converted_tokens: tokens,
        credited_eur: eurAmount,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Helper: lit la caisse globale et calcule le solde redistribuable
    async function getPool() {
      const { data } = await supabase.from("casino_pool").select("*").eq("id", 1).maybeSingle();
      const pool = data || { total_revenue_tokens: 0, total_distributed_tokens: 0, payout_ratio: 0.5 };
      const allowed = Math.max(
        0,
        Math.floor(Number(pool.total_revenue_tokens) * Number(pool.payout_ratio)) -
          Number(pool.total_distributed_tokens),
      );
      return { pool, allowed };
    }

    if (action === "claim_daily") {
      if (!canClaim) {
        return new Response(JSON.stringify({ success: false, error: "Déjà réclamé aujourd'hui" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Plafonne le bonus quotidien par la caisse disponible
      const { pool, allowed } = await getPool();
      const claimed = Math.min(DAILY_BONUS_WINNINGS, allowed);
      const newWinnings = (state.winnings || 0) + claimed;

      // Atomic claim gate on `last_claim_date` so concurrent requests cannot
      // both credit the daily bonus.
      const claimQuery = supabase.from("casino_state").update({
        winnings: newWinnings,
        last_claim_date: today,
        updated_at: new Date().toISOString(),
      }).eq("user_id", userId);
      const { data: claimedRows } = await (
        state.last_claim_date === null
          ? claimQuery.is("last_claim_date", null)
          : claimQuery.eq("last_claim_date", state.last_claim_date)
      ).select("user_id");

      if (!claimedRows || claimedRows.length === 0) {
        return new Response(JSON.stringify({ success: false, error: "Déjà réclamé aujourd'hui" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (claimed > 0) {
        await supabase.from("casino_pool").update({
          total_distributed_tokens: Number(pool.total_distributed_tokens) + claimed,
          updated_at: new Date().toISOString(),
        }).eq("id", 1);
      }
      return new Response(JSON.stringify({
        success: true, winnings: newWinnings, claimed,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "buy_plays") {
      const packId = typeof payload?.pack_id === "string" ? payload.pack_id : "";
      const pack = PLAY_PACKS[packId];
      if (!pack) {
        return new Response(JSON.stringify({ success: false, error: "Pack invalide" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: appUser } = await supabase
        .from("app_users").select("balance_eur").eq("id", userId).maybeSingle();
      const balance = Number(appUser?.balance_eur ?? 0);
      if (balance < pack.price_eur) {
        return new Response(JSON.stringify({ success: false, error: "Solde insuffisant" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const newBalance = Number((balance - pack.price_eur).toFixed(2));
      // Les parties achetées s'ajoutent UNIQUEMENT aux parties restantes (pas cumulatif avec ancien extra)
      // remaining_after = remaining_before + pack.plays
      // => new_max = plays_today + remaining_before + pack.plays
      // => extra = new_max - MAX_PLAYS_PER_DAY
      const playsToday = state.plays_today || 0;
      const remainingBefore = Math.max(0, maxPlays - playsToday);
      const newMax = playsToday + remainingBefore + pack.plays;
      const newExtra = newMax - MAX_PLAYS_PER_DAY;

      await supabase.from("app_users").update({
        balance_eur: newBalance, updated_at: new Date().toISOString(),
      }).eq("id", userId);
      await supabase.from("casino_state").update({
        extra_plays_today: newExtra,
        last_purchase_date: today,
        updated_at: new Date().toISOString(),
      }).eq("user_id", userId);
      // Crédite la caisse globale du casino (revenus)
      const { pool: poolBuy } = await getPool();
      const tokensAdded = pack.price_eur * TOKENS_PER_EUR;
      await supabase.from("casino_pool").update({
        total_revenue_tokens: Number(poolBuy.total_revenue_tokens) + tokensAdded,
        updated_at: new Date().toISOString(),
      }).eq("id", 1);
      await supabase.from("casino_purchases").insert({
        user_id: userId, pack_id: packId, plays: pack.plays,
        price_eur: pack.price_eur, tokens_added: tokensAdded,
      });

      return new Response(JSON.stringify({
        success: true,
        plays_added: pack.plays,
        plays_today: playsToday,
        price_eur: pack.price_eur,
        balance_eur: newBalance,
        max_plays: newMax,
        extra_plays_today: newExtra,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "spin") {
      if (state.plays_today >= maxPlays) {
        return new Response(JSON.stringify({
          success: false, error: `Limite quotidienne atteinte (${maxPlays} parties / jour)`,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const reels = [spinReel(), spinReel(), spinReel()];
      const raw = computeWin(reels, PAYOUTS_3, PAYOUTS_2);
      // Plafonne le gain par la caisse globale (≤ 50% des revenus encaissés)
      const { pool: poolSpin, allowed } = await getPool();
      const win = Math.min(raw.win, allowed);
      const combo = win === 0 && raw.win > 0 ? "none" : raw.combo;
      const newWinnings = (state.winnings || 0) + win;
      const newPlays = state.plays_today + 1;
      const totalWon = state.total_won + win;
      const net = win;

      // Atomic claim gate: only commit the spin if `plays_today` hasn't moved
      // since we read it. Concurrent spins lose the race and are rejected.
      const { data: spinClaim } = await supabase.from("casino_state").update({
        winnings: newWinnings,
        plays_today: newPlays,
        last_play_date: today,
        total_won: totalWon,
        updated_at: new Date().toISOString(),
      })
        .eq("user_id", userId)
        .eq("plays_today", state.plays_today)
        .select("user_id");

      if (!spinClaim || spinClaim.length === 0) {
        return new Response(JSON.stringify({
          success: false, error: "Partie concurrente détectée, réessayez",
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      if (win > 0) {
        await supabase.from("casino_pool").update({
          total_distributed_tokens: Number(poolSpin.total_distributed_tokens) + win,
          updated_at: new Date().toISOString(),
        }).eq("id", 1);
      }

      await supabase.from("casino_spins").insert({
        user_id: userId, bet: BET, win, net, combo, reels,
      });

      return new Response(JSON.stringify({
        success: true,
        reels, win, combo, bet: BET,
        winnings: newWinnings,
        plays_today: newPlays,
        max_plays: maxPlays,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "get_history") {
      const filter = typeof payload?.filter === "string" ? payload.filter : "all";
      const sort = typeof payload?.sort === "string" ? payload.sort : "recent";
      const limit = Math.min(Number(payload?.limit) || 100, 200);

      let query = supabase.from("casino_spins").select("*").eq("user_id", userId);
      if (filter === "wins") query = query.gt("net", 0);
      else if (filter === "losses") query = query.lt("net", 0);
      else if (filter === "neutral") query = query.eq("net", 0);

      if (sort === "highest") query = query.order("net", { ascending: false });
      else if (sort === "lowest") query = query.order("net", { ascending: true });
      else if (sort === "biggest_win") query = query.order("win", { ascending: false });
      else query = query.order("created_at", { ascending: false });

      const { data: rows } = await query.limit(limit);

      const { data: agg } = await supabase
        .from("casino_spins").select("bet, win, net").eq("user_id", userId);
      const totalSpins = agg?.length || 0;
      const sumWon = (agg || []).reduce((a, r) => a + Math.max(0, r.net as number), 0);
      const sumLost = (agg || []).reduce((a, r) => a + Math.max(0, -(r.net as number)), 0);
      const biggestWin = (agg || []).reduce((m, r) => Math.max(m, r.win as number), 0);

      return new Response(JSON.stringify({
        success: true,
        spins: rows || [],
        stats: { total_spins: totalSpins, total_won: sumWon, total_lost: sumLost, biggest_win: biggestWin, net: sumWon - sumLost },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
