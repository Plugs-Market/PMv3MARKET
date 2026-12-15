/**
 * 4.148.0 — Tous les bots de la boutique qu'un bouton « bot » peut cibler, et le contrôle
 * « cette personne a démarré ce bot ». Utilisé par le bot (écran de vérification), la page
 * de vérification web et le pont du panel : une seule définition pour les trois.
 */
import { tryDecryptTelegramToken } from "@/lib/server/telegram-token-crypto.server";
import { botKeyLabel, supportProfileId, type BotKey } from "./bot-keys";

/**
 * Conversations support ouvertes avant le suivi par bot (4.148.0) : seules preuves pour les
 * contacts d'avant. Après cette date, seul started_bot_keys compte (la ligne de conversation
 * est commune à tous les bots support et ne dit pas lequel a été démarré).
 */
const LEGACY_SUPPORT_BEFORE = "2026-12-16T00:00:00Z";

export type BotEntry = { key: BotKey; label: string; username: string; configured: boolean };

const clean = (v: unknown) => String(v ?? "").trim().replace(/^@/, "");

/** Pseudo par getMe, gardé 10 min par jeton (évite un appel Telegram à chaque message). */
const meCache = new Map<string, { username: string; at: number }>();
async function usernameOf(token: string | null): Promise<string> {
  if (!token) return "";
  const hit = meCache.get(token);
  if (hit && Date.now() - hit.at < 600_000) return hit.username;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(5000) });
    const j: any = await r.json().catch(() => null);
    const username = j?.ok ? clean(j.result?.username) : "";
    if (username) {
      if (meCache.size > 50) meCache.clear();
      meCache.set(token, { username, at: Date.now() });
    }
    return username;
  } catch {
    return "";
  }
}

/**
 * Bots connus. `only` limite la résolution (et les appels getMe) aux clés demandées.
 * Le jeton n'est jamais renvoyé.
 */
export async function loadBotDirectory(sb: any, only?: Iterable<string>): Promise<BotEntry[]> {
  return (await collectBots(sb, only)).map(({ token: _token, ...entry }) => entry);
}

/** Jetons déchiffrés des bots demandés (usage serveur uniquement, jamais renvoyés). */
async function loadBotTokens(sb: any, only: Iterable<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const b of await collectBots(sb, only, false)) if (b.token) out.set(b.key, b.token);
  return out;
}

async function collectBots(sb: any, only?: Iterable<string>, resolveNames = true): Promise<Array<BotEntry & { token: string | null }>> {
  const want = only ? new Set(only) : null;
  const wants = (k: string) => !want || want.has(k);
  const wantsProfiles = !want || [...want].some((k) => k.startsWith("support:"));
  const { data: cfg } = await sb
    .from("telegram_config")
    .select("bot_username, bot_token_encrypted, backup_bot_token_encrypted, announcements_token, announcements_username, support_bot_token_encrypted, support_bot_username, support_bot_enabled")
    .eq("id", 1)
    .maybeSingle();
  const out: Array<BotEntry & { token: string | null }> = [];
  const add = async (key: BotKey, enc: unknown, stored: unknown, enabled = true) => {
    if (!wants(key) || !enabled) return;
    const token = enc ? await tryDecryptTelegramToken(String(enc)) : null;
    const username = clean(stored) || (resolveNames ? await usernameOf(token) : "");
    if (token || username) out.push({ key, label: botKeyLabel(key), username, configured: Boolean(token), token });
  };
  await add("main", cfg?.bot_token_encrypted, cfg?.bot_username);
  await add("backup", cfg?.backup_bot_token_encrypted, null);
  await add("announcements", cfg?.announcements_token, cfg?.announcements_username);
  await add("support", cfg?.support_bot_token_encrypted, cfg?.support_bot_username, cfg?.support_bot_enabled === true);
  if (wantsProfiles) {
    const { data: profiles } = await sb
      .from("telegram_secretary_profiles")
      .select("id, display_name, bot_username, bot_token_encrypted, is_active")
      .not("bot_token_encrypted", "is", null)
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .limit(30);
    for (const p of profiles ?? []) {
      const key = `support:${String(p.id).toLowerCase()}` as BotKey;
      if (!wants(key)) continue;
      const token = await tryDecryptTelegramToken(String(p.bot_token_encrypted));
      const username = clean(p.bot_username) || (resolveNames ? await usernameOf(token) : "");
      out.push({ key, label: botKeyLabel(key, p.display_name), username, configured: true, token });
    }
  }
  return out;
}

/**
 * Conversation privée entre ce bot et la personne, demandée à Telegram (getChat avec le jeton de
 * CE bot). « no » = Telegram ne connaît aucune conversation (« chat not found ») ou le bot est
 * bloqué : la personne n'a pas démarré ce bot, quoi qu'en disent les drapeaux. « ok » ne suffit
 * pas à prouver un démarrage (un bot connaît aussi les membres des groupes où il est) : il
 * confirme seulement un drapeau. « unknown » = Telegram injoignable → drapeaux seuls.
 * Les « ok » sont gardés 10 min ; les « no » jamais (un démarrage doit compter tout de suite).
 */
