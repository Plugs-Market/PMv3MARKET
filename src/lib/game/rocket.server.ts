/**
 * Moteur du mini-jeu Rocket (crash) — 100 % côté serveur.
 *
 * Le navigateur n'anime que l'affichage : le point d'explosion, le débit de la
 * mise et le crédit du gain sont calculés ici et scellés en base par des
 * fonctions SQL SECURITY DEFINER (voir migration `rocket_*`).
 *
 * Équité vérifiable : chaque manche reçoit une graine aléatoire dont
 * l'empreinte SHA-256 est publiée AVANT le décollage. La graine est révélée
 * après l'explosion, chacun peut donc recalculer le multiplicateur.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { resolveSessionUser } from "@/lib/server/session.server";

/** Croissance du multiplicateur : m(t) = e^(0.075 * t). Doit rester alignée sur le SQL. */
export const ROCKET_GROWTH = 0.075;

const MAX_CRASH = 1000;

/** Pause entre l'explosion et l'ouverture des mises suivantes (doit rester alignée sur `rocket_tick`). */
export const ROCKET_CRASH_PAUSE_SECONDS = 3;

export type RocketSettings = {
  enabled: boolean;
  house_edge_percent: number;
  min_bet_eur: number;
  max_bet_eur: number;
  max_payout_eur: number;
  betting_seconds: number;
};

export type RocketRoundPublic = {
  id: string;
  nonce: number;
  seed_hash: string;
  phase: "betting" | "flying" | "crashed";
  betting_ends_at: string;
  started_at: string | null;
  crashed_at: string | null;
  crash_multiplier: number | null;
  server_seed_revealed: string | null;
  server_time: string;
};

