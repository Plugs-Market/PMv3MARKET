// Server-only. Registre d'actions du pont de gestion.
// Règle d'or : une action = une clé. Pour ajouter une fonctionnalité au panel,
// on ajoute une clé ; on ne renomme et on ne supprime jamais une clé existante.

export type BridgeHandler = (params: Record<string, unknown>) => Promise<unknown>;

const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);

const UUID_RE_BRIDGE = /^[0-9a-f-]{36}$/i;

/** Jeton d'acteur interne : les requêtes du pont sont déjà signées (HMAC). */
async function bridgeToken(): Promise<string> {
  const { bridgeActorToken } = await import("@/lib/server/bridge-actor.server");
  return bridgeActorToken();
}

/** Relais vers le routeur des paiements revendeurs. */
async function resellerPayout(body: Record<string, unknown>) {
  const { handleResellerPayout } = await import("@/lib/reseller/reseller-payout.server");
  return handleResellerPayout({ ...body, session_token: await bridgeToken() });
}

/**
 * Déchiffrement des champs sensibles (IP, user-agent…) avant envoi au panel :
 * le panel ne possède pas la clé locale. En cas d'échec, on renvoie null,
 * jamais le texte chiffré brut.
 */
/** Déchiffrement unifié des tokens Telegram (formats courant + legacy). */
async function tgToken(value: unknown): Promise<string | null> {
  const { tryDecryptTelegramToken } = await import("@/lib/server/telegram-token-crypto.server");
  return tryDecryptTelegramToken(typeof value === "string" ? value : null);
}

export async function decryptField(value: unknown): Promise<string | null> {
  const { decryptField: dec } = await import("@/lib/panel-data-schema.server");
  return dec(value);
}

async function decryptRows(rows: unknown[], fields: string[]) {
  return Promise.all(
    (rows as Record<string, unknown>[]).map(async (row) => {
      const out = { ...row };
      for (const f of fields) if (f in out) out[f] = await decryptField(out[f]);
      return out;
    }),
  );
}

async function decryptUserRows(rows: unknown[]) {
  return decryptRows(rows, ["last_ip", "last_user_agent"]);
}

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** 4.114.0 — dossier de médias validé (doit exister). */
async function mediaBucket(p: Record<string, unknown>): Promise<string> {
  const bucket = String(p["bucket"] ?? "").trim();
  if (!bucket) throw new Error("missing_bucket");
  const { data, error } = await (await db()).storage.listBuckets();
  if (error) throw new Error(`storage_buckets_failed: ${error.message}`);
  if (!(data ?? []).some((b) => b.name === bucket || b.id === bucket)) throw new Error(`unknown_bucket: ${bucket}`);
  return bucket;
}

/** 4.114.0 — chemins de fichiers sûrs (≤ 50). */
function mediaPaths(p: Record<string, unknown>): string[] {
  const raw = Array.isArray(p["paths"]) ? (p["paths"] as unknown[]) : [];
  if (raw.length === 0) throw new Error("missing_paths");
  if (raw.length > 50) throw new Error("too_many_paths");
  return raw.map((v) => {
    const s = String(v ?? "");
    if (!s || s.length > 1024 || s.startsWith("/") || s.split("/").includes("..")) throw new Error(`invalid_path: ${s}`);
    return s;
  });
}

/**
 * Le cache de lecture est appliqué au niveau du routeur (panel-bridge-cache.server).
 * Ici on ne garde que l'invalidation, utilisée par les actions qui écrivent.
 */


async function bridgeInvalidate(prefix: string) {
  const { invalidateCache } = await import("@/lib/server-cache.server");
  invalidateCache(prefix);
}



/* ---------------- Sessions d'import base de données (sans état) ---------- */
// Jeton signé HMAC : valide 30 minutes, vérifié à chaque tranche.

async function importHmac(payload: string): Promise<string> {
  const secret = process.env["LICENSE_WEBHOOK_SECRET"] || "";
  if (!secret) throw new Error("not_configured");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function makeImportSession(): Promise<string> {
  const payload = `import:${Date.now()}:${crypto.randomUUID()}`;
  return `${payload}:${await importHmac(payload)}`;
}

async function assertImportSession(token: string): Promise<void> {
  const parts = String(token || "").split(":");
  if (parts.length !== 4 || parts[0] !== "import") throw new Error("invalid_session");
  const payload = parts.slice(0, 3).join(":");
  const expected = await importHmac(payload);
  if (expected !== parts[3]) throw new Error("invalid_session");
  const age = Date.now() - Number(parts[1]);
  if (!Number.isFinite(age) || age < 0 || age > 30 * 60_000) throw new Error("session_expired");
}


/* ------------------------- Discord (auto-post changelogs) ---------------- */
const DISCORD_API = "https://discord.com/api/v10";

async function discordFetch(path: string, token: string) {
  const res = await fetch(DISCORD_API + path, {
    headers: { Authorization: "Bot " + token, "Content-Type": "application/json" },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error("discord_" + res.status);
  return body;
}

async function discordGuilds(token: string) {
  try {
    const body = (await discordFetch("/users/@me/guilds?limit=200", token)) as unknown;
    const list = Array.isArray(body) ? (body as Record<string, unknown>[]) : [];
    return list.map((g) => ({ id: str(g["id"]), name: str(g["name"]), icon: str(g["icon"]) || null }));
  } catch {
    return [];
  }
}

async function discordChannels(token: string, guildId: string) {
  if (!guildId) return [];
  const body = (await discordFetch("/guilds/" + guildId + "/channels", token)) as unknown;
  const all = Array.isArray(body) ? (body as Record<string, unknown>[]) : [];
  const categories = new Map<string, { position: number; name: string }>();
  for (const c of all) {
    if (num(c["type"], -1) === 4) {
      categories.set(str(c["id"]), { position: num(c["position"]), name: str(c["name"]) });
    }
  }
  // type 0 = texte, 5 = annonces, 15 = forum
  const postable = all.filter((c) => [0, 5, 15].includes(num(c["type"], -1)));
  postable.sort((a, b) => {
    const ap = str(a["parent_id"]) ? (categories.get(str(a["parent_id"]))?.position ?? 1e9) : -1;
    const bp = str(b["parent_id"]) ? (categories.get(str(b["parent_id"]))?.position ?? 1e9) : -1;
    return ap - bp || num(a["position"]) - num(b["position"]);
  });
  return postable.map((c) => ({
    id: str(c["id"]),
    name: str(c["name"]),
    type: num(c["type"]),
    parent_id: str(c["parent_id"]) || null,
    category_name: categories.get(str(c["parent_id"]))?.name ?? null,
  }));
}

/* ------------------------------------------------- Bot Telegram (config) */
// Table réelle de CETTE installation (ligne unique, id = 1).
const TELEGRAM_BOT_TABLE = "telegram_config";

/** Chiffre un secret avant stockage (AES local). Jamais renvoyé au panel. */
async function encryptSecret(value: string): Promise<string> {
  const { encryptAES } = await import("@/lib/crypto/aes.server");
  return encryptAES(value);
}

/**
 * Secrets indispensables aux actions sensibles (Telegram, sauvegardes).
 * Renvoie une erreur EXPLICITE et lisible plutôt qu'une exception opaque.
 */
function missingBridgeSecret(
  required: string[] = ["AES_ENCRYPTION_KEY", "SUPABASE_SERVICE_ROLE_KEY"],
): { error: "missing_secret"; secret: string } | null {
  for (const secret of required) {
    if (!process.env[secret]) return { error: "missing_secret", secret };
  }
  return null;
}



async function telegramBotRow(): Promise<Record<string, unknown> | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from(TELEGRAM_BOT_TABLE)
    .select("*")
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data ?? null) as Record<string, unknown> | null;
}

/** 4.103.0 — Lien d'installation de la Mini App (bot principal uniquement). */
async function tgInstallLink(sb: any, row: Record<string, unknown>): Promise<string | null> {
  const { data } = await sb.from("telegram_config").select("bot_username").eq("id", 1).maybeSingle();
  const u = str(data?.bot_username).replace(/^@/, "");
  if (!u) return null;
  const app = str(row["pwa_tg_app_short_name"]).replace(/^\/+|\/+$/g, "");
  return app ? `https://t.me/${u}/${app}?startapp=install` : `https://t.me/${u}?start=install`;
}

/** Appelle l'API Telegram getMe avec un jeton local. */
async function telegramGetMe(token: string) {
  try {
    const res = await fetch("https://api.telegram.org/bot" + token + "/getMe");
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !body || body["ok"] !== true) {
      return { ok: false, error: str(body?.["description"]) || "telegram_" + res.status };
    }
    const r = (body["result"] ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      id: String(r["id"] ?? ""),
      username: str(r["username"]) || null,
      name: str(r["first_name"]) || null,
      can_join_groups: typeof r["can_join_groups"] === "boolean" ? r["can_join_groups"] : null,
      can_read_all_group_messages:
        typeof r["can_read_all_group_messages"] === "boolean" ? r["can_read_all_group_messages"] : null,
      supports_inline_queries:
        typeof r["supports_inline_queries"] === "boolean" ? r["supports_inline_queries"] : null,
      error: null,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "network_error" };
  }
}

/** Renvoie le premier alias de colonne réellement présent dans la ligne lue. */
function pickColumn(row: Record<string, unknown> | null, aliases: string[]): string | null {
  if (!row) return null;
  for (const a of aliases) if (a in row) return a;
  return null;
}

/** 4.118.0 — bots émetteurs d'annonces. */
type TgBot = "main" | "backup" | "announcements";
function tgWhich(v: unknown): TgBot {
  const w = str(v);
  return w === "backup" ? "backup" : w === "announcements" ? "announcements" : "main";
}

const USERNAME_ALIASES = {
  main: ["bot_username", "main_bot_username", "username"],
  backup: ["backup_bot_username", "backup_username", "secondary_bot_username"],
  support: ["support_bot_username", "support_username"],
} as const;

/** Lit un username de bot quel que soit l'alias de colonne (facultatif). */
function readUsername(row: Record<string, unknown> | null, kind: keyof typeof USERNAME_ALIASES) {
  const col = pickColumn(row, [...USERNAME_ALIASES[kind]]);
  return col ? str(row?.[col]) || null : null;
}

/** Métadonnées MASQUÉES envoyées au panel (jamais le jeton en clair). */

async function telegramBotPublicConfig(row: Record<string, unknown> | null) {
  const mask = async (value: unknown) => {
    const plain = await decryptField(value);
    if (!plain) return null;
    return "••••" + plain.slice(-4);
  };
  const token = await tgToken(row?.["bot_token_encrypted"]);
  const backup = await tgToken(row?.["backup_bot_token_encrypted"]);
  const support = await tgToken(row?.["support_bot_token_encrypted"]);
  return {
    connected: Boolean(token),
    bot_username: readUsername(row, "main"),
    bot_name: str(row?.["bot_name"]) || null,
    bot_id: token ? token.split(":")[0] : null,
    token_preview: await mask(row?.["bot_token_encrypted"]),
    has_backup: Boolean(backup),
    backup_preview: await mask(row?.["backup_bot_token_encrypted"]),
    backup_username: readUsername(row, "backup"),
    backup_enabled: Boolean(row?.["backup_bot_enabled"]),
    has_support: Boolean(support),
    support_preview: await mask(row?.["support_bot_token_encrypted"]),
    support_username: readUsername(row, "support"),
    support_enabled: Boolean(row?.["support_bot_enabled"]),

    site_base_url: str(row?.["site_base_url"]) || null,
    admin_chat_id: chatIdStr(row?.["admin_chat_id"]) || null,

    is_connected: Boolean(row?.["is_connected"]),
    updated_at: row?.["updated_at"] ?? null,
  };
}

/* ------------------------------------------------ Webhooks Telegram (auto) */
// Le secret doit rester identique à celui vérifié par les routes
// /api/public/telegram-webhook et /api/public/telegram-support-webhook.
async function tgWebhookSecret(suffix = ""): Promise<string> {
  const base = process.env["SUPABASE_SERVICE_ROLE_KEY"] || "";
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`telegram-webhook:v1:${base}`),
  );
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return suffix ? `${hex.slice(0, 48)}_${suffix}` : hex.slice(0, 56);
}

/** Secret propre à chaque bot (kit 4.56.x) — identique au handler du webhook. */
async function tgBotWebhookSecret(bot: "main" | "backup" | "support"): Promise<string> {
  const key = process.env["AES_ENCRYPTION_KEY"] || "";
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`telegram-webhook:${bot}:${key}`),
  );
  let bin = "";
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}


/**
 * Base publique du site pour les webhooks Telegram.
 * Priorité : origine réelle de la requête entrante (fiable même sur un remix
 * tout neuf) → valeur enregistrée en base → secret NAME_DOMAINE.
 * Aucun repli codé en dur : mieux vaut échouer que déployer un webhook vers
 * une autre boutique.
 */
/** Normalise un domaine ou une URL en origine https sans slash final. */
function tgNormalizeBase(value: unknown): string | null {
  const raw = str(value).trim();
  if (!raw) return null;
  const host = raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0]!.trim();
  if (!host || !host.includes(".")) return null;
  return `https://${host}`;
}

async function tgSiteBaseInfo(
  row: Record<string, unknown> | null,
  override?: unknown,
): Promise<{ base: string | null; detected: string | null; stored: string | null; corrected: boolean }> {
  const { getRequestOrigin } = await import("@/lib/server/site-origin.server");
  const forced = tgNormalizeBase(override);
  const detected = forced ?? getRequestOrigin();
  const stored = tgNormalizeBase(row?.["site_base_url"] ?? row?.["site_url"]);
  const fromEnv = tgNormalizeBase(process.env["NAME_DOMAINE"]);
  const base = forced || detected || stored || fromEnv;
  return { base, detected, stored, corrected: Boolean(detected && stored && detected !== stored) };
}


const TG_MAIN_UPDATES = ["message", "edited_message", "channel_post", "callback_query", "my_chat_member", "chat_member", "pre_checkout_query"];
const TG_SUPPORT_UPDATES = [
  "message", "edited_message", "callback_query", "my_chat_member",
  "business_connection", "business_message", "edited_business_message", "deleted_business_messages",
];

async function tgApi(token: string, method: string, body?: Record<string, unknown>) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: Boolean(data?.["ok"]), data };
  } catch (e) {
    return { ok: false, data: { description: e instanceof Error ? e.message : "network_error" } };
  }
}

type TgHookResult = {
  ok: boolean;
  url?: string;
  error?: string;
  removed?: boolean;
  skipped?: boolean;
  actual_url?: string | null;
  unchanged?: boolean;
};

/** setWebhook tolérant au 429 : attend « retry after N » puis réessaie (3 max). */
async function tgApiWithRetry(token: string, method: string, body: Record<string, unknown>) {
  let res = await tgApi(token, method, body);
  for (let attempt = 0; attempt < 2 && !res.ok; attempt++) {
    const desc = str(res.data?.["description"]);
    const m = /retry after (\d+)/i.exec(desc);
    if (!m) break;
    const wait = Math.min(Number(m[1]) || 1, 30);
    await new Promise((r) => setTimeout(r, wait * 1000));
    res = await tgApi(token, method, body);
  }
  return res;
}

/**
 * (Re)déploie les webhooks Telegram selon l'état courant de `telegram_config`.
 * Les bots absents ou désactivés voient leur webhook supprimé.
 */
async function telegramSyncWebhooks(
  which?: "main" | "backup" | "support",
  siteBaseUrlOverride?: unknown,
): Promise<{
  error?: string;
  webhooks: Record<string, TgHookResult>;
  site_base_url_used?: string;
  site_base_url_corrected?: boolean;
  commands?: Record<string, unknown> | null;
}> {
  let row = await telegramBotRow();
  const { base, detected, stored, corrected } = await tgSiteBaseInfo(row, siteBaseUrlOverride);
  if (!base) return { error: "missing_site_base_url", webhooks: {} };

  // Mémorise le domaine réel : les traitements hors requête (liens du message
  // de bienvenue, notifications) s'appuient ensuite dessus. Depuis 4.64.0 la
  // mémorisation a lieu aussi lors de la toute première création de la ligne.
  if (base !== stored) {
    try {
      const sb = await db();
      const host = base.replace(/^https?:\/\//i, "");
      if (row) {
        await sb
          .from(TELEGRAM_BOT_TABLE)
          .update({ site_base_url: host } as never)
          .eq("id", row["id"] as number);
      } else {
        await sb.from(TELEGRAM_BOT_TABLE).insert({ id: 1, site_base_url: host } as never);
      }
      row = await telegramBotRow();
    } catch {
      /* non bloquant */
    }
  }

  // Une URL DISTINCTE par bot : le handler lit ?bot= pour choisir le token.
  const mainUrl = `${base}/api/public/telegram-webhook?bot=main`;
  const backupUrl = `${base}/api/public/telegram-webhook?bot=backup`;
  const supportUrl = `${base}/api/public/telegram-support-webhook?bot=support`;
  const webhooks: Record<string, TgHookResult> = {};

  const apply = async (
    key: "main" | "backup" | "support",
    token: string | null,
    enabled: boolean,
    url: string,
    updates: string[],
  ) => {
    if (which && which !== key) return;
    if (!token) {
      if (which === key) webhooks[key] = { ok: false, skipped: true, error: "no_token" };
      return;
    }
    if (!enabled) {
      const del = await tgApiWithRetry(token, "deleteWebhook", { drop_pending_updates: false });
      webhooks[key] = { ok: del.ok, removed: true, ...(del.ok ? {} : { error: str(del.data?.["description"]) }) };
      return;
    }

    // Ne pas redéployer un webhook déjà correct.
    const before = await tgApi(token, "getWebhookInfo");
    const beforeRes = before.data?.["result"] as Record<string, unknown> | undefined;
    const currentUrl = str(beforeRes?.["url"]) || null;
    const curUpd = Array.isArray(beforeRes?.["allowed_updates"]) ? (beforeRes!["allowed_updates"] as string[]) : [];
    if (currentUrl === url && updates.every((u) => curUpd.includes(u))) {
      webhooks[key] = { ok: true, url, actual_url: currentUrl, unchanged: true };
      return;
    }

    const set = await tgApiWithRetry(token, "setWebhook", {
      url,
      secret_token: await tgBotWebhookSecret(key),
      allowed_updates: updates,
      drop_pending_updates: true,
    });
    if (!set.ok) {
      webhooks[key] = { ok: false, url, error: str(set.data?.["description"]) || "setWebhook_failed" };
      return;
    }

    // Vérification réelle : Telegram doit rapporter EXACTEMENT l'URL attendue.
    const after = await tgApi(token, "getWebhookInfo");
    const actual = str((after.data?.["result"] as Record<string, unknown> | undefined)?.["url"]) || null;
    webhooks[key] =
      actual === url
        ? { ok: true, url, actual_url: actual }
        : { ok: false, url, actual_url: actual, error: "webhook_url_mismatch" };
  };

  await apply("main", await tgToken(row?.["bot_token_encrypted"]), true, mainUrl, TG_MAIN_UPDATES);
  await apply(
    "backup",
    await tgToken(row?.["backup_bot_token_encrypted"]),
    Boolean(row?.["backup_bot_enabled"]),
    backupUrl,
    TG_MAIN_UPDATES,
  );
  await apply(
    "support",
    await tgToken(row?.["support_bot_token_encrypted"]),
    row?.["support_bot_enabled"] === false ? false : true,
    supportUrl,
    TG_SUPPORT_UPDATES,
  );
  // 4.105.2 — à chaque redéploiement, réécrit la liste des commandes du bot principal
  // (/start, /donation, /install) et supprime les listes par langue qui la masqueraient.
  let commands: Record<string, unknown> | null = null;
  if (!which || which === "main") {
    const mainTok = await tgToken(row?.["bot_token_encrypted"]);
    if (mainTok) {
      const { MAIN_BOT_COMMANDS } = await import("@/lib/telegram-admin/telegram-admin.server");
      const set = await tgApiWithRetry(mainTok, "setMyCommands", { commands: MAIN_BOT_COMMANDS });
      for (const language_code of ["fr", "en"]) {
        await tgApi(mainTok, "deleteMyCommands", { language_code }).catch(() => null);
      }
      commands = set.ok
        ? { ok: true, commands: MAIN_BOT_COMMANDS.map((c) => `/${c.command}`) }
        : { ok: false, error: str(set.data?.["description"]) || "setMyCommands_failed" };
    }
  }

  return { webhooks, commands, site_base_url_used: base, site_base_url_corrected: corrected };
}


/* --------------------------------- Bot Telegram (messages d'accueil) */
// Table réelle de CETTE installation (ligne unique) + table des groupes/canaux.
const TELEGRAM_WELCOME_TABLE = "telegram_welcome";
const TELEGRAM_CHANNEL_TABLES = ["telegram_groups"];
// Canaux & groupes : tables réelles de CETTE installation.
const TELEGRAM_CHATS_TABLE = "telegram_groups";
const TELEGRAM_ARCHIVE_FLAG_TABLE = "telegram_chat_archives";
const TELEGRAM_ARCHIVE_TABLE = "telegram_archived_messages";

/* -------------------------------- Bot Telegram (annonces / diffusion) */
// Tables réelles de CETTE installation : brouillons chiffrés + historique.
const TELEGRAM_BROADCAST_DRAFTS_TABLE = "telegram_announce_templates";
const TELEGRAM_BROADCAST_HISTORY_TABLE = "telegram_broadcast_jobs";
// Tables possibles des comptes Telegram (destinataires des annonces).
// Ici la vraie table est "telegram_interactions" (une ligne par compte ayant
// démarré le bot) : on essaie chaque nom jusqu'à en trouver une peuplée.
const TELEGRAM_USERS_TABLES = [
  "telegram_interactions",
  "telegram_users",
  "telegram_bot_users",
  "telegram_subscribers",
];

/**
 * Charge et FUSIONNE toutes les sources Telegram disponibles (kit 4.15.3) :
 * on ne s'arrête plus à la première table peuplée, certaines installations
 * conservent une ancienne table partielle à côté de telegram_interactions.
 */
async function telegramAudienceRows(): Promise<Record<string, unknown>[]> {
  // 4.116.0 : lecture paginée — l'API renvoie au plus 1 000 lignes par appel.
  const supabase = (await db()) as any;
  const rows: Record<string, unknown>[] = [];
  const PAGE = 1000;
  for (const table of TELEGRAM_USERS_TABLES) {
    for (let from = 0; from < 200_000; from += PAGE) {
      let q = supabase.from(table).select("*");
      if (table === "telegram_interactions") q = q.order("chat_id", { ascending: true });
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error || !data?.length) break;
      rows.push(...(data as Record<string, unknown>[]));
      if (data.length < PAGE) break;
    }
  }
  return rows;
}

/** 4.116.0 : bots démarrés par la ligne ; sans marque = bot principal. */
function telegramRowBots(row: Record<string, unknown>): Set<TgBot> {
  const s = new Set<TgBot>();
  if (row["used_announcements_bot"] === true) s.add("announcements");
  if (row["used_main_bot"] === true) s.add("main");
  if (row["used_backup_bot"] === true) s.add("backup");
  const raw = str(row["bot_kind"] ?? row["bot"] ?? row["bot_type"] ?? row["bot_source"]).toLowerCase();
  if (raw.includes("backup") || raw.includes("secours")) s.add("backup");
  if (raw.includes("main") || raw.includes("principal")) s.add("main");
  if (raw.includes("announcement") || raw.includes("annonce")) s.add("announcements");
  if (s.size === 0) s.add("main");
  return s;
}

async function telegramAudienceChatIds(which?: TgBot): Promise<string[]> {
  const seen = new Set<string>();
  const rows = await telegramAudienceRows();
  for (const row of rows) {
    const chatId = telegramChatIdOf(row);
    if (!chatId || chatId.startsWith("-") || seen.has(chatId)) continue;
    if (!telegramUserIsActive(row)) continue;
    if (which && !telegramRowBots(row).has(which)) continue;
    seen.add(chatId);
  }
  return [...seen].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
}

// --- 4.104.1 / 4.105.0 : joignabilité silencieuse par lots -----------------
const REACH_TABLE = "telegram_reachability_jobs";

async function telegramReachabilityJob(id: string): Promise<Record<string, unknown> | null> {
  if (!id) return null;
  const supabase = await db();
  const { data } = await (supabase as any).from(REACH_TABLE).select("*").eq("id", id).maybeSingle();
  return (data as Record<string, unknown>) ?? null;
}

function reachPublic(row: Record<string, unknown>, duplicate: boolean) {
  const total = Number(row["total"] ?? 0);
  const tested = Number(row["tested"] ?? 0);
  return {
    job_id: String(row["id"]),
    bot: String(row["bot"] ?? "main"),
    status: String(row["status"] ?? "running"),
    total,
    tested,
    reachable: Number(row["reachable"] ?? 0),
    unreachable: Number(row["unreachable"] ?? 0),
    remaining: Math.max(0, total - tested),
    done: row["status"] === "done",
    error: (row["error"] as string | null) ?? null,
    duplicate,
  };
}

/**
 * Lot borné à ~7 s, 12 requêtes parallèles, via sendChatAction "typing"
 * (aucun message ni notification). Un 429 n'est jamais compté injoignable :
 * le lot s'arrête et reprend au même endroit.
 */
async function telegramReachabilityBatch(which: TgBot, offset: number, limit: number) {
  const all = await telegramAudienceChatIds(which);
  const slice = all.slice(offset, offset + limit);
  const deadline = Date.now() + 7000;
  let tested = 0, reachable = 0, unreachable = 0;
  let i = 0;
  while (i < slice.length && Date.now() < deadline) {
    const chunk = slice.slice(i, i + 12);
    const res = await Promise.all(
      chunk.map((chatId) => telegramApi("sendChatAction", { chat_id: chatId, action: "typing" }, which).catch(() => null)),
    );
    let rateLimited = false;
    const okIds: string[] = [];
    const koIds: string[] = [];
    for (let k = 0; k < res.length; k++) {
      const r = (res as any[])[k];
      if (r?.ok) { reachable++; tested++; okIds.push(chunk[k]); continue; }
      if (!r || Number(r?.error_code) === 429) { rateLimited = true; break; }
      unreachable++; tested++; koIds.push(chunk[k]);
    }
    // 4.116.0 : met à jour la marque du bot testé (réponses définitives seulement).
    const col = which === "backup" ? "used_backup_bot" : which === "announcements" ? "used_announcements_bot" : "used_main_bot";
    try {
      const sb = (await db()) as any;
      if (okIds.length) await sb.from("telegram_interactions").update({ [col]: true }).in("chat_id", okIds.map(Number));
    } catch { /* table absente : ignoré */ }
    if (rateLimited) break;
    i += chunk.length;
  }
  return { total: all.length, tested, reachable, unreachable };
}


/**
 * Identifiant de conversation d'un compte Telegram, quel que soit le nom ni le
 * type de la colonne (kit 4.15.7 : les colonnes bigint sont renvoyées comme
 * nombre ou bigint, ce que pickStr ignorait — d'où une audience à 0).
 */
function telegramChatIdOf(row: Record<string, unknown>): string {
  const keys = [
    "chat_id",
    "chatId",
    "telegram_chat_id",
    "telegramChatId",
    "telegram_user_id",
    "telegramUserId",
    "telegram_id",
    "tg_chat_id",
    "tg_id",
    "from_id",
    "fromId",
  ];
  let value = "";
  for (const key of keys) {
    const raw = row[key];
    if (typeof raw === "string" && raw.trim()) {
      value = raw.trim();
      break;
    }
    if (typeof raw === "number" && Number.isFinite(raw)) {
      value = String(Math.trunc(raw));
      break;
    }
    if (typeof raw === "bigint") {
      value = String(raw);
      break;
    }
  }
  // Un chat_id Telegram est toujours numérique : on ignore les UUID internes.
  // 4.104.0 : conversations privées uniquement (chat_id positif).
  return /^\d{5,}$/.test(value) ? value : "";
}


/** Un compte est "actif" s'il n'est ni banni, ni bloqué, ni parti. */
function telegramUserIsActive(row: Record<string, unknown>): boolean {
  if (row["is_banned"] === true || row["is_blocked"] === true) return false;
  if (row["blocked_bot"] === true || row["has_blocked"] === true) return false;
  if (row["is_active"] === false) return false;
  const status = str(row["status"]).toLowerCase();
  return !(status === "blocked" || status === "left" || status === "kicked");
}

/** Compte rattaché au bot de secours. */
function telegramUserIsBackup(row: Record<string, unknown>): boolean {
  return telegramUserBotKind(row) === "backup";
}

/**
 * Bot qui a démarré ce compte (kit 4.17.0) : colonne bot_kind / bot / bot_type,
 * avec repli "main" quand l'installation ne trace pas l'origine.
 */
function telegramUserBotKind(row: Record<string, unknown>): "main" | "backup" {
  return telegramBotKindOf(row) ?? "main";
}

/** 4.104.0 — bot d'origine réel, ou null si le compte n'en trace aucun. */
function telegramBotKindOf(row: Record<string, unknown>): "main" | "backup" | null {
  if (row["used_backup_bot"] === true) return "backup";
  const raw = str(row["bot_kind"] ?? row["bot"] ?? row["bot_type"] ?? row["bot_source"]).toLowerCase();
  if (raw.includes("backup") || raw.includes("secours")) return "backup";
  if (raw.includes("main") || raw.includes("principal")) return "main";
  if (row["used_main_bot"] === true) return "main";
  return null;
}



/** Médias normalisés (url + type) pour la diffusion. */
function telegramBroadcastMedia(raw: unknown): { url: string; type: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 9)
    .map((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      const url = typeof entry === "string" ? entry : str(item["url"]);
      const type =
        str(item["type"]) === "video" || /\.(mp4|webm|mov|m4v|ogv|mkv)(\?|$)/i.test(url)
          ? "video"
          : "photo";
      return { url, type };
    })
    .filter((m) => m.url);
}

/** Types de boutons qui doivent ouvrir la Mini App et non un lien externe. */
const TELEGRAM_MINIAPP_TYPES = new Set(["miniapp", "mini_app", "mini-app", "webapp", "web_app", "web-app", "app"]);

/**
 * Clavier inline (lignes) construit depuis les boutons du panel.
 * Un bouton Mini App reste une Mini App dès que l'URL finale est en https,
 * sans dépendre de `site_base_url` (qui peut être vide côté config bot).
 */
function telegramBroadcastKeyboard(raw: unknown, origin: string, replyPrefix = "") {
  if (!Array.isArray(raw)) return [] as Record<string, unknown>[][];
  const base = origin.replace(/\/$/, "");
  const rows: Record<string, unknown>[][] = [[], [], []];
  raw.slice(0, 8).forEach((entry, index) => {
    const b = (entry ?? {}) as Record<string, unknown>;
    const label = pickStr(b, ["label", "text", "title"]).slice(0, 64);
    if (!label) return;
    const kind = pickStr(b, ["type", "mode", "kind"]).toLowerCase();
    const rowIndex = Math.min(3, Math.max(1, num(b["row"], 1))) - 1;
    // 4.123.0 — bouton grisé (Bot API 10.3) et bouton « réponse privée » (éphémère).
    if (kind === "disabled" || b["disabled"] === true) {
      rows[rowIndex]!.push({ text: label, disabled: {} });
      return;
    }
    if (kind === "reply") {
      rows[rowIndex]!.push(replyPrefix ? { text: label, callback_data: `${replyPrefix}:${index}` } : { text: label, disabled: {} });
      return;
    }
    const target = pickStr(b, ["url", "link", "value", "href", "slug"]);
    if (!target) return;
    const absolute = /^https?:\/\//i.test(target) ? target : base + target;
    if (!/^https?:\/\//i.test(absolute)) return;
    const wantsMiniApp = TELEGRAM_MINIAPP_TYPES.has(kind) || b["web_app"] === true || b["miniapp"] === true;
    rows[rowIndex]!.push(
      wantsMiniApp && /^https:\/\//i.test(absolute)
        ? { text: label, web_app: { url: absolute } }
        : { text: label, url: absolute },
    );
  });
  return rows.filter((r: any) => r.length > 0);
}

type TgRichSpec = { html: string; fallback: string; fallbackMedia: { url: string; type: string }[]; fallbackKeyboard: Record<string, unknown>[][] };

/** 4.123.0 — prépare un message enrichi à partir du payload (null si format classique). */
async function telegramRichSpec(
  payload: Record<string, unknown>,
  ctx: { inGroup: boolean; origin: string; replyPrefix?: string },
): Promise<TgRichSpec | null> {
  if (str(payload["format"]) !== "rich") return null;
  const R = await import("@/lib/telegram-rich.server");
  const { blocks } = R.richNormalize(payload["rich_blocks"]);
  if (!blocks.length) return null;
  const html = R.richToHtml(blocks, ctx);
  let kb = telegramBroadcastKeyboard(R.richFallbackButtons(blocks), ctx.origin, ctx.replyPrefix ?? "");
  if (ctx.inGroup) kb = kb.map((row) => row.map((b: any) => (b.web_app ? { text: b.text, url: b.web_app.url } : b)));
  return { html, fallback: R.richFallbackText(blocks), fallbackMedia: R.richFallbackMedia(blocks), fallbackKeyboard: kb };
}

/** Envoi enrichi avec repli automatique sur le format classique si Telegram refuse. */
async function telegramRichDeliver(chatId: string, spec: TgRichSpec, which: TgBot) {
  const res = await telegramApi("sendRichMessage", { chat_id: chatId, rich_message: { html: spec.html } }, which, { autoRetry: false });
  if (res.ok || (res as any).retry_after > 0 || telegramIsBlockedError(res.error, (res as any).status)) return res;
  const fb = await telegramBroadcastDeliver(chatId, spec.fallback, spec.fallbackMedia, spec.fallbackKeyboard, which);
  return Object.assign(fb, { rich_fallback: true, rich_error: res.error ?? null });
}

/** Envoi d'une annonce à UN destinataire (texte, média unique ou album). */
async function telegramBroadcastDeliver(
  chatId: string,
  message: string,
  media: { url: string; type: string }[],
  keyboard: Record<string, unknown>[][],
  which: TgBot = "main",
) {
  const markup = keyboard.length ? { reply_markup: { inline_keyboard: keyboard } } : {};

  if (media.length === 0) {
    return await telegramApi("sendMessage", {
      chat_id: chatId,
      text: message,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...markup,
    }, which, { autoRetry: false });
  }

  const sendSingle = (m: { url: string; type: string }, caption: string, withMarkup: boolean) =>
    telegramApi(m.type === "video" ? "sendVideo" : "sendPhoto", {
      chat_id: chatId,
      [m.type === "video" ? "video" : "photo"]: m.url,
      ...(caption ? { caption: caption.slice(0, 1024), parse_mode: "HTML" } : {}),
      ...(withMarkup ? markup : {}),
    }, which, { autoRetry: false });

  if (media.length === 1) {
    return await sendSingle(media[0]!, message, true);
  }

  // Album : la légende ne peut porter ni le texte long ni les boutons.
  // Sans texte restant, on attache les boutons au premier média envoyé seul.
  const inlineCaption = message.length <= 1024 && keyboard.length === 0 ? message : "";
  const needsFollowUp = message.length > 0 && !inlineCaption;

  if (keyboard.length && !needsFollowUp) {
    const first = await sendSingle(media[0]!, "", true);
    if (!first.ok) return first;
    return await telegramApi("sendMediaGroup", {
      chat_id: chatId,
      media: media.slice(1).map((m) => ({ type: m.type === "video" ? "video" : "photo", media: m.url })),
    }, which);
  }

  const group = await telegramApi("sendMediaGroup", {
    chat_id: chatId,
    media: media.map((m, index) => ({
      type: m.type === "video" ? "video" : "photo",
      media: m.url,
      ...(index === 0 && inlineCaption ? { caption: inlineCaption, parse_mode: "HTML" } : {}),
    })),
  }, which, { autoRetry: false });
  if (!group.ok) return group;

  if (needsFollowUp) {
    return await telegramApi("sendMessage", {
      chat_id: chatId,
      text: message,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...markup,
    }, which);
  }
  return group;
}

/** Clé d'idempotence d'une diffusion (contenu + bot). */
async function telegramBroadcastKey(payload: Record<string, unknown>): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 48);
}

/** Ligne d'historique -> réponse envoyée au panel. */
function telegramBroadcastPublic(
  job: Record<string, unknown>,
  duplicate = false,
  reason: "already_running" | "same_request" | null = null,
) {
  return {
    job_id: str(job["id"]),
    status: str(job["status"]) || "running",
    total: num(job["total"], 0),
    sent: num(job["sent"], 0),
    failed: num(job["failed"], 0),
    blocked: num(job["blocked"], 0),
    remaining: Math.max(0, num(job["total"], 0) - num(job["sent"], 0) - num(job["failed"], 0)),
    error: job["error"] ?? null,
    sender_username: job["sender_username"] ?? null,
    duplicate,
    reason: duplicate ? reason : null,
  };
}

/** 4.101.1 — un job "running" sans progrès depuis 3 min est figé. */
const TELEGRAM_BROADCAST_STALE_MS = 3 * 60_000;

/**
 * 4.101.1 — renvoie le job réellement en cours pour ce bot. Les jobs figés
 * (aucun progrès depuis 3 min) passent en "interrupted" et ne bloquent plus.
 */
async function telegramBroadcastLiveJob(
  which: TgBot,
): Promise<{ live: Record<string, unknown> | null; stalled: number }> {
  const supabase = await db();
  const { data: rows } = await supabase
    .from(TELEGRAM_BROADCAST_HISTORY_TABLE)
    .select("*")
    .eq("status", "running")
    .order("created_at", { ascending: false })
    .limit(20);
  let live: Record<string, unknown> | null = null;
  let stalled = 0;
  for (const r of (rows ?? []) as Record<string, unknown>[]) {
    if (tgWhich(r["bot_target"]) !== which) continue;
    const last = Date.parse(str(r["updated_at"]) || str(r["created_at"])) || 0;
    if (Date.now() - last > TELEGRAM_BROADCAST_STALE_MS) {
      const now = new Date().toISOString();
      await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
        .update({ status: "interrupted", error: "stalled", finished_at: now, updated_at: now, locked_until: null })
        .eq("id", str(r["id"]))
        .eq("status", "running");
      stalled += 1;
      continue;
    }
    if (!live) live = r;
  }
  return { live, stalled };
}

async function telegramBroadcastJob(id: string): Promise<Record<string, unknown> | null> {
  if (!id) return null;
  const supabase = await db();
  const { data } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

const TELEGRAM_BROADCAST_BATCH_MS = 12_000;

/** Destinataires figés du job (colonne targets, repli payload.targets). */
function telegramBroadcastTargets(job: Record<string, unknown>): string[] {
  const payload = (job["payload"] ?? {}) as Record<string, unknown>;
  const raw = Array.isArray(job["targets"]) ? job["targets"] : Array.isArray(payload["targets"]) ? payload["targets"] : [];
  return (raw as unknown[]).map((t) => String(t)).filter(Boolean);
}

/** Erreur Telegram signifiant un compte injoignable définitivement. */
function telegramIsBlockedError(error: string | null | undefined, status?: number): boolean {
  const e = String(error ?? "").toLowerCase();
  return (
    status === 403 ||
    e.includes("blocked by the user") ||
    e.includes("user is deactivated") ||
    e.includes("chat not found") ||
    e.includes("bot was kicked") ||
    e.includes("forbidden")
  );
}

/** Marque un compte inactif (best-effort, colonnes/tables absentes ignorées). */
async function telegramMarkInactive(chatId: string) {
  const supabase = (await db()) as any;
  for (const table of TELEGRAM_USERS_TABLES) {
    for (const column of ["chat_id", "telegram_chat_id", "telegram_id"]) {
      try {
        await supabase.from(table).update({ is_active: false }).eq(column, chatId);
      } catch {
        /* colonne ou table absente */
      }
    }
  }
}

/**
 * 4.100.0 : traite UN lot (~12 s) du job, sans verrou ni bail. Appelé par
 * "resume" (piloté par le serveur du panel). L'avancement est enregistré tous
 * les 10 envois et à la fin ; une écriture en échec est remontée.
 */
async function telegramBroadcastRun(job: Record<string, unknown>) {
  const supabase = await db();
  const started = Date.now();
  const jobId = str(job["id"]);
  const payload = (job["payload"] ?? {}) as Record<string, unknown>;
  const botRow = (await telegramBotRow()) ?? {};
  const which: TgBot = tgWhich(job["bot_target"] ?? payload["bot"]);
  const message = str(payload["message"] ?? job["message_text"]);
  const media = telegramBroadcastMedia(payload["media"]);
  const keyboard = telegramBroadcastKeyboard(payload["buttons"] ?? job["buttons"], str(botRow["site_base_url"]));
  const rich = await telegramRichSpec(payload, { inGroup: false, origin: str(botRow["site_base_url"]) });
  const targets = telegramBroadcastTargets(job);

  let sent = num(job["sent"], 0);
  let failed = num(job["failed"], 0);
  let blocked = num(job["blocked"], 0);
  let lastError: string | null = (job["error"] as string | null) ?? null;
  let processed = 0;

  const save = async (done: boolean) => {
    const hard = failed - blocked;
    const status = !done ? "running" : hard <= 0 ? "sent" : sent === 0 ? "failed" : "partial";
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = {
      sent,
      failed,
      blocked,
      cursor_index: sent + failed,
      status,
      error: lastError,
      updated_at: now,
      ...(done ? { finished_at: now, locked_until: null } : {}),
    };
    // Ne jamais écraser une annulation survenue pendant le lot.
    const { error } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
      .update(patch)
      .eq("id", jobId)
      .eq("status", "running");
    if (error) throw new Error("broadcast_progress_write_failed: " + error.message);
    return patch;
  };

  // 4.104.0 : le jeton doit correspondre au bot choisi avant tout envoi.
  const me = await telegramApi("getMe", {}, which);
  const expectedUser = str(botRow[which === "backup" ? "backup_bot_username" : which === "announcements" ? "announcements_username" : "bot_username"]).replace(/^@/, "").toLowerCase();
  const senderUser = str(me.result?.["username"]);
  if (!me.ok || (expectedUser && senderUser.toLowerCase() !== expectedUser)) {
    const now = new Date().toISOString();
    const fail = { status: "failed", error: "sender_mismatch", sender_username: senderUser || null, finished_at: now, updated_at: now, locked_until: null };
    await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any).update(fail).eq("id", jobId);
    return { ...telegramBroadcastPublic({ ...job, ...fail }), sender_username: senderUser || null, last_batch: { processed: 0, ms: Date.now() - started } };
  }
  await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any).update({ sender_username: senderUser }).eq("id", jobId);

  let patch: Record<string, unknown> = {};
  while (sent + failed < targets.length && Date.now() - started < TELEGRAM_BROADCAST_BATCH_MS) {
    const chatId = targets[sent + failed]!;
    const res = rich
      ? await telegramRichDeliver(chatId, rich, which)
      : await telegramBroadcastDeliver(chatId, message, media, keyboard, which);
    if (!res.ok && (res as any).retry_after > 0) {
      // 429 : on attend puis on retente le MÊME destinataire (jamais un échec).
      await new Promise((r) => setTimeout(r, ((res as any).retry_after + 0.5) * 1000));
      continue;
    }
    processed += 1;
    const r0 = Array.isArray(res.result) ? res.result[0] : res.result;
    if (res.ok && r0?.["message_id"]) sent += 1;
    else {
      failed += 1;
      if (telegramIsBlockedError(res.error, (res as any).status)) {
        blocked += 1;
        await telegramMarkInactive(chatId);
      } else {
        lastError = res.ok ? "no_message_id" : res.error ?? lastError;
      }
    }
    if (processed % 10 === 0) patch = await save(false);
    await new Promise((r) => setTimeout(r, 30));
  }

  const done = sent + failed >= targets.length;
  patch = await save(done);
  if (!done && processed === 0 && !lastError) lastError = "no_message_processed";
  return {
    ...telegramBroadcastPublic({ ...job, ...patch, total: targets.length }),
    sender_username: senderUser,
    last_batch: { processed, ms: Date.now() - started },
  };
}

/** chat_id peut être numérique en base : on renvoie toujours une chaîne. */
const chatIdStr = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** Jeton déchiffré mis en cache 30 s (pas de déchiffrement à chaque message). */
const telegramTokenCache = new Map<string, { token: string | null; at: number }>();
async function telegramCachedToken(which: TgBot): Promise<string | null> {
  const hit = telegramTokenCache.get(which);
  if (hit && Date.now() - hit.at < 30_000) return hit.token;
  const row = await telegramBotRow();
  const token =
    which === "backup"
      ? await tgToken(row?.["backup_bot_token_encrypted"])
      : which === "announcements"
        ? await tgToken(row?.["announcements_token"])
        : await tgToken(row?.["bot_token_encrypted"]);
  telegramTokenCache.set(which, { token: token || null, at: Date.now() });
  return token || null;
}

/**
 * Appel générique à l'API Telegram avec le jeton local (jamais exporté).
 * Délai maximal 10 s. Bot "backup" = jeton de secours uniquement.
 * Sur 429, renvoie `retry_after` (la diffusion retente elle-même le même
 * destinataire) ; hors diffusion, une seule nouvelle tentative automatique.
 */
async function telegramApi(
  method: string,
  params: Record<string, unknown>,
  which: TgBot = "main",
  opts: { autoRetry?: boolean } = { autoRetry: true },
): Promise<{ ok: boolean; error: string | null; result: any; status?: number; retry_after?: number }> {
  const token = await telegramCachedToken(which);
  if (!token) return { ok: false, error: which === "backup" ? "no_backup_token" : which === "announcements" ? "announcements_bot_not_configured" : "no_token", result: null };
  try {
    const res = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as Record<string, any> | null;
    if (!res.ok || !body || body["ok"] !== true) {
      const retryAfter = Number(body?.["parameters"]?.["retry_after"] ?? 0);
      if (res.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) {
        if (opts.autoRetry && retryAfter <= 60) {
          await new Promise((resolve) => setTimeout(resolve, (retryAfter + 1) * 1000));
          return await telegramApi(method, params, which, { autoRetry: false });
        }
        return { ok: false, error: "rate_limited", result: null, status: 429, retry_after: retryAfter };
      }
      return { ok: false, error: str(body?.["description"]) || "telegram_" + res.status, result: null, status: res.status };
    }
    return { ok: true, error: null, result: body["result"], status: res.status };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "network_error", result: null };
  }
}

/** Ligne brute -> fiche canal envoyée au panel. */
function telegramChatPublic(
  row: Record<string, unknown>,
  extras?: { archiveEnabled?: boolean; archivedMessages?: number },
) {
  const chatId = chatIdStr(row["chat_id"]);
  const leftAt = str(row["left_at"]) || null;
  const status = str(row["bot_status"]) || (leftAt ? "left" : "unknown");
  const count = Number(row["member_count"]);
  return {
    chat_id: chatId,
    title: str(row["title"]) || chatId,
    username: str(row["username"]) || null,
    type: str(row["chat_type"]) || "channel",
    bot_status: status,
    is_active: !leftAt && status !== "left" && status !== "kicked",
    members_count: Number.isFinite(count) ? count : null,
    detected_at: str(row["first_seen_at"]) || null,
    last_activity_at: str(row["last_seen_at"]) || null,
    left_at: leftAt,
    archive_enabled: extras?.archiveEnabled ?? false,
    archived_messages: extras?.archivedMessages ?? 0,
  };
}

/** Drapeaux d'archivage (table dédiée) indexés par chat_id. */
async function telegramArchiveFlags(): Promise<Map<string, boolean>> {
  const supabase = await db();
  const { data } = await supabase.from(TELEGRAM_ARCHIVE_FLAG_TABLE).select("chat_id, is_enabled").limit(1000);
  const map = new Map<string, boolean>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    map.set(chatIdStr(row["chat_id"]), Boolean(row["is_enabled"]));
  }
  return map;
}

/** Nombre de messages archivés par canal. */
async function telegramArchiveCounts(): Promise<Map<string, number>> {
  const supabase = await db();
  const { data } = await supabase.from(TELEGRAM_ARCHIVE_TABLE).select("chat_id").limit(20000);
  const map = new Map<string, number>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const key = chatIdStr(row["chat_id"]);
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return map;
}


// Types canoniques réellement lus par le webhook de CETTE installation.
const TELEGRAM_BUTTON_TYPES = ["link", "miniapp", "invite", "referral", "review", "bot"];

// Les installations existantes nomment les types de boutons de façons très
// variées (français, anglais, formats Telegram bruts). On les ramène tous vers
// les types du bot SANS jamais perdre la configuration d'origine.
const TELEGRAM_BUTTON_TYPE_ALIASES: Record<string, string> = {
  link: "link", url: "link", lien: "link", external: "link", external_link: "link", href: "link",
  miniapp: "miniapp", mini_app: "miniapp", "mini-app": "miniapp", web_app: "miniapp", webapp: "miniapp",
  app: "miniapp", site: "miniapp", page: "miniapp", internal: "miniapp", shop: "miniapp", boutique: "miniapp",
  invite: "invite", invitations: "invite", invitation: "invite", invites: "invite",
  invite_link: "invite", join: "invite", rejoindre: "invite", channels: "invite",
  channel: "invite", canal: "invite", canaux: "invite", groups: "invite",
  group: "invite", groupe: "invite", groupes: "invite", chats: "invite",
  referral: "referral", referrals: "referral", referral_link: "referral", parrainage: "referral",
  ref: "referral", sponsor: "referral", sponsorship: "referral", affiliate: "referral", affiliation: "referral",
  review: "review", reviews: "review", avis: "review", note: "review", rating: "review",
  bot: "bot", bots: "bot", other_bot: "bot", secondary_bot: "bot", backup_bot: "bot", support_bot: "bot",
};

/** Type renvoyé au panel distant (qui parle « invitations »). */
function telegramButtonTypeOut(type: string): string {
  return type === "invite" ? "invitations" : type;
}


/** Première valeur non vide parmi plusieurs noms de clé possibles. */
function pickStr(row: Record<string, unknown> | null | undefined, keys: string[]): string {
  for (const key of keys) {
    const value = str(row?.[key]);
    if (value) return value;
  }
  return "";
}

/** Extrait une URL même quand elle est imbriquée (web_app: { url }). */
function telegramButtonUrl(b: Record<string, unknown>): string {
  const direct = pickStr(b, [
    "url", "link", "value", "target", "href", "slug", "web_app_url", "miniapp_url",
    "page", "path", "bot_url", "bot_link", "referral_url",
  ]);
  if (direct) return direct;
  for (const key of ["web_app", "webapp", "mini_app", "miniapp", "login_url"]) {
    const nested = b[key];
    if (nested && typeof nested === "object") {
      const url = pickStr(nested as Record<string, unknown>, ["url", "link", "href"]);
      if (url) return url;
    }
    if (typeof nested === "string" && nested.trim()) return nested.trim();
  }
  return "";
}

/** Cibles (canaux, groupes, bots) quelle que soit la forme de stockage. */
function telegramButtonTargets(b: Record<string, unknown>): string[] {
  const out: string[] = [];
  const keys = [
    "targets", "channels", "channel_ids", "chat_ids", "chats", "groups", "group_ids",
    "bots", "bot_ids", "invite_channels", "required_channels", "selected_channels", "ids",
  ];
  for (const key of keys) {
    const value = b[key];
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (entry && typeof entry === "object") {
          const id = pickStr(entry as Record<string, unknown>, [
            "chat_id", "chatId", "id", "channel_id", "username", "value",
          ]);
          if (id) out.push(id);
        } else {
          const id = str(entry);
          if (id) out.push(id);
        }
      }
    } else if (typeof value === "string" && value.trim()) {
      out.push(...value.split(/[,;\s]+/).filter(Boolean));
    }
  }
  const single = pickStr(b, ["chat_id", "channel_id", "channel", "group_id", "bot_id"]);
  if (single) out.push(single);
  return Array.from(new Set(out)).slice(0, 30);
}

/** Normalise une cible de bot vers "main" ou "backup" (4.66.0). */
function telegramBotKind(value: unknown): "main" | "backup" | null {
  const v = str(value).toLowerCase().trim();
  if (!v) return null;
  if (["backup", "secours", "secondary", "second", "backup_bot", "bot_backup"].includes(v)) return "backup";
  if (["main", "principal", "primary", "first", "main_bot", "bot_main"].includes(v)) return "main";
  return null;
}

/** Cible de bot portée par un bouton, quel que soit l'alias utilisé (4.66.0). */
function telegramButtonBotKind(b: Record<string, unknown>): "main" | "backup" | null {
  for (const key of ["bot_kind", "bot_key", "which", "target_bot", "botTarget", "bot"]) {
    const k = telegramBotKind(b[key]);
    if (k) return k;
  }
  // `kind` sert aussi d'alias de type : on ne l'interprète que s'il désigne un bot.
  const fromKind = telegramBotKind(b["kind"]);
  return fromKind;
}

/**
 * Nettoyage des boutons du clavier avant stockage (jsonb).
 * Le format écrit est celui que le bot lit réellement (`text`, `type` canonique,
 * `invite_chat_ids` numériques), doublé des champs attendus par le panel
 * distant (`label`, `targets`) pour rester compatible des deux côtés.
 */
const TG_STYLE_ALIASES: Record<string, string> = {
  primary: "primary", blue: "primary", bleu: "primary",
  success: "success", green: "success", vert: "success",
  danger: "danger", red: "danger", rouge: "danger",
};
function telegramButtonStyleFields(b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if ("style" in b || "color" in b) out["style"] = TG_STYLE_ALIASES[str(b["style"] ?? b["color"]).toLowerCase().trim()] ?? "";
  if ("icon_custom_emoji_id" in b || "emoji_id" in b) {
    out["icon_custom_emoji_id"] = str(b["icon_custom_emoji_id"] ?? b["emoji_id"]).match(/\d{5,}/)?.[0] ?? "";
  }
  return out;
}

function telegramNormalizeButtons(raw: unknown[]): Record<string, unknown>[] {
  const known = new Set([
    "id", "label", "type", "url", "row", "targets", "text", "title", "name", "caption",
    "kind", "action", "link", "value", "target", "href", "slug", "web_app_url",
    "invite_chat_ids", "bot_kind", "bot_key", "which", "target_bot",
  ]);

  return raw.slice(0, 20).map((entry, index) => {
    const b = (entry ?? {}) as Record<string, unknown>;
    const rawType = str(b["type"] ?? b["kind"] ?? b["action"] ?? b["mode"]).toLowerCase().trim();
    const targets = telegramButtonTargets(b);
    const url = telegramButtonUrl(b);
    let type = TELEGRAM_BUTTON_TYPES.includes(rawType)
      ? rawType
      : (TELEGRAM_BUTTON_TYPE_ALIASES[rawType] ?? "");
    if (!type) {
      // Type inconnu ou absent : on déduit à partir du contenu réel du bouton.
      if (b["web_app"] || b["webapp"] || b["mini_app"]) type = "miniapp";
      else if (b["referral"] === true || /parrain|referral/i.test(url)) type = "referral";
      else if (targets.length > 0) type = "invite";
      else if (/^\{[a-z_]+\}$/i.test(url) || (url && !/^https?:\/\//i.test(url))) type = "miniapp";
      else type = "link";
    }
    const rowValue = Number(b["row"] ?? b["line"] ?? b["row_index"]);
    // On conserve les champs d'origine non gérés par le panel pour ne rien perdre.
    const extras: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(b)) {
      if (!known.has(key) && value !== undefined) extras[key] = value;
    }
    // Les identifiants d'invitation doivent être numériques pour le webhook.
    const existingIds = Array.isArray(b["invite_chat_ids"]) ? (b["invite_chat_ids"] as unknown[]) : [];
    const inviteChatIds = Array.from(
      new Set(
        [...existingIds, ...targets]
          .map((v) => Number(str(v)))
          .filter((v) => Number.isFinite(v) && v !== 0),
      ),
    ).slice(0, 30);
    const label = pickStr(b, ["label", "text", "title", "name", "caption"]).slice(0, 64);
    // 4.66.0 : une cible « secours » ne doit jamais retomber sur le bot principal.
    const botKind = telegramButtonBotKind(b);
    if (botKind && !TELEGRAM_BUTTON_TYPES.includes(type)) type = "bot";
    return {
      ...extras,
      id: str(b["id"]) || "btn_" + index,
      // `text` = format bot, `label` = format panel : on écrit les deux.
      text: label,
      label,
      type,
      url: url.slice(0, 500),
      row: Number.isFinite(rowValue) ? Math.min(8, Math.max(0, Math.round(rowValue))) : index,
      targets: inviteChatIds.length > 0 ? inviteChatIds.map((v) => String(v)) : targets,
      invite_chat_ids: inviteChatIds,
      ...telegramButtonStyleFields(b),
      ...(type === "bot" || botKind ? { bot_kind: botKind ?? "main", bot_key: botKind ?? "main" } : {}),
    };

  });
}

/** Boutons stockés -> format attendu par le panel distant. */
function telegramButtonsOut(buttons: Record<string, unknown>[]): Record<string, unknown>[] {
  return buttons.map((b) => ({
    ...b,
    label: str(b["label"]) || str(b["text"]),
    text: str(b["text"]) || str(b["label"]),
    type: telegramButtonTypeOut(str(b["type"])),
  }));
}


/**
 * Lit un clavier de boutons quelle que soit sa forme :
 * tableau simple, JSON en texte, ou clavier Telegram en lignes ([[btn],[btn]]).
 */
function telegramReadButtons(...candidates: unknown[]): Record<string, unknown>[] {
  for (const candidate of candidates) {
    let value = candidate;
    if (typeof value === "string") {
      const text = value.trim();
      if (!text) continue;
      try {
        value = JSON.parse(text);
      } catch {
        continue;
      }
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const holder = value as Record<string, unknown>;
      value = holder["buttons"] ?? holder["inline_keyboard"] ?? holder["keyboard"] ?? holder["rows"];
    }
    if (!Array.isArray(value) || value.length === 0) continue;
    if (value.every((entry) => Array.isArray(entry))) {
      const flat: unknown[] = [];
      (value as unknown[][]).forEach((line, lineIndex) => {
        for (const button of line) {
          flat.push({ row: lineIndex + 1, ...((button ?? {}) as Record<string, unknown>) });
        }
      });
      return telegramNormalizeButtons(flat);
    }
    return telegramNormalizeButtons(value as unknown[]);
  }
  return [];
}


async function telegramWelcomeRow(): Promise<Record<string, unknown> | null> {
  const supabase = await db();
  // Le webhook lit strictement la ligne id = 1 : on cible la même.
  const primary = await supabase.from(TELEGRAM_WELCOME_TABLE).select("*").eq("id", 1).maybeSingle();
  if (primary.data) return primary.data as Record<string, unknown>;
  const { data, error } = await supabase
    .from(TELEGRAM_WELCOME_TABLE)
    .select("*")
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data ?? null) as Record<string, unknown> | null;
}


/**
 * Raccourcis réservés du site (pages système), toujours proposés au panel en
 * plus des pages personnalisées. `{rocket}` renvoie vers le mini-jeu.
 */
const RESERVED_PAGE_HINTS: Array<{ slug: string; title: string; path: string }> = [
  { slug: "home", title: "Accueil", path: "/" },
  { slug: "cart", title: "Panier", path: "/cart" },
  { slug: "infos", title: "Infos / FAQ", path: "/infos" },
  { slug: "chat", title: "Tchat groupe", path: "/chat" },
  { slug: "blog", title: "Blog", path: "/blog" },
  { slug: "gifts", title: "Cadeaux", path: "/gifts" },
  { slug: "referrals", title: "Parrainages", path: "/referrals" },
  { slug: "games", title: "Mini-jeux", path: "/games" },
  { slug: "rocket", title: "Mini-jeu Rocket", path: "/rocket" },
];

/** Slugs des pages (réservées + personnalisées), proposés aux boutons Mini App. */
async function telegramPageHints(): Promise<Record<string, unknown>[]> {
  const reserved = RESERVED_PAGE_HINTS.map((p) => ({
    slug: p.slug,
    title: p.title,
    path: p.path,
    tag: `{${p.slug}}`,
    reserved: true,
  }));
  try {
    const supabase = await db();
    const { data, error } = await supabase.from("custom_pages").select("slug, title").limit(60);
    if (error) return reserved;
    const custom = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      slug: str(row["slug"]),
      title: str(row["title"]),
      path: `/p/${str(row["slug"])}`,
      tag: `{${str(row["slug"])}}`,
      reserved: false,
    }));
    return [...reserved, ...custom];
  } catch {
    return reserved;
  }
}

/**
 * 4.66.0 — Détection réelle des bots (principal / secours).
 *
 * On parcourt TOUS les alias de colonnes de jeton connus et on retient la
 * première valeur non vide réellement déchiffrable : une colonne présente mais
 * vide ne doit jamais masquer un bot correctement configuré. L'username est
 * ensuite résolu via les alias locaux, puis via `getMe`. Le jeton n'est jamais
 * renvoyé au panel.
 */
const TELEGRAM_TOKEN_ALIASES = {
  main: ["bot_token_encrypted", "telegram_bot_token", "main_bot_token", "bot_token", "token"],
  backup: [
    "backup_bot_token_encrypted", "backup_bot_token", "backup_token",
    "secondary_bot_token", "second_bot_token", "bot_token_backup",
  ],
} as const;

async function telegramResolveBot(
  botRow: Record<string, unknown> | null,
  kind: "main" | "backup",
): Promise<{ key: string; label: string; username: string; configured: boolean }> {
  const label = kind === "backup" ? "Bot de secours" : "Bot principal";
  let username = (readUsername(botRow, kind) ?? "").replace(/^@/, "");

  let token: string | null = null;
  for (const alias of TELEGRAM_TOKEN_ALIASES[kind]) {
    const raw = botRow?.[alias];
    if (!str(raw)) continue;
    const decrypted = await tgToken(raw);
    if (decrypted) {
      token = decrypted;
      break;
    }
  }

  if (!username && token) {
    const me = await telegramGetMe(token);
    if (me.ok && me.username) username = String(me.username).replace(/^@/, "");
  }

  return { key: kind, label, username, configured: Boolean(token) || Boolean(username) };
}

/**
 * 4.66.0 — Reconstruction des boutons de vérification quand
 * `subscription_buttons` est absente ou vide : on repart de
 * `subscription_targets` (canaux / groupes) et `subscription_bot_targets`
 * (bots) en conservant libellé, ligne et ordre.
 */
function telegramSubscriptionButtonsFromTargets(row: Record<string, unknown>): Record<string, unknown>[] {
  const parse = (value: unknown): Record<string, unknown>[] => {
    let v = value;
    if (typeof v === "string") {
      try {
        v = JSON.parse(v);
      } catch {
        return [];
      }
    }
    return Array.isArray(v) ? (v.filter((e) => e && typeof e === "object") as Record<string, unknown>[]) : [];
  };

  const channels = parse(row["subscription_targets"]);
  const bots = parse(row["subscription_bot_targets"]);
  if (channels.length === 0 && bots.length === 0) return [];

  const entries = [
    ...channels.map((t) => ({
      type: "invite",
      label: pickStr(t, ["button_label", "label", "title", "name"]) || "Rejoindre",
      row: Number(t["row"] ?? 0),
      sort_order: Number(t["sort_order"] ?? 0),
      targets: [pickStr(t, ["chat_id", "chatId", "id", "channel_id", "username"])].filter(Boolean),
      url: pickStr(t, ["url", "invite_link", "link"]),
    })),
    ...bots.map((t) => ({
      type: "bot",
      label: pickStr(t, ["button_label", "label", "title", "name"]) || "Démarrer le bot",
      row: Number(t["row"] ?? 0),
      sort_order: Number(t["sort_order"] ?? 0),
      bot_kind: telegramButtonBotKind(t) ?? "main",
      url: pickStr(t, ["url", "link"]),
    })),
  ];

  entries.sort((a, b) => (a.row - b.row) || (a.sort_order - b.sort_order));
  return telegramNormalizeButtons(entries);
}

/** Réglages complets des messages d'accueil renvoyés au panel. */
async function telegramWelcomeConfig(row: Record<string, unknown>) {
  const flag = (key: string, fallback = false) =>
    typeof row[key] === "boolean" ? (row[key] as boolean) : fallback;

  // La ligne de configuration du bot reste STRICTEMENT séparée de la ligne
  // `telegram_welcome` : un champ vide ici ne masque jamais un bot réel.
  const botRow = await telegramBotRow();
  const mainBot = await telegramResolveBot(botRow, "main");
  const backupBot = await telegramResolveBot(botRow, "backup");
  const mainUsername = mainBot.username;
  const backupUsername = backupBot.username;

  const botUrl = (kind: "main" | "backup") => {
    const username = kind === "backup" ? backupUsername : mainUsername;
    return username ? "https://t.me/" + username : "";
  };

  const resolveBots = (buttons: Record<string, unknown>[]) =>
    buttons.map((button) => {
      if (button["type"] !== "bot") return button;
      // Priorité absolue à la cible explicite : un bouton secours reste secours.
      const explicit = telegramButtonBotKind(button);
      if (explicit) {
        const url = botUrl(explicit);
        return { ...button, bot_kind: explicit, bot_key: explicit, ...(url ? { url } : {}) };
      }
      const evidence = [str(button["url"]), ...((button["targets"] as unknown[]) ?? []).map((v) => str(v))]
        .join(" ")
        .toLowerCase()
        .replace(/@/g, "");
      if (backupUsername && evidence.includes(backupUsername.toLowerCase())) {
        return { ...button, bot_kind: "backup", bot_key: "backup", url: "https://t.me/" + backupUsername };
      }
      if (mainUsername && evidence.includes(mainUsername.toLowerCase())) {
        return { ...button, bot_kind: "main", bot_key: "main", url: "https://t.me/" + mainUsername };
      }
      return button;
    });

  const storedVerificationButtons = telegramReadButtons(
    row["subscription_buttons"], row["verify_buttons"], row["verification_buttons"],
    row["verify_keyboard"], row["required_channels"],
  );
  const verificationButtons =
    storedVerificationButtons.length > 0
      ? storedVerificationButtons
      : telegramSubscriptionButtonsFromTargets(row);

  return {
    bots: [mainBot, backupBot]
      .filter((b) => b.username || b.configured)
      .map((b) => ({
        key: b.key,
        label: b.label,
        username: b.username,
        configured: b.configured,
        url: b.username ? "https://t.me/" + b.username : "",
      })),
    welcome: {
      enabled: true,
      image_url: str(row["image_url"]) || null,
      message: str(row["message_text"]),
      buttons: telegramButtonsOut(resolveBots(telegramReadButtons(
        row["buttons"], row["welcome_buttons"], row["start_buttons"], row["welcome_keyboard"],
        row["welcome_inline_keyboard"], row["start_keyboard"], row["menu_buttons"], row["keyboard"],
        row["welcome_config"], row["welcome"],
      ))),
    },
    captcha: {
      enabled: flag("captcha_enabled"),
      message: str(row["captcha_message"]),
      mode: str(row["captcha_mode"]) === "text" ? "text" : "miniapp",
      button_text: str(row["captcha_button_text"]) || "🧩 Je ne suis pas un robot",
      validity_days: Number(row["captcha_validity_days"] ?? 7) || 7,
    },
    verification: {
      enabled: flag("subscription_enabled"),
      main_bot: flag("main_subscription_enabled", true),
      backup_bot: flag("backup_subscription_enabled"),
      // Vérification affichée dans la page web (Mini App) au lieu du message bot.
      miniapp: flag("subscription_miniapp_enabled") || flag("subscription_miniapp"),
      image_url: str(row["subscription_image_url"]) || null,
      message: str(row["subscription_invite_text"]),
      verify_label: str(row["subscription_verify_button"]),
      not_joined_message: str(row["subscription_failed_message"]),
      success_message: str(row["subscription_success_message"]),
      buttons: telegramButtonsOut(resolveBots(verificationButtons)),


    },
    backup: {
      reception: Boolean(botRow?.["backup_bot_enabled"]),
      captcha: flag("backup_captcha_enabled"),
      welcome: flag("backup_welcome_enabled"),
    },
    announcements: {
      reception: row["announcements_reception"] === true,
      captcha: row["announcements_captcha"] === true,
      welcome: row["announcements_welcome_enabled"] === true,
    },
    support: {
      reception: row["support_reception"] === true,
      captcha: row["support_captcha"] === true,
      welcome: row["support_welcome_enabled"] === true,
    },
    pages: await telegramPageHints(),
    updated_at: str(row["updated_at"]) || null,
  };
}

/* ------------------------------ Bot Telegram (notifications) */
// Tables réelles de CETTE installation : une ligne par événement.
const TELEGRAM_NOTIF_TABLES = {
  admin: "telegram_admin_notifications",
  user: "telegram_user_notifications",
} as const;

/** Boutons panel -> format stocké localement ({ text, url, type, row }). */
function telegramNotifButtonsIn(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 6).map((entry, index) => {
    const b = (entry ?? {}) as Record<string, unknown>;
    return {
      text: pickStr(b, ["label", "text", "title", "name"]).slice(0, 64),
      url: pickStr(b, ["url", "link", "value", "target", "href", "slug"]).slice(0, 500),
      type: str(b["type"] ?? b["kind"]) === "link" ? "link" : "miniapp",
      row: Number.isFinite(Number(b["row"])) ? Number(b["row"]) : index,
    };

  });
}

/** Boutons locaux -> format attendu par le panel. */
function telegramNotifButtonsOut(raw: unknown): Record<string, unknown>[] {
  const list =
    typeof raw === "string"
      ? (() => {
          try {
            return JSON.parse(raw);
          } catch {
            return [];
          }
        })()
      : raw;
  if (!Array.isArray(list)) return [];
  return list.slice(0, 6).map((entry, index) => {
    const b = (entry ?? {}) as Record<string, unknown>;
    return {
      id: str(b["id"]) || "nb_" + index,
      label: pickStr(b, ["label", "text", "title", "name"]).slice(0, 64),
      type: str(b["type"] ?? b["kind"]) === "link" ? "link" : "miniapp",
      url: pickStr(b, ["url", "link", "value", "target", "href", "slug"]).slice(0, 500),
      row: Number.isFinite(Number(b["row"])) ? Number(b["row"]) : index,

    };
  });
}

/** Chat de l'admin principal lié au bot (compte Admin avec telegram_id). */
async function telegramAdminChatId(): Promise<string | null> {
  const { getAdminChatId } = await import("@/lib/server/admin-chat-id.server");
  return getAdminChatId();
}


/** Réglages complets des notifications renvoyés au panel. */
async function telegramNotificationsConfig() {
  const supabase = await db();
  const botRow = (await telegramBotRow()) ?? {};
  const items: Record<string, unknown>[] = [];

  for (const [audience, table] of Object.entries(TELEGRAM_NOTIF_TABLES)) {
    const { data, error } = await (supabase.from(table) as any).select("*").limit(200);
    if (error) continue;
    for (const raw of (data ?? []) as Record<string, unknown>[]) {
      const key = str(raw["event_key"]);
      if (!key) continue;
      items.push({
        key,
        audience,
        label: str(raw["label"]) || key,
        description: str(raw["description"]) || null,
        enabled: raw["is_enabled"] !== false,
        message: str(raw["message_template"]),
        default_message: str(raw["default_template"]) || null,
        buttons: telegramNotifButtonsOut(raw["buttons"]),
        updated_at: str(raw["updated_at"]) || null,
      });
    }
  }

  return {
    admin_chat_id: await telegramAdminChatId(),
    bot_username: str(botRow["bot_username"]) || null,
    items,
  };
}


/** Pagination générique sur une table, avec recherche optionnelle. */
async function paginate(
  table: string,
  columns: string,
  params: Record<string, unknown>,
  searchColumn?: string,
  orderColumn = "created_at",
) {
  const supabase = await db();
  const page = Math.max(1, num(params["page"], 1));
  const pageSize = Math.min(100, Math.max(5, num(params["pageSize"], 25)));
  const search = str(params["search"]).trim();
  let q = (supabase as any)
    .from(table)
    .select(columns, { count: "exact" })
    .order(orderColumn, { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (search && searchColumn) q = q.ilike(searchColumn, "%" + search + "%");
  const { data, count, error } = await q;
  if (error) throw new Error(error.message);
  return { items: data ?? [], total: count ?? 0, page, pageSize };
}

async function fetchAllRows(table: string, cols: string, filterCol?: string): Promise<any[]> {
  const supabase = (await db()) as any;
  const out: any[] = [];
  for (let from = 0; from < 200000; from += 1000) {
    let q = supabase.from(table).select(cols).range(from, from + 999);
    if (filterCol) q = q.not(filterCol, "is", null);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function loadReferralData() {
  const [tgRows, users, tiers] = await Promise.all([
    fetchAllRows(
      "telegram_interactions",
      "chat_id, username, first_name, last_name, referral_code, referred_by_chat_id, referred_by_user_id, first_seen_at, photo_url",
    ),
    fetchAllRows("app_users", "id, username, avatar_url, telegram_id, referral_code, referred_by_user_id, created_at"),
    fetchAllRows("referral_tiers", "id, label, min_referrals, sort_order"),
  ]);
  const tierList = [...tiers].sort((a, b) => Number(a.min_referrals) - Number(b.min_referrals));
  const tierFor = (n: number) => {
    let t: any = null;
    for (const x of tierList) if (n >= Number(x.min_referrals)) t = x;
    return t ? str(t.label) : null;
  };
  const userById = new Map<string, any>(users.map((u) => [u.id, u]));
  const userByTg = new Map<number, any>();
  for (const u of users) if (u.telegram_id != null) userByTg.set(Number(u.telegram_id), u);
  const tgByChat = new Map<number, any>();
  const tgName = new Map<number, string>();
  for (const r of tgRows) {
    const chat = Number(r.chat_id);
    tgByChat.set(chat, r);
    const un = await decryptField(r.username);
    const fn = await decryptField(r.first_name);
    const ln = await decryptField(r.last_name);
    tgName.set(chat, un ? `@${un}` : [fn, ln].filter(Boolean).join(" ") || `Telegram ${chat}`);
  }
  const keyInfo = (k: string) => {
    if (k.startsWith("u:")) {
      const u = userById.get(k.slice(2));
      return { id: k.slice(2), source: "app", username: str(u?.username) || "Anonyme", avatar_url: u?.avatar_url ?? null, referral_code: u?.referral_code ?? null, telegram_id: u?.telegram_id ?? null };
    }
    const chat = Number(k.slice(2));
    const r = tgByChat.get(chat);
    return { id: String(chat), source: "telegram", username: tgName.get(chat) ?? `Telegram ${chat}`, avatar_url: r?.photo_url ?? null, referral_code: r?.referral_code ?? null, telegram_id: chat };
  };
  const counts = new Map<string, number>();
  const referred: any[] = [];
  const seen = new Set<string>();
  for (const r of tgRows) {
    let k: string | null = null;
    if (r.referred_by_user_id) k = `u:${r.referred_by_user_id}`;
    else if (r.referred_by_chat_id != null) {
      const chat = Number(r.referred_by_chat_id);
      const u = userByTg.get(chat);
      k = u ? `u:${u.id}` : `t:${chat}`;
    }
    if (!k) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
    const chat = Number(r.chat_id);
    const linked = userByTg.get(chat);
    if (linked) seen.add(linked.id);
    const ref = keyInfo(k);
    referred.push({
      id: `t:${chat}`, chat_id: chat, source: "telegram", username: linked?.username ?? tgName.get(chat),
      user_id: linked?.id ?? null, referral_code: r.referral_code ?? null, referred_at: r.first_seen_at,
      referrer_id: ref.id, referrer_name: ref.username, referrer_source: ref.source,
    });
  }
  for (const u of users) {
    if (!u.referred_by_user_id || seen.has(u.id)) continue;
    const k = `u:${u.referred_by_user_id}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
    const ref = keyInfo(k);
    referred.push({
      id: `u:${u.id}`, chat_id: u.telegram_id ?? null, source: "app", username: u.username, user_id: u.id,
      referral_code: u.referral_code ?? null, referred_at: u.created_at,
      referrer_id: ref.id, referrer_name: ref.username, referrer_source: ref.source,
    });
  }
  referred.sort((a, b) => String(b.referred_at ?? "").localeCompare(String(a.referred_at ?? "")));
  const leaderboard = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, count], i) => ({ rank: i + 1, ...keyInfo(k), count, referrals: count, tier: tierFor(count) }));
  return {
    leaderboard,
    referred,
    stats: { referrers: leaderboard.length, referred: referred.length, filleuls: referred.length, parrains: leaderboard.length, tiers: tiers.length },
  };
}

export const BRIDGE_ACTIONS: Record<string, BridgeHandler> = {
  // --- Thème de la boutique (4.112.0) --------------------------------------
  "theme.list": async () => {
    const { BUILTIN_THEMES, DEFAULT_THEME_SLUG } = await import("@/themes/registry");
    const sb = (await db()) as any;
    const { data } = await sb.from("site_settings").select("default_theme_slug").limit(1).maybeSingle();
    const active = data?.default_theme_slug && data.default_theme_slug in BUILTIN_THEMES ? data.default_theme_slug : DEFAULT_THEME_SLUG;
    return {
      active,
      default: DEFAULT_THEME_SLUG,
      themes: Object.values(BUILTIN_THEMES).map((t) => ({ slug: t.slug, name: t.name, version: t.version, description: t.description, active: t.slug === active })),
    };
  },
  "theme.set": async (p) => {
    const { isValidThemeSlug } = await import("@/themes/registry");
    const slug = String((p as any)?.slug ?? "").trim();
    if (!isValidThemeSlug(slug)) throw new Error("Thème inconnu");
    const sb = (await db()) as any;
    const { data: rows } = await sb.from("site_settings").select("id").limit(1);
    if (!rows?.length) throw new Error("Réglages du site introuvables");
    const { error } = await sb.from("site_settings").update({ default_theme_slug: slug }).eq("id", rows[0].id);
    if (error) throw new Error(error.message);
    await sb.from("themes").update({ enabled: true }).eq("slug", slug).then(() => null, () => null);
    return { success: true, active: slug };
  },
  // --- Tableau de bord -----------------------------------------------------
  "stats.overview": async () => {
    const supabase = await db();
    const count = async (table: string) => {
      const { count: c } = await (supabase as any).from(table).select("id", { count: "exact", head: true });
      return c ?? 0;
    };
    return {
      users: await count("app_users"),
      products: await count("products"),
      orders: await count("orders"),
      tickets: await count("support_tickets"),
      telegram_users: await count("telegram_interactions"),
      discord_users: await count("discord_verified_users"),
    };
  },

  // --- Utilisateurs de la boutique ----------------------------------------
  "users.list": async (p) => {
    const res = await paginate(
      "app_users",
      "id, username, balance_eur, points_balance, is_banned, ban_reason, grade, last_ip, last_user_agent, created_at",
      p,
      "username",
    );
    return { ...res, items: await decryptUserRows(res.items) };
  },


  "users.setBan": async (p) => {
    const supabase = await db();
    const banned = Boolean(p["banned"]);
    const userId = str(p["userId"]);
    const { error } = await supabase
      .from("app_users")
      .update({
        is_banned: banned,
        ban_reason: str(p["reason"]) || null,
        banned_at: banned ? new Date().toISOString() : null,
      })
      .eq("id", userId);
    if (error) throw new Error(error.message);
    const { reportAppUserBan } = await import("@/lib/pmv2-ban-report.server");
    if (str(p["reason"]) !== "Liste noire PMv2 TOOLS")
      await reportAppUserBan(userId, { banned, reason: str(p["reason"]) || null, ban_until: str(p["banUntil"]) || null });
    try {
      const { data: u } = await supabase.from("app_users").select("telegram_id").eq("id", userId).maybeSingle();
      const { trackManualBan } = await import("@/lib/pmv2-blacklist-sync.server");
      await trackManualBan(u?.telegram_id, banned, str(p["reason"]) || null);
    } catch { /* best-effort */ }
    try {
      const { wakeChatBanSync } = await import("@/lib/pmv2-chat-ban-sync.server");
      wakeChatBanSync(await blacklistHost());
    } catch { /* best-effort */ }
    return { updated: true };
  },


  "users.adjustBalance": async (p) => {
    const supabase = await db();
    const { data: user, error: readErr } = await supabase
      .from("app_users")
      .select("balance_eur, points_balance")
      .eq("id", str(p["userId"]))
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!user) throw new Error("user_not_found");
    const balance = Math.max(0, num(user.balance_eur) + num(p["deltaEur"]));
    const points = Math.max(0, num(user.points_balance) + num(p["deltaPoints"]));
    const { error } = await supabase
      .from("app_users")
      .update({ balance_eur: balance, points_balance: points })
      .eq("id", str(p["userId"]));
    if (error) throw new Error(error.message);
    return { balance_eur: balance, points_balance: points };
  },

  "users.setPoints": async (p) => {
    const supabase = await db();
    const userId = str(p["userId"]);
    if (!userId) throw new Error("user_id_required");
    const points = Math.max(0, Math.floor(num(p["points"])));
    const { data: before } = await supabase.from("app_users").select("points_balance").eq("id", userId).maybeSingle();
    const { error } = await supabase.from("app_users").update({ points_balance: points }).eq("id", userId);
    if (error) throw new Error(error.message);
    const delta = points - num(before?.points_balance);
    if (delta) {
      await supabase.from("balance_adjustments").insert({
        user_id: userId,
        kind: "points",
        delta,
        balance_after: points,
        reason: str(p["reason"]) || null,
      });
    }
    return { points_balance: points };
  },

  "users.movements": async (p) => {
    const userId = str(p["userId"]);
    if (!userId) throw new Error("user_id_required");
    const { handleAdminUsersMovements } = await import("@/lib/users/users-admin.server");
    return handleAdminUsersMovements(userId);
  },

  // --- Comptes liés --------------------------------------------------------
  "users.telegram.list": async (p) => {
    const res = await paginate(
      "telegram_interactions",
      "id, chat_id, username, first_name, last_name, language_code, is_banned, ban_reason, message_count, first_seen_at, last_seen_at, last_user_agent, bot_source, used_main_bot, used_backup_bot, referral_code, referred_by_chat_id, referred_by_user_id",
      p,
      "username",
      "last_seen_at",
    );
    return {
      ...res,
      items: await decryptRows(res.items, [
        "username",
        "first_name",
        "last_name",
        "language_code",
        "last_user_agent",
      ]),
    };
  },

  "users.telegram.setBan": async (p) => {
    const supabase = await db();
    const banned = Boolean(p["banned"]);
    const { error } = await supabase
      .from("telegram_interactions")
      .update({
        is_banned: banned,
        ban_reason: str(p["reason"]) || null,
        banned_at: banned ? new Date().toISOString() : null,
      })
      .eq("chat_id", num(p["chatId"]));
    if (error) throw new Error(error.message);
    const { reportTelegramBan } = await import("@/lib/pmv2-ban-report.server");
    await reportTelegramBan(num(p["chatId"]), { banned, reason: str(p["reason"]) || null, ban_until: str(p["banUntil"]) || null });
    return { updated: true };

  },

  "users.discord.list": async (p) => {
    const res = await paginate(
      "discord_verified_users",
      "id, discord_id, discord_username, discord_global_name, app_user_id, is_banned, ban_reason, first_verified_at, last_verified_at",
      p,
      "discord_username",
      "last_verified_at",
    );
    return {
      ...res,
      items: await decryptRows(res.items, ["discord_username", "discord_global_name"]),
    };
  },

  "users.discord.setBan": async (p) => {
    const supabase = await db();
    const banned = Boolean(p["banned"]);
    const { error } = await supabase
      .from("discord_verified_users")
      .update({
        is_banned: banned,
        ban_reason: str(p["reason"]) || null,
        banned_at: banned ? new Date().toISOString() : null,
      })
      .eq("discord_id", str(p["discordId"]));
    if (error) throw new Error(error.message);
    const { reportDiscordBan } = await import("@/lib/pmv2-ban-report.server");
    await reportDiscordBan(str(p["discordId"]), { banned, reason: str(p["reason"]) || null, ban_until: str(p["banUntil"]) || null });
    return { updated: true };

  },

  // --- Keys Storage (clés de licence chiffrées) ----------------------------
  ...Object.fromEntries(
    [
      "overview", "pack_create", "pack_update", "pack_delete",
      "variant_create", "variant_update", "variant_delete", "variants_reorder",
      "keys_import", "keys_list", "key_reveal", "key_delete",
      "keys_purge_used", "keys_release_order", "deliver_order",
      "products_list", "links_get", "links_save",
      "pack_duplicate", "pending_orders", "pending_dismiss", "pending_restore",
    ].map((action) => [
      `keys.${action}`,
      async (p: Record<string, unknown>) => {
        const { handleKeysAction } = await import("@/lib/keys/keys-admin.server");
        const alias: Record<string, string> = {
          variantId: "variant_id", packId: "pack_id", orderId: "order_id",
          keyId: "key_id", pageSize: "page_size", lowStockThreshold: "low_stock_threshold",
          sortOrder: "sort_order", isActive: "is_active", qtyMap: "qty_map",
        };
        const norm: Record<string, unknown> = { ...p };
        for (const [from, to] of Object.entries(alias)) {
          if (norm[from] !== undefined && norm[to] === undefined) norm[to] = norm[from];
        }
        return handleKeysAction({ ...norm, action, session_token: await bridgeToken() });
      },

    ]),
  ),

  // --- Boutique : produits -------------------------------------------------

  "shop.products.list": async (p) =>
    paginate(
      "products",
      "id, name, price, is_active, is_pinned, category_id, subcategory_id, product_type, sort_order, created_at",
      p,
      "name",
    ),

  "shop.products.upsert": async (p) => {
    const supabase = await db();
    const patch = (p["values"] ?? {}) as Record<string, unknown>;
    const id = str(p["id"]);
    const { data, error } = id
      ? await supabase.from("products").update(patch as any).eq("id", id).select("id").maybeSingle()
      : await supabase.from("products").insert(patch as any).select("id").maybeSingle();
    if (error) throw new Error(error.message);
    return { id: data?.id ?? id };
  },

  "shop.products.setActive": async (p) => {
    const supabase = await db();
    const { error } = await supabase
      .from("products")
      .update({ is_active: Boolean(p["active"]) })
      .eq("id", str(p["id"]));
    if (error) throw new Error(error.message);
    return { updated: true };
  },

  "shop.products.delete": async (p) => {
    const supabase = await db();
    const { error } = await supabase.from("products").delete().eq("id", str(p["id"]));
    if (error) throw new Error(error.message);
    return { deleted: true };
  },

  // --- Boutique : service client (commandes / tickets) ---------------------
  "shop.orders.list": async (p) =>
    paginate("orders", "id, user_id, total, status, payment_method, archived_at, created_at", p, "status"),

  "shop.orders.setStatus": async (p) => {
    const supabase = await db();
    const { error } = await supabase
      .from("orders")
      .update({ status: str(p["status"]) })
      .eq("id", str(p["id"]));
    if (error) throw new Error(error.message);
    return { updated: true };
  },

  "shop.tickets.list": async (p) =>
    paginate("support_tickets", "id, user_id, order_id, status, archived_at, created_at, updated_at", p, "status"),

  "shop.tickets.setStatus": async (p) => {
    const supabase = await db();
    const { error } = await supabase
      .from("support_tickets")
      .update({ status: str(p["status"]), updated_at: new Date().toISOString() })
      .eq("id", str(p["id"]));
    if (error) throw new Error(error.message);
    return { updated: true };
  },

  "shop.tickets.reply": async (p) => {
    const supabase = await db();
    const body = str(p["body"]).trim();
    if (!body) throw new Error("empty_body");
    // Les messages de tickets sont chiffrés (AES-256-GCM) dans cette installation.
    const { encryptAES } = await import("@/lib/crypto/aes.server");
    const { data: admin } = await supabase
      .from("app_users")
      .select("id")
      .eq("grade", "Admin")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!admin) throw new Error("no_admin_account");
    const { error } = await supabase.from("ticket_messages").insert({
      ticket_id: str(p["ticketId"]),
      sender_id: admin.id,
      sender_type: "admin",
      encrypted_content: await encryptAES(body),
    });
    if (error) throw new Error(error.message);
    return { sent: true };
  },

  // --- Boutique : réglages -------------------------------------------------
  "shop.settings.get": async () => {
    const supabase = await db();
    const { data, error } = await supabase.from("site_settings").select("*").limit(1).maybeSingle();
    if (error) throw new Error(error.message);
    return { settings: data ?? {} };
  },

  "shop.settings.set": async (p) => {
    const supabase = await db();
    const values = (p["values"] ?? {}) as Record<string, unknown>;
    const { data: existing } = await supabase.from("site_settings").select("id").limit(1).maybeSingle();
    const { error } = existing
      ? await supabase.from("site_settings").update(values as any).eq("id", existing.id)
      : await supabase.from("site_settings").insert(values as any);
    if (error) throw new Error(error.message);
    return { saved: true };
  },

  // --- Parrainages ---------------------------------------------------------
  // Classement complet : parrains "compte boutique" ET parrains Telegram non liés.
  // 4.105.1 : moteur autonome (aucun appel Telegram, pagination > 1000 lignes).
  "referrals.leaderboard": async (p) => {
    const d = await loadReferralData();
    const q = str(p["search"] ?? p["q"]).toLowerCase().trim();
    let rows = d.leaderboard;
    if (q) rows = rows.filter((r: any) => `${r.username} ${r.referral_code ?? ""} ${r.id}`.toLowerCase().includes(q));
    return { leaderboard: rows, items: rows, rows, total: rows.length, stats: d.stats };
  },
  "referrals.referred": async (p) => {
    const d = await loadReferralData();
    const q = str(p["search"] ?? p["q"]).toLowerCase().trim();
    let rows = d.referred;
    if (q) rows = rows.filter((r: any) => `${r.username} ${r.referral_code ?? ""} ${r.chat_id} ${r.referrer_name}`.toLowerCase().includes(q));
    const page = Math.max(1, num(p["page"], 1));
    const pageSize = Math.min(500, Math.max(1, num(p["pageSize"], 200)));
    const items = rows.slice((page - 1) * pageSize, page * pageSize);
    return { items, referred: items, filleuls: items, rows: items, total: rows.length, page, pageSize, stats: d.stats };
  },
  "referrals.stats": async () => {
    const { stats } = await loadReferralData();
    return { stats, ...stats };
  },
  // 4.106.0 — points des dons en étoiles (1 ⭐ = 1 point) : crédités / en attente de liaison.
  "donations.points.summary": async (p) => {
    const sb = (await db()) as any;
    const chatFilter = p["chat_id"] != null ? Number(p["chat_id"]) : null;
    const all: any[] = [];
    for (let from = 0; ; from += 1000) {
      let q = sb
        .from("telegram_star_donations")
        .select("chat_id, username, stars, points_credited_at, points_credited_user_id, created_at")
        .eq("points_eligible", true)
        .order("created_at", { ascending: false })
        .range(from, from + 999);
      if (chatFilter) q = q.eq("chat_id", chatFilter);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      all.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const by = new Map<number, any>();
    let credited = 0, pending = 0;
    for (const r of all) {
      const s = Number(r.stars) || 0;
      const e = by.get(r.chat_id) ?? { chat_id: r.chat_id, username: r.username ?? null, credited_points: 0, pending_points: 0, user_id: null, last_donation_at: r.created_at };
      if (r.points_credited_at) { e.credited_points += s; credited += s; e.user_id = e.user_id ?? r.points_credited_user_id; }
      else { e.pending_points += s; pending += s; }
      by.set(r.chat_id, e);
    }
    const items = [...by.values()];
    return { items, total: items.length, credited_points: credited, pending_points: pending };
  },
  "referrals.list": async (p) => BRIDGE_ACTIONS["referrals.referred"]!(p),
  "referrals.filleuls": async (p) => BRIDGE_ACTIONS["referrals.referred"]!(p),


  // --- Changelogs (lecture seule) + auto-post Discord (nouveau en 3.3.0) ---
  "changelogs.list": async (p) => {
    let entries: unknown[] = [];
    try {
      const mod = (await import("@/data/changelogs")) as Record<string, unknown>;
      const raw = (mod["changelogs"] ?? mod["default"]) as unknown;
      entries = Array.isArray(raw) ? raw : [];
    } catch {
      return { items: [], total: 0, unavailable: true };
    }
    const page = Math.max(1, num(p["page"], 1));
    const pageSize = Math.min(50, Math.max(1, num(p["pageSize"], 20)));
    const arr = (v: unknown) => (Array.isArray(v) ? v.map((s) => str(s)) : []);
    const items = entries.slice((page - 1) * pageSize, page * pageSize).map((e) => {
      const x = (e ?? {}) as Record<string, unknown>;
      const files = (x["files"] ?? {}) as Record<string, unknown>;
      return {
        version: str(x["version"]),
        date: str(x["date"]),
        title: str(x["title"]),
        scope: str(x["scope"]),
        changes: arr(x["changes"]),
        files: {
          created: arr(files["created"]),
          modified: arr(files["modified"]),
          deleted: arr(files["deleted"]),
        },
      };
    });
    return { items, total: entries.length };
  },

  "changelogs.discord.get": async () => {
    const supabase = await db();
    const [cfgRes, postedRes, botRes] = await Promise.all([
      (supabase as any)
        .from("discord_changelog_config")
        .select("enabled, guild_id, channel_id, channel_type, updated_at")
        .eq("id", 1)
        .maybeSingle(),
      (supabase as any).from("discord_changelog_posts").select("version", { count: "exact", head: true }),
      (supabase as any).from("discord_config").select("bot_token_encrypted").eq("id", 1).maybeSingle(),
    ]);
    const token = await decryptField(botRes.data?.bot_token_encrypted);
    const guilds = token ? await discordGuilds(token) : [];
    return {
      config: cfgRes.data ?? { enabled: false, guild_id: null, channel_id: null, channel_type: null },
      postedCount: postedRes.count ?? 0,
      botConnected: Boolean(token),
      guilds,
    };
  },

  "changelogs.discord.channels": async (p) => {
    const supabase = await db();
    const { data } = await (supabase as any)
      .from("discord_config")
      .select("bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();
    const token = await decryptField(data?.bot_token_encrypted);
    if (!token) throw new Error("no_bot");
    return { channels: await discordChannels(token, str(p["guildId"])) };
  },

  "changelogs.discord.save": async (p) => {
    const supabase = await db();
    const enabled = Boolean(p["enabled"]);
    const { error } = await (supabase as any).from("discord_changelog_config").upsert({
      id: 1,
      enabled,
      guild_id: str(p["guildId"]) || null,
      channel_id: str(p["channelId"]) || null,
      channel_type: Number.isFinite(Number(p["channelType"])) ? Number(p["channelType"]) : null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);

    // Première activation : on marque l'historique comme déjà publié pour ne
    // poster que la toute dernière version (index 0 conservé).
    const seed = Array.isArray(p["seedVersions"]) ? (p["seedVersions"] as unknown[]) : [];
    if (enabled && seed.length > 1) {
      const rows = seed
        .map((v) => str(v).trim())
        .filter(Boolean)
        .slice(1)
        .map((version) => ({ version }));
      if (rows.length) {
        await (supabase as any).from("discord_changelog_posts").upsert(rows, { onConflict: "version" });
      }
    }
    return { saved: true, enabled };
  },

  "changelogs.discord.publish": async () => {
    let latest: Record<string, unknown> | null = null;
    try {
      const mod = (await import("@/data/changelogs")) as Record<string, unknown>;
      const raw = (mod["changelogs"] ?? mod["default"]) as unknown;
      latest = Array.isArray(raw) && raw.length ? (raw[0] as Record<string, unknown>) : null;
    } catch {
      latest = null;
    }
    if (!latest) return { skipped: "no_entry" };
    const { handleDiscordChangelogAutopost } = await import("@/lib/discord/discord-autopost.server");
    const res = await handleDiscordChangelogAutopost({
      latest: {
        version: str(latest["version"]),
        date: str(latest["date"]),
        title: str(latest["title"]),
        changes: Array.isArray(latest["changes"]) ? latest["changes"] : [],
      },
      session_token: await bridgeToken(),
    });
    if (res && res.ok === false) throw new Error(typeof res.error === "string" ? res.error : JSON.stringify(res.error ?? "discord_error"));
    return (res ?? { ok: true }) as Record<string, unknown>;
  },

  // --- Site : réglages d'apparence (kit 4.1.0) -----------------------------
  "site.settings.get": async () => {
    const supabase = await db();
    const { data, error } = await supabase
      .from("site_settings")
      .select(
        "id, site_title, site_slogan, banner_url, banner_videos, home_layout, default_view_mode, updated_at",
      )
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { settings: data ?? {} };
  },

  "site.settings.save": async (p) => {
    const supabase = await db();
    const values: Record<string, unknown> = {};
    if (typeof p["site_title"] === "string") values["site_title"] = p["site_title"];
    if (typeof p["site_slogan"] === "string") values["site_slogan"] = p["site_slogan"];
    if ("banner_url" in p) values["banner_url"] = str(p["banner_url"]) || null;
    if (Array.isArray(p["banner_videos"])) {
      values["banner_videos"] = (p["banner_videos"] as unknown[]).map((v) => str(v)).filter(Boolean);
    }
    if (typeof p["home_layout"] === "string") {
      values["home_layout"] = p["home_layout"] === "home_page" ? "home_page" : "catalog";
    }
    if (typeof p["default_view_mode"] === "string") {
      values["default_view_mode"] = p["default_view_mode"] === "grid" ? "grid" : "list";
    }
    values["updated_at"] = new Date().toISOString();

    const columns =
      "site_title, site_slogan, banner_url, banner_videos, home_layout, default_view_mode, updated_at";
    const { data: existing } = await supabase
      .from("site_settings")
      .select("id")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    const { data, error } = existing
      ? await supabase
          .from("site_settings")
          .update(values as never)
          .eq("id", existing.id)
          .select(columns)
          .maybeSingle()
      : await supabase.from("site_settings").insert(values as never).select(columns).maybeSingle();
    if (error) throw new Error(error.message);
    return { saved: true, settings: data ?? {} };
  },

  // Mini-jeu Rocket (jeu maison misable avec le solde de la boutique).
  "website.rocket.get": async () => {
    const supabase = await db();
    const { data, error } = await supabase
      .from("site_settings")
      .select(
        "rocket_enabled, rocket_game_label, rocket_game_description, rocket_house_edge_percent, rocket_min_bet_points, rocket_max_bet_points, rocket_default_bet_points, rocket_max_payout_points, rocket_betting_seconds, rocket_bots_enabled, rocket_bots_min, rocket_bots_max, rocket_bots_min_bet_points, rocket_bots_max_bet_points",
      )
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { rocket: data ?? {} };
  },

  "website.rocket.save": async (p) => {
    const supabase = await db();
    const values: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const numIn = (key: string, min: number, max: number) => {
      const n = Number(String(p[key] ?? "").replace(",", "."));
      if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${key} invalide`);
      return n;
    };
    if ("rocket_enabled" in p) values["rocket_enabled"] = Boolean(p["rocket_enabled"]);
    if ("rocket_house_edge_percent" in p) values["rocket_house_edge_percent"] = numIn("rocket_house_edge_percent", 0, 50);
    // Mises et gains en POINTS entiers (économie du jeu depuis le kit 4.75.0).
    if ("rocket_min_bet_points" in p) values["rocket_min_bet_points"] = Math.round(numIn("rocket_min_bet_points", 1, 1000000));
    if ("rocket_max_bet_points" in p) values["rocket_max_bet_points"] = Math.round(numIn("rocket_max_bet_points", 1, 1000000));
    if ("rocket_default_bet_points" in p) values["rocket_default_bet_points"] = Math.round(numIn("rocket_default_bet_points", 1, 1000000));
    if ("rocket_max_payout_points" in p) values["rocket_max_payout_points"] = Math.round(numIn("rocket_max_payout_points", 1, 10000000));
    if ("rocket_betting_seconds" in p)
      values["rocket_betting_seconds"] = Math.round(numIn("rocket_betting_seconds", 3, 60));
    if ("rocket_game_label" in p) {
      const label = str(p["rocket_game_label"]).trim();
      values["rocket_game_label"] = label ? label.substring(0, 40) : "Rocket";
    }
    if ("rocket_game_description" in p) {
      const desc = str(p["rocket_game_description"]).trim();
      values["rocket_game_description"] = desc ? desc.substring(0, 200) : null;
    }
    if ("rocket_bots_enabled" in p) values["rocket_bots_enabled"] = Boolean(p["rocket_bots_enabled"]);
    if ("rocket_bots_min" in p) values["rocket_bots_min"] = Math.max(0, Math.round(numIn("rocket_bots_min", 0, 100)));
    if ("rocket_bots_max" in p) values["rocket_bots_max"] = Math.max(Number(values["rocket_bots_min"] ?? 0), Math.round(numIn("rocket_bots_max", 0, 100)));
    if ("rocket_bots_min_bet_points" in p) values["rocket_bots_min_bet_points"] = Math.round(numIn("rocket_bots_min_bet_points", 1, 1000000));
    if ("rocket_bots_max_bet_points" in p) values["rocket_bots_max_bet_points"] = Math.round(numIn("rocket_bots_max_bet_points", 1, 1000000));

    const columns =
      "rocket_enabled, rocket_game_label, rocket_game_description, rocket_house_edge_percent, rocket_min_bet_points, rocket_max_bet_points, rocket_default_bet_points, rocket_max_payout_points, rocket_betting_seconds, rocket_bots_enabled, rocket_bots_min, rocket_bots_max, rocket_bots_min_bet_points, rocket_bots_max_bet_points";
    const { data: existing } = await supabase
      .from("site_settings")
      .select("id")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!existing) throw new Error("Paramètres du site introuvables");
    const { data, error } = await supabase
      .from("site_settings")
      .update(values as never)
      .eq("id", existing.id)
      .select(columns)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { saved: true, rocket: data ?? {} };
  },

  // Cagnotte et statistiques du mini-jeu Rocket (jamais calculées depuis les soldes utilisateurs).
  "rocket.stats.get": async (p) => {
    const { rocketAdminStatsFor } = await import("@/lib/game/rocket.server");
    const raw = str(p["period"]);
    const period = raw === "24h" || raw === "30d" || raw === "all" ? raw : "7d";
    return rocketAdminStatsFor(await bridgeToken(), period);
  },

  "rocket.bankroll.get": async () => {
    const { getRocketBankroll } = await import("@/lib/game/rocket.server");
    return { bankroll: await getRocketBankroll() };
  },

  "rocket.bankroll.adjust": async (p) => {
    const { rocketBankrollAdjustFor } = await import("@/lib/game/rocket.server");
    const type = str(p["type"]) === "admin_withdraw" ? "admin_withdraw" : "admin_deposit";
    const amount = Number(String(p["amount"] ?? "").replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Montant invalide");
    const res = await rocketBankrollAdjustFor(await bridgeToken(), type, amount, str(p["note"]) || null);
    if (!res.ok) throw new Error(res.error === "insufficient_bankroll" ? "Cagnotte insuffisante" : "Opération refusée");
    return res;
  },

  // Médiathèque : listing des buckets publics (images + vidéos déjà envoyées).
  "site.media.list": async (p) => {
    const supabase = await db();
    const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;
    const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv|mkv)$/i;
    const wanted = str(p["kind"]);
    const items: Record<string, unknown>[] = [];

    const walk = async (bucket: string, prefix: string, depth: number) => {
      if (depth > 3 || items.length > 800) return;
      const { data } = await supabase.storage.from(bucket).list(prefix, {
        limit: 200,
        sortBy: { column: "updated_at", order: "desc" },
      });
      for (const entry of (data ?? []) as Record<string, any>[]) {
        const name = str(entry["name"]);
        const full = prefix ? prefix + "/" + name : name;
        if (entry["id"] === null || entry["id"] === undefined) {
          await walk(bucket, full, depth + 1);
          continue;
        }
        const isImg = IMAGE_EXT.test(name);
        const isVid = VIDEO_EXT.test(name);
        if (!isImg && !isVid) continue;
        if (wanted === "image" && !isImg) continue;
        if (wanted === "video" && !isVid) continue;
        const { data: pub } = supabase.storage.from(bucket).getPublicUrl(full);
        items.push({
          bucket,
          path: full,
          name,
          url: pub.publicUrl,
          type: isImg ? "image" : "video",
          updated_at: entry["updated_at"] ?? null,
        });
      }
    };

    const { data: buckets } = await supabase.storage.listBuckets();
    const publicBuckets = ((buckets ?? []) as Record<string, any>[]).filter((b) => b["public"]);
    for (const b of publicBuckets) await walk(str(b["name"]), "", 0);
    return { items, buckets: publicBuckets.map((b) => str(b["name"])) };
  },

  // Envoi d'un média depuis le panel (contenu transporté en base64).
  "site.media.upload": async (p) => {
    const supabase = await db();
    const kind = str(p["kind"]) === "video" ? "video" : "image";
    const bucket = kind === "video" ? "site-banner-videos" : "site-banners";
    const contentType = str(p["contentType"]) || (kind === "video" ? "video/mp4" : "image/jpeg");
    const raw = str(p["dataBase64"]);
    if (!raw) throw new Error("empty_file");
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    const ext = (str(p["name"]).split(".").pop() || (kind === "video" ? "mp4" : "jpg"))
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const fileName = (kind === "video" ? "banner-video-" : "banner-") + Date.now() + "." + ext;
    const { error } = await supabase.storage.from(bucket).upload(fileName, bytes, {
      contentType,
      upsert: true,
      cacheControl: "31536000, immutable",
    });
    if (error) throw new Error(error.message);
    const { data: pub } = supabase.storage.from(bucket).getPublicUrl(fileName);
    return { url: pub.publicUrl, bucket, path: fileName, type: kind };
  },

  // Suppression d'un fichier de bannière/vidéo (ciblée, jamais en masse).
  "site.media.delete": async (p) => {
    const supabase = await db();
    const bucket = str(p["bucket"]);
    const path = str(p["path"]);
    if (!bucket || !path) throw new Error("missing_params");
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },

  // --- Website / Application (PWA) -----------------------------------------
  // Colonnes `pwa_*` réelles de `site_settings` (ligne unique de cette base).
  "pwa.settings.get": async () => {
    const supabase = await db();
    const { data, error } = await supabase
      .from("site_settings")
      .select("*")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const row = (data ?? {}) as Record<string, unknown>;
    const settings: Record<string, unknown> = {};
    for (const key of Object.keys(row)) {
      if (key.startsWith("pwa_") || key === "updated_at") settings[key] = row[key];
    }
    return { settings, telegram_install_link: await tgInstallLink(supabase, row) };
  },

  "pwa.settings.save": async (p) => {
    const supabase = await db();
    const values: Record<string, unknown> = {};
    const text = (k: string) => {
      if (typeof p[k] === "string") values[k] = p[k];
    };
    text("pwa_name");
    text("pwa_short_name");
    text("pwa_description");
    text("pwa_theme_color");
    text("pwa_background_color");
    text("pwa_display");
    text("pwa_orientation");
    if ("pwa_icon_url" in p) values["pwa_icon_url"] = str(p["pwa_icon_url"]) || null;
    // Colonne tableau dans cette base.
    if ("pwa_categories" in p) {
      const raw = p["pwa_categories"];
      values["pwa_categories"] = Array.isArray(raw)
        ? raw.map((v) => String(v))
        : String(raw ?? "")
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean);
    }
    // Noms réels : pwa_icon_maskable / pwa_install_prompt_enabled.
    if ("pwa_maskable" in p || "pwa_icon_maskable" in p)
      values["pwa_icon_maskable"] = Boolean(p["pwa_icon_maskable"] ?? p["pwa_maskable"]);
    if ("pwa_install_prompt" in p || "pwa_install_prompt_enabled" in p)
      values["pwa_install_prompt_enabled"] = Boolean(
        p["pwa_install_prompt_enabled"] ?? p["pwa_install_prompt"],
      );
    // 4.103.0 — section Telegram Mini App (écran d'accueil)
    for (const k of ["pwa_tg_enabled", "pwa_tg_auto"]) if (k in p) values[k] = Boolean(p[k]);
    for (const k of ["pwa_tg_title", "pwa_tg_text", "pwa_tg_button", "pwa_tg_app_short_name"])
      if (k in p) values[k] = str(p[k]).slice(0, 500) || null;
    if ("pwa_tg_delay_s" in p) values["pwa_tg_delay_s"] = Math.min(120, Math.max(0, Math.floor(num(p["pwa_tg_delay_s"], 4))));
    if ("pwa_tg_redisplay_days" in p) values["pwa_tg_redisplay_days"] = Math.min(365, Math.max(0, Math.floor(num(p["pwa_tg_redisplay_days"], 7))));
    values["updated_at"] = new Date().toISOString();

    const { data: existing } = await supabase
      .from("site_settings")
      .select("id")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    const { data, error } = existing
      ? await supabase.from("site_settings").update(values as any).eq("id", existing.id).select("*").maybeSingle()
      : await supabase.from("site_settings").insert(values as any).select("*").maybeSingle();
    if (error) throw new Error(error.message);
    const row = (data ?? {}) as Record<string, unknown>;
    const settings: Record<string, unknown> = {};
    for (const key of Object.keys(row)) {
      if (key.startsWith("pwa_") || key === "updated_at") settings[key] = row[key];
    }
    return { saved: true, settings, telegram_install_link: await tgInstallLink(supabase, row) };
  },

  // --- Website / SEO & Visibilité ------------------------------------------
  // 4.68.0 — Le stockage est détecté automatiquement : table dédiée
  // `seo_settings` (colonnes courtes) ou colonnes `seo_*` de `site_settings`.
  // Le panel parle TOUJOURS en clés canoniques `seo_*`.
  "seo.settings.get": async () => {
    const store = await import("@/lib/seo/seo-store.server");
    const storage = await store.seoStore();
    if (storage === "seo_settings") {
      const seo = await import("@/lib/seo/seo.server");
      const res = (await seo.getSeoSettingsAdmin()) as unknown as { settings: Record<string, unknown> };
      return { storage, settings: { ...res.settings, ...store.toCanonical(res.settings) } };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any)
      .from("site_settings")
      .select("*")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    const row = (data ?? {}) as Record<string, unknown>;
    const settings: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) if (k.startsWith("seo_")) settings[k] = v;
    return { storage, settings };
  },

  "seo.settings.save": async (p) => {
    const store = await import("@/lib/seo/seo-store.server");
    const storage = await store.seoStore();
    const input = (p["settings"] && typeof p["settings"] === "object"
      ? (p["settings"] as Record<string, unknown>)
      : p) as Record<string, unknown>;

    if (storage === "seo_settings") {
      // Validation locale identique au panel admin interne.
      const settings = store.toColumns(input, storage);
      const seo = await import("@/lib/seo/seo.server");
      await seo.updateSeoSettings({ settings, admin_label: "panel-bridge" });
      const res = (await seo.getSeoSettingsAdmin()) as unknown as { settings: Record<string, unknown> };
      return { saved: true, storage, settings: { ...res.settings, ...store.toCanonical(res.settings) } };
    }

    const values = store.toColumns(input, storage);
    values["updated_at"] = new Date().toISOString();
    const { dropped } = await store.saveTolerant(storage, values);
    (await import("@/lib/seo/seo.server")).invalidateSeoCache();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any)
      .from("site_settings")
      .select("*")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    const row = (data ?? {}) as Record<string, unknown>;
    const settings: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) if (k.startsWith("seo_")) settings[k] = v;
    return { saved: true, storage, settings, ...(dropped.length ? { dropped } : {}) };
  },




  // --- Outils / Bot Telegram : configuration --------------------------------
  // Le jeton ne sort JAMAIS d'ici : stocké chiffré dans `telegram_config`.
  "telegram.bot.config.get": async () => {
    const row = await telegramBotRow();
    return { config: await telegramBotPublicConfig(row) };
  },

  "telegram.bot.config.save": async (p) => {
    const missing = missingBridgeSecret();
    if (missing) return missing;

    const supabase = await db();
    const values: Record<string, unknown> = {};
    const touched: ("main" | "backup" | "support")[] = [];
    const existingRow = await telegramBotRow();
    const wantsReencrypt = p["reencrypt"] === true || str(p["encryptionFormat"]) === "current";

    // 4.59.2 — les colonnes username sont FACULTATIVES : on n'écrit une clé
    // username que si un alias existe réellement dans la ligne lue.
    const setUsername = (kind: keyof typeof USERNAME_ALIASES, value: string | null) => {
      const col = pickColumn(existingRow, [...USERNAME_ALIASES[kind]]);
      if (col) values[col] = value;
    };

    if (p["clearToken"]) {
      values["bot_token_encrypted"] = null;
      setUsername("main", null);
      values["is_connected"] = false;
      touched.push("main");
    } else if (str(p["token"]).trim()) {
      const token = str(p["token"]).trim();
      const me = await telegramGetMe(token);
      if (!me.ok) throw new Error("telegram_invalid_token" + (me.error ? ":" + me.error : ""));
      values["bot_token_encrypted"] = await encryptSecret(token);
      setUsername("main", me.username ?? null);
      if (!existingRow || "bot_name" in existingRow) values["bot_name"] = me.name ?? null;
      values["is_connected"] = true;
      touched.push("main");
    }

    if (p["clearBackup"]) {
      values["backup_bot_token_encrypted"] = null;
      setUsername("backup", null);
      values["backup_bot_enabled"] = false;
      touched.push("backup");
    } else if (str(p["backupToken"]).trim()) {
      const backup = str(p["backupToken"]).trim();
      const me = await telegramGetMe(backup);
      if (!me.ok) throw new Error("telegram_invalid_backup_token" + (me.error ? ":" + me.error : ""));
      values["backup_bot_token_encrypted"] = await encryptSecret(backup);
      setUsername("backup", me.username ?? null);
      touched.push("backup");
    }
    if (typeof p["backupEnabled"] === "boolean") {
      values["backup_bot_enabled"] = p["backupEnabled"];
      touched.push("backup");
    }

    if (p["clearSupport"]) {
      values["support_bot_token_encrypted"] = null;
      setUsername("support", null);
      values["support_bot_enabled"] = false;
      touched.push("support");
    } else if (str(p["supportToken"]).trim()) {
      const support = str(p["supportToken"]).trim();
      const me = await telegramGetMe(support);
      if (!me.ok) throw new Error("telegram_invalid_support_token" + (me.error ? ":" + me.error : ""));
      values["support_bot_token_encrypted"] = await encryptSecret(support);
      setUsername("support", me.username ?? null);
      if (existingRow && "support_bot_name" in existingRow) values["support_bot_name"] = me.name ?? null;
      touched.push("support");
    }
    if (typeof p["supportEnabled"] === "boolean") {
      values["support_bot_enabled"] = p["supportEnabled"];
      touched.push("support");
    }

    // Réécriture au format courant "iv:ciphertext" si le panel le demande.
    if (wantsReencrypt) {
      const columns: Record<"main" | "backup" | "support", string> = {
        main: "bot_token_encrypted",
        backup: "backup_bot_token_encrypted",
        support: "support_bot_token_encrypted",
      };
      const onlyKind = str(p["reencryptKind"]).trim().toLowerCase();
      const { telegramTokenFormat } = await import("@/lib/server/telegram-token-crypto.server");
      for (const [key, col] of Object.entries(columns) as [keyof typeof columns, string][]) {
        if (onlyKind && onlyKind !== key) continue;
        if (col in values) continue;
        const stored = str(existingRow?.[col]);
        if (!stored || telegramTokenFormat(stored) === "current") continue;
        const plain = await tgToken(stored);
        if (!plain) continue; // lecture impossible → on n'efface JAMAIS l'existant
        const me = await telegramGetMe(plain);
        if (!me.ok) continue; // validation getMe échouée → on ne touche à rien
        values[col] = await encryptSecret(plain);
        touched.push(key);
      }
    }

    if ("siteBaseUrl" in p) values["site_base_url"] = str(p["siteBaseUrl"]).trim() || null;

    // ID Telegram de l'admin : plusieurs alias possibles côté panel ET en base.
    const ADMIN_ID_KEYS = ["adminChatId", "admin_chat_id", "adminId", "admin_id", "chatId", "chat_id"];
    const adminKey = ADMIN_ID_KEYS.find((k) => k in p);
    let adminTouched = false;
    let adminCols: string[] = [];
    let adminValue: string | null = null;
    if (adminKey) {
      const raw = chatIdStr(p[adminKey]).trim();
      const negative = raw.startsWith("-");
      const digits = raw.replace(/[^0-9]/g, "");
      const cleaned = digits ? (negative ? "-" : "") + digits : "";
      const { ADMIN_CHAT_ID_COLUMNS } = await import("@/lib/server/admin-chat-id.server");
      // Écrit dans TOUTES les colonnes alias présentes (au minimum admin_chat_id).
      const present = ADMIN_CHAT_ID_COLUMNS.filter((c) => existingRow && c in existingRow);
      adminCols = present.length ? [...present] : ["admin_chat_id"];
      adminValue = cleaned || null; // valeur vide = suppression volontaire
      for (const c of adminCols) values[c] = adminValue;
      adminTouched = true;
    }


    const bots = Array.from(new Set(touched));

    if (Object.keys(values).length === 0) {
      if (adminTouched && false) {
        return {
          saved: true,
          config: await telegramBotPublicConfig(await telegramBotRow()),
          error: null,
          webhooks: {},
          site_base_url_used: null,
          site_base_url_corrected: false,
        };
      }
      throw new Error("nothing_to_save");
    }
    values["updated_at"] = new Date().toISOString();

    const existing = existingRow;
    const { error } = existing
      ? await supabase.from(TELEGRAM_BOT_TABLE).update(values as never).eq("id", existing["id"] as number)
      : await supabase.from(TELEGRAM_BOT_TABLE).insert({ id: 1, ...values } as never);
    if (error) throw new Error(error.message);

    // Relecture : l'ID admin doit être réellement enregistré dans chaque colonne.
    if (adminTouched) {
      const { data: reread } = await (supabase.from(TELEGRAM_BOT_TABLE) as any).select("*").eq("id", 1).maybeSingle();
      for (const c of adminCols) {
        const got = reread?.[c] == null ? null : String(reread[c]).trim() || null;
        if (got !== adminValue) throw new Error("admin_chat_id_not_persisted");
      }
    }

    // Déploiement du webhook UNIQUEMENT pour les bots réellement modifiés.
    const webhooks: Record<string, TgHookResult> = {};
    let syncError: string | undefined;
    let baseUsed: string | null = null;
    let corrected = false;
    for (const bot of bots) {
      const sync = await telegramSyncWebhooks(bot, p["siteBaseUrl"]);
      if (sync.error) syncError = sync.error;
      Object.assign(webhooks, sync.webhooks);
      baseUsed = sync.site_base_url_used ?? baseUsed;
      corrected = corrected || Boolean(sync.site_base_url_corrected);
    }

    return {
      saved: true,
      config: await telegramBotPublicConfig(await telegramBotRow()),
      error: syncError ?? null,
      webhooks,
      site_base_url_used: baseUsed,
      site_base_url_corrected: corrected,
    };
  },

  // Etat des webhooks côté Telegram (getWebhookInfo pour chaque bot).
  "telegram.bot.webhook.status": async (p) => {
    const missing = missingBridgeSecret();
    if (missing) return missing;

    const row = await telegramBotRow();
    const { base, detected, stored, corrected } = await tgSiteBaseInfo(row, p["siteBaseUrl"]);
    if (!base) return { error: "missing_site_base_url" };
    const expected_main_url = `${base}/api/public/telegram-webhook?bot=main`;
    const expected_backup_url = `${base}/api/public/telegram-webhook?bot=backup`;
    const expected_support_url = `${base}/api/public/telegram-support-webhook?bot=support`;

    const { telegramTokenFormat, getLastTelegramTokenError, tryDecryptTelegramToken } = await import(
      "@/lib/server/telegram-token-crypto.server"
    );
    const tokenError = getLastTelegramTokenError();

    const info = async (bot: "main" | "backup" | "support", column: string, expected: string) => {
      const encrypted = str(row?.[column]);
      const domain = base.replace(/^https?:\/\//i, "");
      const format = telegramTokenFormat(encrypted);
      if (!encrypted) {
        return {
          bot,
          configured: false,
          hasToken: false,
          skipped: true,
          reason: "no_token",
          domain,
          expectedUrl: expected,
          expected_url: expected,
          currentUrl: null,
          url: null,
          tokenFormat: format,
          token_format: format,
          pendingUpdateCount: 0,
          pending_update_count: 0,
          last_error_message: null,
        };
      }
      const token = await tryDecryptTelegramToken(encrypted);
      if (!token) {
        return {
          bot,
          configured: false,
          hasToken: true,
          domain,
          expectedUrl: expected,
          expected_url: expected,
          currentUrl: null,
          url: null,
          tokenFormat: format,
          token_format: format,
          lastError: getLastTelegramTokenError(),
          pendingUpdateCount: 0,
          pending_update_count: 0,
          last_error_message: null,
        };
      }
      const res = await tgApi(token, "getWebhookInfo");
      const r = (res.data?.["result"] ?? {}) as Record<string, unknown>;
      const url = str(r["url"]) || null;
      const pending = Number(r["pending_update_count"] ?? 0);
      return {
        bot,
        configured: Boolean(url) && url === expected,
        hasToken: true,
        domain,
        expectedUrl: expected,
          expected_url: expected,
        currentUrl: url,
        url,
        tokenFormat: format,
          token_format: format,
        pendingUpdateCount: pending,
        pending_update_count: pending,
        lastError: str(r["last_error_message"]) || null,
        last_error_message: str(r["last_error_message"]) || null,
      };
    };

    return {
      expected_main_url,
      expected_support_url,
      site_base_url_used: base,
      site_base_url_detected: detected,
      site_base_url_stored: stored,
      site_base_url_corrected: corrected,
      tokenFormat: {
        main: telegramTokenFormat(str(row?.["bot_token_encrypted"])),
        backup: telegramTokenFormat(str(row?.["backup_bot_token_encrypted"])),
        support: telegramTokenFormat(str(row?.["support_bot_token_encrypted"])),
      },
      lastError: tokenError,
      secrets: {
        aes_encryption_key: Boolean(process.env["AES_ENCRYPTION_KEY"]),
        service_role_key: Boolean(process.env["SUPABASE_SERVICE_ROLE_KEY"]),
        name_domaine: Boolean(process.env["NAME_DOMAINE"]),
      },
      expected_backup_url,
      main: await info("main", "bot_token_encrypted", expected_main_url),
      backup: await info("backup", "backup_bot_token_encrypted", expected_backup_url),
      support: await info("support", "support_bot_token_encrypted", expected_support_url),
    };
  },

  // (Re)déploiement forcé, ciblé ou global.
  "telegram.bot.webhook.deploy": async (p) => {
    const missing = missingBridgeSecret();
    if (missing) return missing;

    const w = str(p["which"] ?? p["bot"]);
    const which = w === "main" || w === "backup" || w === "support" ? w : undefined;

    // Bot sans jeton : résultat non bloquant, jamais une erreur.
    if (which) {
      const row = await telegramBotRow();
      const column =
        which === "backup"
          ? "backup_bot_token_encrypted"
          : which === "support"
            ? "support_bot_token_encrypted"
            : "bot_token_encrypted";
      if (!str(row?.[column])) {
        return { ok: true, skipped: true, reason: "no_token", bot: which, webhooks: {} };
      }
    }

    const sync = await telegramSyncWebhooks(which, p["siteBaseUrl"]);
    if (sync.error) return { ok: false, error: sync.error, webhooks: {} };
    // 4.119.0 — bouton de menu Mini App par défaut, bot PRINCIPAL uniquement.
    const mainHook = sync.webhooks["main"];
    if (mainHook?.ok && !mainHook.removed && sync.site_base_url_used) {
      const url = `${sync.site_base_url_used.replace(/\/+$/, "")}/`;
      let menu_button: Record<string, unknown>;
      try {
        const tok = await tgToken((await telegramBotRow())?.["bot_token_encrypted"]);
        if (!tok) menu_button = { ok: false, url, error: "no_token" };
        else {
          const cur = await tgApi(tok, "getChatMenuButton", {});
          const type = str((cur.data?.["result"] as Record<string, unknown> | undefined)?.["type"]);
          if (cur.ok && type === "web_app") menu_button = { ok: true, skipped: "already_configured" };
          else {
            const body = { menu_button: { type: "web_app", text: "🛍️ BOUTIQUE", web_app: { url } } };
            let set = await tgApi(tok, "setChatMenuButton", body);
            if (!set.ok) {
              const ra = Number((set.data?.["parameters"] as Record<string, unknown> | undefined)?.["retry_after"])
                || Number(/retry after (\d+)/i.exec(str(set.data?.["description"]))?.[1]);
              if (ra) {
                await new Promise((r) => setTimeout(r, Math.min(ra, 30) * 1000));
                set = await tgApi(tok, "setChatMenuButton", body);
              }
            }
            menu_button = set.ok
              ? { ok: true, url }
              : { ok: false, url, error: str(set.data?.["description"]) || "setChatMenuButton_failed" };
          }
        }
      } catch (e) {
        menu_button = { ok: false, url, error: e instanceof Error ? e.message : "menu_button_error" };
      }
      sync.webhooks["main"] = { ...mainHook, menu_button } as TgHookResult;
    }
    return {
      ok: true,
      webhooks: sync.webhooks,
      site_base_url_used: sync.site_base_url_used ?? null,
      site_base_url_corrected: Boolean(sync.site_base_url_corrected),
    };
  },



  // Test de connexion : getMe exécuté ICI, avec le jeton local.
  "telegram.bot.test": async (p) => {
    const row = await telegramBotRow();
    const which =
      str(p["which"]) === "backup"
        ? "backup_bot_token_encrypted"
        : str(p["which"]) === "support"
          ? "support_bot_token_encrypted"
          : "bot_token_encrypted";
    const token = await tgToken(row?.[which]);
    if (!token) return { ok: false, error: "no_token" };
    return telegramGetMe(token);
  },

  // --- Outils / Bot Telegram : messages d'accueil ---------------------------
  // Quatre blocs indépendants (accueil, captcha, vérification, bot de secours)
  // stockés dans la ligne unique de `telegram_welcome`. Patch PARTIEL par bloc.
  // --- Dons en étoiles Telegram (kit 4.102.0) --------------------------------
  "telegram.donations.settings.get": async () => {
    const { loadDonationConfig } = await import("@/lib/webhooks/telegram-donations.server");
    const sb = await db();
    const { data: row } = await (sb as any).from("telegram_config").select("bot_username").eq("id", 1).maybeSingle();
    const u = str(row?.bot_username).replace(/^@/, "");
    return { settings: await loadDonationConfig(sb), link: u ? `https://t.me/${u}?start=donation` : null };
  },

  "telegram.donations.settings.save": async (p) => {
    const patch: Record<string, unknown> = {};
    if (typeof p["donations_enabled"] === "boolean") patch.donations_enabled = p["donations_enabled"];
    if (Array.isArray(p["donation_amounts"])) {
      const a = (p["donation_amounts"] as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 100000).slice(0, 8);
      if (!a.length) throw new Error("Au moins un montant valide est requis.");
      patch.donation_amounts = a;
    }
    if ("donation_welcome_text" in p) patch.donation_welcome_text = str(p["donation_welcome_text"]).slice(0, 2000) || null;
    if ("donation_thanks_text" in p) patch.donation_thanks_text = str(p["donation_thanks_text"]).slice(0, 2000) || null;
    if ("donation_min" in p) patch.donation_min = Math.max(1, Math.floor(num(p["donation_min"], 1)));
    if ("donation_max" in p) patch.donation_max = Math.min(100000, Math.max(1, Math.floor(num(p["donation_max"], 10000))));
    const sb = (await db()) as any;
    const { error } = await sb.from("telegram_config").update(patch).eq("id", 1);
    if (error) throw new Error(error.message);
    const { loadDonationConfig } = await import("@/lib/webhooks/telegram-donations.server");
    return { ok: true, settings: await loadDonationConfig(sb) };
  },

  "telegram.donations.list": async (p) => {
    const limit = Math.min(500, Math.max(1, Math.floor(num(p["limit"], 100))));
    const sb = (await db()) as any;
    const { data, error } = await sb
      .from("telegram_star_donations")
      .select("id, chat_id, username, stars, telegram_payment_charge_id, created_at")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    const items = data ?? [];
    return { ok: true, items, total_stars: items.reduce((s: number, r: any) => s + Number(r.stars || 0), 0) };
  },

  // 4.107.1 — couleurs (style) et émojis premium des boutons appliqués par le bot.
  "telegram.buttons.style": async () => ({
    supported: true,
    styles: ["", "primary", "success", "danger"],
    fields: { style: "style", emoji: "icon_custom_emoji_id" },
  }),

  "telegram.welcome.get": async () => {
    const row = (await telegramWelcomeRow()) ?? {};
    return { config: await telegramWelcomeConfig(row) };
  },

  "telegram.welcome.save": async (p) => {
    const supabase = await db();
    const section = str(p["section"]);
    const values: Record<string, unknown> = {};
    const setText = (key: string, column: string) => {
      if (key in p) values[column] = str(p[key]).slice(0, 4000);
    };
    const setBool = (key: string, column: string) => {
      if (key in p) values[column] = Boolean(p[key]);
    };
    const setImage = (key: string, column: string) => {
      if (key in p) values[column] = str(p[key]) || null;
    };
    const setButtons = (key: string, column: string) => {
      if (Array.isArray(p[key])) values[column] = telegramNormalizeButtons(p[key] as unknown[]);
    };

    if (section === "welcome") {
      setImage("image_url", "image_url");
      setText("message", "message_text");
      setButtons("buttons", "buttons");
    } else if (section === "captcha") {
      setBool("enabled", "captcha_enabled");
      setText("message", "captcha_message");
      setText("button_text", "captcha_button_text");
    } else if (section === "verification") {
      setBool("enabled", "subscription_enabled");
      setBool("main_bot", "main_subscription_enabled");
      setBool("backup_bot", "backup_subscription_enabled");
      if ("miniapp" in p) values["subscription_miniapp_enabled"] = Boolean(p["miniapp"]);
      else if ("miniapp_enabled" in p) values["subscription_miniapp_enabled"] = Boolean(p["miniapp_enabled"]);
      else if ("web_verification" in p) values["subscription_miniapp_enabled"] = Boolean(p["web_verification"]);
      setImage("image_url", "subscription_image_url");
      setText("message", "subscription_invite_text");
      setText("verify_label", "subscription_verify_button");
      setText("not_joined_message", "subscription_failed_message");
      setText("success_message", "subscription_success_message");
      setButtons("buttons", "subscription_buttons");
      // 4.66.0 : la porte d'abonnement web consomme `subscription_bot_targets`
      // et `subscription_targets` — on les dérive des boutons enregistrés.
      if (Array.isArray(p["buttons"])) {
        const normalized = telegramNormalizeButtons(p["buttons"] as unknown[]);
        // 4.67.0 : chaque cible bot embarque son pseudo et son lien `t.me`,
        // résolus avec le jeton DE CE BOT uniquement (jamais un autre).
        const botRowForTargets = await telegramBotRow();
        const resolvedByKind: Record<string, { username: string }> = {};
        const resolveKind = async (kind: "main" | "backup") => {
          if (!resolvedByKind[kind]) {
            const r = await telegramResolveBot(botRowForTargets, kind);
            resolvedByKind[kind] = { username: r.username };
          }
          return resolvedByKind[kind]!.username;
        };
        const botButtons = normalized.filter((b) => str(b["type"]) === "bot");
        const botTargetsOut: Record<string, unknown>[] = [];
        for (let index = 0; index < botButtons.length; index++) {
          const b = botButtons[index]!;
          const kind = (telegramButtonBotKind(b) ?? "main") as "main" | "backup";
          const username = await resolveKind(kind);
          botTargetsOut.push({
            kind,
            bot_kind: kind,
            username: username || null,
            url: username ? `https://t.me/${username}?start=sub` : null,
            button_label: str(b["label"]) || str(b["text"]),
            row: Number(b["row"] ?? index),
            sort_order: index,
          });
        }
        values["subscription_bot_targets"] = botTargetsOut;

        values["subscription_targets"] = normalized
          .filter((b) => str(b["type"]) === "invite")
          .flatMap((b, index) =>
            ((b["targets"] as unknown[]) ?? []).map((t) => ({
              chat_id: str(t),
              button_label: str(b["label"]) || str(b["text"]),
              row: Number(b["row"] ?? index),
              sort_order: index,
            })),
          );
      }

    } else if (section === "backup") {
      setBool("captcha", "backup_captcha_enabled");
      setBool("welcome", "backup_welcome_enabled");
      if ("reception" in p) {
        const botRow = await telegramBotRow();
        if (botRow?.["id"]) {
          await (supabase.from(TELEGRAM_BOT_TABLE) as any)
            .update({ backup_bot_enabled: Boolean(p["reception"]), updated_at: new Date().toISOString() })
            .eq("id", botRow["id"]);
        }
      }
    } else if (section === "announcements") {
      setBool("reception", "announcements_reception");
      setBool("captcha", "announcements_captcha");
      setBool("welcome", "announcements_welcome_enabled");
    } else if (section === "support") {
      setBool("reception", "support_reception");
      setBool("captcha", "support_captcha");
      setBool("welcome", "support_welcome_enabled");
    } else {
      throw new Error("unknown_section");
    }

    // 4.98.3 : champs Mini App — jamais retirés silencieusement.
    const MINIAPP_COLUMNS: Record<string, string> = {
      subscription_miniapp: "boolean DEFAULT false",
      subscription_miniapp_enabled: "boolean DEFAULT false",
      captcha_mode: "text DEFAULT 'miniapp'",
      captcha_button_text: "text",
      captcha_validity_days: "integer DEFAULT 7",
    };
    if (section === "verification" && "subscription_miniapp_enabled" in values) {
      values["subscription_miniapp"] = values["subscription_miniapp_enabled"];
    }
    if (section === "captcha") {
      if ("mode" in p || "captcha_mode" in p) {
        values["captcha_mode"] = str(p["mode"] ?? p["captcha_mode"]) === "text" ? "text" : "miniapp";
      }
      const vd = p["validity_days"] ?? p["captcha_validity_days"];
      if (vd !== undefined) values["captcha_validity_days"] = Math.min(90, Math.max(1, Math.round(Number(vd) || 7)));
    }
    const miniappRequested: Record<string, unknown> = {};
    for (const k of Object.keys(MINIAPP_COLUMNS)) if (k in values) miniappRequested[k] = values[k];
    let repaired = false;
    const skipped: string[] = [];
    if (Object.keys(values).length > 0) {
      values["updated_at"] = new Date().toISOString();
      const existing = await telegramWelcomeRow();
      // 4.63.0 : une colonne absente du schéma local ne doit JAMAIS faire échouer
      // tout l'enregistrement — on la retire du payload et on réessaie.
      for (let attempt = 0; attempt < 12; attempt++) {
        const { error } = existing?.["id"]
          ? await (supabase.from(TELEGRAM_WELCOME_TABLE) as any).update(values).eq("id", existing["id"])
          : await (supabase.from(TELEGRAM_WELCOME_TABLE) as any).insert({ id: 1, ...values });
        if (!error) break;
        const msg = String(error.message || "");
        const m =
          /Could not find the '([^']+)' column/i.exec(msg) ||
          /column "([^"]+)" of relation/i.exec(msg) ||
          /column ([A-Za-z0-9_]+) does not exist/i.exec(msg);
        const column = m?.[1];
        if (!column || !(column in values)) throw new Error(msg);
        // 4.98.3 : colonne Mini App manquante → réparation additive, une seule fois.
        if (column in MINIAPP_COLUMNS) {
          if (repaired) throw new Error(`Réglage Mini App « ${column} » impossible à enregistrer : colonne absente après réparation.`);
          repaired = true;
          const sql = Object.entries(MINIAPP_COLUMNS)
            .map(([c, t]) => `ALTER TABLE public.${TELEGRAM_WELCOME_TABLE} ADD COLUMN IF NOT EXISTS ${c} ${t};`)
            .join("\n");
          const { error: repErr } = await (supabase as any).rpc("exec_migration_sql", { p_sql: sql });
          if (repErr) throw new Error(`Réparation des réglages Mini App impossible : ${repErr.message}`);
          await (supabase as any).rpc("exec_migration_sql", { p_sql: "NOTIFY pgrst, 'reload schema';" }).catch?.(() => null);
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        delete values[column];
        skipped.push(column);
        if (Object.keys(values).filter((k) => k !== "updated_at").length === 0) break;
      }
    }

    const finalRow = (await telegramWelcomeRow()) ?? {};
    for (const [k, v] of Object.entries(miniappRequested)) {
      const got = finalRow[k];
      const same = typeof v === "boolean" ? Boolean(got) === v : String(got ?? "") === String(v ?? "");
      if (!same) throw new Error(`Le réglage Mini App « ${k} » n'a pas été conservé après enregistrement.`);
    }

    return {
      saved: true,
      repaired,
      skipped_columns: skipped,
      config: await telegramWelcomeConfig(finalRow),
    };
  },

  // Canaux / groupes connus du bot : alimente les sélecteurs « Invitations ».
  "telegram.channels.list": async () => {
    const supabase = await db();
    const channels = new Map<string, Record<string, unknown>>();
    for (const table of TELEGRAM_CHANNEL_TABLES) {
      const { data, error } = await (supabase.from(table as never) as any).select("*").limit(200);
      if (error) continue;
      for (const raw of (data ?? []) as Record<string, unknown>[]) {
        const status = str(raw["bot_status"] ?? raw["status"]).toLowerCase();
        // Un canal quitté / supprimé / banni ne doit plus être proposé.
        const inactive =
          raw["is_active"] === false ||
          raw["active"] === false ||
          Boolean(str(raw["left_at"])) ||
          Boolean(str(raw["deleted_at"])) ||
          ["kicked", "left", "banned", "deleted", "removed"].includes(status);
        const item = {
          chat_id: chatIdStr(raw["chat_id"] ?? raw["channel_id"] ?? raw["telegram_id"] ?? raw["id"]),
          title: str(raw["title"] ?? raw["name"] ?? raw["channel_name"]),
          type: str(raw["chat_type"] ?? raw["type"]) || "channel",
          username: str(raw["username"] ?? raw["channel_username"]) || null,
          is_active: !inactive,
        };
        if (item.chat_id && item.is_active) channels.set(String(item.chat_id), item);
      }
    }
    return { items: Array.from(channels.values()).slice(0, 200) };
  },


  // --- Outils / Bot Telegram : Notifications Bot ---------------------------
  // Une ligne par clé (admin.* et user.*). Le panel envoie une seule clé :
  // on n'écrase jamais les autres lignes.
  "telegram.notifications.get": async () => {
    return { config: await telegramNotificationsConfig() };
  },

  "telegram.notifications.save": async (p) => {
    const supabase = await db();
    const key = str(p["key"]).slice(0, 64);
    if (!key) throw new Error("missing_key");
    const audience = str(p["audience"]) === "user" ? "user" : "admin";
    const table = TELEGRAM_NOTIF_TABLES[audience];

    const values: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if ("enabled" in p) values["is_enabled"] = Boolean(p["enabled"]);
    if ("message" in p) values["message_template"] = str(p["message"]).slice(0, 4000);
    if (Array.isArray(p["buttons"])) values["buttons"] = telegramNotifButtonsIn(p["buttons"]);

    const { data: existing } = await (supabase.from(table) as any)
      .select("id")
      .eq("event_key", key)
      .maybeSingle();
    if (!existing?.["id"]) throw new Error("unknown_notification");

    const { error } = await (supabase.from(table) as any)
      .update(values)
      .eq("id", existing["id"]);
    if (error) throw new Error(error.message);

    return { saved: true, config: await telegramNotificationsConfig() };
  },

  // Test : envoi au compte admin lié, avec le jeton LOCAL.
  "telegram.notifications.test": async (p) => {
    const chatId = await telegramAdminChatId();
    if (!chatId) return { ok: false, error: "no_admin_chat_id" };

    const botRow = (await telegramBotRow()) ?? {};
    const origin = str(botRow["site_base_url"]) || "";
    const buttons = telegramNotifButtonsOut(p["buttons"]);
    const keyboard = buttons
      .filter((b) => str(b["label"]) && str(b["url"]))
      .map((b) => {
        const url = str(b["url"]);
        const absolute = /^https?:\/\//i.test(url) ? url : origin.replace(/\/$/, "") + url;
        return [
          str(b["type"]) === "miniapp" && /^https:\/\//i.test(absolute)
            ? { text: str(b["label"]), web_app: { url: absolute } }
            : { text: str(b["label"]), url: absolute },
        ];
      })
      .filter((row) => /^https?:\/\//i.test(str((row[0] as any).url ?? (row[0] as any).web_app?.url)));

    const res = await telegramApi("sendMessage", {
      chat_id: chatId,
      text: "🧪 <i>Test</i>\n\n" + str(p["message"]).slice(0, 3800),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(keyboard.length ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    });
    return { ok: res.ok, error: res.error };
  },

  // --- Outils / Bot Telegram / Annonces ------------------------------------
  // Diffusion groupée : le panel prépare le contenu, l'envoi réel se fait ICI
  // avec le jeton local. Brouillons chiffrés + historique des envois.
  "telegram.broadcast.get": async () => {
    const supabase = await db();
    const botRow = (await telegramBotRow()) ?? {};

    // 4.17.0 : audience joignable dédupliquée, comptée par bot émetteur.
    const counts = { all: 0, active: 0, main: 0, backup: 0 };
    const seen = new Set<string>();
    for (const row of await telegramAudienceRows()) {
      const chatId = telegramChatIdOf(row);
      if (!chatId || chatId.startsWith("-")) continue;
      if (!telegramUserIsActive(row) || seen.has(chatId)) continue;
      seen.add(chatId);
      counts.all += 1;
      if (telegramUserBotKind(row) === "backup") counts.backup += 1;
      else counts.main += 1;
    }
    counts.active = seen.size;
    const recipients = seen.size;


    const { data: draftRows } = await supabase
      .from(TELEGRAM_BROADCAST_DRAFTS_TABLE)
      .select("id, name, encrypted_payload, updated_at")
      .order("updated_at", { ascending: false })
      .limit(100);
    const drafts: Record<string, unknown>[] = [];
    for (const row of (draftRows ?? []) as Record<string, unknown>[]) {
      let payload: Record<string, unknown> = {};
      try {
        const plain = await decryptField(row["encrypted_payload"]);
        payload = plain ? (JSON.parse(plain) as Record<string, unknown>) : {};
      } catch {
        payload = {};
      }
      drafts.push({
        id: row["id"],
        name: str(row["name"]),
        message: str(payload["message"]),
        media: telegramBroadcastMedia(payload["media"]),
        buttons: Array.isArray(payload["buttons"]) ? payload["buttons"] : [],
        bot: tgWhich(payload["bot"]),
        updated_at: row["updated_at"] ?? null,
      });
    }

    const { data: history } = await supabase
      .from(TELEGRAM_BROADCAST_HISTORY_TABLE)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    return {
      data: {
        recipients,
        has_backup: Boolean(await decryptField(botRow["backup_bot_token_encrypted"])),
        audience_counts: counts,
        drafts,
        history: (history ?? []).map((h) => {
          const row = h as Record<string, unknown>;
          return { ...row, message: str(row["message_text"]), bot: str(row["bot_target"]) || "main" };
        }),
        bot_username: str(botRow["bot_username"]) || null,
        backup_username: str(botRow["backup_bot_username"]) || null,
      },
    };
  },

  // 4.57.1 : réponse immédiate (< 3 s) puis diffusion en tâche de fond.
  // Le panel suit l'avancement via `telegram.broadcast.status` (lecture seule).
  "telegram.broadcast.send": async (p) => {
    const supabase = await db();
    const botRow = (await telegramBotRow()) ?? {};
    const which: TgBot = tgWhich(p["bot"]);
    const testOnly = p["testOnly"] === true;
    const message = str(p["message"]).slice(0, 4000);
    const media = telegramBroadcastMedia(p["media"]);
    const buttons = Array.isArray(p["buttons"]) ? p["buttons"] : [];
    // 4.123.0 — format enrichi (blocs validés avant toute création de job).
    let richBlocks: unknown[] | null = null;
    if (str(p["format"]) === "rich") {
      const { richNormalize } = await import("@/lib/telegram-rich.server");
      const v = richNormalize(p["rich_blocks"]);
      if (v.errors.length) return { sent: 0, failed: 0, total: 0, status: "failed", error: "rich_invalid", errors: v.errors };
      richBlocks = v.blocks;
    }
    const richTest = richBlocks
      ? await telegramRichSpec({ format: "rich", rich_blocks: richBlocks }, { inGroup: false, origin: str(botRow["site_base_url"]) })
      : null;

    if (testOnly) {
      const adminId = await telegramAdminChatId();
      if (!adminId) return { sent: 0, failed: 0, total: 0, error: "no_admin_chat_id", status: "failed" };
      const keyboard = telegramBroadcastKeyboard(buttons, str(botRow["site_base_url"]));
      const me = await telegramApi("getMe", {}, which);
      const expected = str(botRow[which === "backup" ? "backup_bot_username" : which === "announcements" ? "announcements_username" : "bot_username"]).replace(/^@/, "").toLowerCase();
      const senderUser = str(me.result?.["username"]);
      if (!me.ok || (expected && senderUser.toLowerCase() !== expected)) {
        return { sent: 0, failed: 1, blocked: 0, total: 1, error: "sender_mismatch", status: "failed", sender_username: senderUser || null };
      }
      const res = richTest
        ? await telegramRichDeliver(adminId, richTest, which)
        : await telegramBroadcastDeliver(adminId, message, media, keyboard, which);
      const r0 = Array.isArray(res.result) ? res.result[0] : res.result;
      const ok = res.ok && Boolean(r0?.["message_id"]);
      const isBlocked = !ok && telegramIsBlockedError(res.error, (res as any).status);
      return {
        sent: ok ? 1 : 0,
        failed: ok ? 0 : 1,
        blocked: isBlocked ? 1 : 0,
        total: 1,
        error: ok ? null : res.ok ? "no_message_id" : res.error ?? null,
        status: ok ? "sent" : "failed",
        sender_username: senderUser,
      };
    }

    // 4.101.1 — Anti-rejeu réseau uniquement : le panel envoie un request_id
    // unique par clic. Le même request_id renvoie le même job ; un nouveau
    // clic (nouveau request_id) crée TOUJOURS une nouvelle diffusion, même
    // si le contenu est identique. Aucun blocage « même contenu ».
    const requestId = str(p["request_id"]).slice(0, 128);
    const key = await telegramBroadcastKey({
      request_id: requestId || crypto.randomUUID(),
      bot: which,
    });
    if (requestId) {
      const { data: same } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
        .select("*")
        .eq("idempotency_key", key)
        .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (same?.["id"]) {
        return telegramBroadcastPublic(same as Record<string, unknown>, true, "same_request");
      }
    }

    // Seule une diffusion RÉELLEMENT en cours (progrès < 3 min) bloque ce bot.
    // Les diffusions figées passent en "interrupted" et ne bloquent plus.
    const { live: running } = await telegramBroadcastLiveJob(which);
    if (running) {
      return telegramBroadcastPublic(running, true, "already_running");
    }

    // 4.17.0 : on ne cible que les comptes rattachés au bot émetteur choisi.
    let targets = await telegramAudienceChatIds(which);
    if (targets.length === 0 && which === "main") targets = await telegramAudienceChatIds();

    const now = new Date().toISOString();
    const { data: job, error } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
      .insert({
        message_text: message,
        buttons,
        media_count: media.length,
        bot_target: which,
        total: targets.length,
        sent: 0,
        failed: 0,
        cursor_index: 0,
        idempotency_key: key,
        payload: { message, media, buttons, bot: which, targets, format: richBlocks ? "rich" : "classic", rich_blocks: richBlocks },
        targets,
        blocked: 0,
        status: targets.length === 0 ? "sent" : "running",
        created_at: now,
        updated_at: now,
        ...(targets.length === 0 ? { finished_at: now } : {}),
      })
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    // 4.100.0 : rend la main immédiatement SANS rien envoyer ; les lots sont
    // pilotés par le serveur du panel via "telegram.broadcast.resume".
    return telegramBroadcastPublic(job as Record<string, unknown>);
  },

  // 4.100.0 : traite un lot (~12 s) sans verrou ni bail, puis renvoie
  // l'avancement et last_batch { processed, ms }.
  "telegram.broadcast.resume": async (p) => {
    let job = await telegramBroadcastJob(str(p["job_id"]));
    if (!job) throw new Error("job_not_found");
    // 4.101.1 : un job "interrupted" (figé) peut être relancé à la demande,
    // s'il n'y a pas déjà une autre diffusion vivante sur ce bot.
    if (str(job["status"]) === "interrupted") {
      const which: TgBot = tgWhich(job["bot_target"]);
      const { live } = await telegramBroadcastLiveJob(which);
      if (live && str(live["id"]) !== str(job["id"])) {
        return { ...telegramBroadcastPublic(live, true, "already_running"), last_batch: { processed: 0, ms: 0 } };
      }
      const supabase = await db();
      const now = new Date().toISOString();
      await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
        .update({ status: "running", error: null, finished_at: null, updated_at: now })
        .eq("id", str(job["id"]))
        .eq("status", "interrupted");
      job = (await telegramBroadcastJob(str(job["id"]))) ?? job;
    }
    if (str(job["status"]) !== "running") {
      return { ...telegramBroadcastPublic(job), last_batch: { processed: 0, ms: 0 } };
    }
    return await telegramBroadcastRun(job);
  },

  // Annulation : le job passe en "cancelled", "resume" n'envoie plus rien.
  "telegram.broadcast.cancel": async (p) => {
    const supabase = await db();
    const jobId = str(p["job_id"]);
    if (!jobId) throw new Error("job_id_required");
    const now = new Date().toISOString();
    const { error } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
      .update({ status: "cancelled", finished_at: now, updated_at: now, locked_until: null })
      .eq("id", jobId)
      .in("status", ["running", "interrupted"]);
    if (error) throw new Error(error.message);
    const job = await telegramBroadcastJob(jobId);
    if (!job) throw new Error("job_not_found");
    return telegramBroadcastPublic(job);
  },

  // Consultation d'avancement, sans rien envoyer.
  "telegram.broadcast.status": async (p) => {
    const job = await telegramBroadcastJob(str(p["job_id"]));
    if (!job) throw new Error("job_not_found");
    return telegramBroadcastPublic(job);
  },

  // Dernier job encore en cours pour ce bot : permet au panel de reprendre le
  // suivi quand la réponse de "send" s'est perdue (timeout réseau).
  "telegram.broadcast.current": async (p) => {
    const which: TgBot = tgWhich(p["bot"]);
    // 4.101.1 : les jobs figés sont libérés (interrupted) et signalés.
    const { live: row, stalled } = await telegramBroadcastLiveJob(which);
    if (!row) {
      return {
        job_id: null,
        status: "idle",
        total: 0,
        sent: 0,
        failed: 0,
        blocked: 0,
        remaining: 0,
        error: null,
        duplicate: false,
        reason: null,
        stalled: stalled > 0,
      };
    }
    return { ...telegramBroadcastPublic(row), stalled: false };
  },

  // 4.104.1 — Test silencieux par lots (compatibilité : { bot, offset, limit }).
  "telegram.broadcast.check": async (p) => {
    const which: TgBot = tgWhich(p["bot"]);
    const offset = Math.max(0, Number(p["offset"] ?? 0) || 0);
    const limit = Math.max(1, Math.min(5000, Number(p["limit"] ?? 5000) || 5000));
    const r = await telegramReachabilityBatch(which, offset, limit);
    return { bot: which, total: r.total, tested: r.tested, reachable: r.reachable, unreachable: r.unreachable, next_offset: offset + r.tested, done: offset + r.tested >= r.total };
  },

  // 4.105.0 — Test de joignabilité en tâche de fond (job en base).
  "telegram.broadcast.check.start": async (p) => {
    const supabase = await db();
    const which: TgBot = tgWhich(p["bot"]);
    const { data: running } = await (supabase as any).from(REACH_TABLE).select("*")
      .eq("bot", which).eq("status", "running").order("created_at", { ascending: false }).limit(5);
    for (const row of (running ?? []) as Record<string, unknown>[]) {
      const fresh = Date.now() - new Date(String(row["updated_at"])).getTime() < 600_000;
      if (fresh) return reachPublic(row, true);
      await (supabase as any).from(REACH_TABLE)
        .update({ status: "interrupted", error: "stalled", updated_at: new Date().toISOString() }).eq("id", row["id"]);
    }
    const total = (await telegramAudienceChatIds(which)).length;
    const { data, error } = await (supabase as any).from(REACH_TABLE)
      .insert({ bot: which, total, status: total === 0 ? "done" : "running" }).select("*").single();
    if (error) throw new Error(error.message);
    return reachPublic(data, false);
  },

  "telegram.broadcast.check.resume": async (p) => {
    const supabase = await db();
    const job = await telegramReachabilityJob(str(p["job_id"]));
    if (!job) throw new Error("job_not_found");
    if (job["status"] !== "running") return reachPublic(job, false);
    const tested0 = Number(job["tested"] ?? 0);
    const r = await telegramReachabilityBatch(tgWhich(job["bot"]), tested0, 5000);
    const tested = tested0 + r.tested;
    const total = r.total;
    const patch = {
      total,
      tested,
      reachable: Number(job["reachable"] ?? 0) + r.reachable,
      unreachable: Number(job["unreachable"] ?? 0) + r.unreachable,
      status: tested >= total ? "done" : "running",
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await (supabase as any).from(REACH_TABLE).update(patch).eq("id", job["id"]).select("*").single();
    if (error) throw new Error(error.message);
    return reachPublic(data, false);
  },

  "telegram.broadcast.check.status": async (p) => {
    const job = await telegramReachabilityJob(str(p["job_id"]));
    if (!job) throw new Error("job_not_found");
    return reachPublic(job, false);
  },

  "telegram.broadcast.check.current": async (p) => {
    const supabase = await db();
    const which: TgBot = tgWhich(p["bot"]);
    const { data } = await (supabase as any).from(REACH_TABLE).select("*").eq("bot", which)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!data) return { job_id: null, bot: which, status: "idle", total: 0, tested: 0, reachable: 0, unreachable: 0, remaining: 0, done: false, error: null, duplicate: false };
    return reachPublic(data, false);
  },




  "telegram.broadcast.draft.save": async (p) => {
    const supabase = await db();
    const name = str(p["name"]).slice(0, 120) || "Brouillon";
    const payload = JSON.stringify({
      message: str(p["message"]).slice(0, 4000),
      media: telegramBroadcastMedia(p["media"]),
      buttons: Array.isArray(p["buttons"]) ? p["buttons"] : [],
      bot: tgWhich(p["bot"]),
    });
    const encrypted = await encryptSecret(payload);
    const id = str(p["id"]);
    const { error } = id
      ? await supabase
          .from(TELEGRAM_BROADCAST_DRAFTS_TABLE)
          .update({ name, encrypted_payload: encrypted, updated_at: new Date().toISOString() })
          .eq("id", id)
      : await supabase
          .from(TELEGRAM_BROADCAST_DRAFTS_TABLE)
          .upsert(
            { name, encrypted_payload: encrypted, updated_at: new Date().toISOString() },
            { onConflict: "name" },
          );
    if (error) throw new Error(error.message);
    return await BRIDGE_ACTIONS["telegram.broadcast.get"]!({});
  },

  "telegram.broadcast.draft.delete": async (p) => {
    const supabase = await db();
    const id = str(p["id"]);
    const name = str(p["name"]);
    if (!id && !name) throw new Error("missing_id");
    const query = supabase.from(TELEGRAM_BROADCAST_DRAFTS_TABLE).delete();
    const { error } = id ? await query.eq("id", id) : await query.eq("name", name);
    if (error) throw new Error(error.message);
    return await BRIDGE_ACTIONS["telegram.broadcast.get"]!({});
  },


  // --- Outils / Bot Telegram / Canaux & Groupes ----------------------------
  // Lecture seule enrichie : statut du bot, membres, activité et archives.
  "telegram.chats.list": async () => {
    const supabase = await db();
    const { data, error } = await supabase.from(TELEGRAM_CHATS_TABLE).select("*").limit(500);
    if (error) throw new Error(error.message);
    const flags = await telegramArchiveFlags();
    const counts = await telegramArchiveCounts();
    const items = ((data ?? []) as Record<string, unknown>[])
      .map((row) => {
        const id = chatIdStr(row["chat_id"]);
        return telegramChatPublic(row, {
          archiveEnabled: flags.get(id) ?? false,
          archivedMessages: counts.get(id) ?? 0,
        });
      })
      .filter((c) => c.chat_id);
    return { items };
  },

  // Fiche détaillée : ligne locale + administrateurs interrogés chez Telegram.
  "telegram.chats.get": async (p) => {
    const chatId = chatIdStr(p["chat_id"]);
    if (!chatId) throw new Error("missing_chat_id");
    const supabase = await db();
    const { data, error } = await supabase
      .from(TELEGRAM_CHATS_TABLE)
      .select("*")
      .eq("chat_id", Number(chatId))
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("chat_not_found");

    const flags = await telegramArchiveFlags();
    const counts = await telegramArchiveCounts();
    const res = await telegramApi("getChatAdministrators", { chat_id: Number(chatId) });
    const admins = Array.isArray(res.result)
      ? (res.result as Record<string, any>[]).map((entry) => {
          const u = (entry?.["user"] ?? {}) as Record<string, unknown>;
          return {
            user_id: String(u["id"] ?? ""),
            name: [str(u["first_name"]), str(u["last_name"])].filter(Boolean).join(" "),
            username: str(u["username"]) || null,
            is_bot: Boolean(u["is_bot"]),
            status: str(entry?.["status"]) || "administrator",
            custom_title: str(entry?.["custom_title"]) || null,
          };
        })
      : [];

    return {
      chat: telegramChatPublic(data as Record<string, unknown>, {
        archiveEnabled: flags.get(chatId) ?? false,
        archivedMessages: counts.get(chatId) ?? 0,
      }),
      admins,
      admins_error: res.ok ? null : res.error,
    };
  },

  // Resynchronisation : titre, type, statut du bot, nb de membres. Jamais de suppression.
  "telegram.chats.sync": async () => {
    const supabase = await db();
    const { data, error } = await supabase.from(TELEGRAM_CHATS_TABLE).select("*").limit(500);
    if (error) throw new Error(error.message);

    const me = await telegramApi("getMe", {});
    if (!me.ok) return { synced: 0, webhook_ok: false, error: me.error };
    const botId = Number((me.result ?? {})["id"] ?? 0);

    let synced = 0;
    let lastError: string | null = null;
    const skipped: { chat_id: string; reason: string | null }[] = [];
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const chatId = Number(row["chat_id"]);
      if (!Number.isFinite(chatId)) continue;
      const chat = await telegramApi("getChat", { chat_id: chatId });
      if (!chat.ok) {
        // "chat not found" / "bot was kicked" : le bot n'y a plus accès.
        // On marque le canal comme inactif au lieu de faire échouer la synchro.
        const gone = /not found|kicked|forbidden|deactivated/i.test(chat.error ?? "");
        if (gone) {
          await (supabase.from(TELEGRAM_CHATS_TABLE) as any)
            .update({
              bot_status: "left",
              left_at: str(row["left_at"]) || new Date().toISOString(),
              last_seen_at: new Date().toISOString(),
            })
            .eq("chat_id", chatId);
          skipped.push({ chat_id: chatIdStr(chatId), reason: chat.error });
        } else {
          lastError = chat.error;
        }
        continue;
      }

      const member = await telegramApi("getChatMember", { chat_id: chatId, user_id: botId });
      const count = await telegramApi("getChatMemberCount", { chat_id: chatId });
      const status = member.ok ? str((member.result ?? {})["status"]) : "unknown";
      const values: Record<string, unknown> = {
        title: str((chat.result ?? {})["title"]) || str(row["title"]),
        chat_type: str((chat.result ?? {})["type"]) || str(row["chat_type"]),
        username: str((chat.result ?? {})["username"]) || null,
        bot_status: status || "unknown",
        member_count: typeof count.result === "number" ? count.result : (row["member_count"] ?? null),
        last_seen_at: new Date().toISOString(),
        left_at: status === "left" || status === "kicked" ? (str(row["left_at"]) || new Date().toISOString()) : null,
      };
      const { error: upErr } = await (supabase.from(TELEGRAM_CHATS_TABLE) as any)
        .update(values)
        .eq("chat_id", chatId);
      if (upErr) lastError = upErr.message;
      else synced += 1;
    }
    return { synced, webhook_ok: true, skipped, error: lastError };
  },

  // Sauvegarde chiffrée des messages d'un canal : activation / désactivation.
  "telegram.chats.archive.save": async (p) => {
    const chatId = chatIdStr(p["chat_id"]);
    if (!chatId) throw new Error("missing_chat_id");
    const enabled = Boolean(p["enabled"]);
    const supabase = await db();
    const { data: existing } = await supabase
      .from(TELEGRAM_ARCHIVE_FLAG_TABLE)
      .select("id")
      .eq("chat_id", Number(chatId))
      .maybeSingle();
    const { error } = existing?.["id"]
      ? await (supabase.from(TELEGRAM_ARCHIVE_FLAG_TABLE) as any)
          .update({ is_enabled: enabled, enabled_at: new Date().toISOString() })
          .eq("id", existing["id"])
      : await (supabase.from(TELEGRAM_ARCHIVE_FLAG_TABLE) as any).insert({
          chat_id: Number(chatId),
          is_enabled: enabled,
        });
    if (error) throw new Error(error.message);

    const { data: row } = await supabase
      .from(TELEGRAM_CHATS_TABLE)
      .select("*")
      .eq("chat_id", Number(chatId))
      .maybeSingle();
    const counts = await telegramArchiveCounts();
    return {
      saved: true,
      enabled,
      chat: row
        ? telegramChatPublic(row as Record<string, unknown>, {
            archiveEnabled: enabled,
            archivedMessages: counts.get(chatId) ?? 0,
          })
        : null,
    };
  },

  // Réimport : nombre de messages archivés disponibles pour ce canal.
  "telegram.chats.archive.reimport": async (p) => {
    const chatId = chatIdStr(p["chat_id"]);
    if (!chatId) throw new Error("missing_chat_id");
    const supabase = await db();
    const { data, error } = await supabase
      .from(TELEGRAM_ARCHIVE_TABLE)
      .select("id")
      .eq("chat_id", Number(chatId))
      .limit(1000);
    if (error) throw new Error(error.message);
    return { reimported: (data ?? []).length, affected: (data ?? []).length };
  },

  // Purge définitive des archives d'un canal.
  "telegram.chats.archive.purge": async (p) => {
    const chatId = chatIdStr(p["chat_id"]);
    if (!chatId) throw new Error("missing_chat_id");
    const supabase = await db();
    const { error } = await supabase.from(TELEGRAM_ARCHIVE_TABLE).delete().eq("chat_id", Number(chatId));
    if (error) throw new Error(error.message);
    return { purged: true, affected: 1 };
  },


  // --- Sync Remix : templates canoniques (identiques au panel admin local) --
  // Le panel distant NE DOIT PAS reconstruire ces YAML : il affiche
  // exactement le contenu renvoyé ici, octet pour octet.
  "sync.template.get": async () => {
    const [{ default: rawWorkflowYaml }, { default: rawNotifyYaml }] = await Promise.all([
      import("../../sync-from-upstream.yml?raw"),
      import("../../notify-remixes.yml?raw"),
    ]);
    let version = "latest";
    try {
      const mod = (await import("@/data/changelogs")) as Record<string, unknown>;
      const raw = (mod["changelogs"] ?? mod["default"]) as unknown;
      const first = Array.isArray(raw) ? (raw[0] as Record<string, unknown> | undefined) : undefined;
      version = str(first?.["version"], "latest");
    } catch {
      /* changelogs indisponible : on garde "latest" */
    }
    const latestVersion = version === "latest" ? "vlatest" : `v${version}`;
    const workflow = rawWorkflowYaml.replace(
      /(description:\s*"Vide = dernière version publiée\. Sinon main ou tag ex )v\d+\.\d+\.\d+(")/,
      `$1${latestVersion}$2`,
    );
    return {
      version,
      latest_version: latestVersion,
      files: [
        {
          key: "remix",
          name: "Workflow REMIX",
          path: ".github/workflows/sync-from-upstream.yml",
          content: workflow,
          lines: workflow.split("\n").length,
        },
        {
          key: "source",
          name: "Workflow SOURCE",
          path: ".github/workflows/notify-remixes.yml",
          content: rawNotifyYaml,
          lines: rawNotifyYaml.split("\n").length,
        },
      ],
      secrets: ["UPSTREAM_TOKEN", "REMIX_DISPATCH_TOKEN", "REMIX_TARGETS"],
    };
  },

  // Manifeste de synchronisation (version, migrations, secrets, actions post-sync).
  "sync.manifest.get": async () => {
    const { default: manifest } = await import("../../.sync/manifest.json");
    return manifest;
  },

  /* ---------------- Base de données : export / import par tranches -------- */

  // Liste blanche des tables exportables + volumétrie de chacune.
  "database.tables.list": async () => {
    const { listExportableTables } = await import("@/lib/database/database-admin.server");
    return listExportableTables();
  },

  // Compteurs agrégés pour l'en-tête de l'écran Outils / Base de données.
  "database.stats.get": async () => {
    const { listExportableTables } = await import("@/lib/database/database-admin.server");
    const listed = (await listExportableTables()) as {
      tables: { table: string; rows: number }[];
      max_chunk: number;
    };
    const tables = Array.isArray(listed.tables) ? listed.tables : [];
    const totalRows = tables.reduce((sum, t) => sum + (Number(t.rows) || 0), 0);
    let lastBackupAt: string | null = null;
    let lastBackupStatus: string | null = null;
    try {
      const { runBackupAction } = await import("@/lib/backup/backup.server");
      const res = (await runBackupAction({ action: "get" })) as Record<string, unknown>;
      const history = Array.isArray(res["history"]) ? (res["history"] as Record<string, unknown>[]) : [];
      const first = history[0];
      if (first) {
        lastBackupAt = (first["finished_at"] as string) || (first["started_at"] as string) || null;
        lastBackupStatus = (first["status"] as string) || null;
      }
    } catch {
      /* sauvegardes indisponibles : on renvoie quand même la volumétrie */
    }
    return {
      tables_count: tables.length,
      total_rows: totalRows,
      max_chunk: listed.max_chunk,
      largest_tables: [...tables].sort((a, b) => (b.rows || 0) - (a.rows || 0)).slice(0, 5),
      last_backup_at: lastBackupAt,
      last_backup_status: lastBackupStatus,
    };
  },


  // Une tranche d'une table (le panel reconstitue le JSON final de son côté).
  "database.export.chunk": async (p) => {
    // 4.108.0 — run_id optionnel, uniquement journalisé (sauvegarde centralisée PMV2 KEY).
    if (typeof p["run_id"] === "string" && p["run_id"]) {
      console.log("[pont] export par lots", { run_id: str(p["run_id"]).slice(0, 80), table: str(p["table"]) });
    }
    const { exportTableChunk } = await import("@/lib/database/database-admin.server");
    return exportTableChunk(str(p["table"]), num(p["offset"], 0), num(p["limit"], 500));
  },

  // Ouvre une session d'import : purge les tables concernées, renvoie un jeton signé.
  "database.import.begin": async (p) => {
    const raw = Array.isArray(p["tables"]) ? (p["tables"] as unknown[]).map((t) => str(t)) : [];
    if (raw.length === 0) throw new Error("missing_tables");
    const { purgeTablesForImport, isExportableTable, DB_MAX_CHUNK } = await import(
      "@/lib/database/database-admin.server"
    );
    const rejected = raw.filter((t) => !isExportableTable(t));
    if (rejected.length) throw new Error("table_not_allowed:" + rejected.join(","));
    const { purged } = await purgeTablesForImport(raw);
    return { session: await makeImportSession(), purged, max_chunk: DB_MAX_CHUNK };
  },

  // Insère un lot de lignes pour une table donnée.
  "database.import.chunk": async (p) => {
    await assertImportSession(str(p["session"]));
    const { importTableChunk } = await import("@/lib/database/database-admin.server");
    return importTableChunk(str(p["table"]), p["rows"]);
  },

  // Clôture : le panel renvoie le récapitulatif accumulé, on le valide et on le retourne.
  "database.import.finish": async (p) => {
    await assertImportSession(str(p["session"]));
    const summary = (p["summary"] ?? {}) as Record<string, unknown>;
    return { success: true, finished_at: new Date().toISOString(), results: summary };
  },

  // Aperçu du volume de champs chiffrés (avant rotation).
  "database.encryption.preview": async () => {
    const { previewEncryptedFields } = await import("@/lib/crypto/rotation.server");
    return previewEncryptedFields();
  },

  // Rotation de la clé AES. Les clés ne transitent que dans le corps signé
  // et ne sont jamais renvoyées dans la réponse.
  "database.encryption.rotate": async (p) => {
    const oldKey = str(p["old_key"]).trim();
    const newKey = str(p["new_key"]).trim();
    if (oldKey.length < 16 || newKey.length < 16) throw new Error("key_too_short");
    if (p["confirm"] !== true) throw new Error("confirmation_required");
    const { rotateEncryptionKeys } = await import("@/lib/crypto/rotation.server");
    const res = (await rotateEncryptionKeys(oldKey, newKey)) as Record<string, unknown>;
    delete res["old_key"];
    delete res["new_key"];
    return res;
  },

  /* ---------------- Sauvegardes automatiques Google Drive ----------------- */

  // Auto-diagnostic : la base de cette boutique a-t-elle les champs récents ?
  "backup.schema.check": async () => {
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    const res = (await runBackupAction({ action: "schema-check" })) as Record<string, unknown>;
    return { ...res, version: BRIDGE_KIT_VERSION };
  },

  // 4.108.0 — le panel dépose les sauvegardes dans SON Google Drive :
  // aucun connecteur Drive requis côté boutique.
  "backup.drive.central": async () => ({
    supported: true,
    shop_drive_required: false,
    export: { list: "database.tables.list", chunk: "database.export.chunk" },
  }),

  // 4.108.0 — active/désactive la planification locale des sauvegardes DB,
  // sans toucher aux réglages ni à l'historique.
  "backup.cron.set": async (p) => {
    if (typeof p["enabled"] !== "boolean") throw new Error("enabled doit être vrai ou faux");
    const enabled = p["enabled"] as boolean;
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    const res = (await runBackupAction({ action: "update", settings: { enabled } })) as Record<string, unknown>;
    if (res && res["success"] === false) throw new Error(str(res["error"]) || "backup_cron_set_failed");
    if (!enabled) {
      try {
        const supabase = await db();
        await supabase.rpc("backup_queue_unschedule");
      } catch {
        /* non bloquant : la tâche horaire ignore déjà une sauvegarde désactivée */
      }
    }
    return { success: true, enabled };
  },

  "backup.settings.get": async () => {
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "get" });
  },

  "backup.settings.update": async (p) => {
    const s = (p["settings"] ?? {}) as Record<string, unknown>;
    const settings: Record<string, unknown> = {};
    if (typeof s["enabled"] === "boolean") settings["enabled"] = s["enabled"];
    if (s["frequency_hours"] !== undefined) settings["frequency_hours"] = Math.trunc(num(s["frequency_hours"], 24));
    if (s["retention_count"] !== undefined) settings["retention_count"] = Math.trunc(num(s["retention_count"], 7));
    if (typeof s["drive_folder_name"] === "string") settings["drive_folder_name"] = s["drive_folder_name"];
    if (Array.isArray(s["media_buckets"])) settings["media_buckets"] = s["media_buckets"];
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "update", settings });
  },

  // Sauvegarde de la base : mise en file durable, reprise côté serveur.
  "backup.run.now": async () => {
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "run-now" });
  },

  // Arrêt propre du travail en cours (les fichiers déjà produits sont gardés).
  "backup.run.cancel": async (p) => {
    const historyId = str(p["history_id"]) || str(p["historyId"]);
    if (!historyId) throw new Error("missing_history_id");
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "cancel", historyId });
  },

  // Lot suivant d'une sauvegarde de base déjà démarrée (pas de tâche de fond).
  "backup.run.continue": async (p) => {
    const historyId = str(p["history_id"]) || str(p["historyId"]);
    if (!historyId) throw new Error("missing_history_id");
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "run-continue", historyId });
  },


  // Sauvegarde manuelle des photos et vidéos (incrémentale).
  "backup.media.run": async () => {
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "run-media-now" });
  },

  // Lot suivant d'une sauvegarde de médias déjà démarrée (pas de tâche de fond).
  "backup.media.continue": async (p) => {
    const historyId = str(p["history_id"]) || str(p["historyId"]);
    if (!historyId) throw new Error("missing_history_id");
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "run-media-continue", historyId });
  },

  // Liste des dossiers de médias disponibles pour la sélection.
  "backup.media.buckets": async () => {
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "media-buckets" });
  },

  // 4.114.0 — Sauvegarde centrale des médias par PMV2 KEY (liens signés uniquement).
  "backup.media.central": async () => ({ central: true, managed_by_panel: true }),

  "backup.export.media.list": async (p) => {
    const bucket = await mediaBucket(p);
    const offset = Math.max(0, Math.trunc(num(p["offset"], 0)));
    const limit = Math.max(1, Math.min(200, Math.trunc(num(p["limit"], 100))));
    const sb = await db();
    const all: { path: string; size: number | null; updated_at: string | null; content_type: string | null }[] = [];
    const walk = async (prefix: string): Promise<void> => {
      for (let off = 0; ; off += 1000) {
        const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset: off });
        if (error) throw new Error(`storage_list_failed: ${error.message}`);
        const rows = data ?? [];
        for (const e of rows as any[]) {
          const path = prefix ? `${prefix}/${e.name}` : e.name;
          if (e.id === null || e.id === undefined) await walk(path);
          else if (e.name !== ".emptyFolderPlaceholder") {
            all.push({
              path,
              size: e.metadata?.size ?? null,
              updated_at: e.updated_at ?? e.created_at ?? null,
              content_type: e.metadata?.mimetype ?? null,
            });
          }
        }
        if (rows.length < 1000) break;
      }
    };
    await walk("");
    all.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const files = all.slice(offset, offset + limit);
    return { bucket, files, offset, total: all.length, done: offset + files.length >= all.length };
  },

  "backup.export.media.sign": async (p) => {
    const bucket = await mediaBucket(p);
    const paths = mediaPaths(p);
    const sb = await db();
    const urls = await Promise.all(
      paths.map(async (path) => {
        const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 600);
        return { path, url: error ? null : data?.signedUrl ?? null };
      }),
    );
    return { bucket, expires_in: 600, urls };
  },

  "backup.import.media.sign": async (p) => {
    const bucket = await mediaBucket(p);
    const paths = mediaPaths(p);
    const sb = await db();
    const urls = await Promise.all(
      paths.map(async (path) => {
        const { data, error } = await sb.storage.from(bucket).createSignedUploadUrl(path, { upsert: true });
        return { path, url: error ? null : data?.signedUrl ?? null };
      }),
    );
    return { bucket, urls };
  },

  // Recopie les médias sauvegardés sur Drive vers les espaces de stockage du site.
  // 4.139.0 — Après restauration sur une autre boutique : les adresses de
  // médias enregistrées pointent encore vers l'ancien stockage. Aperçu sans
  // confirm, réécriture avec {"confirm":true}.
  "backup.media.relink": async (p) => {
    const { relinkMediaUrls } = await import("@/lib/backup/media-relink.server");
    return relinkMediaUrls({ confirm: p["confirm"] === true });
  },

  "backup.media.restore": async (p) => {
    const limit = Math.max(1, Math.min(200, Math.trunc(num(p["limit"], 60))));
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "restore-media", limit });
  },

  "backup.history.delete": async (p) => {
    const historyId = str(p["history_id"]) || str(p["historyId"]);
    if (!historyId) throw new Error("missing_history_id");
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "delete-history", historyId });
  },

  // Historique seul (évite de recharger les réglages complets).
  "backup.history.list": async (p) => {
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    const res = (await runBackupAction({ action: "get" })) as Record<string, unknown>;
    const history = Array.isArray(res["history"]) ? (res["history"] as unknown[]) : [];
    const limit = Math.max(1, Math.min(50, Math.trunc(num(p["limit"], 50))));
    return { history: history.slice(0, limit), total: history.length };
  },

  // Progression en direct, filtrable par type (`db` ou `media`).
  "backup.progress.get": async (p) => {
    const requestedKind = str(p["kind"]);
    const kind = requestedKind === "db" || requestedKind === "media" ? requestedKind : undefined;
    const { runBackupAction } = await import("@/lib/backup/backup.server");
    return runBackupAction({ action: "progress", kind });
  },




  /* ---------------- API Reseller : clés, fournisseurs, activité ----------- */

  // Clés API délivrées aux boutiques revendeuses.
  "reseller.keys.list": async () => {
    const { listAdminResellerKeys } = await import("@/lib/reseller/reseller-admin.server");
    return listAdminResellerKeys(await bridgeToken());
  },
  "reseller.keys.create": async (p) => {
    const { createAdminResellerKey } = await import("@/lib/reseller/reseller-admin.server");
    return createAdminResellerKey(await bridgeToken(), (p["payload"] ?? p) as Record<string, unknown>);
  },
  "reseller.keys.update": async (p) => {
    const { updateAdminResellerKey } = await import("@/lib/reseller/reseller-admin.server");
    return updateAdminResellerKey(await bridgeToken(), (p["payload"] ?? p) as Record<string, unknown>);
  },
  "reseller.keys.delete": async (p) => {
    const id = str(p["id"]);
    if (!id) throw new Error("missing_id");
    const { deleteAdminResellerKey } = await import("@/lib/reseller/reseller-admin.server");
    return deleteAdminResellerKey(await bridgeToken(), id);
  },

  // Fournisseurs (boutiques distantes chez lesquelles on achète).
  "reseller.sources.list": async () => {
    const { sourceList } = await import("@/lib/reseller/reseller-import.server");
    return sourceList(await bridgeToken());
  },
  "reseller.sources.save": async (p) => {
    const { sourceSave } = await import("@/lib/reseller/reseller-import.server");
    return sourceSave(await bridgeToken(), (p["payload"] ?? p) as Record<string, any>);
  },
  "reseller.sources.delete": async (p) => {
    const id = str(p["id"]);
    if (!id) throw new Error("missing_id");
    const { sourceDelete } = await import("@/lib/reseller/reseller-import.server");
    return sourceDelete(await bridgeToken(), id);
  },
  "reseller.sources.test": async (p) => {
    const id = str(p["id"]) || str(p["source_id"]);
    if (!id) throw new Error("missing_id");
    const { testConnection } = await import("@/lib/reseller/reseller-import.server");
    return testConnection(await bridgeToken(), id);
  },

  // Catalogue fournisseur et produits importés.
  "reseller.catalog.fetch": async (p) => {
    const sourceId = str(p["source_id"]) || str(p["id"]);
    if (!sourceId) throw new Error("missing_source_id");
    const { fetchCatalog } = await import("@/lib/reseller/reseller-import.server");
    return fetchCatalog(await bridgeToken(), sourceId);
  },
  "reseller.product.import": async (p) => {
    const { importProduct } = await import("@/lib/reseller/reseller-import.server");
    return importProduct(await bridgeToken(), (p["payload"] ?? p) as Record<string, any>);
  },
  "reseller.variants.audit": async (p) => {
    const { auditVariants } = await import("@/lib/reseller/reseller-import.server");
    return auditVariants(await bridgeToken(), {
      sourceId: str(p["source_id"]) || null,
      dryRun: p["dry_run"] !== false,
      prune: p["prune"] === true,
    });
  },
  "reseller.prices.sync": async (p) => {
    const { syncPrices } = await import("@/lib/reseller/reseller-import.server");
    return syncPrices(await bridgeToken(), str(p["source_id"]) || null);
  },
  "reseller.imported.list": async () => {
    const { listImported } = await import("@/lib/reseller/reseller-import.server");
    return listImported(await bridgeToken());
  },
  "reseller.imported.unlink": async (p) => {
    const id = str(p["product_id"]) || str(p["id"]);
    if (!id) throw new Error("missing_product_id");
    const { unlinkProduct } = await import("@/lib/reseller/reseller-import.server");
    return unlinkProduct(await bridgeToken(), id);
  },

  // Activité : ventes (nous fournisseur), achats (nous acheteur), transactions.
  "reseller.sales.list": async (p) => {
    const { listAdminResellerSales } = await import("@/lib/reseller/reseller-admin.server");
    return listAdminResellerSales(await bridgeToken(), p["archived"] === true);
  },
  "reseller.purchases.list": async (p) => {
    const { listAdminResellerPurchases } = await import("@/lib/reseller/reseller-admin.server");
    return listAdminResellerPurchases(await bridgeToken(), p["archived"] === true);
  },
  "reseller.transactions.list": async () => {
    const { listAdminResellerTransactions } = await import("@/lib/reseller/reseller-admin.server");
    return listAdminResellerTransactions(await bridgeToken());
  },
  "reseller.archive.set": async (p) => {
    const scope = str(p["scope"]);
    if (scope !== "sale" && scope !== "purchase") throw new Error("invalid_scope");
    const ref = str(p["ref"]);
    if (!ref) throw new Error("missing_ref");
    const { setAdminResellerArchive } = await import("@/lib/reseller/reseller-admin.server");
    return setAdminResellerArchive(await bridgeToken(), scope, ref, p["archived"] === true);
  },

  // Commandes : transmission au fournisseur et suivi colis.
  "reseller.order.forward": async (p) => {
    const orderId = str(p["order_id"]);
    if (!UUID_RE_BRIDGE.test(orderId)) throw new Error("invalid_order_id");
    const sourceId = str(p["source_id"]) || null;
    if (sourceId && !UUID_RE_BRIDGE.test(sourceId)) throw new Error("invalid_source_id");
    const { forwardAdminResellerOrder } = await import("@/lib/reseller/reseller-admin.server");
    return forwardAdminResellerOrder(await bridgeToken(), orderId, sourceId);
  },
  "reseller.tracking.set": async (p) => {
    const saleId = str(p["sale_id"]) || str(p["id"]);
    if (!saleId) throw new Error("missing_sale_id");
    const { setAdminResellerSaleTracking } = await import("@/lib/reseller/reseller-admin.server");
    return setAdminResellerSaleTracking(
      await bridgeToken(),
      saleId,
      p["tracking_number"],
      p["tracking_message"],
    );
  },
  "reseller.tracking.sync": async (p) => {
    const orderId = str(p["order_id"]);
    const sourceId = str(p["source_id"]);
    if (!UUID_RE_BRIDGE.test(orderId) || !UUID_RE_BRIDGE.test(sourceId)) throw new Error("invalid_params");
    const { syncAdminResellerForwardTracking } = await import("@/lib/reseller/reseller-admin.server");
    return syncAdminResellerForwardTracking(await bridgeToken(), orderId, sourceId);
  },
  "reseller.tracking.ticket": async (p) => {
    const orderId = str(p["order_id"]);
    const sourceId = str(p["source_id"]);
    if (!UUID_RE_BRIDGE.test(orderId) || !UUID_RE_BRIDGE.test(sourceId)) throw new Error("invalid_params");
    const { sendAdminResellerTrackingToTicket } = await import("@/lib/reseller/reseller-admin.server");
    return sendAdminResellerTrackingToTicket(await bridgeToken(), orderId, sourceId);
  },

  // Paiements crypto aux fournisseurs (BTC / LTC / ETH).
  "reseller.payouts.list": async () => resellerPayout({ action: "list" }),
  "reseller.payout.options": async (p) => {
    const orderId = str(p["order_id"]);
    const sourceId = str(p["source_id"]);
    if (!UUID_RE_BRIDGE.test(orderId) || !UUID_RE_BRIDGE.test(sourceId)) throw new Error("invalid_params");
    return resellerPayout({ action: "payout_options", order_id: orderId, source_id: sourceId });
  },
  "reseller.payout.pay": async (p) => {
    const orderId = str(p["order_id"]);
    const sourceId = str(p["source_id"]);
    const currency = str(p["currency"]).toLowerCase();
    if (!UUID_RE_BRIDGE.test(orderId) || !UUID_RE_BRIDGE.test(sourceId)) throw new Error("invalid_params");
    if (!["btc", "ltc", "eth"].includes(currency)) throw new Error("invalid_currency");
    if (p["confirm"] !== true) throw new Error("confirmation_required");
    return resellerPayout({ action: "pay_order", order_id: orderId, source_id: sourceId, currency });
  },
  "reseller.payout.retry": async (p) => {
    const id = str(p["id"]);
    if (!id) throw new Error("missing_id");
    if (p["confirm"] !== true) throw new Error("confirmation_required");
    return resellerPayout({ action: "retry", id });
  },
  "reseller.payout.cancel": async (p) => {
    const id = str(p["id"]);
    if (!id) throw new Error("missing_id");
    return resellerPayout({ action: "cancel", id });
  },
  "reseller.payout.addresses.sync": async (p) => {
    const sourceId = str(p["source_id"]);
    if (!UUID_RE_BRIDGE.test(sourceId)) throw new Error("invalid_source_id");
    return resellerPayout({ action: "sync_addresses", source_id: sourceId });
  },


  // --- Moteur générique (piloté par le panel) ------------------------------


  // Le panel envoie l'instruction complète ; ici on valide contre la liste
  // blanche locale puis on exécute. Aucune logique métier de ce côté.
  "data.query": async (p) => {
    const { runInstruction } = await import("@/lib/panel-data-engine.server");
    return runInstruction(p["instruction"]);
  },
  "data.mutate": async (p) => {
    const { runInstruction } = await import("@/lib/panel-data-engine.server");
    return runInstruction(p["instruction"]);
  },
};


/* ---------------- Bot Discord : portage intégral de l'outil admin -------- */
// Une clé par action de l'outil local, relayée telle quelle au cœur métier.
// Le pont fournit lui-même le jeton d'acteur : le panel ne peut pas l'imposer.

const DISCORD_ADMIN_ACTIONS = [
  // Configuration & bot
  "get_config", "save_token", "save_public_key", "disconnect", "test_bot",
  "save_button_actions", "get_button_actions", "list_ticket_buttons",
  // Serveurs, membres, rôles
  "list_guilds", "get_guild", "list_members", "list_members_page", "list_roles",
  "search_members", "get_guild_verified_stats",
  // Annonces
  "announcement_list_channels", "announcement_list", "announcement_get",
  "announcement_save", "announcement_delete", "announcement_duplicate",
  "announcement_schedule_toggle", "announcement_send_now", "announcement_runs",
  "announcement_image_upload_url",
  // Arrivées / départs
  "member_events_get", "member_events_save", "member_events_reset_snapshot",
  // AutoMod
  "automod_words_get", "automod_words_save",
  "automod_links_get", "automod_links_save",
  "automod_invites_get", "automod_invites_save",
  "automod_spam_get", "automod_spam_save",
  "automod_mentions_get", "automod_mentions_save",
  // Tickets
  "ticket_list_categories", "ticket_list_panels", "ticket_get_panel",
  "ticket_save_panel", "ticket_delete_panel", "ticket_publish_panel",
  "ticket_list_tickets", "ticket_get_transcript", "ticket_export_html",
  "ticket_sync_messages",
  // Salons vocaux temporaires
  "voice_hub_get", "voice_hub_save", "voice_hub_list_voice_channels",
  "voice_hub_regen_secret", "voice_hub_force_delete",
  // Statistiques (salons compteurs)
  "stats_list", "stats_list_categories", "stats_create", "stats_update",
  "stats_delete", "stats_refresh_now",
  // Auto-post produits
  "product_autopost_config_get", "product_autopost_config_save",
] as const;

const DISCORD_VERIFY_ACTIONS = [
  // Liens de vérification
  "list_links", "create_link", "update_link", "delete_link",
  // Utilisateurs vérifiés & communauté
  "list_verified", "check_verified_presence", "list_user_uses",
  "delete_verified", "ban_discord_user", "unban_discord_user", "rejoin",
  // OAuth & embeds de vérification
  "save_oauth", "get_oauth", "list_channels", "save_embed", "post_embed",
  "upload_image",
  // Rapatriement de membres (pull-in)
  "pull_preview", "pull_create_job", "pull_get_job", "pull_list_jobs",
  "pull_cancel_job", "pull_resume_job", "pull_start_runner", "pull_delete_job",
] as const;

/** Nettoie les paramètres reçus : ni action ni jeton de session imposés. */
function discordParams(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(p["payload"] as Record<string, unknown> ?? p) };
  delete out["action"];
  delete out["session_token"];
  return out;
}

function assertDiscordAuthorized(res: unknown) {
  const r = res as Record<string, unknown> | null;
  if (r && r["requires_auth"]) throw new Error("bridge_actor_rejected");
  return res;
}

for (const action of DISCORD_ADMIN_ACTIONS) {
  BRIDGE_ACTIONS[`discord.${action}`] = async (p) => {
    const { handleAdminDiscord } = await import("@/lib/discord/discord-admin.server");
    return assertDiscordAuthorized(
      await handleAdminDiscord({ ...discordParams(p), action, session_token: await bridgeToken() }),
    );
  };
}

for (const action of DISCORD_VERIFY_ACTIONS) {
  BRIDGE_ACTIONS[`discord.${action}`] = async (p) => {
    const { handleDiscordVerify } = await import("@/lib/discord-verify/discord-verify.server");
    return assertDiscordAuthorized(
      await handleDiscordVerify({ ...discordParams(p), action, session_token: await bridgeToken() }),
    );
  };
}

// Auto-post & configuration Activity (hors routeur admin-discord).
BRIDGE_ACTIONS["discord.activity_config_get"] = async () => {
  const { handleDiscordActivityConfig } = await import("@/lib/discord/discord-autopost.server");
  return handleDiscordActivityConfig();
};
BRIDGE_ACTIONS["discord.product_autopost_verify"] = async (p) => {
  const { handleDiscordProductAutopostVerify } = await import("@/lib/discord/discord-autopost.server");
  return handleDiscordProductAutopostVerify({
    ...discordParams(p),
    session_token: await bridgeToken(),
  });
};
BRIDGE_ACTIONS["discord.product_autopost_run"] = async (p) => {
  const productId = str(p["product_id"]);
  if (!productId) throw new Error("missing_product_id");
  const { handleDiscordProductAutopost } = await import("@/lib/discord/discord-autopost.server");
  return handleDiscordProductAutopost({
    product_id: productId,
    mode: str(p["mode"], "create") === "update" ? "update" : "create",
    session_token: await bridgeToken(),
  });
};
BRIDGE_ACTIONS["discord.changelog_autopost_run"] = async (p) => {
  const latest = p["latest"];
  if (!latest || typeof latest !== "object") throw new Error("missing_latest");
  const { handleDiscordChangelogAutopost } = await import("@/lib/discord/discord-autopost.server");
  return handleDiscordChangelogAutopost({ latest, session_token: await bridgeToken() });
};

/* ------- Bot Discord / Utilisateurs : bootstrap agrégé (kit 4.47.0) ------ */
// Un seul appel pour l'écran « Outils / Bot Discord / Utilisateurs » :
// serveurs du bot + liens de vérification + utilisateurs vérifiés + compteurs.

async function discordVerifyCall(action: string, params: Record<string, unknown> = {}) {
  const { handleDiscordVerify } = await import("@/lib/discord-verify/discord-verify.server");
  return assertDiscordAuthorized(
    await handleDiscordVerify({ ...params, action, session_token: await bridgeToken() }),
  ) as Record<string, unknown>;
}

/**
 * Métadonnées Discord quasi statiques : elles sont redemandées à chaque
 * ouverture d'écran alors qu'elles changent rarement. On les sert depuis un
 * cache court, ce qui supprime la majorité des allers-retours vers Discord.
 */
const DISCORD_CACHEABLE: Record<string, number> = {
  list_guilds: 60_000,
  list_roles: 60_000,
  list_channels: 30_000,
  announcement_list_channels: 30_000,
  ticket_list_categories: 60_000,
};

async function discordAdminCall(action: string, params: Record<string, unknown> = {}) {
  const run = async () => {
    const { handleAdminDiscord } = await import("@/lib/discord/discord-admin.server");
    return assertDiscordAuthorized(
      await handleAdminDiscord({ ...params, action, session_token: await bridgeToken() }),
    ) as Record<string, unknown>;
  };

  const ttl = DISCORD_CACHEABLE[action];
  if (!ttl) {
    const readOnly = /^(list_|get_|fetch_)/.test(action) || action.includes("_list_") || action.includes("_get_");
    const result = await run();
    if (!readOnly) {
      // Action potentiellement mutante : les métadonnées en cache sont périmées.
      const { invalidateCache } = await import("@/lib/server-cache.server");
      invalidateCache("discord");
    }
    return result;
  }


  const { cached } = await import("@/lib/server-cache.server");
  return cached(`discord:${action}:${JSON.stringify(params)}`, ttl, run);
}


BRIDGE_ACTIONS["discord.users.bootstrap"] = async () => {
  const [guildsRes, linksRes, verifiedRes] = await Promise.all([
    discordAdminCall("list_guilds").catch(() => ({}) as Record<string, unknown>),
    discordVerifyCall("list_links").catch(() => ({}) as Record<string, unknown>),
    discordVerifyCall("list_verified").catch(() => ({}) as Record<string, unknown>),
  ]);

  const guilds = (Array.isArray(guildsRes["guilds"]) ? guildsRes["guilds"] : []).map((g) => {
    const r = g as Record<string, unknown>;
    return { id: str(r["id"]), name: str(r["name"]), icon: r["icon"] ?? null };
  });

  const siteBaseUrl = str(linksRes["site_base_url"]);
  const links: Record<string, unknown>[] = (Array.isArray(linksRes["links"]) ? linksRes["links"] : []).map((l) => {
    const r = l as Record<string, unknown>;
    const token = str(r["token"]);
    return {
      ...r,
      public_url: siteBaseUrl && token ? `${siteBaseUrl.replace(/\/+$/, "")}/discord-verify/${token}` : null,
    };
  });

  const verified = Array.isArray(verifiedRes["users"]) ? (verifiedRes["users"] as Record<string, unknown>[]) : [];

  return {
    guilds,
    links,
    redirect_uri: linksRes["redirect_uri"] ?? null,
    site_base_url: siteBaseUrl || null,
    verified,
    counters: {
      guilds: guilds.length,
      links: links.length,
      links_active: links.filter((l) => l["is_active"] !== false).length,
      verified: verified.length,
      banned: verified.filter((u) => u["is_banned"] === true).length,
    },
    state: {
      bot_configured: guilds.length > 0,
      oauth_configured: Boolean(linksRes["redirect_uri"]),
    },
  };
};

BRIDGE_ACTIONS["discord.users.presence.refresh"] = async (p) => {
  const pairs = Array.isArray(p["pairs"]) ? p["pairs"] : [];
  if (!pairs.length) return { presence: [] };
  return discordVerifyCall("check_verified_presence", { pairs });
};

BRIDGE_ACTIONS["discord.users.export"] = async () => {
  const res = await discordVerifyCall("list_verified");
  const users = Array.isArray(res["users"]) ? (res["users"] as Record<string, unknown>[]) : [];
  return {
    exported_at: new Date().toISOString(),
    count: users.length,
    users: users.map((u) => ({
      discord_id: u["discord_id"] ?? null,
      discord_username: u["discord_username"] ?? null,
      discord_global_name: u["discord_global_name"] ?? null,
      first_verified_at: u["first_verified_at"] ?? null,
      last_verified_at: u["last_verified_at"] ?? null,
      joins_count: u["joins_count"] ?? 0,
      is_banned: u["is_banned"] === true,
      ban_reason: u["ban_reason"] ?? null,
      verified_guilds: u["verified_guilds"] ?? [],
    })),
  };
};


/* -------- Bot Discord / Serveurs : bootstraps agrégés (kit 4.48.0) ------- */
// Écrans « Outils / Bot Discord / Serveurs » : liste, fiche serveur,
// auto-modération (5 filtres) et communautaire (hub vocal + salons compteurs).

const emptyObj = () => ({}) as Record<string, unknown>;

BRIDGE_ACTIONS["discord.guilds.bootstrap"] = async () => {
  const res = await discordAdminCall("list_guilds").catch(emptyObj);
  const guilds = Array.isArray(res["guilds"]) ? (res["guilds"] as Record<string, unknown>[]) : [];
  return {
    guilds,
    counters: { guilds: guilds.length },
    state: { bot_configured: guilds.length > 0 },
  };
};

BRIDGE_ACTIONS["discord.guild.bootstrap"] = async (p) => {
  const guild_id = str(p["guild_id"] ?? p["guildId"]);
  if (!guild_id) return { error: "guild_id requis" };
  const [detail, stats] = await Promise.all([
    discordAdminCall("get_guild", { guild_id }).catch(emptyObj),
    discordAdminCall("get_guild_verified_stats", { guild_id }).catch(emptyObj),
  ]);
  return {
    guild: detail["guild"] ?? null,
    verified_stats: {
      total: Number(stats["total"] ?? 0),
      present: Number(stats["present"] ?? 0),
      left: Number(stats["left"] ?? 0),
    },
  };
};

BRIDGE_ACTIONS["discord.guild.automod.bootstrap"] = async (p) => {
  const guild_id = str(p["guild_id"] ?? p["guildId"]);
  if (!guild_id) return { error: "guild_id requis" };
  const [words, links, invites, spam, mentions] = await Promise.all([
    discordAdminCall("automod_words_get", { guild_id }).catch(emptyObj),
    discordAdminCall("automod_links_get", { guild_id }).catch(emptyObj),
    discordAdminCall("automod_invites_get", { guild_id }).catch(emptyObj),
    discordAdminCall("automod_spam_get", { guild_id }).catch(emptyObj),
    discordAdminCall("automod_mentions_get", { guild_id }).catch(emptyObj),
  ]);
  return { words, links, invites, spam, mentions };
};

BRIDGE_ACTIONS["discord.guild.community.bootstrap"] = async (p) => {
  const guild_id = str(p["guild_id"] ?? p["guildId"]);
  if (!guild_id) return { error: "guild_id requis" };
  const guild_name = str(p["guild_name"] ?? p["guildName"]);
  const [hub, channels, stats, categories] = await Promise.all([
    discordAdminCall("voice_hub_get", { guild_id, guild_name }).catch(emptyObj),
    discordAdminCall("voice_hub_list_voice_channels", { guild_id }).catch(emptyObj),
    discordAdminCall("stats_list", { guild_id }).catch(emptyObj),
    discordAdminCall("stats_list_categories", { guild_id }).catch(emptyObj),
  ]);
  return {
    voice_hub: hub["config"] ?? hub["voice_hub"] ?? null,
    voice_channels: channels["channels"] ?? [],
    active_temp_channels: hub["channels"] ?? hub["active_channels"] ?? [],
    stats_items: stats["items"] ?? stats["stats"] ?? [],
    stats_categories: categories["categories"] ?? [],
  };
};

/* --------- Bot Discord / Annonces : bootstraps agrégés (kit 4.49.0) ------ */

type AnnRow = Record<string, unknown>;

function announcementSummary(a: AnnRow) {
  const scheduled = Boolean(a["schedule_enabled"]);
  const paused = Boolean(a["schedule_paused"]);
  const embeds = Array.isArray(a["embeds"]) ? (a["embeds"] as unknown[]) : [];
  const rows = Array.isArray(a["components"]) ? (a["components"] as Record<string, unknown>[]) : [];
  const buttons = rows.reduce(
    (n, r) => n + (Array.isArray(r["components"]) ? (r["components"] as unknown[]).length : 0),
    0,
  );
  return {
    ...a,
    state: scheduled ? (paused ? "paused" : "scheduled") : "draft",
    embeds_count: embeds.length,
    buttons_count: buttons,
    has_error: Boolean(a["last_error"]),
  };
}

BRIDGE_ACTIONS["discord.announcements.bootstrap"] = async () => {
  const [annRes, guildRes, cfgRes] = await Promise.all([
    discordAdminCall("announcement_list").catch(emptyObj),
    discordAdminCall("list_guilds").catch(emptyObj),
    discordAdminCall("get_config").catch(emptyObj),
  ]);
  const rows = Array.isArray(annRes["announcements"]) ? (annRes["announcements"] as AnnRow[]) : [];
  const items = rows.map(announcementSummary);
  const guilds = Array.isArray(guildRes["guilds"]) ? (guildRes["guilds"] as unknown[]) : [];
  return {
    success: true,
    announcements: items,
    guilds,
    state: {
      bot_configured: Boolean(
        (cfgRes["config"] as Record<string, unknown> | undefined)?.["has_token"] ?? guilds.length > 0,
      ),
    },
    counters: {
      total: items.length,
      drafts: items.filter((i) => i.state === "draft").length,
      scheduled: items.filter((i) => i.state === "scheduled").length,
      paused: items.filter((i) => i.state === "paused").length,
      errors: items.filter((i) => i.has_error).length,
    },
  };
};

BRIDGE_ACTIONS["discord.announcement.editor.bootstrap"] = async (p) => {
  const id = str(p["id"]);
  const [annRes, guildRes] = await Promise.all([
    id ? discordAdminCall("announcement_get", { id }).catch(emptyObj) : Promise.resolve(emptyObj()),
    discordAdminCall("list_guilds").catch(emptyObj),
  ]);
  const announcement = (annRes["announcement"] as AnnRow | null) ?? null;
  const guild_id = str(p["guild_id"] ?? announcement?.["guild_id"] ?? "");

  const [channelsRes, rolesRes, actionsRes] = await Promise.all([
    guild_id ? discordAdminCall("announcement_list_channels", { guild_id }).catch(emptyObj) : Promise.resolve(emptyObj()),
    guild_id ? discordAdminCall("list_roles", { guild_id }).catch(emptyObj) : Promise.resolve(emptyObj()),
    id ? discordAdminCall("get_button_actions", { announcement_id: id }).catch(emptyObj) : Promise.resolve(emptyObj()),
  ]);

  // Fusionne les actions de boutons dans `components` : le remix n'a rien à recoller.
  const actionMap = new Map<string, Record<string, unknown>>();
  for (const a of (Array.isArray(actionsRes["actions"]) ? (actionsRes["actions"] as Record<string, unknown>[]) : [])) {
    actionMap.set(str(a["custom_id"]), a);
  }
  let components: unknown[] = Array.isArray(announcement?.["components"])
    ? (announcement!["components"] as Record<string, unknown>[])
    : [];
  components = (components as Record<string, unknown>[]).map((row) => ({
    ...row,
    components: (Array.isArray(row["components"]) ? (row["components"] as Record<string, unknown>[]) : []).map((b) => {
      const cid = str(b["custom_id"]);
      const act = cid ? actionMap.get(cid) : undefined;
      return act
        ? { ...b, action_type: act["action_type"], action_payload: act["payload"] ?? {} }
        : b;
    }),
  }));

  const roles = (Array.isArray(rolesRes["roles"]) ? (rolesRes["roles"] as Record<string, unknown>[]) : [])
    .filter((r) => !r["managed"] && str(r["name"]) !== "@everyone");

  return {
    success: true,
    announcement: announcement ? { ...announcement, components } : null,
    guilds: guildRes["guilds"] ?? [],
    channels: channelsRes["channels"] ?? [],
    roles,
    limits: {
      content: 2000,
      embeds: 10,
      rows: 5,
      buttons_per_row: 5,
      embed_fields: 25,
      button_label: 80,
    },
  };
};

BRIDGE_ACTIONS["discord.announcement.channels"] = async (p) => {
  const guild_id = str(p["guild_id"] ?? p["guildId"]);
  if (!guild_id) return { error: "guild_id requis" };
  const [ch, roles] = await Promise.all([
    discordAdminCall("announcement_list_channels", { guild_id }).catch(emptyObj),
    discordAdminCall("list_roles", { guild_id }).catch(emptyObj),
  ]);
  return {
    success: true,
    channels: ch["channels"] ?? [],
    roles: (Array.isArray(roles["roles"]) ? (roles["roles"] as Record<string, unknown>[]) : [])
      .filter((r) => !r["managed"] && str(r["name"]) !== "@everyone"),
  };
};

/** Enregistre annonce + actions de boutons (+ envoi immédiat) en un seul appel. */
BRIDGE_ACTIONS["discord.announcement.save"] = async (p) => {
  const raw = (p["announcement"] && typeof p["announcement"] === "object"
    ? (p["announcement"] as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  if (!Object.keys(raw).length) return { error: "announcement requis" };

  const rows = (Array.isArray(raw["components"]) ? (raw["components"] as Record<string, unknown>[]) : []).slice(0, 5);
  const buttonActions: Record<string, unknown>[] = [];
  const cleanRows = rows.map((row) => ({
    type: 1,
    components: (Array.isArray(row["components"]) ? (row["components"] as Record<string, unknown>[]) : [])
      .slice(0, 5)
      .map((b) => {
        const style = num(b["style"], 2);
        const label = str(b["label"]).slice(0, 80) || "Bouton";
        if (style === 5) {
          const url = str(b["url"]);
          if (!/^https?:\/\//i.test(url)) throw new Error("Un bouton lien nécessite une URL http(s)");
          return { type: 2, style: 5, label, url, ...(b["emoji"] ? { emoji: b["emoji"] } : {}) };
        }
        const custom_id = str(b["custom_id"]) || `btn_${crypto.randomUUID().slice(0, 8)}`;
        const actionType = str(b["action_type"], "none");
        if (actionType && actionType !== "none") {
          buttonActions.push({ custom_id, action_type: actionType, payload: b["action_payload"] ?? {} });
        }
        return { type: 2, style, label, custom_id, ...(b["emoji"] ? { emoji: b["emoji"] } : {}) };
      }),
  })).filter((r) => r.components.length > 0);

  const payload = {
    ...raw,
    content: str(raw["content"]).slice(0, 2000),
    embeds: Array.isArray(raw["embeds"]) ? (raw["embeds"] as unknown[]).slice(0, 10) : [],
    components: cleanRows,
  };

  const saved = (await discordAdminCall("announcement_save", { announcement: payload })) as Record<string, unknown>;
  if (saved["error"]) return saved;
  const ann = (saved["announcement"] as AnnRow | null) ?? null;
  const id = str(ann?.["id"]);
  if (id) {
    await discordAdminCall("save_button_actions", {
      announcement_id: id,
      guild_id: ann?.["guild_id"] ?? null,
      actions: buttonActions,
    }).catch(() => null);
  }

  let sent: unknown = null;
  if (p["send_now"] && id) {
    sent = await discordAdminCall("announcement_send_now", { id }).catch((e: unknown) => ({
      error: e instanceof Error ? e.message : "send_failed",
    }));
  }
  return { success: true, announcement: ann, button_actions: buttonActions.length, sent };
};

/** Upload d'image serveur-à-serveur : le remix envoie du base64, reçoit une URL. */
BRIDGE_ACTIONS["discord.announcement.image.upload"] = async (p) => {
  const contentType = str(p["content_type"], "image/png");
  if (!/^image\//.test(contentType)) return { error: "Type de fichier invalide" };
  const b64 = str(p["data_base64"]).replace(/^data:[^;]+;base64,/, "");
  if (!b64) return { error: "data_base64 requis" };
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (bytes.byteLength > 8 * 1024 * 1024) return { error: "Image trop lourde (max 8 Mo)" };
  const filename = str(p["filename"], "image.png").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
  const path = `discord/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${filename}`;
  const supabase = await db();
  const { error } = await (supabase.storage.from("site-banners") as any).upload(path, bytes, {
    contentType,
    upsert: false,
  });
  if (error) return { error: (error as { message?: string }).message || "upload_failed" };
  const { data: pub } = supabase.storage.from("site-banners").getPublicUrl(path);
  return { success: true, path, url: pub.publicUrl };
};

/** Bibliothèque média (images seules) réutilisable dans les embeds d'annonces. */
BRIDGE_ACTIONS["discord.announcement.media.list"] = async () => {
  const lib = await mediaLibrary().catch(() => ({ items: [] as BridgeMediaItem[], buckets: [] as string[] }));
  return { success: true, items: lib.items.filter((i) => i.type === "image"), buckets: lib.buckets };
};


/* ---------- Bot Discord / Tickets : bootstraps agrégés (kit 4.50.0) ------ */
// Écrans « Outils / Bot Discord / Tickets » : liste (panneaux + archives),
// éditeur de panneau (embed + boutons + rôles + salons) et transcription.

type TicketRow = Record<string, unknown>;

const TICKET_BUTTON_DEFAULT = Object.freeze({
  label: "Ouvrir un ticket",
  emoji: "🎫",
  style: 1,
  allowed_role_ids: [] as string[],
  required_role_ids: [] as string[],
  channel_prefix: "ticket-",
  welcome_message:
    "Bonjour {user}, merci d'avoir ouvert un ticket. Un membre du staff vous répondra rapidement.",
});

const TICKET_PANEL_DEFAULT = Object.freeze({
  name: "Nouveau panneau",
  guild_id: "",
  channel_id: null,
  category_id: null,
  log_channel_id: null,
  title: "Support",
  description: "Cliquez sur le bouton ci-dessous pour ouvrir un ticket.",
  color: 0x00d1ff,
  enabled: true,
  message_id: null,
  buttons: [TICKET_BUTTON_DEFAULT],
});

function ticketPanelSummary(p: TicketRow) {
  const buttons = Array.isArray(p["buttons"]) ? (p["buttons"] as unknown[]) : [];
  return {
    ...p,
    buttons,
    buttons_count: buttons.length,
    published: Boolean(p["message_id"]),
    has_error: Boolean(p["last_error"]),
  };
}

BRIDGE_ACTIONS["discord.tickets.bootstrap"] = async () => {
  const [panelsRes, ticketsRes, guildRes] = await Promise.all([
    discordAdminCall("ticket_list_panels").catch(emptyObj),
    discordAdminCall("ticket_list_tickets").catch(emptyObj),
    discordAdminCall("list_guilds").catch(emptyObj),
  ]);
  const panels = (Array.isArray(panelsRes["panels"]) ? (panelsRes["panels"] as TicketRow[]) : []).map(
    ticketPanelSummary,
  );
  const tickets = Array.isArray(ticketsRes["tickets"]) ? (ticketsRes["tickets"] as TicketRow[]) : [];
  const guilds = Array.isArray(guildRes["guilds"]) ? (guildRes["guilds"] as unknown[]) : [];
  return {
    success: true,
    panels,
    tickets,
    guilds,
    state: { bot_configured: guilds.length > 0 },
    counters: {
      panels: panels.length,
      published: panels.filter((p) => p.published).length,
      panel_errors: panels.filter((p) => p.has_error).length,
      tickets: tickets.length,
      open: tickets.filter((t) => str(t["status"]) === "open").length,
      closed: tickets.filter((t) => str(t["status"]) !== "open").length,
    },
    defaults: { panel: TICKET_PANEL_DEFAULT, button: TICKET_BUTTON_DEFAULT },
    limits: { buttons_per_panel: 25, label_max: 80, title_max: 256, description_max: 4000 },
  };
};

/** Éditeur : panneau (ou valeurs par défaut) + salons + catégories + rôles en un appel. */
BRIDGE_ACTIONS["discord.ticket.panel.editor.bootstrap"] = async (p) => {
  const id = str(p["id"] ?? p["panel_id"]);
  const [panelRes, guildRes] = await Promise.all([
    id ? discordAdminCall("ticket_get_panel", { id }).catch(emptyObj) : Promise.resolve(emptyObj()),
    discordAdminCall("list_guilds").catch(emptyObj),
  ]);
  const panelRaw = (panelRes["panel"] as TicketRow | null) ?? null;
  const guilds = Array.isArray(guildRes["guilds"]) ? (guildRes["guilds"] as TicketRow[]) : [];
  const guild_id = str(p["guild_id"] ?? panelRaw?.["guild_id"] ?? guilds[0]?.["id"] ?? "");

  const [channelsRes, categoriesRes, rolesRes] = await Promise.all([
    guild_id
      ? discordAdminCall("announcement_list_channels", { guild_id }).catch(emptyObj)
      : Promise.resolve(emptyObj()),
    guild_id ? discordAdminCall("ticket_list_categories", { guild_id }).catch(emptyObj) : Promise.resolve(emptyObj()),
    guild_id ? discordAdminCall("list_roles", { guild_id }).catch(emptyObj) : Promise.resolve(emptyObj()),
  ]);

  const roles = (Array.isArray(rolesRes["roles"]) ? (rolesRes["roles"] as TicketRow[]) : []).filter(
    (r) => r["managed"] !== true && str(r["name"]) !== "@everyone",
  );

  const panel = panelRaw
    ? ticketPanelSummary(panelRaw)
    : { ...TICKET_PANEL_DEFAULT, guild_id, buttons: [{ ...TICKET_BUTTON_DEFAULT }] };

  return {
    success: true,
    is_new: !panelRaw,
    panel,
    guild_id,
    guilds,
    channels: channelsRes["channels"] ?? [],
    categories: categoriesRes["categories"] ?? [],
    roles,
    button_styles: [
      { value: 1, label: "Bleu (primary)" },
      { value: 3, label: "Vert (success)" },
      { value: 2, label: "Gris (secondary)" },
      { value: 4, label: "Rouge (danger)" },
    ],
    defaults: { button: TICKET_BUTTON_DEFAULT },
  };
};

/** Enregistrement atomique panneau + boutons, avec publication optionnelle. */
BRIDGE_ACTIONS["discord.ticket.panel.save"] = async (p) => {
  const raw = (p["panel"] && typeof p["panel"] === "object" ? p["panel"] : p) as TicketRow;
  const guild_id = str(raw["guild_id"]);
  if (!guild_id) return { error: "guild_id requis" };
  const buttonsRaw = Array.isArray(raw["buttons"]) ? (raw["buttons"] as TicketRow[]) : [];
  if (!buttonsRaw.length) return { error: "Au moins un bouton est requis" };
  if (buttonsRaw.length > 25) return { error: "25 boutons maximum par panneau" };

  const buttons = buttonsRaw.map((b, i) => {
    const label = str(b["label"], "Ouvrir un ticket").slice(0, 80);
    const style = [1, 2, 3, 4].includes(Number(b["style"])) ? Number(b["style"]) : 1;
    return {
      ...(b["id"] ? { id: str(b["id"]) } : {}),
      label,
      emoji: str(b["emoji"]).slice(0, 32),
      style,
      position: i,
      allowed_role_ids: (Array.isArray(b["allowed_role_ids"]) ? b["allowed_role_ids"] : []).map((r) => str(r)),
      required_role_ids: (Array.isArray(b["required_role_ids"]) ? b["required_role_ids"] : []).map((r) => str(r)),
      channel_prefix: (str(b["channel_prefix"], "ticket-").toLowerCase().replace(/[^a-z0-9-_]/g, "-") || "ticket-").slice(0, 24),
      welcome_message: str(b["welcome_message"]).slice(0, 2000),
    };
  });

  const panel = {
    ...(raw["id"] ? { id: str(raw["id"]) } : {}),
    name: str(raw["name"], "Panneau de tickets").slice(0, 100),
    guild_id,
    channel_id: raw["channel_id"] ? str(raw["channel_id"]) : null,
    category_id: raw["category_id"] ? str(raw["category_id"]) : null,
    log_channel_id: raw["log_channel_id"] ? str(raw["log_channel_id"]) : null,
    title: str(raw["title"], "Support").slice(0, 256),
    description: str(raw["description"]).slice(0, 4000),
    color: Number.isFinite(Number(raw["color"])) ? Math.max(0, Math.min(0xffffff, Number(raw["color"]))) : 0x00d1ff,
    enabled: raw["enabled"] !== false,
    buttons,
  };

  const saved = await discordAdminCall("ticket_save_panel", { panel });
  if (saved["error"]) return saved;
  const savedPanel = (saved["panel"] as TicketRow | null) ?? null;
  const id = str(savedPanel?.["id"] ?? raw["id"]);

  let published: Record<string, unknown> | null = null;
  if (p["publish"] === true && id) {
    published = await discordAdminCall("ticket_publish_panel", { id }).catch((e: unknown) => ({
      error: e instanceof Error ? e.message : "publish_failed",
    }));
  }
  return { success: true, panel: savedPanel ?? panel, id, published };
};

BRIDGE_ACTIONS["discord.ticket.panel.publish"] = async (p) => {
  const id = str(p["id"] ?? p["panel_id"]);
  if (!id) return { error: "id requis" };
  return { success: true, ...(await discordAdminCall("ticket_publish_panel", { id })) };
};

BRIDGE_ACTIONS["discord.ticket.panel.delete"] = async (p) => {
  const id = str(p["id"] ?? p["panel_id"]);
  if (!id) return { error: "id requis" };
  return { success: true, ...(await discordAdminCall("ticket_delete_panel", { id })) };
};

/** Transcription : ticket + messages normalisés (images / fichiers séparés). */
BRIDGE_ACTIONS["discord.ticket.transcript.bootstrap"] = async (p) => {
  const id = str(p["id"] ?? p["ticket_id"]);
  if (!id) return { error: "id requis" };
  const res = await discordAdminCall("ticket_get_transcript", { id });
  if (res["error"]) return res;
  const ticket = (res["ticket"] as TicketRow | null) ?? null;
  type TicketMsg = TicketRow & { images: TicketRow[]; files: TicketRow[] };
  const messages: TicketMsg[] = (Array.isArray(res["messages"]) ? (res["messages"] as TicketRow[]) : []).map((m) => {
    const atts = Array.isArray(m["attachments"]) ? (m["attachments"] as TicketRow[]) : [];
    return {
      ...m,
      author_avatar_url: m["author_avatar_url"] ?? "https://cdn.discordapp.com/embed/avatars/0.png",
      images: atts.filter((a) => str(a["content_type"]).startsWith("image/")),
      files: atts.filter((a) => !str(a["content_type"]).startsWith("image/")),
    };
  });
  // Pagination optionnelle : un transcript de plusieurs milliers de messages
  // n'a pas besoin d'être transféré en entier pour afficher le premier écran.
  const limit = Number(p["limit"] ?? 0);
  const offset = Number(p["offset"] ?? 0) || 0;
  const page = limit > 0 ? messages.slice(offset, offset + limit) : messages;
  return {
    success: true,
    ticket,
    messages: page,
    page: { offset, limit: limit > 0 ? limit : messages.length, total: messages.length },
    counters: {
      messages: messages.length,
      attachments: messages.reduce((n, m) => n + m.images.length + m.files.length, 0),
      bots: messages.filter((m) => m["author_is_bot"] === true).length,
    },
    can_sync: str(ticket?.["status"]) === "open",
  };
};


BRIDGE_ACTIONS["discord.ticket.transcript.sync"] = async (p) => {
  const id = str(p["id"] ?? p["ticket_id"]);
  if (!id) return { error: "id requis" };
  const res = await discordAdminCall("ticket_sync_messages", { id });
  return res["error"] ? res : { success: true, synced: Number(res["synced"] ?? 0) };
};

BRIDGE_ACTIONS["discord.ticket.transcript.export"] = async (p) => {
  const id = str(p["id"] ?? p["ticket_id"]);
  if (!id) return { error: "id requis" };
  const res = await discordAdminCall("ticket_export_html", { id });
  return res["error"]
    ? res
    : { success: true, html: str(res["html"]), filename: str(res["filename"], `ticket-${id}.html`) };
};


/* ---------------- Boutique : menus, produits, stocks, commandes ---------- */
// Adaptateurs vers `handleShopAction` : une clé de pont = une action boutique.
// Les erreurs métier remontent telles quelles ({ error }) au panel distant.

async function shopCall(action: string, params: Record<string, unknown> = {}) {
  const { handleShopAction } = await import("@/lib/shop/shop-admin.server");
  const payload = (params["payload"] && typeof params["payload"] === "object"
    ? (params["payload"] as Record<string, unknown>)
    : params) as Record<string, unknown>;
  const { action: _ignored, session_token: _ignored2, ...rest } = payload;
  return handleShopAction({ ...rest, action, session_token: await bridgeToken() });
}

const SHOP_ACTION_MAP: Record<string, string> = {
  // Données
  "shop.data.get": "get_shop_data",
  "shop.products.simple": "list_products_simple",
  "shop.product.stats": "get_product_stats",
  "shop.product_api_sources.list": "list_product_api_sources",
  // Produits
  "shop.product.add": "add_product",
  "shop.product.update": "update_product",
  "shop.product.delete": "delete_product",
  "shop.products.reorder": "reorder_products",
  // Menus (catégories)
  "shop.category.add": "add_category",
  "shop.category.rename": "rename_category",
  "shop.category.update": "update_category",
  "shop.category.delete": "delete_category",
  "shop.categories.reorder": "reorder_categories",
  "shop.category.settings.get": "get_category_settings",
  "shop.category.settings.update": "update_category_settings",
  "shop.category.shipping.set": "set_category_shipping",
  // Sous-menus
  "shop.subcategory.add": "add_subcategory",
  "shop.subcategory.delete": "delete_subcategory",
  "shop.subcategories.reorder": "reorder_subcategories",
  // Médias
  "shop.media.image.upload": "upload_product_image",
  "shop.media.video.upload": "upload_product_video",
  "shop.media.image.upload_url": "create_product_image_upload_url",
  "shop.media.video.upload_url": "create_product_video_upload_url",
  // Modes d'envoi
  "shop.shipping.list": "list_shipping",
  "shop.shipping.add": "add_shipping",
  "shop.shipping.update": "update_shipping",
  "shop.shipping.delete": "delete_shipping",
  "shop.shipping.reorder": "reorder_shipping",
  // Coupons
  "shop.coupons.list": "list_coupons",
  "shop.coupon.create": "create_coupon",
  "shop.coupon.update": "update_coupon",
  "shop.coupon.delete": "delete_coupon",
  // Coupons de rechargement (codes à usage unique créditant un solde)
  "shop.recharge_coupons.list": "list_recharge_coupons",
  "shop.recharge_coupons.generate": "generate_recharge_coupons",
  "shop.recharge_coupon.update": "update_recharge_coupon",
  "shop.recharge_coupon.delete": "delete_recharge_coupon",
  // Commandes
  "shop.orders.list": "list_orders",
  "shop.order.status.set": "update_order_status",
  "shop.user.order_history": "user_order_history",
  // Paiements
  "shop.payments.list": "list_payment_methods",
  "shop.payment.update": "update_payment_method",
  "shop.paypal_ff.get": "get_paypal_ff_settings",
  "shop.paypal_ff.update": "update_paypal_ff_settings",
  "shop.paypal.ipn_logs": "list_paypal_ipn_logs",
  "shop.paypal.ff_attempts": "list_paypal_ff_attempts",
  "shop.min_order.get": "get_min_order_settings",
  "shop.min_order.update": "update_min_order_settings",
  // Transactions de rechargement
  "shop.recharges.list": "list_recharge_transactions",
  "shop.recharge.status.set": "update_recharge_status",
  // Stocks
  "shop.stocks.list": "list_stocks",
  "shop.stock.set": "set_stock",
  "shop.stocks.bulk_set": "set_stocks_bulk",
  "shop.stock.movement.add": "add_stock_movement",
  "shop.stock.movements.list": "list_stock_movements",
  "shop.stock.pnl.reset": "reset_product_stock_pnl",
  "shop.stock.tracking.set": "set_stock_tracking",
  "shop.product.unit.set": "set_product_unit",
  "shop.variant_group.unit.set": "set_variant_group_unit",
  "shop.variant.deduction.set": "set_variant_stock_deduction",
};

for (const [bridgeKey, shopAction] of Object.entries(SHOP_ACTION_MAP)) {
  BRIDGE_ACTIONS[bridgeKey] = async (p) => shopCall(shopAction, p);
}

// Archivage : une clé, un booléen (l'action métier est dédoublée côté boutique).
BRIDGE_ACTIONS["shop.order.archive.set"] = async (p) => {
  const orderId = str(p["order_id"]) || str(p["orderId"]);
  if (!orderId) throw new Error("missing_order_id");
  const archived = p["archived"] === undefined ? true : !!p["archived"];
  return shopCall(archived ? "archive_order" : "unarchive_order", { order_id: orderId });
};

/** Décapsule `{ payload: {...} }` et retire les champs réservés. */
function bridgeParams(p: Record<string, unknown>): Record<string, unknown> {
  const payload = (p["payload"] && typeof p["payload"] === "object"
    ? (p["payload"] as Record<string, unknown>)
    : p) as Record<string, unknown>;
  const { action: _a, session_token: _s, ...rest } = payload;
  return rest;
}

async function mediaCall(action: string, p: Record<string, unknown> = {}) {
  const { handleAdminMedia } = await import("@/lib/media/media-admin.server");
  return handleAdminMedia({ ...bridgeParams(p), action, session_token: await bridgeToken() });
}

async function telegramCall(action: string, p: Record<string, unknown> = {}) {
  const { handleAdminTelegram } = await import("@/lib/telegram-admin/telegram-admin.server");
  return handleAdminTelegram({ ...bridgeParams(p), action, session_token: await bridgeToken() });
}

// --- Catalogue : médiathèque (bouton « Bibliothèque » de la fiche produit) ---
BRIDGE_ACTIONS["shop.media.library.list"] = async (p) => mediaCall("list_all", p);
BRIDGE_ACTIONS["shop.media.albums.list"] = async (p) => mediaCall("list_albums", p);
BRIDGE_ACTIONS["shop.media.album.items"] = async (p) => {
  const params = bridgeParams(p);
  const albumId = str(params["album_id"]) || str(params["albumId"]);
  if (!albumId) throw new Error("missing_album_id");
  return mediaCall("list_album_items", { album_id: albumId });
};

// --- Catalogue : publication Telegram d'un produit --------------------------
BRIDGE_ACTIONS["shop.telegram.groups.list"] = async (p) => telegramCall("list_groups", p);
BRIDGE_ACTIONS["shop.telegram.product.publish"] = async (p) => telegramCall("publish_product", p);

// --- Telegram : commandes de modération par canal / groupe ------------------
BRIDGE_ACTIONS["telegram.group.detail"] = async (p) => telegramCall("get_group_detail", p);
BRIDGE_ACTIONS["telegram.group.command.set"] = async (p) => telegramCall("set_group_chat_command", p);
BRIDGE_ACTIONS["telegram.group.allowed_users.set"] = async (p) => telegramCall("set_group_allowed_command_users", p);
// Modération par groupe (filtre de mots, filtre de liens, nettoyage, bienvenue)
BRIDGE_ACTIONS["telegram.group.moderation.get"] = async (p) => {
  const d = ((await telegramCall("get_group_detail", p)) ?? {}) as Record<string, unknown>;
  const ms = { ...((d["moderation_settings"] ?? {}) as Record<string, unknown>) };
  let lastStatus: unknown = null;
  const chatId = Number(p["chat_id"]);
  if (Number.isFinite(chatId) && chatId) {
    const { data } = await (await db()).from("telegram_groups").select("welcome_last_status").eq("chat_id", chatId).maybeSingle();
    lastStatus = (data as Record<string, unknown> | null)?.["welcome_last_status"] ?? null;
  }
  ms["group_welcome"] = { ...((ms["group_welcome"] ?? {}) as Record<string, unknown>), last_status: lastStatus };
  return { moderation_settings: ms };
};
// 4.125.0 — diagnostic + test du message de bienvenue d'un groupe
BRIDGE_ACTIONS["telegram.group.welcome.diagnose"] = async (p) => {
  const chatId = Number(p["chat_id"]);
  if (!Number.isFinite(chatId) || !chatId) return { ok: false, error: "chat_id_invalid" };
  const sb = await db();
  const { data: cfg } = await sb.from("telegram_config").select("bot_token_encrypted").limit(1).maybeSingle();
  const token = await tgToken((cfg as Record<string, unknown> | null)?.["bot_token_encrypted"]);
  if (!token) return { ok: false, error: "main_bot_not_configured" };
  const { data: g } = await sb.from("telegram_groups").select("chat_type, moderation_settings, welcome_last_status").eq("chat_id", chatId).maybeSingle();
  const row = g as Record<string, unknown> | null;
  const me = await tgApi(token, "getMe");
  const botId = Number(((me.data?.["result"] ?? {}) as Record<string, unknown>)["id"] || 0);
  const member = await tgApi(token, "getChatMember", { chat_id: chatId, user_id: botId });
  const status = String(((member.data?.["result"] ?? {}) as Record<string, unknown>)["status"] ?? "unknown");
  const hook = await tgApi(token, "getWebhookInfo");
  const hr = (hook.data?.["result"] ?? {}) as Record<string, unknown>;
  const updates = Array.isArray(hr["allowed_updates"]) ? (hr["allowed_updates"] as string[]) : [];
  const gw = (((row?.["moderation_settings"] ?? {}) as Record<string, unknown>)["group_welcome"] ?? {}) as Record<string, unknown>;
  const issues: string[] = [];
  if (!row) issues.push("group_not_registered");
  if (gw["enabled"] !== true) issues.push("welcome_disabled");
  if (status !== "administrator" && status !== "creator") issues.push("bot_not_admin");
  if (!updates.includes("chat_member")) issues.push("webhook_missing_chat_member");
  if (hr["last_error_message"]) issues.push("webhook_error");
  let test: unknown = null;
  if (p["send_test"] === true && row) {
    const { sendGroupWelcome } = await import("@/lib/webhooks/telegram-group-moderation.server");
    const meRes = (me.data?.["result"] ?? {}) as Record<string, unknown>;
    const fake = { id: -Math.floor(Date.now() / 1000), first_name: "Test", username: String(meRes["username"] ?? "test"), is_bot: false };
    await sendGroupWelcome(sb, { id: chatId, type: row["chat_type"], title: null }, fake, { botToken: token, baseUrl: String(p["base_url"] ?? "") });
    const { data: after } = await sb.from("telegram_groups").select("welcome_last_status").eq("chat_id", chatId).maybeSingle();
    test = (after as Record<string, unknown> | null)?.["welcome_last_status"] ?? null;
  }
  return {
    ok: issues.length === 0,
    issues,
    bot_status: status,
    welcome_enabled: gw["enabled"] === true,
    webhook: { allowed_updates: updates, pending_update_count: hr["pending_update_count"] ?? null, last_error_message: hr["last_error_message"] ?? null, last_error_date: hr["last_error_date"] ?? null },
    last_status: row?.["welcome_last_status"] ?? null,
    test,
  };
};
BRIDGE_ACTIONS["telegram.group.moderation.save"] = async (p) => telegramCall("set_group_moderation", p);
BRIDGE_ACTIONS["telegram.group.bootstrap"] = async (p) => {
  const [groups, detail] = await Promise.all([
    telegramCall("list_groups", {}),
    telegramCall("get_group_detail", p),
  ]);
  const g = (groups ?? {}) as Record<string, unknown>;
  const d = (detail ?? {}) as Record<string, unknown>;
  return {
    groups: g["groups"] ?? [],
    admins: d["admins"] ?? [],
    commands: d["commands"] ?? [],
    enabled_chat_commands: d["enabled_chat_commands"] ?? {},
    allowed_command_users: d["allowed_command_users"] ?? [],
    allowed_command_users_meta: d["allowed_command_users_meta"] ?? [],
    moderation_settings: d["moderation_settings"] ?? {},
  };
};

// --- Catalogue : chargement complet de l'écran en un seul appel -------------
BRIDGE_ACTIONS["shop.catalog.bootstrap"] = async () => {
  const [shop, sources] = await Promise.all([
    shopCall("get_shop_data"),
    shopCall("list_product_api_sources").catch(() => ({ sources: {} })),
  ]);
  let packs: unknown[] = [];
  try {
    const { handleKeysAction } = await import("@/lib/keys/keys-admin.server");
    const overview = (await handleKeysAction({
      action: "overview",
      session_token: await bridgeToken(),
    })) as Record<string, unknown>;
    packs = (overview?.["packs"] as unknown[]) || [];
  } catch {
    packs = [];
  }
  const s = (shop ?? {}) as Record<string, unknown>;
  return {
    success: true,
    products: s["products"] ?? [],
    categories: s["categories"] ?? [],
    subcategories: s["subcategories"] ?? [],
    farms: s["farms"] ?? [],
    api_sources: (sources as Record<string, unknown>)?.["sources"] ?? {},
    key_packs: packs,
  };
};

// --- Menus : chargement complet de l'onglet Menus en un seul appel ----------
BRIDGE_ACTIONS["shop.menus.bootstrap"] = async () => {
  const [shop, shipping] = await Promise.all([
    shopCall("get_shop_data"),
    shopCall("list_shipping").catch(() => ({ shipping_methods: [] })),
  ]);
  const s = (shop ?? {}) as Record<string, unknown>;
  const methods = ((shipping as Record<string, unknown>)?.["shipping_methods"] as
    | Record<string, unknown>[]
    | undefined) ?? [];
  return {
    success: true,
    categories: s["categories"] ?? [],
    subcategories: s["subcategories"] ?? [],
    shipping_methods: methods.filter((m) => m["is_active"] !== false),
  };
};

// --- Stocks : chargement complet de l'écran Stocks en un seul appel --------
BRIDGE_ACTIONS["shop.stocks.bootstrap"] = async (p) => {
  const params = bridgeParams(p);
  const limit = Math.min(Math.max(Number(params["movements_limit"] ?? params["limit"] ?? 300) || 300, 1), 1000);
  const [shop, stocks, moves] = await Promise.all([
    shopCall("get_shop_data"),
    shopCall("list_stocks").catch(() => ({ stocks: [] })),
    shopCall("list_stock_movements", { limit }).catch(() => ({ movements: [] })),
  ]);
  const s = (shop ?? {}) as Record<string, unknown>;
  const stockRows = ((stocks as Record<string, unknown>)?.["stocks"] as Record<string, unknown>[]) ?? [];
  const movements = ((moves as Record<string, unknown>)?.["movements"] as Record<string, unknown>[]) ?? [];

  let spent = 0;
  let earned = 0;
  for (const m of movements) {
    const price = m["total_price"];
    if (price === null || price === undefined) continue;
    const value = Number(price) || 0;
    if (m["movement_type"] === "add") spent += value;
    else if (m["movement_type"] === "remove") earned += value;
  }

  return {
    success: true,
    products: s["products"] ?? [],
    stocks: stockRows,
    movements,
    pnl: {
      spent: Math.round(spent * 100) / 100,
      earned: Math.round(earned * 100) / 100,
      margin: Math.round((earned - spent) * 100) / 100,
    },
  };
};



// Alias explicite : définir / retirer l'icône (image) d'un menu.
BRIDGE_ACTIONS["shop.category.icon.set"] = async (p) => {
  const params = bridgeParams(p);
  const id = str(params["id"]) || str(params["category_id"]);
  if (!id) throw new Error("missing_category_id");
  const raw = params["image_url"] ?? params["url"] ?? null;
  return shopCall("update_category", { id, image_url: raw ? String(raw) : null });
};

// --- Avis produits (modération) -------------------------------------------
for (const action of ["bootstrap", "list", "approve", "reject", "delete", "bulk", "stats"]) {
  BRIDGE_ACTIONS[`reviews.${action}`] = async (p) => {
    const { handleReviewsAction } = await import("@/lib/reviews/reviews-admin.server");
    return handleReviewsAction({ ...bridgeParams(p), action });
  };
}

// --- Cadeaux & points (Gifts) ---------------------------------------------
for (const action of [
  "bootstrap",
  "list",
  "search_products",
  "upsert",
  "toggle",
  "delete",
  "redemptions_list",
  "redemption_update",
  "rewards_config_list",
  "rewards_config_update",
  "stats",
]) {
  BRIDGE_ACTIONS[`gifts.${action}`] = async (p) => {
    const { handleGiftsAdminAction } = await import("@/lib/gifts/gifts-admin.server");
    return handleGiftsAdminAction({ ...bridgeParams(p), action });
  };
}

// --- Loteries (concours à tickets en points) ------------------------------
for (const action of [
  "bootstrap",
  "list",
  "search_products",
  "upsert",
  "delete",
  "duplicate",
  "draw",
]) {
  BRIDGE_ACTIONS[`lottery.${action}`] = async (p) => {
    const { handleLotteryAdminAction } = await import("@/lib/lottery/lottery.server");
    return handleLotteryAdminAction({ ...bridgeParams(p), action });
  };
}

BRIDGE_ACTIONS["lottery.draw_due"] = async () => {
  const { runDueLotteryDraws } = await import("@/lib/lottery/lottery.server");
  return runDueLotteryDraws();
};


// --- API Reseller : chargement complet de l'écran en un seul appel --------
BRIDGE_ACTIONS["reseller.bootstrap"] = async (p) => {
  const params = bridgeParams(p);
  const archived = params["include_archived"] === true || params["archived"] === true;
  const token = await bridgeToken();
  const admin = await import("@/lib/reseller/reseller-admin.server");
  const imp = await import("@/lib/reseller/reseller-import.server");
  const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  const empty = {} as Record<string, unknown>;
  const [keys, sources, imported, sales, purchases, transactions, payouts] = await Promise.all([
    safe(() => admin.listAdminResellerKeys(token) as Promise<Record<string, unknown>>, empty),
    safe(() => imp.sourceList(token) as Promise<Record<string, unknown>>, empty),
    safe(() => imp.listImported(token) as Promise<Record<string, unknown>>, empty),
    safe(() => admin.listAdminResellerSales(token, archived) as Promise<Record<string, unknown>>, empty),
    safe(() => admin.listAdminResellerPurchases(token, archived) as Promise<Record<string, unknown>>, empty),
    safe(() => admin.listAdminResellerTransactions(token) as Promise<Record<string, unknown>>, empty),
    safe(() => resellerPayout({ action: "list" }) as Promise<Record<string, unknown>>, empty),
  ]);

  return {
    success: true,
    keys: keys["keys"] ?? [],
    categories: keys["categories"] ?? [],
    api_base: keys["api_base"] ?? null,
    sources: sources["sources"] ?? [],
    imported: imported["products"] ?? imported["imported"] ?? [],
    sales: sales["sales"] ?? [],
    purchases: purchases["purchases"] ?? [],
    transactions: transactions["transactions"] ?? [],
    payouts: payouts["payouts"] ?? [],
    include_archived: archived,
  };
};

// --- Services clients / Reseller : un bootstrap dédié par écran ----------
// Chaque écran (Achats, Ventes, Transactions) est autonome : il charge
// uniquement ses propres données, sans mélange avec les clés API ni le
// catalogue. Les erreurs partielles renvoient une section vide.
const resellerSafe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await fn();
  } catch {
    return fallback;
  }
};

const CLOSED_FULFILLMENT = ["livrée", "livree", "annulée", "annulee"];

BRIDGE_ACTIONS["reseller.sales.bootstrap"] = async (p) => {
  const params = bridgeParams(p);
  const includeArchived = params["include_archived"] === true;
  const token = await bridgeToken();
  const admin = await import("@/lib/reseller/reseller-admin.server");
  const empty = {} as Record<string, unknown>;
  const [active, archivedRes] = await Promise.all([
    resellerSafe(() => admin.listAdminResellerSales(token, false) as Promise<Record<string, unknown>>, empty),
    includeArchived
      ? resellerSafe(() => admin.listAdminResellerSales(token, true) as Promise<Record<string, unknown>>, empty)
      : Promise.resolve(empty),
  ]);

  const decorate = (rows: unknown, archived: boolean) =>
    (Array.isArray(rows) ? rows : []).map((row) => {
      const sale = row as Record<string, unknown>;
      const ful = String(sale["fulfillment_status"] || "").toLowerCase();
      const paid = String(sale["status"] || "").toLowerCase() === "received";
      const locked = CLOSED_FULFILLMENT.includes(ful) && paid;
      return {
        ...sale,
        archived,
        can_edit_tracking: !locked,
        locked_reason: locked ? "Commande livrée et revendeur payé" : null,
      };
    });

  return {
    success: true,
    sales: decorate(active["sales"], false),
    archived_sales: decorate(archivedRes["sales"], true),
    total_eur: active["total_eur"] ?? 0,
    total_count: active["total_count"] ?? 0,
    archived_count: active["archived_count"] ?? 0,
    include_archived: includeArchived,
  };
};

BRIDGE_ACTIONS["reseller.purchases.bootstrap"] = async (p) => {
  const params = bridgeParams(p);
  const includeArchived = params["include_archived"] === true;
  const token = await bridgeToken();
  const admin = await import("@/lib/reseller/reseller-admin.server");
  const empty = {} as Record<string, unknown>;
  const [active, archivedRes, payouts] = await Promise.all([
    resellerSafe(() => admin.listAdminResellerPurchases(token, false) as Promise<Record<string, unknown>>, empty),
    includeArchived
      ? resellerSafe(() => admin.listAdminResellerPurchases(token, true) as Promise<Record<string, unknown>>, empty)
      : Promise.resolve(empty),
    resellerSafe(() => resellerPayout({ action: "list" }) as Promise<Record<string, unknown>>, empty),
  ]);

  const decorate = (rows: unknown, archived: boolean) =>
    (Array.isArray(rows) ? rows : []).map((row) => {
      const group = row as Record<string, unknown>;
      const order = (group["order"] || {}) as Record<string, unknown>;
      const orderStatus = String(order["status"] || "").toLowerCase();
      const ticketStatus = String(group["ticket_status"] || "").toLowerCase();
      const payoutStatus = String(group["status"] || "").toLowerCase();
      const delivered = orderStatus === "livree" || orderStatus === "livrée";
      const ticketClosed = ticketStatus === "ferme" || ticketStatus === "fermé" || ticketStatus === "closed";
      const lockedReason = delivered
        ? payoutStatus === "sent"
          ? "Commande livrée et revendeur payé"
          : "Commande livrée"
        : ticketClosed
          ? "Ticket support fermé"
          : null;
      return {
        ...group,
        archived,
        can_forward: group["forward_status"] !== "sent",
        can_send_tracking: !!group["tracking_number"] && !lockedReason,
        locked_reason: lockedReason,
      };
    });

  return {
    success: true,
    purchases: decorate(active["purchases"], false),
    archived_purchases: decorate(archivedRes["purchases"], true),
    payouts: payouts["payouts"] ?? [],
    total_cost_eur: active["total_cost_eur"] ?? 0,
    total_sale_eur: active["total_sale_eur"] ?? 0,
    total_count: active["total_count"] ?? 0,
    archived_count: active["archived_count"] ?? 0,
    include_archived: includeArchived,
  };
};

BRIDGE_ACTIONS["reseller.transactions.bootstrap"] = async (p) => {
  const params = bridgeParams(p);
  const rawLimit = Number(params["limit"]);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(600, Math.floor(rawLimit)) : 300;
  const token = await bridgeToken();
  const admin = await import("@/lib/reseller/reseller-admin.server");
  const empty = {} as Record<string, unknown>;
  const [tx, payouts] = await Promise.all([
    resellerSafe(() => admin.listAdminResellerTransactions(token) as Promise<Record<string, unknown>>, empty),
    resellerSafe(() => resellerPayout({ action: "list" }) as Promise<Record<string, unknown>>, empty),
  ]);
  const all = Array.isArray(tx["transactions"]) ? (tx["transactions"] as unknown[]) : [];

  return {
    success: true,
    transactions: all.slice(0, limit),
    payouts: payouts["payouts"] ?? [],
    total_in_eur: tx["total_in_eur"] ?? 0,
    total_out_eur: tx["total_out_eur"] ?? 0,
    total_count: all.length,
    limit,
    explorers: {
      btc: "https://blockstream.info/tx/",
      ltc: "https://litecoinspace.org/tx/",
      eth: "https://etherscan.io/tx/",
    },
  };
};



// --- Bitrefill : import de cartes cadeaux / recharges ---------------------
async function bitrefillCall(action: string, p: Record<string, unknown> = {}) {
  const { handleAdminBitrefill } = await import("@/lib/commerce/bitrefill-admin.server");
  return handleAdminBitrefill({ ...bridgeParams(p), action, session_token: await bridgeToken() });
}

for (const action of [
  "ping",
  "search",
  "product_detail",
  "import_product",
  "list_imported",
  "sync_product",
  "update_variants",
  "unlink_product",
]) {
  BRIDGE_ACTIONS[`bitrefill.${action}`] = async (p) => bitrefillCall(action, p);
}

/** Chargement complet de l'écran Bitrefill en un seul appel. */
BRIDGE_ACTIONS["bitrefill.bootstrap"] = async () => {
  const safe = async (fn: () => Promise<unknown>): Promise<Record<string, unknown>> => {
    try {
      return ((await fn()) ?? {}) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const [ping, imported, shop] = await Promise.all([
    safe(() => bitrefillCall("ping")),
    safe(() => bitrefillCall("list_imported")),
    safe(() => shopCall("get_shop_data")),
  ]);
  return {
    success: true,
    configured: ping["configured"] ?? false,
    connected: ping["connected"] ?? false,
    balance: ping["balance"] ?? null,
    imported: imported["products"] ?? [],
    categories: shop["categories"] ?? [],
    subcategories: shop["subcategories"] ?? [],
  };
};

// --- Shipping : chargement complet de l'écran Shipping en un seul appel ----
BRIDGE_ACTIONS["shop.shipping.bootstrap"] = async () => {
  const shipping = (await shopCall("list_shipping").catch(() => ({ shipping_methods: [] }))) as Record<string, unknown>;
  const methods = (shipping?.["shipping_methods"] as Record<string, unknown>[]) ?? [];
  return { success: true, shipping_methods: methods };
};

// --- Paramètres / Liens de contact -----------------------------------------
// Liens de commande, bouton ticket MEET-UP et formulaires MEET-UP / LIVRAISON.


const CONTACT_ACTION_MAP: Record<string, string> = {
  "shop.contacts.list": "list_contact_links",
  "shop.contacts.upsert": "upsert_contact_link",
  "shop.contacts.delete": "delete_contact_link",
  "shop.contacts.ticket_get": "get_meetup_ticket_setting",
  "shop.contacts.ticket_set": "set_meetup_ticket_setting",
  "shop.contacts.forms_list": "list_meetup_order_forms",
  "shop.contacts.forms_upsert": "upsert_meetup_order_form",
  "shop.contacts.forms_delete": "delete_meetup_order_form",
};

for (const [bridgeKey, tgAction] of Object.entries(CONTACT_ACTION_MAP)) {
  BRIDGE_ACTIONS[bridgeKey] = async (p) => telegramCall(tgAction, p);
}

/** Chargement complet de l'écran « Liens de contact » en un seul appel. */
BRIDGE_ACTIONS["shop.contacts.bootstrap"] = async () => {
  const safe = async (fn: () => Promise<unknown>): Promise<Record<string, unknown>> => {
    try {
      return ((await fn()) ?? {}) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const [linksRes, shopRes, ticketRes, formsRes] = await Promise.all([
    safe(() => telegramCall("list_contact_links")),
    safe(() => shopCall("get_public_shop_data")),
    safe(() => telegramCall("get_meetup_ticket_setting")),
    safe(() => telegramCall("list_meetup_order_forms")),
  ]);
  const categories = ((shopRes["categories"] as Record<string, unknown>[]) ?? []).map((c) => ({
    id: c["id"],
    name: c["name"],
  }));
  return {
    success: true,
    links: linksRes["links"] ?? [],
    categories,
    ticket_enabled: ticketRes["enabled"] !== false,
    forms: formsRes["forms"] ?? [],
  };
};



// --- Paramètres / Modes de paiement : chargement unique de l'écran ----------
BRIDGE_ACTIONS["shop.payments.bootstrap"] = async (p) => {
  const params = bridgeParams(p);
  const limit = Number(params["limit"]) > 0 ? Number(params["limit"]) : 500;
  const [methodsRes, paypalRes, minOrderRes, txRes] = await Promise.all([
    shopCall("list_payment_methods").catch(() => ({}) as Record<string, unknown>),
    shopCall("get_paypal_ff_settings").catch(() => ({}) as Record<string, unknown>),
    shopCall("get_min_order_settings").catch(() => ({}) as Record<string, unknown>),
    shopCall("list_recharge_transactions", { limit }).catch(() => ({}) as Record<string, unknown>),
  ]);
  return {
    success: true,
    methods: (methodsRes as Record<string, unknown>)?.["methods"] ?? [],
    paypal_ff: {
      settings: (paypalRes as Record<string, unknown>)?.["settings"] ?? null,
      ipn_url: (paypalRes as Record<string, unknown>)?.["ipn_url"] ?? null,
    },
    min_order: {
      enabled: !!(minOrderRes as Record<string, unknown>)?.["min_order_enabled"],
      amount: Number((minOrderRes as Record<string, unknown>)?.["min_order_amount"]) || 0,
    },
    transactions: (txRes as Record<string, unknown>)?.["transactions"] ?? [],
  };
};

// --- Wallets crypto (BTC / LTC / ETH / TON) --------------------------------
type WalletChain = "btc" | "ltc" | "eth" | "ton";

async function walletCall(chain: WalletChain, action: string, p: Record<string, unknown> = {}) {
  const body = { ...bridgeParams(p), action, session_token: await bridgeToken() };
  (await import("@/lib/wallet/admin-attestation.server")).transferAdminTrust(p, body);
  if (chain === "btc") {
    const { handleBtcWallet } = await import("@/lib/wallet/btc-wallet.server");
    return handleBtcWallet(body as Record<string, any>);
  }
  if (chain === "ltc") {
    const { handleLtcWallet } = await import("@/lib/wallet/ltc-wallet.server");
    return handleLtcWallet(body as Record<string, any>);
  }
  if (chain === "ton") {
    const { handleTonWallet } = await import("@/lib/wallet/ton-wallet.server");
    return handleTonWallet(body as Record<string, any>);
  }
  const { handleEthWallet } = await import("@/lib/wallet/eth-wallet.server");
  return handleEthWallet(body as Record<string, any>);
}

const INVOICE_TABLES: Record<WalletChain, string> = {
  btc: "invoices",
  ltc: "ltc_invoices",
  eth: "eth_invoices",
  ton: "ton_invoices",
};

async function uncreditedInvoices(chain: WalletChain): Promise<unknown[]> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any)
      .from(INVOICE_TABLES[chain])
      .select("id, user_id, amount_eur, status, txid, confirmed_at, created_at")
      .eq("status", "confirmed")
      .is("pending_order_id", null)
      .is("credited_at", null)
      .order("created_at", { ascending: false })
      .limit(200);
    return data ?? [];
  } catch {
    return [];
  }
}

const WALLET_ACTIONS: Record<WalletChain, string[]> = {
  btc: [
    "get_wallet",
    "generate_wallet",
    "reveal_seed",
    "delete_wallet",
    "list_addresses",
    "list_transactions",
    "list_site_invoices",
    "get_balance",
    "withdraw",
  ],
  ltc: [
    "get_wallet",
    "generate_wallet",
    "reveal_seed",
    "delete_wallet",
    "list_addresses",
    "list_transactions",
    "list_site_invoices",
    "get_balance",
    "withdraw",
  ],
  eth: [
    "get_wallet",
    "generate_wallet",
    "reveal_seed",
    "delete_wallet",
    "list_addresses",
    "list_transactions",
    "list_site_invoices",
    "get_balance",
    "estimate_withdraw",
    "withdraw",
    "list_withdrawals",
  ],
  ton: [
    "get_wallet",
    "generate_wallet",
    "reveal_seed",
    "delete_wallet",
    "list_addresses",
    "list_transactions",
    "list_site_invoices",
    "get_balance",
    "withdraw",
  ],
};

for (const chain of ["btc", "ltc", "eth", "ton"] as WalletChain[]) {
  for (const action of WALLET_ACTIONS[chain]) {
    BRIDGE_ACTIONS[`wallet.${chain}.${action}`] = async (p) => walletCall(chain, action, p);
  }

  const walletSafe = async (fn: () => Promise<unknown>): Promise<Record<string, unknown>> => {
    try {
      return ((await fn()) ?? {}) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  /**
   * 4.93.0 — Ouverture de l'écran : configuration LOCALE uniquement (portefeuille,
   * adresses, factures du site). Aucun appel blockchain, donc aucune attente ni
   * échec réseau ne peut empêcher l'affichage de la configuration.
   */
  BRIDGE_ACTIONS[`wallet.${chain}.bootstrap`] = async (p) => {
    const params = bridgeParams(p);
    const network = chain === "eth" ? (await import("@/lib/wallet/chain-read.server")).ethNetwork(Object.prototype.hasOwnProperty.call(params, "chain_id") ? params["chain_id"] : 1) : null;
    const meta = network ? { chain_id: network.chain_id, network: network.network, recovery_shared_across_networks: true, recovery_password_required: true } : {};
    const walletRes = await walletSafe(() => walletCall(chain, "get_wallet", params));
    if (!walletRes["wallet"]) return { success: true, chain, wallet: null, chain_data: false };

    const count = Number(params["address_count"]) > 0 ? Number(params["address_count"]) : 20;
    const [addresses, invoices] = await Promise.all([
      walletSafe(() => walletCall(chain, "list_addresses", { ...params, count })),
      walletSafe(() => walletCall(chain, "list_site_invoices")),
    ]);

    return {
      success: true,
      ...meta,
      chain,
      wallet: walletRes["wallet"],
      addresses: addresses["addresses"] ?? [],
      invoices: invoices["invoices"] ?? [],
      // 4.101.0 — recharges confirmées jamais créditées : validation admin, aucun crédit auto.
      uncredited_invoices: await uncreditedInvoices(chain),
      // Les données blockchain arrivent par wallet.<chain>.overview.
      chain_data: false,
    };
  };

  /** 4.101.0 — Crédit validé par l'administrateur d'une recharge non créditée (une seule fois). */
  BRIDGE_ACTIONS[`wallet.${chain}.credit_invoice`] = async (p) => {
    const params = bridgeParams(p);
    const id = String(params["invoice_id"] ?? params["id"] ?? "");
    if (!id) throw new Error("missing_invoice_id");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).rpc("credit_recharge_invoice", { _table: INVOICE_TABLES[chain], p_invoice_id: id });
    if (error) throw new Error(error.message);
    return { success: true, credit: data };
  };

  /** 4.93.0 — Données blockchain (solde, transactions, retraits), appel séparé. */
  BRIDGE_ACTIONS[`wallet.${chain}.overview`] = async (p) => {
    const params = bridgeParams(p);
    if (chain === "eth") {
      const n = (await import("@/lib/wallet/chain-read.server")).ethNetwork(Object.prototype.hasOwnProperty.call(params, "chain_id") ? params["chain_id"] : 1);
      const [balance, transactions, withdrawals] = await Promise.all([
        walletCall(chain, "get_balance", params), walletCall(chain, "list_transactions", params), walletCall(chain, "list_withdrawals", params),
      ]);
      return { success: balance.success && transactions.success && withdrawals.success, chain, chain_id: n.chain_id, network: n.network, chain_data: true,
        balance: balance.balance ?? null, transactions: transactions.transactions ?? [], withdrawals: withdrawals.withdrawals ?? [],
        partial: transactions.partial ?? false, failed_addresses: transactions.failed_addresses ?? [], history_limited: transactions.history_limited ?? true, errors: transactions.errors ?? [] };
    }
    const force = !!params["force_refresh"];
    const [balance, transactions, withdrawals] = await Promise.all([
      walletSafe(() => walletCall(chain, "get_balance", { force_refresh: force })),
      walletSafe(() => walletCall(chain, "list_transactions", { force_refresh: force })),
      Promise.resolve({} as Record<string, unknown>),
    ]);
    return {
      success: true,
      chain,
      chain_data: true,
      balance: balance["balance"] ?? balance ?? null,
      transactions: transactions["transactions"] ?? [],
      tip_height: transactions["tip_height"] ?? null,
      withdrawals: withdrawals["withdrawals"] ?? [],
    };
  };
}

// --- Paramètres / Coupons promos : chargement unique de l'écran ------------
BRIDGE_ACTIONS["shop.coupons.bootstrap"] = async () => {
  const safe = async (fn: () => Promise<unknown>): Promise<Record<string, unknown>> => {
    try {
      return ((await fn()) ?? {}) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const [couponsRes, productsRes] = await Promise.all([
    safe(() => shopCall("list_coupons")),
    safe(() => shopCall("list_products_simple")),
  ]);
  return {
    success: true,
    coupons: couponsRes["coupons"] ?? [],
    products: productsRes["products"] ?? [],
  };
};

// --- Paramètres / Coupons de rechargement : chargement unique de l'écran ---
BRIDGE_ACTIONS["shop.recharge_coupons.bootstrap"] = async () => {
  try {
    const res = ((await shopCall("list_recharge_coupons")) ?? {}) as Record<string, unknown>;
    return { success: true, coupons: res["coupons"] ?? [] };
  } catch {
    return { success: true, coupons: [] };
  }
};

/* ---------------- Services clients : tickets, commandes, transactions ----
 * Trois écrans autonomes qui partagent des identifiants (order_id, user_id).
 * Le déchiffrement AES-256-GCM est fait ici : le panel distant ne reçoit
 * jamais de contenu chiffré ni la clé.
 * ------------------------------------------------------------------------ */

async function ticketsApi() {
  return import("@/lib/tickets/support-tickets.server");
}

async function usersCall(action: string, p: Record<string, unknown> = {}) {
  const { handleAdminUsers } = await import("@/lib/users/users-admin.server");
  return handleAdminUsers({ ...bridgeParams(p), action, session_token: await bridgeToken() });
}

const supportParam = (p: Record<string, unknown>, ...keys: string[]) => {
  const params = bridgeParams(p);
  for (const k of keys) {
    const v = params[k];
    if (typeof v === "string" && v) return v;
  }
  return "";
};

// --- Tickets ---------------------------------------------------------------
BRIDGE_ACTIONS["support.tickets.list"] = async (p) => {
  const t = await ticketsApi();
  return t.listTickets(await bridgeToken(), !!bridgeParams(p)["archived"]);
};

BRIDGE_ACTIONS["support.ticket.messages"] = async (p) => {
  const id = supportParam(p, "ticket_id", "ticketId");
  if (!id) throw new Error("missing_ticket_id");
  const t = await ticketsApi();
  return t.getMessages(await bridgeToken(), id);
};

BRIDGE_ACTIONS["support.ticket.send"] = async (p) => {
  const params = bridgeParams(p);
  const id = supportParam(p, "ticket_id", "ticketId");
  const content = str(params["content"]).trim();
  const raw = params["attachments"] ?? params["files"] ?? params["images"];
  const attachments = (Array.isArray(raw) ? raw : [])
    .map((a: any) => {
      const url = typeof a === "string" ? a : str(a?.url ?? a?.public_url ?? a?.href);
      if (!/^https?:\/\//i.test(url)) return null;
      return {
        url,
        name: typeof a === "string" ? "" : str(a?.name ?? a?.file_name),
        content_type: typeof a === "string" ? "" : str(a?.content_type ?? a?.type),
      };
    })
    .filter(Boolean) as { url: string; name: string; content_type: string }[];
  if (!id) throw new Error("missing_ticket_id");
  if (!content && attachments.length === 0) throw new Error("empty_content");
  const t = await ticketsApi();
  return t.sendMessage(await bridgeToken(), id, content, attachments);
};

BRIDGE_ACTIONS["support.ticket.edit_message"] = async (p) => {
  const params = bridgeParams(p);
  const id = supportParam(p, "message_id", "messageId");
  if (!id) throw new Error("missing_message_id");
  const t = await ticketsApi();
  return t.editTicketMessage(await bridgeToken(), id, str(params["content"]));
};

BRIDGE_ACTIONS["support.ticket.delete_message"] = async (p) => {
  const id = supportParam(p, "message_id", "messageId");
  if (!id) throw new Error("missing_message_id");
  const t = await ticketsApi();
  return t.deleteTicketMessage(await bridgeToken(), id);
};

BRIDGE_ACTIONS["support.ticket.set_status"] = async (p) => {
  const params = bridgeParams(p);
  const id = supportParam(p, "ticket_id", "ticketId");
  if (!id) throw new Error("missing_ticket_id");
  const t = await ticketsApi();
  return t.updateTicketStatus(await bridgeToken(), id, str(params["status"]));
};

BRIDGE_ACTIONS["support.ticket.set_archived"] = async (p) => {
  const params = bridgeParams(p);
  const id = supportParam(p, "ticket_id", "ticketId");
  if (!id) throw new Error("missing_ticket_id");
  const t = await ticketsApi();
  return t.setTicketArchived(await bridgeToken(), id, params["archived"] === undefined ? true : !!params["archived"]);
};

BRIDGE_ACTIONS["support.ticket.toggle_verified"] = async (p) => {
  const params = bridgeParams(p);
  const id = supportParam(p, "user_id", "userId");
  if (!id) throw new Error("missing_user_id");
  const t = await ticketsApi();
  return t.toggleVerified(await bridgeToken(), id, !!params["verified"]);
};

BRIDGE_ACTIONS["support.ticket.participants.list"] = async (p) => {
  const id = supportParam(p, "ticket_id", "ticketId");
  if (!id) throw new Error("missing_ticket_id");
  const t = await ticketsApi();
  return t.listParticipants(await bridgeToken(), id);
};

BRIDGE_ACTIONS["support.ticket.participants.add"] = async (p) => {
  const ticketId = supportParam(p, "ticket_id", "ticketId");
  const userId = supportParam(p, "user_id", "userId");
  if (!ticketId || !userId) throw new Error("missing_params");
  const t = await ticketsApi();
  return t.addParticipant(await bridgeToken(), ticketId, userId);
};

BRIDGE_ACTIONS["support.ticket.participants.remove"] = async (p) => {
  const ticketId = supportParam(p, "ticket_id", "ticketId");
  const userId = supportParam(p, "user_id", "userId");
  if (!ticketId || !userId) throw new Error("missing_params");
  const t = await ticketsApi();
  return t.removeParticipant(await bridgeToken(), ticketId, userId);
};

BRIDGE_ACTIONS["support.ticket.users.search"] = async (p) => {
  const t = await ticketsApi();
  return t.searchTicketUsers(await bridgeToken(), str(bridgeParams(p)["query"]));
};

BRIDGE_ACTIONS["support.ticket.create"] = async (p) => {
  const orderId = supportParam(p, "order_id", "orderId");
  if (!orderId) throw new Error("missing_order_id");
  const t = await ticketsApi();
  return t.createTicket(await bridgeToken(), orderId);
};

BRIDGE_ACTIONS["support.ticket.order_details"] = async (p) => {
  const orderId = supportParam(p, "order_id", "orderId");
  if (!orderId) throw new Error("missing_order_id");
  const t = await ticketsApi();
  const res = await t.getOrderDetails(await bridgeToken(), orderId);
  const { withOrderDetailExtras } = await import("@/lib/panel-bridge-order-details.server");
  return withOrderDetailExtras(res, orderId);
};

BRIDGE_ACTIONS["support.ticket.shipping_fields.update"] = async (p) => {
  const params = bridgeParams(p);
  const orderId = supportParam(p, "order_id", "orderId");
  if (!orderId) throw new Error("missing_order_id");
  const fields = Array.isArray(params["fields"]) ? (params["fields"] as Array<{ label: string; value: string }>) : [];
  const t = await ticketsApi();
  return t.updateShippingFields(await bridgeToken(), orderId, fields);
};

/** Relivraison des clés d'une commande (fournisseur bitrefill ou kinguin). */
BRIDGE_ACTIONS["support.order.fulfill"] = async (p) => {
  const params = bridgeParams(p);
  const orderId = supportParam(p, "order_id", "orderId");
  if (!orderId) throw new Error("missing_order_id");
  const provider = str(params["provider"], "bitrefill") === "kinguin" ? "kinguin" : "bitrefill";
  const body = {
    action: "fulfill_order",
    order_id: orderId,
    repost_delivered: params["repost_delivered"] === undefined ? true : !!params["repost_delivered"],
    session_token: await bridgeToken(),
  } as Record<string, any>;
  if (provider === "kinguin") {
    const { handleAdminKinguin } = await import("@/lib/commerce/kinguin-admin.server");
    return handleAdminKinguin(body);
  }
  const { handleAdminBitrefill } = await import("@/lib/commerce/bitrefill-admin.server");
  return handleAdminBitrefill(body);
};

// --- Commandes -------------------------------------------------------------
BRIDGE_ACTIONS["support.orders.list"] = async (p) => {
  const res = await shopCall("list_orders", { ...bridgeParams(p), archived: !!bridgeParams(p)["archived"] });
  const { withOrdersListExtras } = await import("@/lib/panel-bridge-order-details.server");
  return withOrdersListExtras(res);
};

BRIDGE_ACTIONS["support.order.set_status"] = async (p) => {
  const params = bridgeParams(p);
  const orderId = supportParam(p, "order_id", "orderId");
  if (!orderId) throw new Error("missing_order_id");
  return shopCall("update_order_status", { order_id: orderId, status: str(params["status"]) });
};

BRIDGE_ACTIONS["support.order.set_archived"] = async (p) => {
  const params = bridgeParams(p);
  const orderId = supportParam(p, "order_id", "orderId");
  if (!orderId) throw new Error("missing_order_id");
  const archived = params["archived"] === undefined ? true : !!params["archived"];
  return shopCall(archived ? "archive_order" : "unarchive_order", { order_id: orderId });
};

BRIDGE_ACTIONS["support.order.user_history"] = async (p) => {
  const userId = supportParam(p, "user_id", "userId", "target_user_id");
  if (!userId) throw new Error("missing_user_id");
  return shopCall("user_order_history", { user_id: userId, target_user_id: userId });
};

BRIDGE_ACTIONS["support.user.balance.set"] = async (p) => {
  const params = bridgeParams(p);
  const userId = supportParam(p, "user_id", "userId", "target_user_id");
  if (!userId) throw new Error("missing_user_id");
  if (params["balance"] === undefined && params["new_balance"] === undefined) throw new Error("missing_balance");
  return usersCall("update_balance", {
    target_user_id: userId,
    new_balance: num(params["new_balance"] ?? params["balance"]),
  });
};

// --- Transactions de rechargement -----------------------------------------
BRIDGE_ACTIONS["support.transactions.list"] = async (p) => {
  const params = bridgeParams(p);
  const limit = num(params["limit"], 500) > 0 ? num(params["limit"], 500) : 500;
  return shopCall("list_recharge_transactions", { ...params, limit });
};

BRIDGE_ACTIONS["support.transaction.set_status"] = async (p) => {
  const params = bridgeParams(p);
  const id = supportParam(p, "transaction_id", "invoice_id", "id");
  if (!id) throw new Error("missing_transaction_id");
  return shopCall("update_recharge_status", { ...params, transaction_id: id, invoice_id: id, id });
};

/* --- Chargements uniques (un appel = un écran) --------------------------- */

const supportSafe = async (fn: () => Promise<unknown>): Promise<Record<string, unknown>> => {
  try {
    return ((await fn()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
};

BRIDGE_ACTIONS["support.tickets.bootstrap"] = async () => {
  const t = await ticketsApi();
  const token = await bridgeToken();
  const [active, archived] = await Promise.all([
    supportSafe(() => t.listTickets(token, false)),
    supportSafe(() => t.listTickets(token, true)),
  ]);
  return {
    success: true,
    tickets: active["tickets"] ?? [],
    archived_tickets: archived["tickets"] ?? [],
    statuses: ["open", "replied", "closed"],
  };
};

BRIDGE_ACTIONS["support.orders.bootstrap"] = async () => {
  const { withOrdersListExtras } = await import("@/lib/panel-bridge-order-details.server");
  const [active, archived] = await Promise.all([
    supportSafe(async () => withOrdersListExtras(await shopCall("list_orders", { archived: false }))),
    supportSafe(async () => withOrdersListExtras(await shopCall("list_orders", { archived: true }))),
  ]);
  return {
    success: true,
    orders: active["orders"] ?? [],
    archived_orders: archived["orders"] ?? [],
    statuses: ["en_attente", "payee", "livree", "annulee"],
  };
};

BRIDGE_ACTIONS["support.transactions.bootstrap"] = async (p) => {
  const params = bridgeParams(p);
  const limit = num(params["limit"], 500) > 0 ? num(params["limit"], 500) : 500;
  const [txRes, methodsRes] = await Promise.all([
    supportSafe(() => shopCall("list_recharge_transactions", { limit })),
    supportSafe(() => shopCall("list_payment_methods")),
  ]);
  return {
    success: true,
    transactions: txRes["transactions"] ?? [],
    methods: methodsRes["methods"] ?? [],
  };
};

// --- Service Client / Telegram : secrétariat du bot support -----------------
// Toutes ces actions délèguent au routeur admin local (`handleAdminTelegram`)
// avec un jeton d'acteur pont : comportement strictement identique à l'écran
// local `AdminTelegramSupportChats`, y compris le déchiffrement AES des
// messages et la fenêtre de réponse Telegram de 24 h.

const TG_SUPPORT_ACTION_MAP: Record<string, string> = {
  "telegram.support.conversations": "support_chat_list",
  "telegram.support.messages": "support_chat_messages",
  "telegram.support.send": "support_chat_send",
  "telegram.support.send_media": "support_chat_send_media",
  "telegram.support.media": "support_chat_media",
  "telegram.support.mark_read": "support_chat_mark_read",
  "telegram.support.flag": "support_chat_set_flag",
  "telegram.support.assign": "support_chat_assign",
  "telegram.support.message.delete": "support_chat_delete_message",
  "telegram.support.conversation.delete": "support_chat_delete_conversation",
  "telegram.support.contact": "support_chat_contact_info",
  "telegram.support.profiles": "support_profile_list",
  "telegram.support.profile.save": "support_profile_save",
  "telegram.support.profile.delete": "support_profile_delete",
  "telegram.support.profile.set_bot": "support_profile_set_bot",
  "telegram.support.profile.clear_bot": "support_profile_clear_bot",
};

/** Le routeur renvoie `{ error }` au lieu de lever : on transforme en erreur claire. */
async function telegramSupportCall(action: string, p: Record<string, unknown> = {}) {
  const res = (await telegramCall(action, p)) as Record<string, unknown>;
  if (res && typeof res === "object" && res["error"]) {
    throw new Error(str(res["error"]) || "telegram_support_error");
  }
  return res ?? {};
}

for (const [bridgeKey, tgAction] of Object.entries(TG_SUPPORT_ACTION_MAP)) {
  BRIDGE_ACTIONS[bridgeKey] = async (p) => telegramSupportCall(tgAction, p);
}

// --- Participants support des conversations Telegram (kit 4.126.0) ---------
async function tgParticipants() {
  return import("@/lib/telegram-support-participant/participant.server");
}
function convIdOf(params: Record<string, unknown>): string {
  const id = str(params["conversation_id"]) || str(params["conversationId"]);
  if (!id) throw new Error("missing_conversation_id");
  return id;
}
BRIDGE_ACTIONS["telegram.support.participants.list"] = async (p) => {
  const m = await tgParticipants();
  return m.listConversationParticipants(convIdOf(bridgeParams(p)));
};
BRIDGE_ACTIONS["telegram.support.participants.add"] = async (p) => {
  const params = bridgeParams(p);
  const m = await tgParticipants();
  const { bridgeAdminId } = await import("@/lib/server/bridge-actor.server");
  const res = await m.addConversationParticipant(convIdOf(params), str(params["user_id"]), await bridgeAdminId());
  if (!res.success) throw new Error((res as { error?: string }).error || "participant_add_failed");
  return res;
};
BRIDGE_ACTIONS["telegram.support.participants.remove"] = async (p) => {
  const params = bridgeParams(p);
  const m = await tgParticipants();
  const res = await m.removeConversationParticipant(convIdOf(params), str(params["user_id"]));
  if (!res.success) throw new Error((res as { error?: string }).error || "participant_remove_failed");
  return res;
};
BRIDGE_ACTIONS["telegram.support.participants.search_users"] = async (p) => {
  const m = await tgParticipants();
  return m.searchParticipantUsers(str(bridgeParams(p)["query"]));
};

/** Chargement complet de l'écran « Service Client / Telegram » en un seul appel. */
BRIDGE_ACTIONS["telegram.support.bootstrap"] = async () => {
  const safe = async (fn: () => Promise<unknown>): Promise<Record<string, unknown>> => {
    try {
      return ((await fn()) ?? {}) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const [activeRes, archivedRes, botRow] = await Promise.all([
    safe(() => telegramSupportCall("support_chat_list", { include_archived: false })),
    safe(() => telegramSupportCall("support_chat_list", { include_archived: true })),
    safe(async () => ({ row: await telegramBotRow() })),
  ]);

  const active = (activeRes["conversations"] as Record<string, unknown>[]) ?? [];
  const all = (archivedRes["conversations"] as Record<string, unknown>[]) ?? active;
  const archived = all.filter((c) => Boolean(c["is_archived"]));
  const profiles =
    (activeRes["profiles"] as Record<string, unknown>[]) ??
    (archivedRes["profiles"] as Record<string, unknown>[]) ??
    [];

  const row = (botRow["row"] as Record<string, unknown> | null) ?? null;
  const unread = active.reduce((sum, c) => sum + (Number(c["unread_count"]) || 0), 0);

  return {
    success: true,
    conversations: active,
    archived_conversations: archived,
    profiles,
    support_bot: {
      enabled: Boolean(row?.["support_bot_enabled"]),
      username: str(row?.["support_bot_username"]) || null,
      name: str(row?.["support_bot_name"]) || null,
      configured: Boolean(row?.["support_bot_token_encrypted"]),
    },
    counts: {
      total: active.length,
      unread,
      archived: archived.length,
      blocked: all.filter((c) => Boolean(c["is_blocked"])).length,
    },
  };
};

// ===========================================================================
// MEDIAS — Photos / Vidéos / Albums (pilotage distant complet)
// ===========================================================================

type BridgeMediaItem = {
  bucket: string;
  path: string;
  name: string;
  url: string;
  type: "image" | "video";
  size: number | null;
  updated_at: string | null;
  created_at: string | null;
};

async function mediaLibrary(): Promise<{ items: BridgeMediaItem[]; buckets: string[] }> {
  const res = (await mediaCall("list_all")) as Record<string, unknown>;
  if (res && res["success"] === false) throw new Error(str(res["error"]) || "media_list_failed");
  return {
    items: (res?.["items"] as BridgeMediaItem[]) ?? [],
    buckets: (res?.["buckets"] as string[]) ?? [],
  };
}

async function mediaAlbums(): Promise<unknown[]> {
  const res = (await mediaCall("list_albums")) as Record<string, unknown>;
  if (res && res["success"] === false) throw new Error(str(res["error"]) || "media_albums_failed");
  return (res?.["albums"] as unknown[]) ?? [];
}

BRIDGE_ACTIONS["media.photos.bootstrap"] = async () => {
  const [lib, albums] = await Promise.all([mediaLibrary(), mediaAlbums().catch(() => [])]);
  return {
    success: true,
    items: lib.items.filter((i) => i.type === "image"),
    buckets: lib.buckets,
    albums,
    counts: {
      images: lib.items.filter((i) => i.type === "image").length,
      videos: lib.items.filter((i) => i.type === "video").length,
    },
  };
};

BRIDGE_ACTIONS["media.videos.bootstrap"] = async () => {
  const [lib, albums] = await Promise.all([mediaLibrary(), mediaAlbums().catch(() => [])]);
  return {
    success: true,
    items: lib.items.filter((i) => i.type === "video"),
    buckets: lib.buckets,
    albums,
    counts: {
      images: lib.items.filter((i) => i.type === "image").length,
      videos: lib.items.filter((i) => i.type === "video").length,
    },
  };
};

BRIDGE_ACTIONS["media.albums.bootstrap"] = async () => {
  const [albums, lib] = await Promise.all([mediaAlbums(), mediaLibrary().catch(() => ({ items: [], buckets: [] }))]);
  return { success: true, albums, buckets: lib.buckets, total_media: lib.items.length };
};

BRIDGE_ACTIONS["media.library.list"] = async (p) => mediaCall("list_all", p);
BRIDGE_ACTIONS["media.album.items"] = async (p) => {
  const params = bridgeParams(p);
  const albumId = str(params["album_id"]) || str(params["albumId"]);
  if (!albumId) throw new Error("missing_album_id");
  return mediaCall("list_album_items", { album_id: albumId });
};
BRIDGE_ACTIONS["media.delete"] = async (p) => mediaCall("delete", p);
BRIDGE_ACTIONS["media.metadata.get"] = async (p) => mediaCall("get_metadata", p);
BRIDGE_ACTIONS["media.metadata.set"] = async (p) => mediaCall("set_metadata", p);
BRIDGE_ACTIONS["media.albums.get_for_media"] = async (p) => mediaCall("get_media_albums", p);
BRIDGE_ACTIONS["media.albums.set_for_media"] = async (p) => mediaCall("set_media_albums", p);
BRIDGE_ACTIONS["media.albums.add_for_media"] = async (p) => mediaCall("add_to_albums", p);
BRIDGE_ACTIONS["media.album.create"] = async (p) => mediaCall("create_album", p);
BRIDGE_ACTIONS["media.album.rename"] = async (p) => mediaCall("rename_album", p);
BRIDGE_ACTIONS["media.album.delete"] = async (p) => mediaCall("delete_album", p);
BRIDGE_ACTIONS["media.album.item.remove"] = async (p) => mediaCall("remove_from_album", p);

/** Envoi d'un média dans un bucket public (contenu transporté en base64). */
BRIDGE_ACTIONS["media.upload"] = async (p) => {
  const params = bridgeParams(p);
  const supabase = await db();
  const raw = str(params["dataBase64"]) || str(params["data_base64"]);
  if (!raw) throw new Error("empty_file");
  const name = str(params["name"]) || "media";
  const isVideo = /\.(mp4|webm|mov|m4v|ogv|mkv)$/i.test(name) || str(params["kind"]) === "video";
  const bucket = str(params["bucket"]) || (isVideo ? "site-banner-videos" : "site-banners");
  const contentType = str(params["contentType"]) || (isVideo ? "video/mp4" : "image/jpeg");
  const ext = (name.split(".").pop() || (isVideo ? "mp4" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "");
  const safe = name.replace(/\.[^.]*$/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 40) || "media";
  const fileName = `${safe}-${Date.now()}.${ext}`;
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  const { error } = await supabase.storage.from(bucket).upload(fileName, bytes, {
    contentType,
    upsert: true,
    cacheControl: "31536000, immutable",
  });
  if (error) throw new Error(error.message);
  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(fileName);
  return { success: true, url: pub.publicUrl, bucket, path: fileName, type: isVideo ? "video" : "image" };
};

// ===========================================================================
// BLOGS — Catégories / Articles / Commentaires (3 écrans distincts)
// ===========================================================================

async function blogCall(action: string, p: Record<string, unknown> = {}) {
  const { handleAdminBlog } = await import("@/lib/blog/blog-admin.server");
  const res = (await handleAdminBlog({
    ...bridgeParams(p),
    action,
    session_token: await bridgeToken(),
  })) as Record<string, unknown>;
  if (res && res["error"]) throw new Error(str(res["error"]) || "blog_action_failed");
  return res;
}

// --- Catégories -------------------------------------------------------------
BRIDGE_ACTIONS["blog.categories.list"] = async (p) => blogCall("list_categories", p);
BRIDGE_ACTIONS["blog.category.create"] = async (p) => blogCall("create_category", p);
BRIDGE_ACTIONS["blog.category.update"] = async (p) => blogCall("update_category", p);
BRIDGE_ACTIONS["blog.category.delete"] = async (p) => blogCall("delete_category", p);
BRIDGE_ACTIONS["blog.categories.reorder"] = async (p) => blogCall("reorder_categories", p);

// --- Articles ---------------------------------------------------------------
BRIDGE_ACTIONS["blog.posts.list"] = async (p) => blogCall("list_posts", p);
BRIDGE_ACTIONS["blog.post.get"] = async (p) => blogCall("get_post", p);
BRIDGE_ACTIONS["blog.post.create"] = async (p) => blogCall("create_post", p);
BRIDGE_ACTIONS["blog.post.update"] = async (p) => blogCall("update_post", p);
BRIDGE_ACTIONS["blog.post.delete"] = async (p) => blogCall("delete_post", p);
BRIDGE_ACTIONS["blog.post.cover.upload_url"] = async (p) => blogCall("create_blog_cover_upload_url", p);

/** Upload direct d'une couverture d'article (contenu transporté en base64). */
BRIDGE_ACTIONS["blog.post.cover.upload"] = async (p) => {
  const params = bridgeParams(p);
  const raw = str(params["dataBase64"]) || str(params["data_base64"]);
  if (!raw) throw new Error("empty_file");
  const name = str(params["name"]) || "cover.jpg";
  const contentType = str(params["contentType"]) || "image/jpeg";
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  const path = `blog/${crypto.randomUUID()}-${safeName}`;
  const supabase = await db();
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  const { error } = await supabase.storage.from("product-images").upload(path, bytes, {
    contentType,
    upsert: true,
    cacheControl: "31536000, immutable",
  });
  if (error) throw new Error(error.message);
  const { data: pub } = supabase.storage.from("product-images").getPublicUrl(path);
  return { success: true, url: pub.publicUrl, public_url: pub.publicUrl, path };
};

// --- Commentaires -----------------------------------------------------------
BRIDGE_ACTIONS["blog.comments.list"] = async (p) => blogCall("list_comments", p);
BRIDGE_ACTIONS["blog.comment.hide"] = async (p) => blogCall("hide_comment", p);
BRIDGE_ACTIONS["blog.comment.show"] = async (p) => blogCall("show_comment", p);
BRIDGE_ACTIONS["blog.comment.delete"] = async (p) => blogCall("delete_comment", p);

// --- Bootstraps : un seul aller-retour par écran ----------------------------
async function blogCategoriesList(): Promise<Record<string, unknown>[]> {
  const res = await blogCall("list_categories");
  return ((res?.["items"] as Record<string, unknown>[]) ?? []);
}
async function blogPostsList(): Promise<Record<string, unknown>[]> {
  const res = await blogCall("list_posts");
  return ((res?.["items"] as Record<string, unknown>[]) ?? []);
}

BRIDGE_ACTIONS["blog.categories.bootstrap"] = async () => {
  const [categories, posts] = await Promise.all([
    blogCategoriesList(),
    blogPostsList().catch(() => [] as Record<string, unknown>[]),
  ]);
  const counts: Record<string, number> = {};
  for (const post of posts) {
    const cid = str(post["category_id"]);
    if (cid) counts[cid] = (counts[cid] ?? 0) + 1;
  }
  return {
    success: true,
    categories,
    post_counts: counts,
    totals: { categories: categories.length, posts: posts.length },
  };
};

BRIDGE_ACTIONS["blog.posts.bootstrap"] = async () => {
  const [posts, categories] = await Promise.all([
    blogPostsList(),
    blogCategoriesList().catch(() => [] as Record<string, unknown>[]),
  ]);
  const published = posts.filter((p) => p["is_published"] === true).length;
  return {
    success: true,
    posts,
    categories,
    totals: { posts: posts.length, published, drafts: posts.length - published },
  };
};

BRIDGE_ACTIONS["blog.comments.bootstrap"] = async (p) => {
  const [commentsRes, posts] = await Promise.all([
    blogCall("list_comments", p),
    blogPostsList().catch(() => [] as Record<string, unknown>[]),
  ]);
  const comments = ((commentsRes?.["items"] as Record<string, unknown>[]) ?? []);
  const byId = new Map(posts.map((post) => [str(post["id"]), post]));
  const items = comments.map((c) => {
    const post = byId.get(str(c["post_id"]));
    return {
      ...c,
      post_title: post ? str(post["title"]) : null,
      post_slug: post ? str(post["slug"]) : null,
    };
  });
  const hidden = comments.filter((c) => c["is_hidden"] === true).length;
  return {
    success: true,
    items,
    posts: posts.map((post) => ({ id: post["id"], title: post["title"], slug: post["slug"] })),
    totals: { comments: items.length, hidden, visible: items.length - hidden },
  };
};


/* ==========================================================================
 * OUTILS / CLÉS API — API externes (Bitrefill, Kinguin, CBD'Eau)
 * Les tokens restent chiffrés AES-256-GCM côté serveur : seules des valeurs
 * masquées transitent par le pont.
 * ========================================================================== */

const API_KEY_PROVIDERS = [
  {
    provider: "bitrefill",
    name: "Bitrefill",
    help: "Token Personal (Bearer) ou Business (id:secret)",
    env: "BITREFILL_API_KEY",
  },
  {
    provider: "kinguin",
    name: "Kinguin",
    help: "Clé X-Api-Key de l'API ESA",
    env: "KINGUIN_API_KEY",
  },
  {
    provider: "cbdeau",
    name: "CBD'Eau",
    help: "Clé du flux API-Pro",
    env: "CBDEAU_API_KEY",
  },
] as const;

const API_KEY_PROVIDER_IDS = API_KEY_PROVIDERS.map((p) => p.provider) as readonly string[];

async function apiKeysCall(action: string, p: Record<string, unknown> = {}) {
  const { handleApiCredentials } = await import("@/lib/credentials/api-credentials-admin.server");
  const res = (await handleApiCredentials({
    ...bridgeParams(p),
    action,
    session_token: await bridgeToken(),
  })) as Record<string, unknown>;
  if (res && res["error"]) throw new Error(str(res["error"]) || "apikeys_action_failed");
  return res;
}

function apiKeysDecorate(res: Record<string, unknown>) {
  const items = ((res?.["items"] as Record<string, unknown>[]) ?? []).map((it) => {
    const meta = API_KEY_PROVIDERS.find((p) => p.provider === str(it["provider"]));
    const out: Record<string, unknown> = {
      ...it,
      name: meta?.name ?? str(it["provider"]),
      help: meta?.help ?? "",
      env_var: meta?.env ?? null,
    };
    return out;
  });
  const configured = items.filter((it) => it["configured"] === true).length;

  return {
    ...res,
    success: true,
    items,
    providers: API_KEY_PROVIDERS.map((p) => ({ ...p })),
    totals: { configured, total: items.length },
  };
}

function apiKeysProvider(p: Record<string, unknown>): string {
  const params = bridgeParams(p);
  const provider = str(params["provider"]).toLowerCase().trim();
  if (!API_KEY_PROVIDER_IDS.includes(provider)) throw new Error("provider_invalide");
  return provider;
}

BRIDGE_ACTIONS["apikeys.bootstrap"] = async (p) => apiKeysDecorate(await apiKeysCall("list", p));

BRIDGE_ACTIONS["apikeys.set"] = async (p) => {
  const provider = apiKeysProvider(p);
  const params = bridgeParams(p);
  const raw = params["token"];
  const token = typeof raw === "string" ? raw.trim() : "";
  if (token.length > 4096) throw new Error("token_trop_long");
  return apiKeysDecorate(await apiKeysCall("set", { provider, token }));
};

BRIDGE_ACTIONS["apikeys.delete"] = async (p) => {
  const provider = apiKeysProvider(p);
  return apiKeysDecorate(await apiKeysCall("set", { provider, token: "" }));
};

BRIDGE_ACTIONS["apikeys.test"] = async (p) => {
  const provider = apiKeysProvider(p);
  const res = await apiKeysCall("test_connection", { provider });
  return {
    success: true,
    provider,
    ok: res["ok"] === true,
    status: res["status"] ?? null,
    message: res["message"] ?? null,
  };
};

BRIDGE_ACTIONS["apikeys.import_from_env"] = async (p) => {
  const res = await apiKeysCall("import_from_env", p);
  const decorated = apiKeysDecorate(res);
  const imported = (res["imported"] ?? {}) as Record<string, boolean>;
  return {
    ...decorated,
    imported,
    imported_count: Object.values(imported).filter(Boolean).length,
  };
};

/* ============================ OUTILS / SERVEUR MCP ============================
 * Relais vers `handleMcpConfig` (src/lib/mcp/mcp-config.server.ts) : aucune
 * logique dupliquée, aucun secret OAuth exposé (seuls l'endpoint public, les
 * e-mails autorisés et l'état des outils circulent).
 * ========================================================================== */

async function mcpCall(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { handleMcpConfig } = await import("@/lib/mcp/mcp-config.server");
  const res = (await handleMcpConfig({
    ...body,
    session_token: await bridgeToken(),
  })) as Record<string, unknown>;
  if (res && res["error"]) throw new Error(str(res["error"]) || "mcp_action_failed");
  return res || {};
}

type BridgeMcpTool = { name: string; title?: string; description?: string };

function mcpDecorate(res: Record<string, unknown>) {
  const tools = ((res["tools"] as BridgeMcpTool[]) ?? []).filter(
    (t) => t && typeof t.name === "string",
  );
  const settings = (res["tool_settings"] as Record<string, boolean>) ?? {};
  const enabled = (name: string) => settings[name] !== false;
  const shape = (t: BridgeMcpTool) => ({
    name: t.name,
    title: t.title ?? t.name,
    description: t.description ?? "",
    enabled: enabled(t.name),
    admin: t.name.startsWith("admin_"),
  });

  const readTools = tools.filter((t) => !t.name.startsWith("admin_")).map(shape);
  const adminTools = tools.filter((t) => t.name.startsWith("admin_")).map(shape);

  return {
    success: true,
    online: res["online"] === true,
    status_message: res["status_message"] ?? "",
    direct_endpoint: res["direct_endpoint"] ?? "",
    oauth_issuer: res["oauth_issuer"] ?? "",
    auth: "oauth2.1",
    rate_limit: "120 actions/minute",
    tools: tools.map(shape),
    groups: [
      {
        key: "read",
        label: "Lecture catalogue & contenu",
        hint: "Consultation du catalogue, des avis, du blog et de la FAQ. Accessibles uniquement aux comptes OAuth admin autorisés (le serveur est privé).",
        tools: readTools,
      },
      {
        key: "admin",
        label: "Administration (lecture & écriture)",
        hint: "Outils d'administration réservés aux comptes listés dans « Comptes OAuth admin ». Chaque appel est journalisé et limité à 120 actions/minute.",
        tools: adminTools,
      },
    ],
    tool_settings: settings,
    totals: {
      total: tools.length,
      enabled: tools.filter((t) => enabled(t.name)).length,
      read: readTools.length,
      admin: adminTools.length,
      oauth_admins: ((res["oauth_admins"] as unknown[]) ?? []).length,
    },
    oauth_admins: res["oauth_admins"] ?? [],
  };
}

BRIDGE_ACTIONS["mcp.bootstrap"] = async () => mcpDecorate(await mcpCall({}));

BRIDGE_ACTIONS["mcp.status.refresh"] = async () => {
  const res = await mcpCall({});
  return {
    success: true,
    online: res["online"] === true,
    status_message: res["status_message"] ?? "",
    direct_endpoint: res["direct_endpoint"] ?? "",
    oauth_issuer: res["oauth_issuer"] ?? "",
    auth: "oauth2.1",
  };
};

BRIDGE_ACTIONS["mcp.oauth_admin.add"] = async (p) => {
  const params = bridgeParams(p);
  const email = str(params["email"]).trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("email_invalide");
  const note = str(params["note"]).trim().slice(0, 200);
  const res = await mcpCall({ action: "add_oauth_admin", email, note: note || null });
  return { success: true, oauth_admins: res["oauth_admins"] ?? [] };
};

BRIDGE_ACTIONS["mcp.oauth_admin.remove"] = async (p) => {
  const params = bridgeParams(p);
  const id = str(params["id"]).trim();
  if (!UUID_RE_BRIDGE.test(id)) throw new Error("id_invalide");
  const res = await mcpCall({ action: "remove_oauth_admin", id });
  return { success: true, oauth_admins: res["oauth_admins"] ?? [] };
};

BRIDGE_ACTIONS["mcp.tool.set_enabled"] = async (p) => {
  const params = bridgeParams(p);
  const toolName = str(params["tool_name"]).trim().slice(0, 120);
  if (!/^[a-z0-9_]+$/i.test(toolName)) throw new Error("tool_name_invalide");
  const enabled = params["enabled"] !== false;
  const res = await mcpCall({ action: "set_tool_enabled", tool_name: toolName, enabled });
  return { success: true, tool_name: toolName, enabled, tool_settings: res["tool_settings"] ?? {} };
};

BRIDGE_ACTIONS["mcp.tools.set_enabled"] = async (p) => {
  const params = bridgeParams(p);
  const raw = Array.isArray(params["tool_names"]) ? (params["tool_names"] as unknown[]) : [];
  const toolNames = raw
    .map((n) => str(n).trim().slice(0, 120))
    .filter((n) => /^[a-z0-9_]+$/i.test(n));
  if (!toolNames.length) throw new Error("tool_names_manquants");
  const enabled = params["enabled"] !== false;
  const res = await mcpCall({ action: "set_tools_enabled", tool_names: toolNames, enabled });
  return {
    success: true,
    updated: toolNames.length,
    enabled,
    tool_settings: res["tool_settings"] ?? {},
  };
};

/* ============================ OUTILS / STATISTIQUES ==========================
 * Relais vers `getAdminStats` (src/lib/stats/stats-admin.server.ts) : aucun
 * calcul dupliqué, uniquement des agrégats (aucune donnée nominative).
 * ========================================================================== */

const BRIDGE_ORDER_STATUS_LABELS: Record<string, string> = {
  en_attente: "En attente",
  payee: "Payée",
  livree: "Livrée",
  annulee: "Annulée",
  completed: "Complétée",
};

const BRIDGE_TICKET_STATUS_LABELS: Record<string, string> = {
  open: "Ouvert",
  closed: "Fermé",
  resolved: "Résolu",
};

async function statsFullBootstrap() {
  const { getAdminStats } = await import("@/lib/stats/stats-admin.server");
  const res = (await getAdminStats(await bridgeToken())) as Record<string, unknown>;
  const stats = (res["stats"] ?? {}) as Record<string, unknown>;
  return {
    success: true,
    ...stats,
    labels: {
      order_status: BRIDGE_ORDER_STATUS_LABELS,
      ticket_status: BRIDGE_TICKET_STATUS_LABELS,
    },
    generated_at: new Date().toISOString(),
  };
}

// Calcul lourd (agrégations sur toutes les commandes) : mis en cache 45 s.
// `refresh` force le recalcul en purgeant la clé au préalable.
BRIDGE_ACTIONS["stats.full.bootstrap"] = async () => statsFullBootstrap();
BRIDGE_ACTIONS["stats.full.refresh"] = async () => {
  await bridgeInvalidate("bridge:stats");
  await bridgeInvalidate("stats");
  return statsFullBootstrap();
};

/**
 * Purge manuelle du cache serveur du pont (préfixe optionnel).
 * Le routeur intercepte cette action ; l'entrée est conservée ici pour qu'elle
 * apparaisse dans les capacités annoncées au handshake.
 */
BRIDGE_ACTIONS["bridge.cache.flush"] = async (p) => {
  const prefix = str(p["prefix"]);
  const { flushBridgeCache } = await import("@/lib/panel-bridge-cache.server");
  return { success: true, flushed: flushBridgeCache(prefix || undefined) };
};

/** 4.94.5 — présence des variables serveur, sans jamais exposer de valeur. */
BRIDGE_ACTIONS["bridge.env.status"] = async () => {
  const { envStatus } = await import("@/lib/server/admin-client.server");
  const s = envStatus();
  const ok = s.service_role_present && s.supabase_url_present && s.publishable_present;
  return {
    success: true,
    ...s,
    message: ok
      ? "Connexion serveur opérationnelle."
      : "Connexion serveur à rétablir : republiez la boutique ou reconnectez la base.",
  };
};

/** Diagnostic 4.93.0 : synthèse + actions les plus lentes du journal interne. */
BRIDGE_ACTIONS["bridge.metrics"] = async (p) => {
  const limit = Number(p["limit"] ?? 20) || 20;
  const { bridgeMetrics, bridgeMetricsSummary } = await import("@/lib/panel-bridge-cache.server");
  return { summary: bridgeMetricsSummary(), slowest: bridgeMetrics(limit) };
};

/* ---------- Sauvegarde automatique de la base (kit 4.55.2) -------------- */

const BACKUP_DEFAULTS = { enabled: false, frequency: 24, hour: 3, retention_days: 7 };

function defaultBackupFolderName(): string {
  const shop = (process.env["NAME_DOMAINE"] || "").replace(/^https?:\/\//i, "").split("/")[0] || "boutique";
  return `PMv2-Backups-${shop}`;
}

/** Forme UNIQUE et stable renvoyée au panel, à plat. */
function backupSettingsOut(row: Record<string, unknown> | null) {
  const frequency = Number(row?.["frequency_hours"] ?? BACKUP_DEFAULTS.frequency) || BACKUP_DEFAULTS.frequency;
  const lastRun = str(row?.["last_run_at"]) || null;
  const nextRun = lastRun ? new Date(new Date(lastRun).getTime() + frequency * 3600000).toISOString() : null;
  return {
    enabled: Boolean(row?.["enabled"]),
    frequency,
    frequency_hours: frequency,
    hour: Number(row?.["backup_hour"] ?? BACKUP_DEFAULTS.hour) || 0,
    drive_folder_name: str(row?.["drive_folder_name"]) || defaultBackupFolderName(),
    retention_days: Number(row?.["retention_count"] ?? BACKUP_DEFAULTS.retention_days) || BACKUP_DEFAULTS.retention_days,
    retention_count: Number(row?.["retention_count"] ?? BACKUP_DEFAULTS.retention_days) || BACKUP_DEFAULTS.retention_days,
    last_run_at: lastRun,
    last_status: str(row?.["last_status"]) || null,
    last_error: str(row?.["last_error"]) || null,
    next_run_at: nextRun,
  };
}

async function backupSettingsRow(): Promise<Record<string, unknown> | null> {
  const supabase = await db();
  const { data } = await (supabase.from("backup_settings") as any).select("*").limit(1).maybeSingle();
  return (data ?? null) as Record<string, unknown> | null;
}

BRIDGE_ACTIONS["database.backup.settings.get"] = async () => {
  const missing = missingBridgeSecret();
  if (missing) return missing;
  return { settings: backupSettingsOut(await backupSettingsRow()) };
};

BRIDGE_ACTIONS["database.backup.settings.update"] = async (p) => {
  const missing = missingBridgeSecret();
  if (missing) return missing;

  const input = (p["settings"] && typeof p["settings"] === "object"
    ? (p["settings"] as Record<string, unknown>)
    : p) as Record<string, unknown>;

  const patch: Record<string, unknown> = {};
  if (typeof input["enabled"] === "boolean") patch["enabled"] = input["enabled"];

  const freq = Number(input["frequency"] ?? input["frequency_hours"]);
  if (Number.isFinite(freq) && freq >= 1 && freq <= 720) patch["frequency_hours"] = Math.round(freq);

  const hour = Number(input["hour"]);
  if (Number.isFinite(hour) && hour >= 0 && hour <= 23) patch["backup_hour"] = Math.round(hour);

  const retention = Number(input["retention_days"] ?? input["retention_count"]);
  if (Number.isFinite(retention) && retention >= 1 && retention <= 365) patch["retention_count"] = Math.round(retention);

  const folder = str(input["drive_folder_name"]).trim();
  patch["drive_folder_name"] = (folder || str((await backupSettingsRow())?.["drive_folder_name"]).trim() || defaultBackupFolderName()).slice(0, 200);

  const supabase = await db();
  const current = await backupSettingsRow();
  if (current) {
    patch["updated_at"] = new Date().toISOString();
    const { error } = await (supabase.from("backup_settings") as any).update(patch).eq("id", current["id"]);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await (supabase.from("backup_settings") as any).insert({ ...BACKUP_DEFAULTS, ...patch });
    if (error) throw new Error(error.message);
  }

  return { saved: true, settings: backupSettingsOut(await backupSettingsRow()) };
};

BRIDGE_ACTIONS["database.backup.run"] = async () => {
  const missing = missingBridgeSecret();
  if (missing) return missing;
  const { runBackup } = await import("@/lib/backup/backup.server");
  const res = await runBackup("manual", true);
  return { ...res, settings: backupSettingsOut(await backupSettingsRow()) };
};

BRIDGE_ACTIONS["database.backup.history.list"] = async (p) => {
  const missing = missingBridgeSecret();
  if (missing) return missing;
  const supabase = await db();
  const limit = Math.min(Number(p["limit"] ?? 50) || 50, 200);
  const { data } = await (supabase.from("backup_history") as any)
    .select("*")
    .order("started_at", { ascending: false })
    .limit(limit);
  return { items: (data ?? []) as unknown[] };
};

/* ── Kit 4.56.1 : diagnostic Mini App (identification & invitations) ── */

BRIDGE_ACTIONS["telegram.bot.initdata.diag"] = async (p) => {
  const missing = missingBridgeSecret(["AES_ENCRYPTION_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
  if (missing) return missing;
  const { diagnoseBotTokens, verifyInitData } = await import("@/lib/server/telegram-verify.server");
  const tokens = await diagnoseBotTokens();
  const initData = typeof p["initData"] === "string" ? (p["initData"] as string) : "";
  let verified: { ok: boolean; chatId?: number; username?: string | null } = { ok: false };
  if (initData) {
    const user = await verifyInitData(initData);
    verified = user ? { ok: true, chatId: user.id, username: user.username ?? null } : { ok: false };
  }
  return { tokens, initDataProvided: Boolean(initData), verified };
};

BRIDGE_ACTIONS["telegram.users.tracking.status"] = async (p) => {
  const missing = missingBridgeSecret(["AES_ENCRYPTION_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
  if (missing) return missing;
  const supabase = await db();
  const limit = Math.min(Number(p["limit"] ?? 20) || 20, 100);
  const { data, error } = await (supabase.from("user_session_history") as any)
    .select("subject_key, ip_hash, fp_combined_hash, last_seen_at, created_at")
    .like("subject_key", "tg:%")
    .order("last_seen_at", { ascending: false })
    .limit(limit);
  const items = (data ?? []) as Array<Record<string, unknown>>;
  return {
    error: error?.message ?? null,
    total: items.length,
    withIpHash: items.filter((r) => Boolean(r["ip_hash"])).length,
    withFingerprint: items.filter((r) => Boolean(r["fp_combined_hash"])).length,
    items,
  };
};

BRIDGE_ACTIONS["telegram.invite.test"] = async (p) => {
  const missing = missingBridgeSecret(["AES_ENCRYPTION_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
  if (missing) return missing;
  const { createTelegramInvites } = await import("@/lib/telegram-admin/telegram-invite.server");
  return await createTelegramInvites({
    initData: typeof p["initData"] === "string" ? p["initData"] : "",
    buttonIndex: Number(p["buttonIndex"] ?? -1),
    source: p["source"] === "subscription" ? "subscription" : "welcome",
  });
};

/* =============== PANIERS ENVOYÉS PAR BOUTON DE CONTACT EXTERNE =============
 * Demandes MEET-UP / LIVRAISON envoyées via Telegram, WhatsApp, Signal…
 * Onglet « Paniers contact » de Boutique / Services Clients / Commandes.
 * ========================================================================== */

async function contactCartCall(action: string, p: Record<string, unknown> = {}) {
  const { handleContactCartAdmin } = await import("@/lib/cart/contact-cart.server");
  return handleContactCartAdmin({
    ...bridgeParams(p),
    action,
    session_token: await bridgeToken(),
  });
}

BRIDGE_ACTIONS["shop.contact_carts.list"] = async (p) => contactCartCall("list", p);
BRIDGE_ACTIONS["shop.contact_carts.stats"] = async (p) => contactCartCall("stats", p);
BRIDGE_ACTIONS["shop.contact_cart.detail"] = async (p) => contactCartCall("detail", p);
BRIDGE_ACTIONS["shop.contact_cart.status.set"] = async (p) => contactCartCall("set_status", p);
BRIDGE_ACTIONS["shop.contact_cart.archive.set"] = async (p) => contactCartCall("set_archived", p);
BRIDGE_ACTIONS["shop.contact_cart.delete"] = async (p) => contactCartCall("delete", p);

// 4.91.1 — noms attendus par le panel PMv2 KEY (alias du même handler).
BRIDGE_ACTIONS["shop.contact_carts.detail"] = async (p) => contactCartCall("detail", p);
BRIDGE_ACTIONS["shop.contact_carts.setStatus"] = async (p) => contactCartCall("set_status", p);
BRIDGE_ACTIONS["shop.contact_carts.status.set"] = async (p) => contactCartCall("set_status", p);
BRIDGE_ACTIONS["shop.contact_carts.archive.set"] = async (p) => contactCartCall("set_archived", p);
BRIDGE_ACTIONS["shop.contact_carts.delete"] = async (p) => contactCartCall("delete", p);

/** Identité canonique du kit, indépendante de la version métier de l'application. */
export const BRIDGE_KIT_VERSION = "4.146.0";

/* 4.99.4 — schéma du kit : état + réinstallation forcée depuis le panel.
   0011 appartient désormais à l'inventaire installable renvoyé par le pont.
   4.93.1 — statut strictement en lecture seule, { no_cache: true } relit
   immédiatement l'état ; l'installation est protégée par un verrou global. */
BRIDGE_ACTIONS["bridge.schema.status"] = async (p) => {
  const { kitSchemaStatus, kitSchemaInstallRunning } = await import("@/lib/kit-schema-install.server");
  const noCache = (p as Record<string, unknown>)?.["no_cache"] === true;
  const { auditKitSchema } = await import("@/lib/kit-schema-audit.server");
  const audit = await auditKitSchema().catch(() => null);
  return {
    ...(await kitSchemaStatus(noCache)),
    installing: await kitSchemaInstallRunning(),
    // 4.109.0 — structure réelle (tables/colonnes) en plus des fichiers.
    audit: audit ? { state: audit.state, message: audit.message, summary: audit.summary } : null,
    cache: "miss",
    kit_version: BRIDGE_KIT_VERSION,
  };
};

/* 4.109.0 — audit réel : tables et colonnes manquantes par rapport à la
   boutique principale (lecture seule). */
BRIDGE_ACTIONS["bridge.schema.audit"] = async () => {
  const { auditKitSchema } = await import("@/lib/kit-schema-audit.server");
  return { ...(await auditKitSchema()), kit_version: BRIDGE_KIT_VERSION };
};

/* 4.109.0 — rattrapage additif pas à pas ({ max_items }, 5 par défaut, 25 max). */
BRIDGE_ACTIONS["bridge.schema.repair"] = async (p) => {
  const { repairKitSchema } = await import("@/lib/kit-schema-audit.server");
  const raw = Number((p as Record<string, unknown>)?.["max_items"] ?? 5);
  return { ...(await repairKitSchema({ maxItems: Number.isFinite(raw) ? raw : 5 })), kit_version: BRIDGE_KIT_VERSION };
};

BRIDGE_ACTIONS["bridge.schema.install"] = async (p) => {
  const { ensureKitSchema, kitSchemaInstallRunning } = await import("@/lib/kit-schema-install.server");
  const params = (p as Record<string, unknown>) ?? {};
  const joined = await kitSchemaInstallRunning();
  const maxFilesRaw = Number(params["max_files"] ?? 1);
  const status = await ensureKitSchema({
    force: params["force"] === true,
    missingOnly: params["missing_only"] !== false,
    maxFiles: Number.isFinite(maxFilesRaw) ? maxFilesRaw : 1,
  });
  // 4.109.0 — fichiers du kit terminés : on enchaîne sur le rattrapage des
  // tables/colonnes réellement manquantes.
  let repair: unknown = null;
  if (status.missing.length === 0 && !joined) {
    const { repairKitSchema } = await import("@/lib/kit-schema-audit.server");
    repair = await repairKitSchema({ maxItems: Number.isFinite(maxFilesRaw) ? Math.max(1, maxFilesRaw) : 1 }).catch((e) => ({
      success: false, error: e instanceof Error ? e.message : "repair_error",
    }));
  }
  return {
    ...status,
    repair,
    joined,
    installing: await kitSchemaInstallRunning(),
    kit_version: BRIDGE_KIT_VERSION,
  };
};

/* 4.138.0 — fin d'installation VPS : tâches planifiées vers la boutique
   courante et rapport (lecture seule). Base = SUPABASE_URL du serveur. */
function kitBaseUrl(): string {
  const u = (process.env["SUPABASE_URL"] ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(u)) throw new Error("kit_base_url_missing: SUPABASE_URL absent ou non HTTPS.");
  return u;
}
/* 4.141.0 — compression : faite par le proxy du VPS (jamais par l'app).
   Contrôle facultatif, avertissement seulement, jamais un échec. */
async function checkCompression(siteUrl: unknown): Promise<Record<string, unknown>> {
  if (typeof siteUrl !== "string" || !/^https?:\/\//.test(siteUrl)) return { status: "skipped" };
  try {
    const r = await fetch(siteUrl, { headers: { "accept-encoding": "br, gzip" }, signal: AbortSignal.timeout(8000) });
    const enc = r.headers.get("content-encoding");
    return enc
      ? { status: "ok", encoding: enc }
      : { status: "warning", message: "Compression non détectée : activer gzip/brotli dans le proxy du VPS." };
  } catch (e) {
    return { status: "warning", message: e instanceof Error ? e.message : "compression_check_error" };
  }
}
BRIDGE_ACTIONS["kit.install.verify"] = async (p) => {
  const { data, error } = await (await db()).rpc("kit_install_report" as never, { p_base_url: kitBaseUrl() } as never);
  if (error) throw new Error(`kit_install_verify_failed: ${error.message}`);
  const compression = await checkCompression((p as Record<string, unknown> | undefined)?.["site_url"]);
  return { ...(data as Record<string, unknown>), compression, kit_version: BRIDGE_KIT_VERSION };
};
BRIDGE_ACTIONS["kit.cron.retarget"] = async (p) => {
  const { data, error } = await (await db()).rpc("kit_retarget_cron_jobs" as never, {
    p_base_url: kitBaseUrl(), p_dry_run: p["confirm"] !== true,
  } as never);
  if (error) throw new Error(`kit_cron_retarget_failed: ${error.message}`);
  return data;
};

/* ============================ BTCPAY SERVER ============================
 * Configuration + factures BTCPay. Aucune action ne renvoie la clé d'API
 * ni le secret webhook. Crédit uniquement après relecture via l'API.
 * ====================================================================== */
const btcpay = () => import("@/lib/btcpay/btcpay.server");
const btcpayId = (p: Record<string, unknown>) => {
  const id = String(p["invoice_id"] ?? p["id"] ?? "").trim();
  if (!id) throw new Error("missing_invoice_id");
  return id;
};
BRIDGE_ACTIONS["btcpay.settings.get"] = async () => (await btcpay()).settingsView();
BRIDGE_ACTIONS["btcpay.settings.save"] = async (p) => (await btcpay()).saveSettings(p);
BRIDGE_ACTIONS["btcpay.test"] = async () => (await btcpay()).testConnection();
BRIDGE_ACTIONS["btcpay.payment_methods"] = async () => ({ methods: await (await btcpay()).listStorePaymentMethods() });
BRIDGE_ACTIONS["btcpay.webhook.ensure"] = async (p) => (await btcpay()).ensureWebhook(p["site_url"]);
BRIDGE_ACTIONS["btcpay.invoices.list"] = async (p) => (await btcpay()).listInvoices(p);
/* Gestionnaire BTCPay complet : factures de toutes origines (boutique + externes). */
BRIDGE_ACTIONS["btcpay.remote.invoices.list"] = async (p) => (await btcpay()).remoteListInvoices(p);
BRIDGE_ACTIONS["btcpay.remote.invoice.get"] = async (p) => (await btcpay()).remoteGetInvoice(btcpayId(p));
BRIDGE_ACTIONS["btcpay.remote.invoice.payment_methods"] = async (p) => (await btcpay()).remotePaymentMethods(btcpayId(p));
BRIDGE_ACTIONS["btcpay.remote.invoice.mark_status"] = async (p) => {
  if (p["confirm"] !== true) throw new Error("confirm_required");
  return (await btcpay()).remoteMarkStatus(btcpayId(p), p["status"]);
};
BRIDGE_ACTIONS["btcpay.remote.invoice.archive"] = async (p) => (await btcpay()).remoteArchive(btcpayId(p), true);
BRIDGE_ACTIONS["btcpay.remote.invoice.unarchive"] = async (p) => (await btcpay()).remoteArchive(btcpayId(p), false);
BRIDGE_ACTIONS["btcpay.remote.invoice.activate_method"] = async (p) => (await btcpay()).remoteActivateMethod(btcpayId(p), p["payment_method"]);
BRIDGE_ACTIONS["btcpay.remote.invoice.refund"] = async (p) => {
  if (p["confirm"] !== true) throw new Error("confirm_required");
  return (await btcpay()).remoteRefund(btcpayId(p), p);
};
BRIDGE_ACTIONS["btcpay.remote.invoice.create"] = async (p) => (await btcpay()).remoteCreateInvoice(p);
BRIDGE_ACTIONS["btcpay.invoice.get"] = async (p) => {
  const m = await btcpay();
  const { raw: _raw, ...row } = (await m.getInvoice(btcpayId(p))) as Record<string, unknown>;
  const { events } = await m.listWebhookEvents({ invoice_id: String(row["btcpay_id"] ?? ""), limit: 50 });
  return { invoice: row, invoice_events: events };
};
BRIDGE_ACTIONS["btcpay.invoice.resync"] = async (p) => {
  const m = await btcpay();
  const row = (await m.getInvoice(btcpayId(p))) as Record<string, unknown>;
  return m.syncInvoice(String(row["btcpay_id"]), "admin_resync");
};
BRIDGE_ACTIONS["btcpay.webhook.status"] = async () => (await btcpay()).webhookStatus();
BRIDGE_ACTIONS["btcpay.webhook.test"] = async () => (await btcpay()).webhookTest();
BRIDGE_ACTIONS["btcpay.webhook.redeliver"] = async (p) => (await btcpay()).webhookRedeliver(p["delivery_id"]);
BRIDGE_ACTIONS["btcpay.webhook.events.list"] = async (p) => (await btcpay()).listWebhookEvents(p);
BRIDGE_ACTIONS["btcpay.invoices.resync_pending"] = async () => (await btcpay()).syncPendingInvoices();
BRIDGE_ACTIONS["btcpay.invoice.credit"] = async (p) => {
  if (p["confirm"] !== true) throw new Error("confirm_required");
  return (await btcpay()).manualCredit(btcpayId(p));
};
BRIDGE_ACTIONS["btcpay.invoice.mark_invalid"] = async (p) => {
  if (p["confirm"] !== true) throw new Error("confirm_required");
  return (await btcpay()).markInvalid(btcpayId(p));
};

/** Tâches planifiées : état réel + reprogrammation (auto-déploiement après remix). */
// 4.128.1 — uniquement accessible derrière la signature HMAC du pont.
BRIDGE_ACTIONS["cron.logs.compact"] = async (p) => {
  const { data, error } = await (await db()).rpc("compact_automation_logs", {
    p_force: p["force"] === true,
  });
  if (error) {
    if (error.code === "55P03") {
      throw new Error("compact_logs_busy: Journaux utilisés par une tâche en cours. Réessayez dans quelques secondes.");
    }
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new Error("compact_logs_schema_missing: Réparez le schéma de cette boutique puis réessayez.");
    }
    throw new Error(`compact_logs_failed: ${error.message}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || data["ok"] !== true) {
    throw new Error("compact_logs_failed: Réponse de compactage invalide.");
  }
  return data;
};

BRIDGE_ACTIONS["cron.jobs.list"] = async () => {
  const { listCronJobs } = await import("@/lib/cron/cron.server");
  return listCronJobs();
};

BRIDGE_ACTIONS["cron.jobs.repair"] = async () => {
  const { ensureCronJobs } = await import("@/lib/cron/cron.server");
  return ensureCronJobs({ force: true });
};

/* ======================= PAGES PERSONNALISÉES & MENUS =======================
 * Relais vers `handleAdminPages` : Page Builder (pages /p/:slug) et barres de
 * navigation configurables, pilotables depuis PMv2 KEY.
 * ========================================================================== */

async function pagesCall(action: string, p: Record<string, unknown> = {}) {
  const { handleAdminPages } = await import("@/lib/pages/pages-admin.server");
  const res = (await handleAdminPages({
    ...bridgeParams(p),
    action,
    session_token: await bridgeToken(),
  })) as Record<string, unknown>;
  if (res && res["error"]) throw new Error(str(res["error"]) || "pages_action_failed");
  return res;
}

BRIDGE_ACTIONS["pages.list"] = async (p) => pagesCall("list_pages", p);
BRIDGE_ACTIONS["pages.create"] = async (p) => pagesCall("create_page", p);
BRIDGE_ACTIONS["pages.update"] = async (p) => pagesCall("update_page", p);
BRIDGE_ACTIONS["pages.delete"] = async (p) => pagesCall("delete_page", p);
BRIDGE_ACTIONS["pages.duplicate"] = async (p) => pagesCall("duplicate_page", p);
BRIDGE_ACTIONS["pages.reorder"] = async (p) => pagesCall("reorder_pages", p);

BRIDGE_ACTIONS["nav.menus.list"] = async (p) => pagesCall("list_nav_menus", p);
BRIDGE_ACTIONS["nav.menu.create"] = async (p) => pagesCall("create_nav_menu", p);
BRIDGE_ACTIONS["nav.menu.update"] = async (p) => pagesCall("update_nav_menu", p);
BRIDGE_ACTIONS["nav.menu.duplicate"] = async (p) => pagesCall("duplicate_nav_menu", p);
BRIDGE_ACTIONS["nav.menu.delete"] = async (p) => pagesCall("delete_nav_menu", p);
BRIDGE_ACTIONS["nav.menu.set_default"] = async (p) => pagesCall("set_default_nav_menu", p);

// Écran unique : pages + menus + slugs réservés en un seul aller-retour.
BRIDGE_ACTIONS["pages.bootstrap"] = async () => {
  const [pages, menus] = await Promise.all([
    pagesCall("list_pages"),
    pagesCall("list_nav_menus"),
  ]);
  return {
    success: true,
    pages: pages["pages"] ?? [],
    menus: menus["menus"] ?? [],
    slugs: await telegramPageHints(),
  };
};

/* ==================== CADEAUX DE POINTS TELEGRAM (groupes) =================
 * Suivi des cadeaux créés par commande bot : état, bénéficiaire, expiration.
 * ========================================================================== */

BRIDGE_ACTIONS["telegram.gifts.list"] = async (p) => {
  const supabase = await db();
  const limit = Math.max(1, Math.min(200, Math.trunc(num(p["limit"], 50))));
  const status = str(p["status"]).trim();
  let query = (supabase.from("telegram_point_gifts") as any)
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (status === "open" || status === "claimed" || status === "expired") {
    query = query.eq("status", status);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const items = (data ?? []) as Array<Record<string, unknown>>;
  return {
    success: true,
    items,
    total: items.length,
    open: items.filter((g) => str(g["status"]) === "open").length,
    claimed: items.filter((g) => str(g["status"]) === "claimed").length,
  };
};

// Clôture un cadeau encore ouvert (sans toucher aux cadeaux déjà récupérés).
BRIDGE_ACTIONS["telegram.gift.close"] = async (p) => {
  const id = str(p["id"]).trim();
  if (!UUID_RE_BRIDGE.test(id)) throw new Error("id_invalide");
  const supabase = await db();
  const { error } = await (supabase.from("telegram_point_gifts") as any)
    .update({ status: "expired" })
    .eq("id", id)
    .eq("status", "open");
  if (error) throw new Error(error.message);
  return { success: true, id };
};

// 4.96.0 — Synchro liste noire exécutée par la boutique.
async function blacklistHost(): Promise<string | null> {
  try {
    const { getRequestHost } = await import("@tanstack/react-start/server");
    return getRequestHost() || null;
  } catch {
    return null;
  }
}
BRIDGE_ACTIONS["blacklist.sync.state"] = async () => {
  const m = await import("@/lib/pmv2-blacklist-sync.server");
  return m.blacklistState();
};
BRIDGE_ACTIONS["blacklist.sync.enable"] = async () => {
  const m = await import("@/lib/pmv2-blacklist-sync.server");
  const supabase = await db();
  const host = await blacklistHost();
  const key = process.env["LICENSE_API_KEY"];
  if (!key) throw new Error("LICENSE_API_KEY manquante : impossible d'activer la synchro.");
  const { error } = await supabase.from("pmv2_blacklist_sync_state")
    .upsert({ id: true, enabled: true, updated_at: new Date().toISOString() }, { onConflict: "id" });
  if (error) throw new Error(error.message);
  if (host) {
    const { error: e } = await supabase.rpc("pmv2_blacklist_schedule", { p_domain: host, p_api_key: key });
    if (e) throw new Error("Planification impossible : " + e.message);
  }
  m.wakeBlacklistSync(host);
  return m.blacklistState();
};
BRIDGE_ACTIONS["blacklist.sync.disable"] = async () => {
  const m = await import("@/lib/pmv2-blacklist-sync.server");
  const supabase = await db();
  await supabase.from("pmv2_blacklist_sync_state")
    .upsert({ id: true, enabled: false, next_run_at: null, updated_at: new Date().toISOString() }, { onConflict: "id" });
  await supabase.rpc("pmv2_blacklist_unschedule");
  return m.blacklistState();
};
BRIDGE_ACTIONS["blacklist.sync.wake"] = async () => {
  const m = await import("@/lib/pmv2-blacklist-sync.server");
  m.wakeBlacklistSync(await blacklistHost());
  return { queued: true };
};

// 4.97.0 — Synchro des bannissements vers les canaux/groupes Telegram.
function chatIdParam(p: Record<string, unknown>): string {
  const id = String(p?.["chat_id"] ?? "").trim();
  if (!/^-?\d{4,20}$/.test(id)) throw new Error("chat_id invalide");
  return id;
}
BRIDGE_ACTIONS["chatBanSync.state"] = async (p) => {
  const m = await import("@/lib/pmv2-chat-ban-sync.server");
  return m.chatBanState(chatIdParam(p));
};
BRIDGE_ACTIONS["chatBanSync.enable"] = async (p) => {
  const chatId = chatIdParam(p);
  const m = await import("@/lib/pmv2-chat-ban-sync.server");
  const supabase = await db();
  const key = process.env["LICENSE_API_KEY"];
  if (!key) throw new Error("LICENSE_API_KEY manquante : impossible d'activer la synchro.");
  const { error } = await supabase.from("pmv2_chat_ban_sync")
    .upsert({ chat_id: chatId, enabled: true, updated_at: new Date().toISOString() }, { onConflict: "chat_id" });
  if (error) throw new Error(error.message);
  const host = await blacklistHost();
  if (host) {
    const { error: e } = await supabase.rpc("pmv2_chat_ban_schedule", { p_domain: host, p_api_key: key });
    if (e) throw new Error("Planification impossible : " + e.message);
  }
  m.wakeChatBanSync(host, chatId);
  return m.chatBanState(chatId);
};
BRIDGE_ACTIONS["chatBanSync.disable"] = async (p) => {
  const chatId = chatIdParam(p);
  const m = await import("@/lib/pmv2-chat-ban-sync.server");
  const supabase = await db();
  await supabase.from("pmv2_chat_ban_sync")
    .upsert({ chat_id: chatId, enabled: false, next_run_at: null, updated_at: new Date().toISOString() }, { onConflict: "chat_id" });
  const { count } = await supabase.from("pmv2_chat_ban_sync").select("chat_id", { count: "exact", head: true }).eq("enabled", true);
  if (!count) await supabase.rpc("pmv2_chat_ban_unschedule");
  return m.chatBanState(chatId);
};
BRIDGE_ACTIONS["chatBanSync.wake"] = async (p) => {
  const m = await import("@/lib/pmv2-chat-ban-sync.server");
  const raw = String(p?.["chat_id"] ?? "").trim();
  m.wakeChatBanSync(await blacklistHost(), raw || null);
  return { queued: true };
};

// 4.98.0 — captcha du bot en Mini App (puzzle à glisser, validité 7 jours).
BRIDGE_ACTIONS["bot.captcha.miniapp"] = async () => ({
  // 4.98.3 : opérationnel uniquement si le diagnostic répond ready = true.
  ready: Boolean((await (await import("@/lib/tg-verify/tg-verify.server")).captchaMiniappDiagnose()).ready),
  ok: true, mode: "miniapp", path: "/tg-verify", validity_days: 7,
  fields: ["enabled", "message", "button_text"],
});

/* ── Kit 4.98.1 : diagnostic du captcha Mini App ── */
BRIDGE_ACTIONS["captcha.miniapp.diagnose"] = async () => {
  const { captchaMiniappDiagnose } = await import("@/lib/tg-verify/tg-verify.server");
  return captchaMiniappDiagnose();
};

// 4.98.4 — Blocage Mini App + synchro des bans vers les canaux.
BRIDGE_ACTIONS["miniapp.ban_guard"] = async () => ({ enabled: true });
BRIDGE_ACTIONS["chat.ban_sync.channels"] = async () => ({ enabled: true });
// 4.99.0 — fiche appareil alignée sur PMv2 TOOLS.
// 4.99.1 — diagnostic réel du schéma ; enabled=false si incomplet.
BRIDGE_ACTIONS["sessions.device.v2"] = async () => {
  const supabase = await db();
  const cols = "id, subject_key, source, ip_hash, device_hash, hardware_hash, device_encrypted, shared_hw_index, shared_model_index, shared_ip_index, seen_count, last_seen_at";
  const h = await (supabase.from("user_session_history") as any).select(cols).limit(1);
  const e = await (supabase.from("user_session_events") as any).select("id, session_id, source, created_at").limit(1);
  const errors = [h.error?.message, e.error?.message].filter(Boolean) as string[];
  if (errors.length) return { enabled: false, ready: false, errors };
  const { count: withDevice } = await (supabase.from("user_session_history") as any)
    .select("id", { count: "exact", head: true }).not("device_encrypted", "is", null).not("hardware_hash", "is", null).not("shared_hw_index", "is", null);
  const { count: events } = await (supabase.from("user_session_events") as any).select("id", { count: "exact", head: true });
  return { enabled: true, ready: true, schema: "complete", operational: (withDevice ?? 0) > 0 && (events ?? 0) > 0, with_device: withDevice ?? 0, events: events ?? 0, legacy_label: "Ancienne visite", fingerprint: { version: "2", confidence_levels: ["strong", "model", "legacy"], certain_requires: "strong" } };
};

// 4.99.2 — liste des fiches appareil pour le panel (IP, UA et appareil déchiffrés côté serveur).
BRIDGE_ACTIONS["sessions.list"] = async (p) => {
  const missing = missingBridgeSecret(["AES_ENCRYPTION_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
  if (missing) return missing;
  const { decrypt } = await import("@/lib/server/track-ip.server");
  const supabase = await db();
  const limit = Math.min(Number(p["limit"] ?? 50) || 50, 200);
  const cols = "id, subject_key, source, ip_hash, ip_encrypted, ua_hash, user_agent_encrypted, device_encrypted, device_hash, hardware_hash, shared_hw_index, shared_model_index, shared_ip_index, seen_count, first_seen_at, last_seen_at";
  let q = (supabase.from("user_session_history") as any).select(cols).order("last_seen_at", { ascending: false }).limit(limit);
  const src = typeof p["source"] === "string" ? p["source"] : "";
  if (src === "site" || src === "telegram" || src === "discord") q = q.eq("source", src);
  const { data, error } = await q;
  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const items = await Promise.all(rows.map(async (r) => {
    let ip: string | null = null, ua: string | null = null, device: Record<string, unknown> | null = null;
    try { ip = await decrypt(r["ip_encrypted"] as string); } catch {}
    try { ua = await decrypt(r["user_agent_encrypted"] as string); } catch {}
    try {
      const d = await decrypt(r["device_encrypted"] as string);
      if (d) device = JSON.parse(d);
    } catch {}
    // 4.103.2 — niveau de confiance ; les fiches sans identifiant d'appareil ne sont jamais « même appareil ».
    const conf = device?.["fp_version"] === "2" ? (device["hw_confidence"] === "strong" ? "strong" : "model") : "legacy";
    return {
      hw_confidence: conf,
      id: r["id"], subject_key: r["subject_key"], source: r["source"],
      ip, ip_hash: r["ip_hash"], user_agent: ua, ua_hash: r["ua_hash"],
      device, device_hash: r["device_hash"], hardware_hash: r["hardware_hash"],
      shared_hw_index: conf === "strong" ? r["shared_hw_index"] : null, shared_model_index: r["shared_model_index"], shared_ip_index: r["shared_ip_index"],
      seen_count: r["seen_count"], first_seen_at: r["first_seen_at"], last_seen_at: r["last_seen_at"],
      has_device: Boolean(r["device_encrypted"]),
    };
  }));
  return { ok: true, total: items.length, operational_with_device: items.filter((i) => i.has_device && i.hardware_hash && i.shared_hw_index).length, items };
};

// 4.99.2 — événements d'ouverture par session pour le panel.
BRIDGE_ACTIONS["sessions.events"] = async (p) => {
  const missing = missingBridgeSecret(["AES_ENCRYPTION_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
  if (missing) return missing;
  const supabase = await db();
  const sessionId = String(p["session_id"] ?? "");
  if (!sessionId) return { ok: false, error: "session_id requis" };
  const limit = Math.min(Number(p["limit"] ?? 100) || 100, 500);
  const { data, error } = await (supabase.from("user_session_events") as any)
    .select("id, session_id, source, created_at").eq("session_id", sessionId)
    .order("created_at", { ascending: false }).limit(limit);
  if (error) return { ok: false, error: error.message };
  return { ok: true, items: data ?? [] };
};


/* 4.117.0 — Annonces dans UN groupe / canal du bot principal.
   Publication unique (verrou conditionnel scheduled -> posting), épinglage
   optionnel, programmation de la publication et de la suppression.
   Tout est stocké dans telegram_broadcast_jobs (bot_target = "chat",
   options dans payload) : aucune migration. */
const TG_CHAT_DELETE_LIMIT_MS = 48 * 3600_000;

function tgChatKeyboard(buttons: unknown, origin: string, replyPrefix = "") {
  // Les boutons Mini App sont refusés hors conversation privée : on les
  // transforme en liens simples.
  return telegramBroadcastKeyboard(buttons, origin, replyPrefix).map((row) =>
    row.map((b: any) => (b.web_app ? { text: b.text, url: b.web_app.url } : b)),
  );
}

function tgChatPublic(job: Record<string, unknown>, duplicate = false) {
  const pl = (job["payload"] ?? {}) as Record<string, any>;
  return {
    job_id: str(job["id"]),
    status: str(job["status"]),
    target_kind: "chat",
    chat_id: pl.chat_id ?? null,
    chat_title: pl.chat_title ?? null,
    chat_type: pl.chat_type ?? null,
    pin: pl.pin === true,
    pin_silent: pl.pin_silent !== false,
    scheduled_at: pl.scheduled_at ?? null,
    delete_at: pl.delete_at ?? null,
    posted_at: pl.posted_at ?? null,
    pinned_at: pl.pinned_at ?? null,
    deleted_at: pl.deleted_at ?? null,
    message_ids: Array.isArray(pl.message_ids) ? pl.message_ids : [],
    error: job["error"] ?? null,
    duplicate,
  };
}

async function tgAnnouncementsReady() {
  if (!(await telegramCachedToken("announcements"))) throw new Error("announcements_bot_not_configured");
}

async function tgChatPost(job: Record<string, unknown>): Promise<Record<string, unknown>> {
  await tgAnnouncementsReady();
  const supabase = await db();
  const id = str(job["id"]);
  const now = new Date().toISOString();
  // Verrou : seul l'appel qui fait passer "scheduled" -> "posting" publie.
  const { data: locked } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .update({ status: "posting", updated_at: now })
    .eq("id", id).eq("status", "scheduled").select("*").maybeSingle();
  if (!locked) return (await telegramBroadcastJob(id)) ?? job;
  const pl = { ...((locked["payload"] ?? {}) as Record<string, any>) };
  const botRow = (await telegramBotRow()) ?? {};
  const replyPrefix = `eph:${id}`;
  const keyboard = tgChatKeyboard(pl.buttons, str(botRow["site_base_url"]), replyPrefix);
  const rich = await telegramRichSpec(pl, { inGroup: true, origin: str(botRow["site_base_url"]), replyPrefix });
  const res = rich
    ? await telegramRichDeliver(String(pl.chat_id), rich, "announcements")
    : await telegramBroadcastDeliver(String(pl.chat_id), String(pl.message ?? ""), pl.media ?? [], keyboard, "announcements");
  if ((res as any).rich_fallback) pl.rich_fallback = true;
  const results = Array.isArray(res.result) ? res.result : res.result ? [res.result] : [];
  const ids = results.map((r: any) => r?.message_id).filter((x: any) => Number.isFinite(x));
  if (!res.ok || ids.length === 0) {
    // Échec : on ne republie jamais automatiquement (risque de doublon).
    const { data } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
      .update({ status: "failed", failed: 1, error: res.error ?? "no_message_id", finished_at: now, updated_at: now })
      .eq("id", id).select("*").maybeSingle();
    return data ?? locked;
  }
  pl.message_ids = ids;
  pl.posted_at = now;
  let pinError: string | null = null;
  if (pl.pin === true) {
    const pin = await telegramApi("pinChatMessage", {
      chat_id: pl.chat_id, message_id: ids[0], disable_notification: pl.pin_silent !== false,
    }, "announcements");
    if (pin.ok) pl.pinned_at = new Date().toISOString();
    else pinError = "pin_failed: " + (pin.error ?? "");
  }
  const { data } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .update({ status: "posted", sent: 1, payload: pl, error: pinError, finished_at: now, updated_at: now })
    .eq("id", id).select("*").maybeSingle();
  return data ?? locked;
}

async function tgChatRemove(job: Record<string, unknown>): Promise<Record<string, unknown>> {
  await tgAnnouncementsReady();
  const supabase = await db();
  const id = str(job["id"]);
  const now = new Date().toISOString();
  const { data: locked } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .update({ status: "deleting", updated_at: now })
    .eq("id", id).eq("status", "posted").select("*").maybeSingle();
  if (!locked) return (await telegramBroadcastJob(id)) ?? job;
  const pl = { ...((locked["payload"] ?? {}) as Record<string, any>) };
  const ids: number[] = Array.isArray(pl.message_ids) ? pl.message_ids : [];
  if (pl.pinned_at && ids[0]) await telegramApi("unpinChatMessage", { chat_id: pl.chat_id, message_id: ids[0] }, "announcements");
  let err: string | null = null;
  if (ids.length) {
    const del = await telegramApi("deleteMessages", { chat_id: pl.chat_id, message_ids: ids }, "announcements");
    if (!del.ok) err = del.error ?? "delete_failed";
  }
  pl.deleted_at = now;
  const { data } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .update({ status: err ? "posted" : "deleted", payload: err ? locked["payload"] : pl, error: err, updated_at: now })
    .eq("id", id).select("*").maybeSingle();
  return data ?? locked;
}

/** Traite les publications et suppressions échues (appelé par la tâche programmée). */
export async function processDueTelegramChatBroadcasts() {
  // 4.118.0 : seul le Bot Annonces publie dans les canaux/groupes.
  if (!(await telegramCachedToken("announcements"))) return { posted: 0, deleted: 0, skipped: "announcements_bot_not_configured" };
  const supabase = await db();
  const nowMs = Date.now();
  const { data: rows } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .select("*").eq("bot_target", "chat").in("status", ["scheduled", "posted", "posting"]).limit(500);
  let posted = 0, deleted = 0;
  for (const r of (rows ?? []) as Record<string, any>[]) {
    const pl = (r["payload"] ?? {}) as Record<string, any>;
    if (r["status"] === "scheduled" && posted < 10 && (!pl.scheduled_at || Date.parse(pl.scheduled_at) <= nowMs)) {
      const out = await tgChatPost(r); posted++;
      if (str(out["status"]) === "posted") r["status"] = "posted", r["payload"] = out["payload"];
    }
    const p2 = (r["payload"] ?? {}) as Record<string, any>;
    if (r["status"] === "posted" && deleted < 20 && p2.delete_at && !p2.deleted_at && Date.parse(p2.delete_at) <= nowMs) {
      await tgChatRemove(r); deleted++;
    }
    // "posting" figé > 10 min : on le marque en échec sans republier.
    if (r["status"] === "posting" && nowMs - Date.parse(str(r["updated_at"])) > 10 * 60_000) {
      await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
        .update({ status: "failed", error: "interrupted_while_posting", updated_at: new Date().toISOString() })
        .eq("id", r["id"]).eq("status", "posting");
    }
  }
  return { posted, deleted };
}

BRIDGE_ACTIONS["telegram.broadcast.chat.targets"] = async () => {
  const supabase = await db();
  const { data } = await (supabase.from("telegram_groups") as any)
    .select("chat_id, chat_type, title, username, member_count, announcements_status, announcements_is_admin")
    .eq("announcements_present", true)
    .order("title");
  return {
    items: (data ?? []).map((g: any) => ({
      chat_id: String(g.chat_id), chat_type: g.chat_type, title: g.title, username: g.username,
      member_count: g.member_count, is_admin: g.announcements_is_admin === true, bot_status: g.announcements_status,
      can_delete_after_48h: g.chat_type === "channel",
    })),
  };
};

BRIDGE_ACTIONS["telegram.broadcast.chat.send"] = async (p) => {
  await tgAnnouncementsReady();
  const supabase = await db();
  const chatId = str(p["chat_id"]).trim();
  if (!/^-?\d+$/.test(chatId)) throw new Error("chat_id_invalid");
  const requestId = str(p["request_id"]).slice(0, 128);
  if (!requestId) throw new Error("request_id_required");
  const key = await telegramBroadcastKey({ request_id: requestId, chat: chatId });
  const { data: same } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .select("*").eq("idempotency_key", key).limit(1).maybeSingle();
  if (same?.["id"]) return tgChatPublic(same, true);

  const { data: group } = await (supabase.from("telegram_groups") as any)
    .select("chat_id, chat_type, title, announcements_present, announcements_is_admin").eq("chat_id", chatId).maybeSingle();
  if (!group || group.announcements_present !== true) throw new Error("chat_not_linked_to_announcements_bot");
  if (group.announcements_is_admin !== true) throw new Error("bot_not_admin_in_chat");

  const message = str(p["message"]).slice(0, 4000);
  const media = telegramBroadcastMedia(p["media"]);
  const isRich = str(p["format"]) === "rich";
  let richBlocks: unknown[] = [];
  if (isRich) {
    const { richNormalize } = await import("@/lib/telegram-rich.server");
    const v = richNormalize(p["rich_blocks"]);
    if (v.errors.length) throw new Error("rich_invalid: " + v.errors.join(","));
    richBlocks = v.blocks;
  }
  if (!isRich && !message && media.length === 0) throw new Error("empty_message");
  const parseDate = (v: unknown) => {
    const s = str(v); if (!s) return null;
    const t = Date.parse(s); if (!Number.isFinite(t)) throw new Error("date_invalid");
    return new Date(t).toISOString();
  };
  const scheduledAt = parseDate(p["scheduled_at"]);
  const deleteAt = p["permanent"] === true ? null : parseDate(p["delete_at"]);
  const startMs = scheduledAt ? Date.parse(scheduledAt) : Date.now();
  if (deleteAt) {
    const delMs = Date.parse(deleteAt);
    if (delMs <= startMs) throw new Error("delete_before_publish");
    if (group.chat_type !== "channel" && delMs - startMs > TG_CHAT_DELETE_LIMIT_MS) throw new Error("delete_after_48h_not_allowed_in_group");
  }
  const now = new Date().toISOString();
  const payload = {
    message, media, buttons: Array.isArray(p["buttons"]) ? p["buttons"] : [],
    chat_id: chatId, chat_title: group.title, chat_type: group.chat_type,
    pin: p["pin"] === true, pin_silent: p["pin_silent"] !== false,
    scheduled_at: scheduledAt, delete_at: deleteAt,
    format: isRich ? "rich" : "classic", rich_blocks: isRich ? richBlocks : null,
  };
  const { data: job, error } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .insert({
      message_text: message, buttons: payload.buttons, media_count: media.length, bot_target: "chat",
      total: 1, sent: 0, failed: 0, blocked: 0, cursor_index: 0, idempotency_key: key, payload,
      targets: [chatId], status: "scheduled", created_at: now, updated_at: now,
    }).select("*").maybeSingle();
  if (error) {
    const { data: again } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
      .select("*").eq("idempotency_key", key).limit(1).maybeSingle();
    if (again) return tgChatPublic(again, true);
    throw new Error(error.message);
  }
  if (!scheduledAt || Date.parse(scheduledAt) <= Date.now()) return tgChatPublic(await tgChatPost(job));
  return tgChatPublic(job);
};

BRIDGE_ACTIONS["telegram.broadcast.chat.status"] = async (p) => {
  await tgAnnouncementsReady();
  const job = await telegramBroadcastJob(str(p["job_id"]));
  if (!job) throw new Error("job_not_found");
  return tgChatPublic(job);
};

BRIDGE_ACTIONS["telegram.broadcast.chat.list"] = async (p) => {
  const supabase = await db();
  const { data } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .select("*").eq("bot_target", "chat").order("created_at", { ascending: false })
    .limit(Math.min(100, Math.max(1, num(p["limit"], 30))));
  return { items: (data ?? []).map((j: any) => ({ ...tgChatPublic(j), message_text: j.message_text, created_at: j.created_at })) };
};

BRIDGE_ACTIONS["telegram.broadcast.chat.cancel"] = async (p) => {
  await tgAnnouncementsReady();
  const supabase = await db();
  const id = str(p["job_id"]);
  const { data } = await (supabase.from(TELEGRAM_BROADCAST_HISTORY_TABLE) as any)
    .update({ status: "cancelled", finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "scheduled").select("*").maybeSingle();
  if (!data) throw new Error("not_scheduled");
  return tgChatPublic(data);
};

BRIDGE_ACTIONS["telegram.broadcast.chat.delete"] = async (p) => {
  const job = await telegramBroadcastJob(str(p["job_id"]));
  if (!job) throw new Error("job_not_found");
  if (str(job["status"]) !== "posted") throw new Error("not_posted");
  return tgChatPublic(await tgChatRemove(job));
};


/* 4.118.0 — Bot Annonces (4e bot, seul émetteur canaux/groupes). */
const ANN_HOOK_PATH = "/api/public/telegram-webhook?bot=announcements";
async function annRow() { return (await telegramBotRow()) ?? {}; }
function annSecret() {
  const b = new Uint8Array(32); crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
async function annDeploy(siteBaseUrl?: unknown) {
  const row = await annRow();
  const token = await tgToken(row["announcements_token"]);
  if (!token) return { ok: false, url: null, error: "announcements_bot_not_configured" };
  const { base } = await tgSiteBaseInfo(row, siteBaseUrl);
  if (!base) return { ok: false, url: null, error: "missing_site_base_url" };
  let secret = str(row["announcements_webhook_secret"]);
  if (!secret) {
    secret = annSecret();
    await (await db()).from(TELEGRAM_BOT_TABLE).update({ announcements_webhook_secret: secret } as never).eq("id", row["id"] as number);
  }
  const url = base + ANN_HOOK_PATH;
  const r = await tgApi(token, "setWebhook", { url, secret_token: secret, allowed_updates: ["message", "my_chat_member", "chat_member"] });
  telegramTokenCache.delete("announcements");
  return { ok: Boolean(r.data?.["ok"]), url, error: r.data?.["ok"] ? null : str(r.data?.["description"]) || "set_webhook_failed" };
}
async function annPublic() {
  const row = await annRow();
  const plain = await tgToken(row["announcements_token"]);
  return {
    has_announcements: Boolean(plain),
    announcements_preview: plain ? "••••" + plain.slice(-4) : null,
    announcements_username: str(row["announcements_username"]).replace(/^@/, "") || null,
  };
}

const _cfgGet = BRIDGE_ACTIONS["telegram.bot.config.get"]!;
BRIDGE_ACTIONS["telegram.bot.config.get"] = async (p) => {
  const r = (await _cfgGet(p)) as any;
  const a = await annPublic();
  return { ...r, ...a, config: { ...(r?.config ?? {}), ...a } };
};

const _cfgSave = BRIDGE_ACTIONS["telegram.bot.config.save"]!;
BRIDGE_ACTIONS["telegram.bot.config.save"] = async (p) => {
  const token = str(p["announcementsToken"] ?? p["announcements_token"]).trim();
  const clear = p["clearAnnouncements"] === true || p["clear_announcements"] === true;
  let annHook: Record<string, unknown> | null = null;
  if (token || clear) {
    const missing = missingBridgeSecret();
    if (missing) return missing;
    const row = await annRow();
    const supabase = await db();
    const write = async (values: Record<string, unknown>) => {
      values["updated_at"] = new Date().toISOString();
      const { error } = row["id"] != null
        ? await supabase.from(TELEGRAM_BOT_TABLE).update(values as never).eq("id", row["id"] as number)
        : await supabase.from(TELEGRAM_BOT_TABLE).insert({ id: 1, ...values } as never);
      if (error) throw new Error(error.message);
      telegramTokenCache.delete("announcements");
    };
    if (clear) {
      const old = await tgToken(row["announcements_token"]);
      if (old) await tgApi(old, "deleteWebhook", {});
      await write({ announcements_token: null, announcements_username: null });
      annHook = { ok: true, url: null, error: null, cleared: true };
    } else {
      const me = await telegramGetMe(token);
      if (!me.ok) throw new Error("telegram_invalid_announcements_token" + (me.error ? ":" + me.error : ""));
      await write({
        announcements_token: await encryptSecret(token),
        announcements_username: me.username ?? null,
        ...(str(row["announcements_webhook_secret"]) ? {} : { announcements_webhook_secret: annSecret() }),
      });
      annHook = await annDeploy(p["siteBaseUrl"]);
    }
  }
  const rest: Record<string, unknown> = { ...p };
  for (const k of ["announcementsToken", "announcements_token", "clearAnnouncements", "clear_announcements"]) delete rest[k];
  let base: any = null;
  try {
    base = await _cfgSave(rest);
  } catch (e) {
    if (!(annHook && e instanceof Error && e.message === "nothing_to_save")) throw e;
  }
  const a = await annPublic();
  const out = base ?? { saved: true, error: null, webhooks: {}, config: (await _cfgGet({}) as any)?.config };
  return {
    ...out,
    config: { ...(out.config ?? {}), ...a },
    webhooks: { ...(out.webhooks ?? {}), ...(annHook ? { announcements: annHook } : {}) },
  };
};

const _botTest = BRIDGE_ACTIONS["telegram.bot.test"]!;
BRIDGE_ACTIONS["telegram.bot.test"] = async (p) => {
  if (str(p["which"]) !== "announcements") return _botTest(p);
  const token = await tgToken((await annRow())["announcements_token"]);
  if (!token) return { ok: false, error: "announcements_bot_not_configured" };
  const me = await telegramGetMe(token);
  return me.ok ? { ...me, ok: true, username: me.username, first_name: me.name } : me;
};

const _hookStatus = BRIDGE_ACTIONS["telegram.bot.webhook.status"]!;
BRIDGE_ACTIONS["telegram.bot.webhook.status"] = async (p) => {
  const r = (await _hookStatus(p)) as any;
  const row = await annRow();
  const { base } = await tgSiteBaseInfo(row, p["siteBaseUrl"]);
  const expected = base ? base + ANN_HOOK_PATH : null;
  const token = await tgToken(row["announcements_token"]);
  let block: Record<string, unknown> = { configured: false, hasToken: false, url: null, expected_url: expected, pending_update_count: 0, last_error_message: null };
  if (token) {
    const res = await tgApi(token, "getWebhookInfo");
    const w = (res.data?.["result"] ?? {}) as Record<string, unknown>;
    const url = str(w["url"]) || null;
    block = {
      configured: Boolean(url) && url === expected, hasToken: true, url, expected_url: expected,
      pending_update_count: Number(w["pending_update_count"] ?? 0),
      last_error_message: str(w["last_error_message"]) || null,
    };
  }
  // 4.122.0 — identité réelle de chaque bot + nombre d'utilisateurs ayant démarré le bot.
  const botRow = await telegramBotRow();
  const tokens: Record<string, unknown> = {
    main: botRow?.["bot_token_encrypted"],
    backup: botRow?.["backup_bot_token_encrypted"],
    support: botRow?.["support_bot_token_encrypted"],
    announcements: row["announcements_token"],
  };
  const out: Record<string, unknown> = { ...r, expected_announcements_url: expected, announcements: block };
  await Promise.all(
    Object.entries(tokens).map(async ([bot, enc]) => {
      const cur = (out[bot] ?? {}) as Record<string, unknown>;
      const ident = await botIdentity(await tgToken(enc));
      out[bot] = { ...cur, ...ident, started_count: await botStartedCount(bot) };
    }),
  );
  return out;
};

BRIDGE_ACTIONS["telegram.webhook.bot_identity"] = (p) => BRIDGE_ACTIONS["telegram.bot.webhook.status"]!(p);

const _botIdentCache = new Map<string, { at: number; v: { username: string | null; display_name: string | null } }>();
async function botIdentity(token: string | null) {
  if (!token) return { username: null, display_name: null };
  const hit = _botIdentCache.get(token);
  if (hit && Date.now() - hit.at < 600_000) return hit.v;
  const me = (await telegramGetMe(token)) as any;
  const v = { username: me?.ok ? me.username ?? null : null, display_name: me?.ok ? me.name ?? null : null };
  if (me?.ok) _botIdentCache.set(token, { at: Date.now(), v });
  return v;
}

async function botStartedCount(bot: string): Promise<number | null> {
  try {
    const sb = (await db()) as any;
    if (bot === "support") {
      const ids = new Set<string>();
      for (let from = 0; from < 200_000; from += 1000) {
        const { data, error } = await sb.from("telegram_support_conversations")
          .select("contact_telegram_id").eq("chat_type", "private").range(from, from + 999);
        if (error) return null;
        for (const d of data ?? []) ids.add(String(d.contact_telegram_id));
        if (!data || data.length < 1000) break;
      }
      return ids.size;
    }
    const col = bot === "backup" ? "used_backup_bot" : bot === "announcements" ? "used_announcements_bot" : "used_main_bot";
    const { count, error } = await sb.from("telegram_interactions")
      .select("chat_id", { count: "exact", head: true }).eq(col, true).not("is_banned", "is", true);
    return error ? null : count ?? 0;
  } catch {
    return null;
  }
}

const _hookDeploy = BRIDGE_ACTIONS["telegram.bot.webhook.deploy"]!;
BRIDGE_ACTIONS["telegram.bot.webhook.deploy"] = async (p) => {
  const w = str(p["which"] ?? p["bot"]);
  if (w === "announcements") {
    const missing = missingBridgeSecret();
    if (missing) return missing;
    if (!(await tgToken((await annRow())["announcements_token"]))) return { ok: true, skipped: true, reason: "no_token", bot: w, webhooks: {} };
    const h = await annDeploy(p["siteBaseUrl"]);
    return { ok: h.ok, error: h.error, webhooks: { announcements: h } };
  }
  const r = (await _hookDeploy(p)) as any;
  if (w) return r;
  if (!(await tgToken((await annRow())["announcements_token"]))) return r;
  return { ...r, webhooks: { ...(r?.webhooks ?? {}), announcements: await annDeploy(p["siteBaseUrl"]) } };
};

const _bcGet = BRIDGE_ACTIONS["telegram.broadcast.get"]!;
BRIDGE_ACTIONS["telegram.broadcast.get"] = async (p) => {
  const r = (await _bcGet(p)) as any;
  const a = await annPublic();
  const n = a.has_announcements ? (await telegramAudienceChatIds("announcements")).length : 0;
  return { ...r, ...a, audience_counts: { ...(r?.audience_counts ?? {}), announcements: n } };
};

const _chatsList = BRIDGE_ACTIONS["telegram.chats.list"]!;
BRIDGE_ACTIONS["telegram.chats.list"] = async (p) =>
  str(p["bot"]) === "announcements" ? BRIDGE_ACTIONS["telegram.broadcast.chat.targets"]!(p) : _chatsList(p);

BRIDGE_ACTIONS["telegram.bot.announcements"] = async () => annPublic();

/* 4.123.0 — Messages enrichis / éphémères (Bot API 10.3). */
BRIDGE_ACTIONS["telegram.broadcast.rich.validate"] = async (p) => {
  const R = await import("@/lib/telegram-rich.server");
  const { blocks, errors } = R.richNormalize(p["rich_blocks"]);
  const inGroup = p["in_group"] === true;
  return {
    valid: errors.length === 0,
    errors,
    blocks: blocks.length,
    html: R.richToHtml(blocks, { inGroup, origin: "", replyPrefix: inGroup ? "eph:preview" : undefined }),
    fallback_text: R.richFallbackText(blocks),
  };
};
BRIDGE_ACTIONS["telegram.broadcast.test"] = async (p) =>
  await BRIDGE_ACTIONS["telegram.broadcast.send"]!({ ...p, testOnly: true });
/** Marqueurs de fonctionnalités (lecture seule) pour que le panel affiche les nouveaux écrans. */
BRIDGE_ACTIONS["telegram.broadcast.rich"] = async () => ({
  supported: true,
  blocks: ["heading", "paragraph", "quote", "list", "table", "divider", "footer", "photo", "video", "buttons"],
  button_types: ["url", "miniapp", "disabled", "reply"],
});
BRIDGE_ACTIONS["telegram.broadcast.ephemeral"] = async () => ({
  supported: true,
  scope: "group_buttons",
  note: "Bouton « réponse privée » : réponse visible uniquement par la personne qui appuie (groupes ; alerte dans les canaux).",
});

export const BRIDGE_CAPABILITIES = Object.freeze([...Object.keys(BRIDGE_ACTIONS), "wallet.eth.withdraw.partial"].sort()) as readonly string[];

/**
 * 4.91.3 — les capacités « paniers contact » ne sont annoncées que si les
 * tables SQL correspondantes sont réellement installées dans cette boutique.
 */
/**
 * 4.93.4 — Liaison légère : le handshake ne doit JAMAIS lire les tables métier
 * ni inspecter chaque ressource. Il renvoie les capacités déjà déclarées
 * (dernier calcul connu, sinon la liste complète) et déclenche au mieux un
 * rafraîchissement en arrière-plan.
 */
let capsCache: readonly string[] | null = null;
let capsRefreshing = false;

export function bridgeCapabilitiesFast(): readonly string[] {
  if (!capsRefreshing) {
    capsRefreshing = true;
    void bridgeCapabilities()
      .catch(() => null)
      .finally(() => {
        capsRefreshing = false;
      });
  }
  return capsCache ?? BRIDGE_CAPABILITIES;
}

export async function bridgeCapabilities(): Promise<readonly string[]> {
  const withoutContactCarts = () => {
    const caps = BRIDGE_CAPABILITIES.filter((c) => !c.startsWith("shop.contact_cart"));
    capsCache = caps;
    return caps;
  };
  const full = () => {
    capsCache = BRIDGE_CAPABILITIES;
    return BRIDGE_CAPABILITIES;
  };
  try {
    // 4.92.1 — l'installation autonome exige d'abord le socle SQL sécurisé.
    const { ensureKitSchema } = await import("@/lib/kit-schema-install.server");
    const install = await ensureKitSchema().catch(() => null);
    if (!install?.bootstrap.available) return withoutContactCarts();
    const { contactCartsSchemaStatus } = await import("@/lib/cart/contact-cart.server");
    const status = await contactCartsSchemaStatus();
    if (status.ok) return full();
    return withoutContactCarts();
  } catch {
    return withoutContactCarts();
  }
}


/* ==========================================================================
 * Sous-domaines
 * Relais vers `handleAdminSubdomains` : adresses dédiées (vip.mondomaine.fr)
 * et état de l'enregistrement DNS joker chez Cloudflare.
 * ========================================================================== */

async function subdomainsCall(action: string, p: Record<string, unknown> = {}) {
  const { handleAdminSubdomains } = await import("@/lib/subdomains/subdomains.server");
  const res = (await handleAdminSubdomains({
    ...bridgeParams(p),
    action,
    session_token: await bridgeToken(),
  })) as Record<string, unknown>;
  if (res && res["error"]) throw new Error(str(res["error"]) || "subdomains_action_failed");
  return res;
}

BRIDGE_ACTIONS["subdomains.list"] = async (p) => subdomainsCall("list", p);
BRIDGE_ACTIONS["subdomains.create"] = async (p) => subdomainsCall("create", p);
BRIDGE_ACTIONS["subdomains.update"] = async (p) => subdomainsCall("update", p);
BRIDGE_ACTIONS["subdomains.toggle"] = async (p) => subdomainsCall("toggle", p);
BRIDGE_ACTIONS["subdomains.delete"] = async (p) => subdomainsCall("delete", p);
BRIDGE_ACTIONS["subdomains.dns.status"] = async (p) => subdomainsCall("dns_status", p);
BRIDGE_ACTIONS["subdomains.dns.repair"] = async (p) => subdomainsCall("dns_repair", p);