const liveOk = new Map<string, number>();
async function privateChatWith(token: string, chatId: number): Promise<"ok" | "no" | "unknown"> {
  const cacheKey = `${token.split(":")[0]}:${chatId}`;
  const hit = liveOk.get(cacheKey);
  if (hit && Date.now() - hit < 600_000) return "ok";
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${chatId}`, { signal: AbortSignal.timeout(4000) });
    const j: any = await r.json().catch(() => null);
    if (j?.ok) {
      if (liveOk.size > 5000) liveOk.clear();
      liveOk.set(cacheKey, Date.now());
      return "ok";
    }
    const desc = String(j?.description ?? "").toLowerCase();
    if ((j?.error_code === 400 && desc.includes("chat not found")) || j?.error_code === 403) return "no";
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** Tests uniquement. */
export function resetLiveChatCache(): void {
  liveOk.clear();
}

/**
 * La personne a-t-elle démarré chacun de ces bots ? Principal / secours / Annonces : drapeaux
 * used_*_bot ; bots support : started_bot_keys (4.148.0), et pour le bot support global une
 * conversation privée déjà ouverte avec un bot support (contacts d'avant 4.148.0).
 */
export async function botsStarted(sb: any, chatId: number, keys: Iterable<string>): Promise<Record<string, boolean>> {
  const list = [...new Set(keys)];
  const res: Record<string, boolean> = {};
  if (!list.length) return res;
  let inter: any = null;
  const full = await sb
    .from("telegram_interactions")
    .select("used_main_bot, used_backup_bot, used_announcements_bot, started_bot_keys")
    .eq("chat_id", chatId)
    .maybeSingle();
  if (full.error) {
    // Base pas encore à jour (colonne absente) : drapeaux historiques seulement.
    const old = await sb.from("telegram_interactions").select("used_main_bot, used_backup_bot, used_announcements_bot").eq("chat_id", chatId).maybeSingle();
    inter = old.data;
  } else inter = full.data;
  const started = new Set<string>(Array.isArray(inter?.started_bot_keys) ? inter.started_bot_keys.map((k: unknown) => String(k).toLowerCase()) : []);
  let legacy: { profile_id: string | null } | null | undefined;
  for (const key of list) {
    if (key === "main") res[key] = Boolean(inter?.used_main_bot);
    else if (key === "backup") res[key] = Boolean(inter?.used_backup_bot);
    else if (key === "announcements") res[key] = Boolean(inter?.used_announcements_bot);
    else if (started.has(key)) res[key] = true;
    else if (key === "support" || supportProfileId(key)) {
      if (legacy === undefined) {
        const { data: conv } = await sb
          .from("telegram_support_conversations")
          .select("profile_id")
          .eq("contact_telegram_id", chatId)
          .eq("chat_type", "private")
          .is("business_connection_id", null)
          .lt("created_at", LEGACY_SUPPORT_BEFORE)
          .limit(1)
          .maybeSingle();
        legacy = conv ?? null;
      }
      const pid = supportProfileId(key);
      res[key] = Boolean(legacy && (!pid || String(legacy.profile_id ?? "").toLowerCase() === pid));
    } else res[key] = false;
  }
  // 4.148.2 : drapeau confirmé par Telegram. Les drapeaux importés d'une ancienne base (PMV2, autre
  // bot de secours à l'époque) disaient « démarré » pour des bots jamais ouverts : bouton du bot
  // absent de la page de vérification et exigence passée à tort. Aussi : ouvrir la Mini App pose
  // used_main_bot sans démarrer le bot principal ; s'il est exigé, la personne doit le démarrer
  // (sinon il ne peut pas lui écrire).
  const flagged = list.filter((k) => res[k]);
  if (flagged.length) {
    const tokens = await loadBotTokens(sb, flagged).catch(() => new Map<string, string>());
    await Promise.all(
      flagged.map(async (k) => {
        const token = tokens.get(k);
        if (token && (await privateChatWith(token, chatId)) === "no") res[k] = false;
      }),
    );
  }
  return res;
}

/**
 * Note « a démarré ce bot support » (webhook support). Seulement si la personne est déjà connue
 * de la boutique : aucun compte n'est créé ici.
 */
export async function markBotStarted(sb: any, chatId: number, key: string): Promise<void> {
  try {
    // Écriture conditionnelle (la liste lue n'a pas changé entre-temps) : deux bots support
    // démarrés dans la même seconde n'effacent pas la clé l'un de l'autre.
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await sb.from("telegram_interactions").select("started_bot_keys").eq("chat_id", chatId).maybeSingle();
      if (error || !data) return;
      const cur: string[] = Array.isArray(data.started_bot_keys) ? data.started_bot_keys.map(String) : [];
      if (cur.includes(key)) return;
      const { data: done } = await sb
        .from("telegram_interactions")
        .update({ started_bot_keys: [...cur, key].slice(-40) })
        .eq("chat_id", chatId)
        .eq("started_bot_keys", `{${cur.join(",")}}`)
        .select("chat_id");
      if (Array.isArray(done) && done.length) return;
    }
  } catch {
    /* suivi facultatif */
  }
}