export type RocketBetPublic = {
  user_id: string;
  username: string | null;
  amount_eur: number;
  auto_cashout: number | null;
  cashout_multiplier: number | null;
  payout_eur: number | null;
};

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string) {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/** Tire un point d'explosion à partir d'une graine (distribution « crash » classique). */
export function crashFromHash(hash: string, houseEdgePercent: number): number {
  const slice = hash.slice(0, 13);
  const r = parseInt(slice, 16) / Math.pow(2, 52); // [0, 1)
  const edge = Math.min(50, Math.max(0, houseEdgePercent)) / 100;
  if (r >= 1) return MAX_CRASH;
  const raw = ((1 - edge) / (1 - r)) * 100;
  const crash = Math.floor(raw) / 100;
  return Math.min(MAX_CRASH, Math.max(1, crash));
}

/** Multiplicateur affiché après `seconds` secondes de vol (tronqué à 2 décimales). */
export function multiplierAt(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 1;
  return Math.floor(Math.exp(ROCKET_GROWTH * seconds) * 100) / 100;
}

export async function getRocketSettings(): Promise<RocketSettings> {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("site_settings")
    .select(
      "rocket_enabled, rocket_house_edge_percent, rocket_min_bet_eur, rocket_max_bet_eur, rocket_max_payout_eur, rocket_betting_seconds",
    )
    .eq("id", 1)
    .maybeSingle();
  const s = (data ?? {}) as Record<string, unknown>;
  const num = (v: unknown, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  return {
    enabled: Boolean(s["rocket_enabled"]),
    house_edge_percent: num(s["rocket_house_edge_percent"], 3),
    min_bet_eur: num(s["rocket_min_bet_eur"], 0.1),
    max_bet_eur: num(s["rocket_max_bet_eur"], 1000),
    max_payout_eur: num(s["rocket_max_payout_eur"], 5000),
    betting_seconds: num(s["rocket_betting_seconds"], 5),
  };
}

/**
 * Fait avancer la manche courante (fin des mises → vol → explosion → nouvelle
 * manche). Aucune tâche planifiée : l'appel d'un joueur suffit, tout est
 * déduit des horodatages serveur.
 */
export async function ensureCurrentRound(settings: RocketSettings): Promise<RocketRoundPublic> {
  const seed = toHex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const hash = await sha256Hex(seed);
  const crash = crashFromHash(hash, settings.house_edge_percent);
  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_tick", { p_seed: seed, p_hash: hash, p_crash: crash });
  if (error) throw new Error(error.message);
  return data as RocketRoundPublic;
}

async function listBets(roundId: string): Promise<RocketBetPublic[]> {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_bets")
    .select("user_id, username, amount_eur, auto_cashout, cashout_multiplier, payout_eur")
    .eq("round_id", roundId)
    .order("amount_eur", { ascending: false })
    .limit(80);
  return (data ?? []) as RocketBetPublic[];
}

async function listHistory(userId: string | null) {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_rounds")
    .select("id, nonce, crash_multiplier, seed_hash, server_seed_revealed, crashed_at")
    .eq("phase", "crashed")
    .order("nonce", { ascending: false })
    .limit(15);
  const rounds = (data ?? []) as {
    id: string;
    nonce: number;
    crash_multiplier: number | null;
    seed_hash: string;
    server_seed_revealed: string | null;
    crashed_at: string | null;
  }[];

  const userBets: Record<
    string,
    { amount_eur: number; payout_eur: number | null; cashout_multiplier: number | null }
  > = {};
  if (userId && rounds.length > 0) {
    const { data: bets } = await db
      .from("rocket_bets")
      .select("round_id, amount_eur, payout_eur, cashout_multiplier")
      .eq("user_id", userId)
      .in(
        "round_id",
        rounds.map((r) => r.id),
      );
    for (const b of bets ?? []) {
      userBets[String(b.round_id)] = {
        amount_eur: Number(b.amount_eur ?? 0),
        payout_eur: b.payout_eur == null ? null : Number(b.payout_eur),
        cashout_multiplier: b.cashout_multiplier == null ? null : Number(b.cashout_multiplier),
      };
    }
  }

  return rounds.map((r) => ({ ...r, my_bet: userBets[r.id] ?? null }));
}

export type RocketRecentBet = {
  round_id: string;
  amount_eur: number;
  cashout_multiplier: number | null;
  payout_eur: number | null;
  created_at: string;
};

async function myRecentBets(userId: string): Promise<RocketRecentBet[]> {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_bets")
    .select("round_id, amount_eur, cashout_multiplier, payout_eur, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(10);
  return ((data ?? []) as RocketRecentBet[]).map((b) => ({
    round_id: String(b.round_id),
    amount_eur: Number(b.amount_eur ?? 0),
    cashout_multiplier: b.cashout_multiplier == null ? null : Number(b.cashout_multiplier),
    payout_eur: b.payout_eur == null ? null : Number(b.payout_eur),
    created_at: String(b.created_at),
  }));
}

async function currentUser(token: unknown) {
  const session = await resolveSessionUser(token);
  if (!session) return null;
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("app_users")
    .select("id, username, balance_eur")
    .eq("id", session.id)
    .maybeSingle();
  return (data as { id: string; username: string | null; balance_eur: number | null } | null) ?? null;
}

/** État complet du jeu pour l'écran joueur. */
export async function rocketStateFor(token: unknown) {
  const settings = await getRocketSettings();
  const round = await ensureCurrentRound(settings);
  const user = await currentUser(token);
  const [bets, history] = await Promise.all([listBets(round.id), listHistory(user?.id ?? null)]);
  const myBet = user ? bets.find((b) => b.user_id === user.id) ?? null : null;
  return {
    ok: true,
    settings,
    crash_pause_seconds: ROCKET_CRASH_PAUSE_SECONDS,
    round,
    bets,
    history,
    growth: ROCKET_GROWTH,
    me: user
      ? {
          id: user.id,
          username: user.username,
          balance_eur: Number(user.balance_eur ?? 0),
          bet: myBet,
          recent: await myRecentBets(user.id),
        }
      : null,
  };
}

export type RocketActionResult = {
  ok: boolean;
  error?: string | null;
  round_id?: string | null;
  bet_id?: string | null;
  amount_eur?: number | null;
  multiplier?: number | null;
  payout_eur?: number | null;
  balance_eur?: number | null;
};

function toActionResult(value: unknown): RocketActionResult {
  const v = (value ?? {}) as Record<string, unknown>;
  const num = (k: string) => (v[k] == null ? null : Number(v[k]));
  const strOrNull = (k: string) => (v[k] == null ? null : String(v[k]));
  return {
    ok: v["ok"] === undefined ? true : Boolean(v["ok"]),
    error: strOrNull("error"),
    round_id: strOrNull("round_id"),
    bet_id: strOrNull("bet_id"),
    amount_eur: num("amount_eur"),
    multiplier: num("multiplier"),
    payout_eur: num("payout_eur"),
    balance_eur: num("balance_eur"),
  };
}

export async function rocketPlaceBetFor(
  token: unknown,
  amount: number,
  autoCashout: number | null,
): Promise<RocketActionResult> {
  const user = await currentUser(token);
  if (!user) return { ok: false, error: "not_authenticated" };
  const settings = await getRocketSettings();
  if (!settings.enabled) return { ok: false, error: "game_disabled" };
  const round = await ensureCurrentRound(settings);
  if (round.phase !== "betting") return { ok: false, error: "betting_closed" };

  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_place_bet", {
    p_user: user.id,
    p_round: round.id,
    p_amount: Number(amount),
    p_auto: autoCashout && Number.isFinite(autoCashout) && autoCashout > 1 ? Number(autoCashout) : null,
    p_username: user.username ?? null,
  });
  if (error) return { ok: false, error: error.message };
  return { ...toActionResult(data), round_id: round.id };
}

export async function rocketCashoutFor(token: unknown): Promise<RocketActionResult> {
  const user = await currentUser(token);
  if (!user) return { ok: false, error: "not_authenticated" };
  const settings = await getRocketSettings();
  const round = await ensureCurrentRound(settings);
  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_cashout", { p_user: user.id, p_round: round.id });
  if (error) return { ok: false, error: error.message };
  return toActionResult(data);
}

/** Retire la mise du joueur tant que les mises sont ouvertes (remboursement immédiat). */
export async function rocketCancelBetFor(token: unknown): Promise<RocketActionResult> {
  const user = await currentUser(token);
  if (!user) return { ok: false, error: "not_authenticated" };
  const settings = await getRocketSettings();
  const round = await ensureCurrentRound(settings);
  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_cancel_bet", { p_user: user.id, p_round: round.id });
  if (error) return { ok: false, error: error.message };
  return toActionResult(data);
}
