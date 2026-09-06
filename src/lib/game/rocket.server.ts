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
  /** Mises et gains sont exprimés en POINTS (entiers), plus en euros. */
  min_bet_points: number;
  max_bet_points: number;
  default_bet_points: number;
  max_payout_points: number;
  betting_seconds: number;
  bots: {
    enabled: boolean;
    min: number;
    max: number;
    min_bet_points: number;
    max_bet_points: number;
  };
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
  /** Vrai pour les joueurs d'ambiance simulés, afin de les différencier visuellement. */
  bot?: boolean;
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
      "rocket_enabled, rocket_house_edge_percent, rocket_min_bet_points, rocket_max_bet_points, rocket_default_bet_points, rocket_max_payout_points, rocket_betting_seconds, rocket_bots_enabled, rocket_bots_min, rocket_bots_max, rocket_bots_min_bet_points, rocket_bots_max_bet_points",
    )
    .eq("id", 1)
    .maybeSingle();
  const s = (data ?? {}) as Record<string, unknown>;
  const num = (v: unknown, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  const int = (v: unknown, d: number) => {
    const n = Math.round(num(v, d));
    return Number.isFinite(n) ? n : d;
  };
  const botsMin = Math.max(0, int(s["rocket_bots_min"], 5));
  const botsMax = Math.max(botsMin, int(s["rocket_bots_max"], 15));
  const minBet = Math.max(1, int(s["rocket_min_bet_points"], 1));
  const maxBet = Math.max(minBet, int(s["rocket_max_bet_points"], 10000));
  const botMin = Math.max(1, int(s["rocket_bots_min_bet_points"], 1));
  return {
    enabled: Boolean(s["rocket_enabled"]),
    house_edge_percent: num(s["rocket_house_edge_percent"], 3),
    min_bet_points: minBet,
    max_bet_points: maxBet,
    default_bet_points: Math.min(maxBet, Math.max(minBet, int(s["rocket_default_bet_points"], 10))),
    max_payout_points: Math.max(1, int(s["rocket_max_payout_points"], 50000)),
    betting_seconds: num(s["rocket_betting_seconds"], 5),
    bots: {
      enabled: Boolean(s["rocket_bots_enabled"]),
      min: botsMin,
      max: botsMax,
      min_bet_points: botMin,
      max_bet_points: Math.max(botMin, int(s["rocket_bots_max_bet_points"], 500)),
    },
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
  // La base recalcule l'empreinte et le multiplicateur depuis la graine :
  // `p_hash`/`p_crash` ne sont plus qu'indicatifs.
  const { data, error } = await db.rpc("rocket_tick", { p_seed: seed, p_hash: hash, p_crash: crash });
  if (error) throw new Error(error.message);
  return data as RocketRoundPublic;
}

/* ----------------------------------------------------------------
 * Anti-abus : cache court de la manche + limitation de cadence
 * ---------------------------------------------------------------- */

type RoundCache = { at: number; round: RocketRoundPublic } | null;
let roundCache: RoundCache = null;
const ROUND_CACHE_MS = 400;

/**
 * Avance la manche au plus une fois toutes les 400 ms, quel que soit le nombre
 * de joueurs connectés : sans ce cache, chaque rafraîchissement d'écran pose un
 * verrou en base et le jeu s'effondre en cas d'affluence.
 */
async function cachedRound(settings: RocketSettings): Promise<RocketRoundPublic> {
  const now = Date.now();
  if (roundCache && now - roundCache.at < ROUND_CACHE_MS) {
    return { ...roundCache.round, server_time: new Date(now).toISOString() };
  }
  const round = await ensureCurrentRound(settings);
  roundCache = { at: now, round };
  return round;
}

function invalidateRoundCache() {
  roundCache = null;
}

const hits = new Map<string, { count: number; reset: number }>();

/** Limitation de cadence en mémoire (par instance) : renvoie false si dépassement. */
function allowBurst(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || now > entry.reset) {
    hits.set(key, { count: 1, reset: now + windowMs });
    if (hits.size > 5000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

/** Limitation de cadence persistée (partagée entre instances) pour les actions d'argent. */
async function allowAction(userId: string, action: string, limit: number, windowSeconds: number): Promise<boolean> {
  const db = supabaseAdmin as any;
  const key = `rocket:${action}:${userId}`.slice(0, 200);
  const cutoff = new Date(Date.now() - windowSeconds * 1000).toISOString();
  try {
    const { data: row } = await db
      .from("rate_limits")
      .select("id, attempts")
      .eq("key", key)
      .gte("window_start", cutoff)
      .order("window_start", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!row) {
      await db.from("rate_limits").insert({ key, attempts: 1 });
      db.from("rate_limits").delete().eq("key", key).lt("window_start", cutoff).then(() => {}, () => {});
      return true;
    }
    if ((row.attempts ?? 0) >= limit) return false;
    await db.from("rate_limits").update({ attempts: (row.attempts ?? 0) + 1 }).eq("id", row.id);
    return true;
  } catch {
    return true;
  }
}

/** Trace les tentatives refusées : utile pour repérer les scripts automatisés. */
function auditRefusal(action: string, userId: string | null, reason: string) {
  console.warn(`[rocket] refus ${action} user=${userId ?? "anon"} raison=${reason}`);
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

/* ----------------------------------------------------------------
 * Joueurs d'ambiance fictifs (bots)
 * ----------------------------------------------------------------
 * Les bots sont purement cosmmetiques : ils n'impactent pas la cagnotte,
 * ne débitent aucun compte réel et n'apparaissent ni dans l'historique
 * réel ni dans les statistiques admin/personnelles.
 * ---------------------------------------------------------------- */

const BOT_ADJECTIVES = [
  "Furtif", "Cosmique", "Lunaire", "Sauvage", "Vif", "Mystique", "Brutal", "Doré", "Neon", "Toxique",
  "Froid", "Chaud", "Rapide", "Lent", "Fou", "Royal", "Sombre", "Lumineux", "Digital", "Agressif",
];

const BOT_NOUNS = [
  "Trader", "Pilote", "Fusée", "Wolf", "Tiger", "Aigle", "Ghost", "Ninja", "Shark", "Bear",
  "Bot", "Martien", "Astre", "Comète", "Voyageur", "Hacker", "Samouraï", "Dragon", "Phénix", "Vortex",
];

const BOT_NAMES_CACHE = new Map<string, string>();

/** Arrondit au pas donné (0,10 € pour les mises simulées). */
function roundToStep(value: number, step: number): number {
  return Math.round(Math.round(value / step) * step * 100) / 100;
}

function botUsername(prng: () => number): string {
  const adj = BOT_ADJECTIVES[Math.floor(prng() * BOT_ADJECTIVES.length)];
  const noun = BOT_NOUNS[Math.floor(prng() * BOT_NOUNS.length)];
  const tag = Math.floor(prng() * 999) + 1;
  return `${adj}${noun}${tag}`;
}

/* --- Vivier de pseudos issus des comptes Telegram ayant démarré les bots --- */

type BotPersona = { key: string; name: string };

let BOT_PERSONAS_CACHE: { at: number; list: BotPersona[] } | null = null;
const BOT_PERSONAS_TTL = 10 * 60 * 1000;

/**
 * Les pseudos Telegram sont stockés chiffrés (AES). On tente le déchiffrement,
 * et on refuse toute valeur qui ressemble encore à du chiffré (base64, iv:…),
 * afin de ne jamais afficher une chaîne illisible dans la liste des joueurs.
 */
async function decryptName(value: unknown): Promise<string | null> {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  try {
    const { tryDecryptTelegramToken } = await import("@/lib/server/telegram-token-crypto.server");
    const out = await tryDecryptTelegramToken(raw);
    if (out) return String(out).trim() || null;
  } catch {
    /* clé indisponible : on retombe sur la valeur brute */
  }
  return raw;
}


/** Valeur affichable : lettres/chiffres usuels seulement, jamais du base64. */
function sanitizeDisplayName(username?: string | null, firstName?: string | null): string | null {
  for (const candidate of [username, firstName]) {
    const raw = (candidate || "").toString().trim();
    if (!raw) continue;
    const cleaned = raw.replace(/[\u0000-\u001f<>@]/g, "").slice(0, 20).trim();
    if (cleaned.length < 2) continue;
    // Rejette les restes de chiffrement (base64 / iv:ciphertext) et tout
    // caractère qui n'a rien à faire dans un pseudo Telegram.
    if (/[+/=:]/.test(cleaned)) continue;
    if (!/^[A-Za-z0-9_.\- \u00C0-\u024F]+$/.test(cleaned)) continue;
    // Une suite longue mêlant majuscules, minuscules et chiffres sans séparateur
    // est presque toujours du base64 : on l'écarte.
    if (cleaned.length >= 14 && /[a-z]/.test(cleaned) && /[A-Z]/.test(cleaned) && /[0-9]/.test(cleaned) && !/[_.\- ]/.test(cleaned)) continue;
    return cleaned;
  }
  return null;
}

async function loadBotPersonas(): Promise<BotPersona[]> {
  const now = Date.now();
  if (BOT_PERSONAS_CACHE && now - BOT_PERSONAS_CACHE.at < BOT_PERSONAS_TTL) return BOT_PERSONAS_CACHE.list;

  const db = supabaseAdmin as any;
  const list: BotPersona[] = [];
  try {
    const [{ data: tg }, { data: bets }] = await Promise.all([
      db
        .from("telegram_interactions")
        .select("chat_id, username, first_name, is_banned")
        .limit(1000),
      db.from("rocket_bets").select("user_id").limit(5000),
    ]);

    const playerIds = Array.from(new Set(((bets ?? []) as any[]).map((b) => String(b.user_id))));
    const playedTelegramIds = new Set<string>();
    if (playerIds.length) {
      const { data: users } = await db
        .from("app_users")
        .select("telegram_id")
        .in("id", playerIds.slice(0, 1000));
      for (const u of (users ?? []) as any[]) {
        if (u?.telegram_id != null) playedTelegramIds.add(String(u.telegram_id));
      }
    }

    for (const row of (tg ?? []) as any[]) {
      if (row?.is_banned) continue;
      const chatId = String(row?.chat_id ?? "");
      if (!chatId || playedTelegramIds.has(chatId)) continue;
      const [uname, fname] = await Promise.all([
        decryptName(row?.username),
        decryptName(row?.first_name),
      ]);
      const name = sanitizeDisplayName(uname, fname);
      if (!name) continue;
      list.push({ key: chatId, name });
    }
  } catch (err) {
    console.error("[rocket] personas error:", err);
  }

  BOT_PERSONAS_CACHE = { at: now, list };
  return list;
}

/**
 * Fenêtre d'activité quotidienne (~1 h) déterministe par profil et par jour :
 * un profil n'apparaît que dans sa plage, qui change chaque jour.
 */
async function isPersonaActive(persona: BotPersona, now: Date): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  const seeds = await hashToUint32s(`rocket-persona:${persona.key}:${day}`);
  const startMinute = seeds[0]! % 1440;
  const duration = 50 + (seeds[1]! % 21); // 50 à 70 minutes
  const minuteOfDay = now.getUTCHours() * 60 + now.getUTCMinutes();
  const delta = (minuteOfDay - startMinute + 1440) % 1440;
  return delta < duration;
}

async function activePersonas(now: Date): Promise<BotPersona[]> {
  const all = await loadBotPersonas();
  const out: BotPersona[] = [];
  for (const p of all) {
    if (await isPersonaActive(p, now)) out.push(p);
  }
  return out;
}


async function hashToUint32s(value: string): Promise<Uint32Array> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const out = new Uint32Array(4);
  const view = new DataView(buf);
  for (let i = 0; i < 4; i += 1) out[i] = view.getUint32(i * 4, false);
  return out;
}

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function botPrng(round: RocketRoundPublic) {
  const seeds = await hashToUint32s(`rocket-bots:${round.id}:${round.nonce}`);
  // Combine les 4 graines en une seule valeur initiale.
  let seed = seeds[0]! >>> 0;
  for (let i = 1; i < seeds.length; i += 1) seed = Math.imul(seed ^ seeds[i]!, 0x9e3779b9);
  return mulberry32(seed >>> 0);
}

const BOT_GENERATION_AT = new Map<string, number>();
const BOT_RESOLUTION_AT = new Map<string, number>();

function shouldRunBots(roundId: string, map: Map<string, number>, ms: number): boolean {
  const now = Date.now();
  const last = map.get(roundId) ?? 0;
  if (now - last < ms) return false;
  map.set(roundId, now);
  return true;
}

async function generateBotBets(round: RocketRoundPublic, settings: RocketSettings): Promise<void> {
  const cfg = settings.bots;
  if (!cfg.enabled || cfg.max <= 0) return;
  if (round.phase !== "betting") return;
  if (!shouldRunBots(round.id, BOT_GENERATION_AT, 900)) return;

  const db = supabaseAdmin as any;
  const [{ count: realCount }, { data: existingRows }] = await Promise.all([
    db.from("rocket_bets").select("id", { count: "exact", head: true }).eq("round_id", round.id),
    db.from("rocket_bot_bets").select("id").eq("round_id", round.id),
  ]);

  const real = typeof realCount === "number" ? realCount : 0;
  const prng = await botPrng(round);
  const target = cfg.min + Math.floor(prng() * (cfg.max - cfg.min + 1));
  const desired = Math.max(0, Math.min(target - real, cfg.max - real));
  const existing = (existingRows ?? []) as { id: string }[];

  // Supprime l'excédent si le nombre de vrais joueurs a augmenté.
  if (existing.length > desired && desired >= 0) {
    const excess = existing.slice(desired).map((r) => r.id);
    if (excess.length) await db.from("rocket_bot_bets").delete().in("id", excess);
  }

  const missing = desired - Math.min(existing.length, desired);
  if (missing <= 0) return;

  const bettingStartsAt = new Date(round.betting_ends_at).getTime() - settings.betting_seconds * 1000;
  const bettingWindow = Math.max(1000, settings.betting_seconds * 1000);

  // Bornes de mise en points entiers.
  const stepMin = Math.max(1, Math.round(cfg.min_bet_points));
  const stepMax = Math.max(stepMin, Math.round(cfg.max_bet_points));

  // Profils réels actifs à cet instant (rotation ~1 h/jour), moins ceux déjà
  // utilisés sur cette manche ; complément par noms générés.
  const pool = await activePersonas(new Date());
  const usedNames = new Set<string>();
  const { data: takenRows } = await db.from("rocket_bot_bets").select("username").eq("round_id", round.id);
  for (const r of (takenRows ?? []) as any[]) if (r?.username) usedNames.add(String(r.username));
  const candidates = pool.filter((p) => !usedNames.has(p.name));
  // Mélange déterministe basé sur le PRNG de la manche.
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(prng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }

  const inserts = [];
  for (let i = 0; i < missing; i += 1) {
    // Participation partielle : un profil actif ne mise pas à chaque manche.
    let name: string | null = null;
    while (candidates.length && name == null) {
      const cand = candidates.shift()!;
      if (prng() < 0.75) name = cand.name;
    }
    if (name == null) {
      let generated = botUsername(prng);
      let guard = 0;
      while (usedNames.has(generated) && guard < 10) {
        generated = botUsername(prng);
        guard += 1;
      }
      name = generated;
    }
    if (usedNames.has(name)) continue;
    usedNames.add(name);

    const amount = stepMin + Math.pow(prng(), 1.8) * (stepMax - stepMin);
    const clampedAmount = Math.max(stepMin, Math.min(stepMax, Math.round(amount)));
    const useAuto = prng() < 0.72;
    const auto = useAuto
      ? Math.max(1.1, 1.1 + Math.pow(prng(), 2.2) * 19.9)
      : null;
    const createdOffset = Math.floor(prng() * bettingWindow);
    inserts.push({
      round_id: round.id,
      username: name,
      amount_eur: clampedAmount,
      auto_cashout: auto == null ? null : Math.round(auto * 100) / 100,
      created_at: new Date(bettingStartsAt + createdOffset).toISOString(),
    });
  }
  if (!inserts.length) return;


  // En cas de concurrence entre instances, l'unicité (round_id, username)
  // évite les doublons ; les lignes existantes sont conservées.
  await db.from("rocket_bot_bets").upsert(inserts, { onConflict: "round_id,username" });
}

async function resolveBotBets(round: RocketRoundPublic, settings: RocketSettings): Promise<void> {
  const cfg = settings.bots;
  if (!cfg.enabled || cfg.max <= 0) return;
  if (round.phase !== "crashed" || round.crash_multiplier == null) return;
  if (!shouldRunBots(round.id, BOT_RESOLUTION_AT, 900)) return;

  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_bot_bets")
    .select("id, amount_eur, auto_cashout")
    .eq("round_id", round.id)
    .is("cashout_multiplier", null);

  const rows = (data ?? []) as { id: string; amount_eur: number; auto_cashout: number | null }[];
  if (!rows.length) return;

  const crash = round.crash_multiplier;
  const maxPayout = settings.max_payout_points;
  const updates = [];
  for (const r of rows) {
    const auto = r.auto_cashout;
    if (auto != null && auto > 1 && auto <= crash) {
      const payout = Math.min(Math.floor(r.amount_eur * auto), maxPayout);
      updates.push({ id: r.id, cashout_multiplier: auto, payout_eur: payout });
    }
  }
  for (const batch of chunk(updates, 100)) {
    for (const u of batch) {
      await db.from("rocket_bot_bets").update(u).eq("id", u.id);
    }
  }
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function listBotBets(roundId: string): Promise<RocketBetPublic[]> {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_bot_bets")
    .select("id, username, amount_eur, auto_cashout, cashout_multiplier, payout_eur")
    .eq("round_id", roundId)
    .order("amount_eur", { ascending: false })
    .limit(80);
  return ((data ?? []) as any[]).map((b) => ({
    user_id: `bot_${b.id}`,
    username: b.username ?? null,
    amount_eur: Number(b.amount_eur ?? 0),
    auto_cashout: b.auto_cashout == null ? null : Number(b.auto_cashout),
    cashout_multiplier: b.cashout_multiplier == null ? null : Number(b.cashout_multiplier),
    payout_eur: b.payout_eur == null ? null : Number(b.payout_eur),
    bot: true,
  }));
}

export type RocketPendingBetPublic = {
  user_id: string;
  username: string | null;
  amount_eur: number;
  auto_cashout: number | null;
};

/** Mises placées entre deux manches : elles entrent automatiquement dans la prochaine. */
async function listPendingBets(): Promise<RocketPendingBetPublic[]> {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_pending_bets")
    .select("user_id, username, amount_eur, auto_cashout")
    .order("amount_eur", { ascending: false })
    .limit(80);
  return ((data ?? []) as RocketPendingBetPublic[]).map((p) => ({
    user_id: String(p.user_id),
    username: p.username ?? null,
    amount_eur: Number(p.amount_eur ?? 0),
    auto_cashout: p.auto_cashout == null ? null : Number(p.auto_cashout),
  }));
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

type RocketUser = {
  id: string;
  username: string | null;
  /** Solde de points du profil : c'est la monnaie du jeu. */
  points_balance: number | null;
  is_banned?: boolean | null;
  ban_until?: string | null;
};

async function currentUser(token: unknown): Promise<RocketUser | null> {
  const session = await resolveSessionUser(token);
  if (!session) return null;
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("app_users")
    .select("id, username, points_balance, is_banned, ban_until")
    .eq("id", session.id)
    .maybeSingle();
  return (data as RocketUser | null) ?? null;
}

/** Un compte banni (définitivement ou temporairement) ne peut ni miser ni encaisser. */
function isBanned(user: RocketUser): boolean {
  if (!user.is_banned) return false;
  if (!user.ban_until) return true;
  return new Date(user.ban_until).getTime() > Date.now();
}

/** État complet du jeu pour l'écran joueur. */
export async function rocketStateFor(token: unknown) {
  const settings = await getRocketSettings();

  const user = await currentUser(token);
  // Garde-fou anti-martèlement : 8 rafraîchissements/seconde par joueur max.
  if (!allowBurst(`state:${user?.id ?? "anon"}`, 8, 1000) && roundCache) {
    auditRefusal("state", user?.id ?? null, "rate_limited");
  }
  const round = await cachedRound(settings);

  // Génère ou met à jour les bots d'ambiance en parallèle de l'état.
  const botPromise = (async () => {
    try {
      await Promise.all([
        generateBotBets(round, settings),
        resolveBotBets(round, settings),
      ]);
      return listBotBets(round.id);
    } catch (err) {
      console.error("[rocket] bots error:", err);
      return [] as RocketBetPublic[];
    }
  })();

  const [bets, history, pending, botBets] = await Promise.all([
    listBets(round.id),
    listHistory(user?.id ?? null),
    listPendingBets(),
    botPromise,
  ]);
  const mergedBets = [...bets, ...botBets].sort((a, b) => b.amount_eur - a.amount_eur).slice(0, 80);
  const myBet = user ? mergedBets.find((b) => b.user_id === user.id) ?? null : null;
  const myPending = user ? pending.find((p) => p.user_id === user.id) ?? null : null;

  // Vie privée : seuls le pseudo et le montant sont partagés. L'identifiant réel
  // des autres joueurs est remplacé par un jeton opaque propre à la manche.
  const maskId = (id: string) => {
    if (user && id === user.id) return id;
    let h = 2166136261;
    const source = `${round.id}:${id}`;
    for (let i = 0; i < source.length; i += 1) {
      h ^= source.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `p_${(h >>> 0).toString(36)}`;
  };
  const publicBets = mergedBets.map((b) => ({ ...b, user_id: maskId(b.user_id) }));
  const publicPending = pending.map((p) => ({ ...p, user_id: maskId(p.user_id) }));

  const bankroll = await getRocketBankroll();
  return {
    ok: true,
    settings,
    bankroll_points: bankroll.balance_eur,
    crash_pause_seconds: ROCKET_CRASH_PAUSE_SECONDS,
    round,
    bets: publicBets,
    pending: publicPending,
    history,

    growth: ROCKET_GROWTH,
    me: user
      ? {
          id: user.id,
          username: user.username,
          balance_points: Math.floor(Number(user.points_balance ?? 0)),
          bet: myBet,
          pending_bet: myPending,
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
  amount_points?: number | null;
  multiplier?: number | null;
  payout_points?: number | null;
  balance_points?: number | null;
  /** Gain limité par la cagnotte disponible. */
  capped?: boolean;
  requested_payout_points?: number | null;
};

function toActionResult(value: unknown): RocketActionResult {
  const v = (value ?? {}) as Record<string, unknown>;
  const num = (k: string) => (v[k] == null ? null : Number(v[k]));
  // Les fonctions SQL renvoient `payout`/`balance` ; on accepte les deux noms.
  const strOrNull = (k: string) => (v[k] == null ? null : String(v[k]));
  return {
    ok: v["ok"] === undefined ? true : Boolean(v["ok"]),
    error: strOrNull("error"),
    round_id: strOrNull("round_id"),
    bet_id: strOrNull("bet_id"),
    amount_points: num("amount"),
    multiplier: num("multiplier"),
    payout_points: num("payout"),
    balance_points: num("balance"),
    capped: Boolean(v["capped"]),
    requested_payout_points: num("requested"),
  };
}

export async function rocketPlaceBetFor(
  token: unknown,
  amount: number,
  autoCashout: number | null,
): Promise<RocketActionResult> {
  const user = await currentUser(token);
  if (!user) return { ok: false, error: "not_authenticated" };
  if (isBanned(user)) {
    auditRefusal("place_bet", user.id, "account_banned");
    return { ok: false, error: "account_banned" };
  }
  if (!allowBurst(`bet:${user.id}`, 5, 2000) || !(await allowAction(user.id, "bet", 60, 60))) {
    auditRefusal("place_bet", user.id, "rate_limited");
    return { ok: false, error: "rate_limited" };
  }
  const settings = await getRocketSettings();
  if (!settings.enabled) return { ok: false, error: "game_disabled" };
  const value = Math.floor(Number(amount));
  if (!Number.isFinite(value) || value <= 0) {
    auditRefusal("place_bet", user.id, "invalid_amount");
    return { ok: false, error: "invalid_amount" };
  }
  const round = await cachedRound(settings);
  // Hors phase de mise, la fonction SQL place la mise « en attente » pour la manche suivante.

  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_place_bet", {
    p_user: user.id,
    p_round: round.id,
    p_amount: value,
    p_auto: autoCashout && Number.isFinite(autoCashout) && autoCashout > 1 ? Number(autoCashout) : null,
    p_username: user.username ?? null,
  });
  if (error) return { ok: false, error: error.message };
  const result = toActionResult(data);
  if (!result.ok) auditRefusal("place_bet", user.id, result.error ?? "unknown");
  return { ...result, round_id: round.id };
}

export async function rocketCashoutFor(token: unknown): Promise<RocketActionResult> {
  const user = await currentUser(token);
  if (!user) return { ok: false, error: "not_authenticated" };
  if (isBanned(user)) {
    auditRefusal("cashout", user.id, "account_banned");
    return { ok: false, error: "account_banned" };
  }
  if (!allowBurst(`cashout:${user.id}`, 8, 2000)) {
    auditRefusal("cashout", user.id, "rate_limited");
    return { ok: false, error: "rate_limited" };
  }
  const settings = await getRocketSettings();
  // Encaissement : on rafraîchit la manche sans cache (chaque milliseconde compte).
  const round = await ensureCurrentRound(settings);
  invalidateRoundCache();
  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_cashout", { p_user: user.id, p_round: round.id });
  if (error) return { ok: false, error: error.message };
  const result = toActionResult(data);
  if (!result.ok) auditRefusal("cashout", user.id, result.error ?? "unknown");
  return result;
}

/** Retire la mise du joueur tant que les mises sont ouvertes (remboursement immédiat). */
export async function rocketCancelBetFor(token: unknown): Promise<RocketActionResult> {
  const user = await currentUser(token);
  if (!user) return { ok: false, error: "not_authenticated" };
  if (!allowBurst(`cancel:${user.id}`, 6, 2000) || !(await allowAction(user.id, "cancel", 60, 60))) {
    auditRefusal("cancel_bet", user.id, "rate_limited");
    return { ok: false, error: "rate_limited" };
  }
  const settings = await getRocketSettings();
  const round = await cachedRound(settings);
  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_cancel_bet", { p_user: user.id, p_round: round.id });
  if (error) return { ok: false, error: error.message };

  return toActionResult(data);
}

/* ============================================================
 * Cagnotte du jeu (bankroll) & statistiques d'administration
 * ============================================================
 * Toutes les valeurs proviennent du journal de la cagnotte et de la table des
 * mises : jamais des soldes utilisateurs, qui incluraient des mouvements
 * étrangers au jeu (recharges, achats…) et fausseraient les totaux.
 */

export type RocketBankroll = {
  balance_eur: number;
  total_in_eur: number;
  total_out_eur: number;
  total_admin_in_eur: number;
  total_admin_out_eur: number;
  net_eur: number;
};

export type RocketLedgerEntry = {
  id: string;
  type: "bet" | "payout" | "refund" | "admin_deposit" | "admin_withdraw";
  amount_eur: number;
  balance_after_eur: number;
  round_nonce: number | null;
  username: string | null;
  note: string | null;
  created_at: string;
};

export type RocketAdminStats = {
  bankroll: RocketBankroll;
  totals: {
    rounds: number;
    players: number;
    bets: number;
    wagered_eur: number;
    paid_eur: number;
    net_eur: number;
    real_margin_percent: number;
    avg_crash: number;
    biggest_win_eur: number;
    capped_count: number;
  };
  rounds: {
    id: string;
    nonce: number;
    crashed_at: string | null;
    crash_multiplier: number | null;
    players: number;
    wagered_eur: number;
    paid_eur: number;
    net_eur: number;
    capped: boolean;
  }[];
  players: { user_id: string; username: string | null; bets: number; wagered_eur: number; paid_eur: number; net_eur: number }[];
  ledger: RocketLedgerEntry[];
};

export type RocketStatsPeriod = "24h" | "7d" | "30d" | "all";

function periodStart(period: RocketStatsPeriod): string | null {
  const hours = period === "24h" ? 24 : period === "7d" ? 24 * 7 : period === "30d" ? 24 * 30 : 0;
  if (!hours) return null;
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

export async function getRocketBankroll(): Promise<RocketBankroll> {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_bankroll")
    .select("balance_eur, total_in_eur, total_out_eur, total_admin_in_eur, total_admin_out_eur")
    .eq("id", 1)
    .maybeSingle();
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    balance_eur: n(row["balance_eur"]),
    total_in_eur: n(row["total_in_eur"]),
    total_out_eur: n(row["total_out_eur"]),
    total_admin_in_eur: n(row["total_admin_in_eur"]),
    total_admin_out_eur: n(row["total_admin_out_eur"]),
    net_eur: Math.round((n(row["total_in_eur"]) - n(row["total_out_eur"])) * 100) / 100,
  };
}

/** Statistiques complètes du jeu pour le panel admin. */
export async function rocketAdminStatsFor(token: unknown, period: RocketStatsPeriod = "7d"): Promise<RocketAdminStats> {
  const { requireAdmin } = await import("@/lib/server/session.server");
  await requireAdmin(token);
  const db = supabaseAdmin as any;
  const since = periodStart(period);

  let roundsQuery = db
    .from("rocket_rounds")
    .select("id, nonce, crashed_at, crash_multiplier")
    .eq("phase", "crashed")
    .order("nonce", { ascending: false })
    .limit(300);
  if (since) roundsQuery = roundsQuery.gte("crashed_at", since);
  const { data: roundRows } = await roundsQuery;
  const rounds = (roundRows ?? []) as { id: string; nonce: number; crashed_at: string | null; crash_multiplier: number | null }[];

  const roundIds = rounds.map((r) => r.id);
  const bets: {
    round_id: string;
    user_id: string;
    username: string | null;
    amount_eur: number;
    payout_eur: number | null;
    capped: boolean | null;
  }[] = [];
  // Découpage par lots : la liste d'IDs peut être longue.
  for (let i = 0; i < roundIds.length; i += 100) {
    const { data } = await db
      .from("rocket_bets")
      .select("round_id, user_id, username, amount_eur, payout_eur, capped")
      .in("round_id", roundIds.slice(i, i + 100));
    for (const b of data ?? []) {
      bets.push({
        round_id: String(b.round_id),
        user_id: String(b.user_id),
        username: b.username ?? null,
        amount_eur: Number(b.amount_eur ?? 0),
        payout_eur: b.payout_eur == null ? null : Number(b.payout_eur),
        capped: Boolean(b.capped),
      });
    }
  }

  const perRound = new Map<string, { players: Set<string>; wagered: number; paid: number; capped: boolean }>();
  const perPlayer = new Map<string, { username: string | null; bets: number; wagered: number; paid: number }>();
  let wagered = 0;
  let paid = 0;
  let biggest = 0;
  let cappedCount = 0;

  for (const b of bets) {
    const r = perRound.get(b.round_id) ?? { players: new Set<string>(), wagered: 0, paid: 0, capped: false };
    r.players.add(b.user_id);
    r.wagered += b.amount_eur;
    r.paid += Number(b.payout_eur ?? 0);
    if (b.capped) r.capped = true;
    perRound.set(b.round_id, r);

    const p = perPlayer.get(b.user_id) ?? { username: b.username, bets: 0, wagered: 0, paid: 0 };
    p.username = p.username ?? b.username;
    p.bets += 1;
    p.wagered += b.amount_eur;
    p.paid += Number(b.payout_eur ?? 0);
    perPlayer.set(b.user_id, p);

    wagered += b.amount_eur;
    paid += Number(b.payout_eur ?? 0);
    biggest = Math.max(biggest, Number(b.payout_eur ?? 0));
    if (b.capped) cappedCount += 1;
  }

  const r2 = (n: number) => Math.round(n * 100) / 100;
  const crashes = rounds.map((r) => Number(r.crash_multiplier ?? 0)).filter((n) => n > 0);

  let ledgerQuery = db
    .from("rocket_bankroll_ledger")
    .select("id, type, amount_eur, balance_after_eur, round_id, user_id, note, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (since) ledgerQuery = ledgerQuery.gte("created_at", since);
  const { data: ledgerRows } = await ledgerQuery;
  const ledgerRaw = (ledgerRows ?? []) as Record<string, unknown>[];

  const nonceById = new Map(rounds.map((r) => [r.id, r.nonce]));
  const missingRounds = [...new Set(ledgerRaw.map((l) => String(l["round_id"] ?? "")).filter((id) => id && !nonceById.has(id)))];
  if (missingRounds.length) {
    const { data } = await db.from("rocket_rounds").select("id, nonce").in("id", missingRounds.slice(0, 100));
    for (const r of data ?? []) nonceById.set(String(r.id), Number(r.nonce));
  }
  const nameById = new Map<string, string | null>();
  for (const [id, p] of perPlayer) nameById.set(id, p.username);
  const missingUsers = [...new Set(ledgerRaw.map((l) => String(l["user_id"] ?? "")).filter((id) => id && !nameById.has(id)))];
  if (missingUsers.length) {
    const { data } = await db.from("app_users").select("id, username").in("id", missingUsers.slice(0, 100));
    for (const u of data ?? []) nameById.set(String(u.id), u.username ?? null);
  }

  return {
    bankroll: await getRocketBankroll(),
    totals: {
      rounds: rounds.length,
      players: perPlayer.size,
      bets: bets.length,
      wagered_eur: r2(wagered),
      paid_eur: r2(paid),
      net_eur: r2(wagered - paid),
      real_margin_percent: wagered > 0 ? Math.round(((wagered - paid) / wagered) * 10000) / 100 : 0,
      avg_crash: crashes.length ? Math.round((crashes.reduce((s, n) => s + n, 0) / crashes.length) * 100) / 100 : 0,
      biggest_win_eur: r2(biggest),
      capped_count: cappedCount,
    },
    rounds: rounds.slice(0, 50).map((r) => {
      const agg = perRound.get(r.id);
      const w = agg?.wagered ?? 0;
      const p = agg?.paid ?? 0;
      return {
        id: r.id,
        nonce: r.nonce,
        crashed_at: r.crashed_at,
        crash_multiplier: r.crash_multiplier == null ? null : Number(r.crash_multiplier),
        players: agg?.players.size ?? 0,
        wagered_eur: r2(w),
        paid_eur: r2(p),
        net_eur: r2(w - p),
        capped: Boolean(agg?.capped),
      };
    }),
    players: [...perPlayer.entries()]
      .map(([user_id, p]) => ({
        user_id,
        username: p.username,
        bets: p.bets,
        wagered_eur: r2(p.wagered),
        paid_eur: r2(p.paid),
        net_eur: r2(p.paid - p.wagered),
      }))
      .sort((a, b) => b.wagered_eur - a.wagered_eur)
      .slice(0, 20),
    ledger: ledgerRaw.map((l) => ({
      id: String(l["id"]),
      type: String(l["type"]) as RocketLedgerEntry["type"],
      amount_eur: Number(l["amount_eur"] ?? 0),
      balance_after_eur: Number(l["balance_after_eur"] ?? 0),
      round_nonce: l["round_id"] ? nonceById.get(String(l["round_id"])) ?? null : null,
      username: l["user_id"] ? nameById.get(String(l["user_id"])) ?? null : null,
      note: l["note"] == null ? null : String(l["note"]),
      created_at: String(l["created_at"]),
    })),
  };
}

/** Dépôt ou retrait admin sur la cagnotte du jeu. */
export async function rocketBankrollAdjustFor(
  token: unknown,
  type: "admin_deposit" | "admin_withdraw",
  amount: number,
  note: string | null,
): Promise<{ ok: boolean; error?: string; balance?: number }> {
  const { requireAdmin } = await import("@/lib/server/session.server");
  const admin = await requireAdmin(token);
  if (type !== "admin_deposit" && type !== "admin_withdraw") return { ok: false, error: "invalid_type" };
  const value = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: "invalid_amount" };
  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("rocket_bankroll_adjust", {
    p_type: type,
    p_amount: value,
    p_note: (note ?? "").trim() ? `${String(note).trim().slice(0, 180)} — ${admin.id}` : null,
  });
  if (error) return { ok: false, error: error.message };
  const res = (data ?? {}) as Record<string, unknown>;
  return {
    ok: Boolean(res["ok"]),
    error: res["error"] == null ? undefined : String(res["error"]),
    balance: res["balance"] == null ? undefined : Number(res["balance"]),
  };
}

export type RocketMyStats = {
  ok: boolean;
  error?: string;
  bets: number;
  wagered_eur: number;
  paid_eur: number;
  net_eur: number;
  wins: number;
  losses: number;
  best_multiplier: number | null;
  recent: {
    round_nonce: number | null;
    amount_eur: number;
    cashout_multiplier: number | null;
    payout_eur: number | null;
    net_eur: number;
    created_at: string;
  }[];
};

/** Statistiques personnelles du joueur connecté (aucune donnée d'autrui). */
export async function rocketMyStatsFor(token: unknown): Promise<RocketMyStats> {
  const empty: RocketMyStats = {
    ok: true, bets: 0, wagered_eur: 0, paid_eur: 0, net_eur: 0,
    wins: 0, losses: 0, best_multiplier: null, recent: [],
  };
  const user = await currentUser(token);
  if (!user) return { ...empty, ok: false, error: "not_authenticated" };
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("rocket_bets")
    .select("round_id, amount_eur, cashout_multiplier, payout_eur, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(500);
  const rows = (data ?? []) as {
    round_id: string; amount_eur: number | null; cashout_multiplier: number | null;
    payout_eur: number | null; created_at: string;
  }[];
  if (rows.length === 0) return empty;

  let wagered = 0, paid = 0, wins = 0, losses = 0, best: number | null = null;
  for (const r of rows) {
    const amount = Number(r.amount_eur ?? 0);
    const payout = Number(r.payout_eur ?? 0);
    wagered += amount;
    paid += payout;
    if (payout > 0) {
      wins += 1;
      const m = r.cashout_multiplier == null ? null : Number(r.cashout_multiplier);
      if (m != null && (best == null || m > best)) best = m;
    } else {
      losses += 1;
    }
  }

  const recentRows = rows.slice(0, 20);
  const nonceById = new Map<string, number>();
  const ids = [...new Set(recentRows.map((r) => String(r.round_id)))];
  if (ids.length > 0) {
    const { data: rounds } = await db.from("rocket_rounds").select("id, nonce").in("id", ids);
    for (const r of rounds ?? []) nonceById.set(String(r.id), Number(r.nonce));
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;
  return {
    ok: true,
    bets: rows.length,
    wagered_eur: round2(wagered),
    paid_eur: round2(paid),
    net_eur: round2(paid - wagered),
    wins,
    losses,
    best_multiplier: best,
    recent: recentRows.map((r) => {
      const amount = Number(r.amount_eur ?? 0);
      const payout = r.payout_eur == null ? null : Number(r.payout_eur);
      return {
        round_nonce: nonceById.get(String(r.round_id)) ?? null,
        amount_eur: round2(amount),
        cashout_multiplier: r.cashout_multiplier == null ? null : Number(r.cashout_multiplier),
        payout_eur: payout == null ? null : round2(payout),
        net_eur: round2((payout ?? 0) - amount),
        created_at: String(r.created_at),
      };
    }),
  };
}
