import * as Donations from "./telegram-donations.server";
import { createClient } from "@supabase/supabase-js";
import { AsyncLocalStorage } from "node:async_hooks";
import { botKeyLabel, parseBotKey } from "@/lib/telegram-gate/bot-keys";

// Derives the secret_token used when registering the Telegram webhook.
// Stable, server-side only (based on SERVICE_ROLE_KEY which is never exposed).
// Telegram echoes it back in the X-Telegram-Bot-Api-Secret-Token header,
// allowing us to authenticate incoming updates and reject forgeries.
export async function deriveWebhookSecret(suffix = ""): Promise<string> {
  const base = process.env["SUPABASE_SERVICE_ROLE_KEY"] || "";
  const data = new TextEncoder().encode(`telegram-webhook:v1:${base}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  // Telegram allows [A-Za-z0-9_-], 1-256 chars
  return suffix ? `${hex.slice(0, 48)}_${suffix}` : hex.slice(0, 56);
}

/**
 * Secret propre à CHAQUE bot (kit 4.56.x) :
 * sha256_base64url(`telegram-webhook:${bot}:${AES_ENCRYPTION_KEY}`).
 * Un secret par bot => aucun bot ne peut usurper les updates d'un autre.
 */
export async function deriveBotWebhookSecret(bot: "main" | "backup" | "support"): Promise<string> {
  const key = process.env["AES_ENCRYPTION_KEY"] || "";
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`telegram-webhook:${bot}:${key}`),
  );
  let bin = "";
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}


function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// AES-GCM key for telegram-related encrypted fields (truncated/padded utf8)
async function getKey(): Promise<CryptoKey> {
  const raw = process.env["AES_ENCRYPTION_KEY"]!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// Separate AES-GCM key for product fields (matches admin-shop / product-reviews):
// supports 64-char hex (raw bytes) OR arbitrary string (SHA-256 derived).
function _hexToBytes(hex: string): any {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  return bytes;
}
let _cachedProductKey: CryptoKey | null = null;
async function getProductKey(): Promise<CryptoKey> {
  if (_cachedProductKey) return _cachedProductKey;
  const raw = process.env["AES_ENCRYPTION_KEY"]!;
  let keyBytes: any;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    keyBytes = _hexToBytes(raw);
  } else {
    const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedProductKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return _cachedProductKey;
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

async function encryptOrNull(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  return encrypt(value);
}

// Déchiffrement unifié (formats "iv:ciphertext" et legacy base64(iv||ct)).
async function decrypt(b64: string): Promise<string> {
  const { decryptTelegramToken } = await import("@/lib/server/telegram-token-crypto.server");
  return decryptTelegramToken(b64);
}


// Decrypts the "iv:ciphertext" base64 format used for product names/descriptions.
async function decryptAES(encrypted: string): Promise<string> {
  if (!encrypted || !encrypted.includes(":")) return encrypted || "";
  try {
    const [ivB64, ctB64] = encrypted.split(":");
    const key = await getProductKey();
    const iv = Uint8Array.from(atob(ivB64), (c) => c.charCodeAt(0));
    const ct = Uint8Array.from(atob(ctB64), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new TextDecoder().decode(plain);
  } catch {
    return encrypted;
  }
}

const REVIEW_PAGE_SIZE = 8;

async function tgFetch(tgBase: string, method: string, body: any): Promise<any> {
  try {
    const r = await fetch(`${tgBase}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await r.json().catch(() => null);
  } catch (e) {
    console.error(`tgFetch ${method} failed:`, e);
    return null;
  }
}

// v2.257.0 — nettoyage de la conversation privée avant bienvenue / vérification.
const CLEANUP_LABELS = new Set(["welcome_photo", "welcome_message", "subscription_invite", "captcha", "captcha_wrong", "backup_redirect"]);
// 4.147.0 — chaque bot a sa propre conversation (numéros de messages indépendants) : la liste
// garde les messages du bot principal en positif et ceux du bot de secours en NÉGATIF. Avant,
// les deux étaient mêlés et le nettoyage d'un bot supprimait des numéros de l'autre.
function cleanupSign(): 1 | -1 {
  return isBackupReq() ? -1 : 1;
}
async function trackCleanupMessage(chatId: number, messageId: number): Promise<void> {
  if (!messageId || isOtherBot()) return;
  try {
    const supabase = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
    const { data } = await supabase.from("telegram_interactions").select("bot_cleanup_message_ids").eq("chat_id", chatId).maybeSingle();
    if (!data) return;
    const stored = Number(messageId) * cleanupSign();
    const ids = Array.from(new Set([...((data.bot_cleanup_message_ids as number[] | null) ?? []).map(Number), stored])).slice(-60);
    await supabase.from("telegram_interactions").update({ bot_cleanup_message_ids: ids }).eq("chat_id", chatId);
  } catch (e) {
    console.error("trackCleanupMessage failed:", e);
  }
}
// v2.258.2 — Les anciens messages ne sont plus supprimés AVANT l'envoi de la
// nouvelle réponse (chat vidé => Telegram réaffiche « Démarrer »). On mémorise
// la liste, puis on supprime après réception de la réponse, avec un délai et
// un espacement entre chaque suppression. Une file par conversation ET par bot.
const pendingCleanups = new Map<string, { tgBase: string; ids: number[] }>();
const cleanupKey = (chatId: number) => `${chatId}:${currentBotKind()}`;
async function cleanupBeforeSend(tgBase: string, chatId: number, currentMessageId?: number): Promise<void> {
  if (isOtherBot()) return;
  try {
    const sign = cleanupSign();
    const supabase = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
    const { data } = await supabase.from("telegram_interactions").select("bot_cleanup_message_ids").eq("chat_id", chatId).maybeSingle();
    const all = ((data?.bot_cleanup_message_ids as number[] | null) ?? []).map(Number).filter((n) => Number.isFinite(n) && n !== 0);
    const mine = all.filter((n) => Math.sign(n) === sign);
    const ids = new Set<number>(mine.map((n) => Math.abs(n)));
    if (currentMessageId) ids.add(Number(currentMessageId));
    const key = cleanupKey(chatId);
    for (const mid of pendingCleanups.get(key)?.ids ?? []) ids.add(mid);
    if (ids.size === 0) return;
    pendingCleanups.set(key, { tgBase, ids: [...ids].slice(-50) });
    // Les messages de l'AUTRE bot restent dans la liste.
    if (data && mine.length) {
      await supabase.from("telegram_interactions").update({ bot_cleanup_message_ids: all.filter((n) => Math.sign(n) !== sign) }).eq("chat_id", chatId);
    }
  } catch (e) {
    console.error("cleanupBeforeSend failed:", e);
  }
}
async function flushPendingCleanup(chatId: number, keepMessageId?: number): Promise<void> {
  if (isOtherBot()) return;
  const key = cleanupKey(chatId);
  const job = pendingCleanups.get(key);
  if (!job) return;
  pendingCleanups.delete(key);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await sleep(1200);
  for (const mid of job.ids) {
    if (keepMessageId && mid === keepMessageId) continue;
    await fetch(`${job.tgBase}/deleteMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, message_id: mid }),
    }).catch(() => null);
    await sleep(120);
  }
}

async function rememberBotSentMessage(chatId: number, responseBody: string, label: string): Promise<void> {
  try {
    const data = JSON.parse(responseBody);
    const messageId = Number(data?.result?.message_id || 0);
    if (!data?.ok || !messageId) return;
    if (CLEANUP_LABELS.has(label)) await trackCleanupMessage(chatId, messageId);
    await flushPendingCleanup(chatId, messageId);

    const supabase = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!
    );

    const encryptedPayload = await encrypt(JSON.stringify({
      bot_sent: true,
      label,
      sender_name: "Bot",
    }));

    await supabase.from("telegram_archived_messages").upsert({
      chat_id: chatId,
      telegram_message_id: messageId,
      message_type: `bot_${label}`,
      encrypted_payload: encryptedPayload,
      encrypted_media_path: null,
      original_date: new Date().toISOString(),
    }, { onConflict: "chat_id,telegram_message_id" });

    await supabase
      .from("telegram_interactions")
      .update({ last_message_id: messageId, last_seen_at: new Date().toISOString() })
      .eq("chat_id", chatId);
  } catch (e) {
    console.error("rememberBotSentMessage failed:", e);
  }
}

async function purgeTelegramPrivateMessages(tgBase: string, chatId: number, latestMessageId: number, exactMessageIds: number[] = []): Promise<number> {
  const ids = new Set<number>();
  for (const mid of exactMessageIds) {
    if (Number.isFinite(mid) && mid > 0) ids.add(mid);
  }

  const max = Number(latestMessageId || 0);
  if (max > 0) {
    const MAX_RANGE = 1500;
    const start = Math.max(1, max - MAX_RANGE + 1);
    for (let mid = start; mid <= max; mid++) ids.add(mid);
  }

  let deleted = 0;
  const range = [...ids].sort((a, b) => a - b);
  const CONCURRENCY = 10;
  for (let i = 0; i < range.length; i += CONCURRENCY) {
    const batch = range.slice(i, i + CONCURRENCY);
    const results = await Promise.all(batch.map(async (mid) => {
      try {
        const res = await fetch(`${tgBase}/deleteMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, message_id: mid }),
        });
        const data = await res.json().catch(() => null);
        return data?.ok === true;
      } catch {
        return false;
      }
    }));
    deleted += results.filter(Boolean).length;
  }
  return deleted;
}

async function loadReviewableProducts(supabase: any): Promise<Array<{ id: string; name: string }>> {
  const { data } = await supabase
    .from("products")
    .select("id, name, sort_order, created_at")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(500);
  if (!data) return [];
  const out: Array<{ id: string; name: string }> = [];
  for (const p of data) {
    out.push({ id: p.id, name: await decryptAES(p.name || "") || "Produit" });
  }
  return out;
}

function buildProductPickerMarkup(products: Array<{ id: string; name: string }>, page: number): any {
  const totalPages = Math.max(1, Math.ceil(products.length / REVIEW_PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * REVIEW_PAGE_SIZE;
  const slice = products.slice(start, start + REVIEW_PAGE_SIZE);
  const rows: any[][] = slice.map((p) => [{
    text: p.name.length > 60 ? p.name.slice(0, 57) + "…" : p.name,
    callback_data: `review_pick:${p.id}`,
  }]);
  const nav: any[] = [];
  if (safePage > 0) nav.push({ text: "◀️ Préc.", callback_data: `review_page:${safePage - 1}` });
  nav.push({ text: `${safePage + 1}/${totalPages}`, callback_data: "review_noop" });
  if (safePage < totalPages - 1) nav.push({ text: "Suiv. ▶️", callback_data: `review_page:${safePage + 1}` });
  rows.push(nav);
  rows.push([{ text: "✖️ Annuler", callback_data: "review_cancel" }]);
  return { inline_keyboard: rows };
}

function buildRatingMarkup(): any {
  return {
    inline_keyboard: [
      [1, 2, 3, 4, 5].map((n) => ({ text: "⭐".repeat(n), callback_data: `review_rate:${n}` })),
      [{ text: "↩️ Changer de produit", callback_data: "review_back_product" }, { text: "✖️ Annuler", callback_data: "review_cancel" }],
    ],
  };
}

// Resolve which bot token to use for the current incoming update.
// We use the X-Telegram-Bot-Api-Secret-Token header that Telegram adds when
// the webhook was registered with a `secret_token`. The backup bot is
// registered with secret_token = "backup" so we can route its updates to
// the backup token when "Réception backup" is enabled.
// Resolve which bot token to use for the current incoming update.
// Routing is decided at the top of the request handler from the validated
// secret_token, exposed per request by isBackupReq() (AsyncLocalStorage).
async function resolveBotTokenEncrypted(
  supabase: any,
  req: Request | null,
): Promise<string | null> {
  const { data: cfg } = await supabase
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted, backup_bot_enabled")
    .eq("id", 1)
    .maybeSingle();
  if (!cfg) return null;
  if (
    isBackupReq() &&
    cfg.backup_bot_enabled &&
    cfg.backup_bot_token_encrypted
  ) {
    return cfg.backup_bot_token_encrypted as string;
  }
  return (cfg.bot_token_encrypted as string) || null;
}

type SubscriptionTarget = {
  chat_id: number;
  title?: string;
  username?: string | null;
  invite_url?: string;
  button_label?: string;
  row?: number;
  sort_order?: number;
};

type BotTarget = {
  /** Clé exacte du bot : main, backup, announcements, support, support:<profil> (4.148.0). */
  kind: string;
  username: string | null;
  url: string;
  button_label: string;
  row: number;
  sort_order: number;
  used: boolean;
  resolvable: boolean;
};

type BotTargetInput = { kind: string; button_label?: string; row?: number; sort_order?: number };

/**
 * Bots à démarrer d'après les réglages : boutons « bot » (clé reconnue exactement), sinon
 * anciennes cibles subscription_bot_targets (clé inconnue = bot de secours, comme avant).
 */
function subscriptionBotTargets(w: any): BotTargetInput[] {
  const buttons = Array.isArray(w?.subscription_buttons) ? w.subscription_buttons : [];
  const fromButtons = buttons
    .map((b: any, i: number) => ({ b, i }))
    .filter(({ b }: any) => b?.type === "bot")
    .map(({ b, i }: any) => ({ kind: parseBotKey(b.bot_kind ?? b.bot_key) ?? "", button_label: b.text, row: b.row ?? i, sort_order: i }))
    .filter((t: BotTargetInput) => t.kind);
  if (fromButtons.length > 0) return fromButtons;
  const stored = Array.isArray(w?.subscription_bot_targets) ? w.subscription_bot_targets : [];
  return stored.map((t: any, i: number) => ({
    kind: parseBotKey(t?.kind ?? t?.bot_kind ?? t?.bot_key) ?? "backup",
    button_label: t?.button_label,
    row: typeof t?.row === "number" ? t.row : i,
    sort_order: typeof t?.sort_order === "number" ? t.sort_order : i,
  }));
}

/** Libellé par défaut d'un bouton « démarrer le bot ». */
function defaultBotButtonLabel(kind: string): string {
  if (kind === "main") return "🤖 Démarrer le bot principal";
  if (kind === "backup") return "🛟 Démarrer le bot de secours";
  if (kind === "announcements") return "📢 Démarrer le bot Annonces";
  return "💬 Démarrer le bot support";
}

// Pseudo de chaque bot ciblé + « la personne l'a déjà démarré » (bot-directory.server.ts).
async function resolveBotTargets(
  supabase: any,
  botTargets: BotTargetInput[],
  userId: number,
) : Promise<BotTarget[]> {
  if (!botTargets || botTargets.length === 0) return [];
  const { loadBotDirectory, botsStarted } = await import("@/lib/telegram-gate/bot-directory.server");
  const keys = [...new Set(botTargets.map((t) => t.kind))];
  const [directory, started] = await Promise.all([loadBotDirectory(supabase, keys), botsStarted(supabase, userId, keys)]);
  const byKey = new Map(directory.map((d) => [d.key as string, d]));
  return botTargets.map((t, i) => {
    const entry = byKey.get(t.kind);
    const username = entry?.username || null;
    // Bot plus disponible (désactivé, profil inactif, jeton retiré) : exigence ignorée plutôt
    // qu'un blocage sans bouton.
    if (!entry) console.warn("[subscription] bot cible indisponible, exigence ignorée :", t.kind);
    return {
      kind: t.kind,
      username,
      // ?start=sub : chaque appui envoie /start, même si la conversation existe déjà (le bot
      // support le note alors comme démarré).
      url: username ? `https://t.me/${username}?start=sub` : "",
      button_label: t.button_label || "",
      row: typeof t.row === "number" ? t.row : i,
      sort_order: typeof t.sort_order === "number" ? t.sort_order : i,
      used: Boolean(started[t.kind]) || !entry,
      resolvable: !!username,
    };
  });
}

async function getTelegramBases(supabase: any, currentBase: string): Promise<string[]> {
  const bases = [currentBase];
  try {
    const { data: cfg } = await supabase
      .from("telegram_config")
      .select("bot_token_encrypted, backup_bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();
    const encryptedTokens = [cfg?.bot_token_encrypted, cfg?.backup_bot_token_encrypted].filter(Boolean);
    for (const enc of encryptedTokens) {
      const token = await decrypt(enc as string);
      bases.push(`https://api.telegram.org/bot${token}`);
    }
  } catch (e) {
    console.warn("[subscription] bot base resolution failed", e);
  }
  return [...new Set(bases)];
}

function buildSubscriptionTargets(welcome: any): SubscriptionTarget[] {
  const buttonTargets = Array.isArray(welcome?.subscription_buttons)
    ? welcome.subscription_buttons.flatMap((b: any, buttonIndex: number) => {
        if (b?.type !== "invite" || !Array.isArray(b.invite_chat_ids)) return [];
        return b.invite_chat_ids.map((rawId: any, chatIndex: number) => ({
          chat_id: Number(rawId),
          title: typeof b.text === "string" ? b.text : undefined,
          username: null,
          invite_url: "",
          button_label: typeof b.text === "string" ? b.text : "",
          row: typeof b.row === "number" ? b.row : buttonIndex,
          sort_order: buttonIndex * 100 + chatIndex,
        }));
      })
    : [];
  const seen = new Set<number>();
  const fromButtons = buttonTargets
    .filter((t: SubscriptionTarget) => Number.isFinite(t.chat_id))
    .filter((t: SubscriptionTarget) => {
      if (seen.has(t.chat_id)) return false;
      seen.add(t.chat_id);
      return true;
    });
  if (fromButtons.length > 0) return fromButtons;

  const multiTargets = Array.isArray(welcome?.subscription_targets) ? welcome.subscription_targets : [];
  const targets: SubscriptionTarget[] = multiTargets
    .filter((t: any) => t?.chat_id)
    .map((t: any, i: number) => ({
      chat_id: Number(t.chat_id),
      title: t.title,
      username: t.username || null,
      invite_url: typeof t.invite_url === "string" ? t.invite_url.trim() : "",
      button_label: t.button_label,
      row: typeof t.row === "number" ? t.row : i,
      sort_order: typeof t.sort_order === "number" ? t.sort_order : i,
    }));
  if (targets.length === 0 && welcome?.subscription_chat_id) {
    targets.push({
      chat_id: Number(welcome.subscription_chat_id),
      title: welcome?.subscription_chat_title,
      username: null,
      invite_url: "",
      row: 0,
      sort_order: 0,
    });
  }
  return targets;
}

function isTelegramMember(member: any): boolean {
  const status = member?.status;
  if (["creator", "administrator", "member"].includes(status || "")) return true;
  if (status === "restricted") return member?.is_member !== false;
  return false;
}

async function checkChannelMemberships(tgBases: string[], targets: SubscriptionTarget[], userId: number) {
  return Promise.all(
    targets.map(async (t) => {
      let lastStatus: string | null = null;
      let lastOk = false;
      // Track every base response so we can require ALL bots to confirm membership.
      // If any bot (admin in the chat) reports the user as not-member, we treat the
      // user as not-member — this prevents stale/cached "member" responses from a
      // non-admin bot from bypassing the verification gate.
      let anyAdminReportedNotMember = false;
      let anyAdminReportedMember = false;
      for (let i = 0; i < tgBases.length; i++) {
        const tgBase = tgBases[i];
        try {
          const r = await fetch(`${tgBase}/getChatMember`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: t.chat_id, user_id: userId }),
          });
          const md = await r.json();
          const status = md?.result?.status;
          console.log("[subscription] getChatMember", { chat_id: t.chat_id, user_id: userId, baseIndex: i, ok: md.ok, status, description: md?.description });
          if (md.ok) {
            lastStatus = status || null;
            lastOk = true;
            if (isTelegramMember(md.result)) {
              anyAdminReportedMember = true;
            } else {
              anyAdminReportedNotMember = true;
            }
          } else {
            console.warn("[subscription] getChatMember failed", t.chat_id, md);
          }
        } catch (e) {
          console.error("[subscription] getChatMember error:", t.chat_id, e);
        }
      }
      // Strict: if ANY bot that can read the chat reports not-member, deny.
      const isMember = anyAdminReportedMember && !anyAdminReportedNotMember;
      console.log("[subscription] verdict", { chat_id: t.chat_id, isMember, anyAdminReportedMember, anyAdminReportedNotMember, lastStatus });
      return { target: t, isMember, status: lastStatus, ok: lastOk };
    })
  );
}

function evaluateSubscriptionStatus<T extends { isMember: boolean }>(memberships: T[], botTargets: BotTarget[]) {
  const missingChannels = memberships.filter((m) => !m.isMember);
  const missingBots = botTargets.filter((b) => !b.used);
  return {
    passes: missingChannels.length === 0 && missingBots.length === 0,
    missingChannels,
    missingBots,
  };
}

// Simple pixel font for captcha (5x7 per character)
const FONT: Record<string, number[]> = {
  "0": [0x0E,0x11,0x13,0x15,0x19,0x11,0x0E],
  "1": [0x04,0x0C,0x04,0x04,0x04,0x04,0x0E],
  "2": [0x0E,0x11,0x01,0x06,0x08,0x10,0x1F],
  "3": [0x0E,0x11,0x01,0x06,0x01,0x11,0x0E],
  "4": [0x02,0x06,0x0A,0x12,0x1F,0x02,0x02],
  "5": [0x1F,0x10,0x1E,0x01,0x01,0x11,0x0E],
  "6": [0x06,0x08,0x10,0x1E,0x11,0x11,0x0E],
  "7": [0x1F,0x01,0x02,0x04,0x08,0x08,0x08],
  "8": [0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E],
  "9": [0x0E,0x11,0x11,0x0F,0x01,0x02,0x0C],
  "A": [0x0E,0x11,0x11,0x1F,0x11,0x11,0x11],
  "B": [0x1E,0x11,0x11,0x1E,0x11,0x11,0x1E],
  "C": [0x0E,0x11,0x10,0x10,0x10,0x11,0x0E],
  "D": [0x1E,0x11,0x11,0x11,0x11,0x11,0x1E],
  "E": [0x1F,0x10,0x10,0x1E,0x10,0x10,0x1F],
  "F": [0x1F,0x10,0x10,0x1E,0x10,0x10,0x10],
  "G": [0x0E,0x11,0x10,0x17,0x11,0x11,0x0E],
  "H": [0x11,0x11,0x11,0x1F,0x11,0x11,0x11],
  "K": [0x11,0x12,0x14,0x18,0x14,0x12,0x11],
  "L": [0x10,0x10,0x10,0x10,0x10,0x10,0x1F],
  "M": [0x11,0x1B,0x15,0x11,0x11,0x11,0x11],
  "N": [0x11,0x19,0x15,0x13,0x11,0x11,0x11],
  "P": [0x1E,0x11,0x11,0x1E,0x10,0x10,0x10],
  "R": [0x1E,0x11,0x11,0x1E,0x14,0x12,0x11],
  "S": [0x0E,0x11,0x10,0x0E,0x01,0x11,0x0E],
  "T": [0x1F,0x04,0x04,0x04,0x04,0x04,0x04],
  "U": [0x11,0x11,0x11,0x11,0x11,0x11,0x0E],
  "V": [0x11,0x11,0x11,0x11,0x0A,0x0A,0x04],
  "W": [0x11,0x11,0x11,0x15,0x15,0x1B,0x11],
  "X": [0x11,0x11,0x0A,0x04,0x0A,0x11,0x11],
  "Y": [0x11,0x11,0x0A,0x04,0x04,0x04,0x04],
  "Z": [0x1F,0x01,0x02,0x04,0x08,0x10,0x1F],
};

function generateCaptchaCode(): string {
  const chars = "ABCDEFGHKNPRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function generateCaptchaBMP(code: string): any {
  const W = 200;
  const H = 80;
  const scale = 3;
  const charW = 5 * scale;
  const charH = 7 * scale;
  const totalTextW = code.length * (charW + scale);
  const offsetX = Math.floor((W - totalTextW) / 2);
  const offsetY = Math.floor((H - charH) / 2);

  // BMP: 3 bytes per pixel, rows padded to 4 bytes
  const rowSize = Math.ceil(W * 3 / 4) * 4;
  const pixelDataSize = rowSize * H;
  const fileSize = 54 + pixelDataSize;
  const bmp = new Uint8Array(fileSize);

  // BMP Header
  bmp[0] = 0x42; bmp[1] = 0x4D; // "BM"
  bmp[2] = fileSize & 0xFF; bmp[3] = (fileSize >> 8) & 0xFF;
  bmp[4] = (fileSize >> 16) & 0xFF; bmp[5] = (fileSize >> 24) & 0xFF;
  bmp[10] = 54; // pixel data offset
  // DIB Header
  bmp[14] = 40; // DIB header size
  bmp[18] = W & 0xFF; bmp[19] = (W >> 8) & 0xFF;
  bmp[22] = H & 0xFF; bmp[23] = (H >> 8) & 0xFF;
  bmp[26] = 1; // planes
  bmp[28] = 24; // bits per pixel

  // Fill with light background + noise
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = 54 + (H - 1 - y) * rowSize + x * 3;
      const noise = Math.floor(Math.random() * 30);
      bmp[idx] = 220 + noise;     // B
      bmp[idx + 1] = 225 + Math.floor(Math.random() * 20); // G
      bmp[idx + 2] = 230 + Math.floor(Math.random() * 20); // R
    }
  }

  // Add random lines for distortion
  for (let l = 0; l < 5; l++) {
    const y1 = Math.floor(Math.random() * H);
    const y2 = Math.floor(Math.random() * H);
    const r = Math.floor(Math.random() * 100);
    const g = Math.floor(Math.random() * 100);
    const b = Math.floor(Math.random() * 100);
    for (let x = 0; x < W; x++) {
      const y = Math.round(y1 + (y2 - y1) * x / W);
      if (y >= 0 && y < H) {
        const idx = 54 + (H - 1 - y) * rowSize + x * 3;
        bmp[idx] = b; bmp[idx + 1] = g; bmp[idx + 2] = r;
      }
    }
  }

  // Draw text
  for (let ci = 0; ci < code.length; ci++) {
    const ch = code[ci];
    const glyph = FONT[ch];
    if (!glyph) continue;
    const cx = offsetX + ci * (charW + scale);
    const jitterY = Math.floor(Math.random() * 6) - 3;

    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row] & (1 << (4 - col))) {
          // Draw scaled pixel
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const px = cx + col * scale + sx;
              const py = offsetY + row * scale + sy + jitterY;
              if (px >= 0 && px < W && py >= 0 && py < H) {
                const idx = 54 + (H - 1 - py) * rowSize + px * 3;
                bmp[idx] = Math.floor(Math.random() * 40);     // B
                bmp[idx + 1] = Math.floor(Math.random() * 40); // G
                bmp[idx + 2] = Math.floor(Math.random() * 40); // R
              }
            }
          }
        }
      }
    }
  }

  // Add random dots
  for (let d = 0; d < 300; d++) {
    const x = Math.floor(Math.random() * W);
    const y = Math.floor(Math.random() * H);
    const idx = 54 + (H - 1 - y) * rowSize + x * 3;
    bmp[idx] = Math.floor(Math.random() * 150);
    bmp[idx + 1] = Math.floor(Math.random() * 150);
    bmp[idx + 2] = Math.floor(Math.random() * 150);
  }

  return bmp;
}

// Base URL dérivée du secret NAME_DOMAINE (sans https:// ni www.). Fallback historique conservé.
import { siteBaseUrl } from "@/lib/server/notify-admin.server";
import { SHOP_GROUP_COMMANDS, ensureShopGroupTrusted, groupCommandName } from "@/lib/webhooks/telegram-group-trust.server";

// Auto-réparation : l'hôte réel qui reçoit les updates fait autorité. S'il
// diffère de la valeur enregistrée, on corrige `telegram_config.site_base_url`
// afin que tous les liens et redéploiements ultérieurs pointent au bon endroit.
async function loadSiteBaseUrl(supabase: any): Promise<string> {
  const base = siteBaseUrl();
  try {
    const host = base.replace(/^https?:\/\//i, "");
    const { data } = await supabase
      .from("telegram_config")
      .select("id, site_base_url")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    const stored = String(data?.site_base_url || "").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (data?.id && stored !== host) {
      await supabase.from("telegram_config").update({ site_base_url: host }).eq("id", data.id);
    }
  } catch {
    /* non bloquant */
  }
  return base;
}


// Slugs de pages personnalisées (Page Builder) chargés dynamiquement
let __customPageSlugs: Record<string, string> = {};
let __customPageSlugsAt = 0;

async function loadCustomPageSlugs(supabase: any): Promise<void> {
  if (Date.now() - __customPageSlugsAt < 60_000) return;
  try {
    const { data } = await supabase
      .from("custom_pages")
      .select("slug")
      .eq("is_published", true);
    const map: Record<string, string> = {};
    for (const row of data ?? []) {
      const slug = String((row as any).slug || "");
      if (slug) map[`{${slug}}`] = `${siteBaseUrl()}/p/${slug}`;
    }
    __customPageSlugs = map;
    __customPageSlugsAt = Date.now();
  } catch (_e) {
    // garde l'ancien cache en cas d'erreur
  }
}

function replaceUrlSlugs(url: string): string {
  const slugs: Record<string, string> = {
    ...__customPageSlugs,
    "{home}": `${siteBaseUrl()}/`,
    "{menu}": `${siteBaseUrl()}/`,
    "{cart}": `${siteBaseUrl()}/cart`,
    "{infos}": `${siteBaseUrl()}/infos`,
    "{chat}": `${siteBaseUrl()}/chat`,
    "{features}": `${siteBaseUrl()}/features`,
    "{blog}": `${siteBaseUrl()}/blog`,
    "{gifts}": `${siteBaseUrl()}/gifts`,
    "{referrals}": `${siteBaseUrl()}/referrals`,
    "{games}": `${siteBaseUrl()}/games`,
    "{jeux}": `${siteBaseUrl()}/games`,
    "{rocket}": `${siteBaseUrl()}/rocket`,
    "{gift_points}": `${siteBaseUrl()}/gifts`,
  };
  let out = url;
  for (const [tag, value] of Object.entries(slugs)) {
    out = out.split(tag).join(value);
  }
  return out;
}

/**
 * Rend une URL de bouton toujours acceptable par Telegram.
 * Un slug inconnu ou une URL cassée ne doit JAMAIS faire échouer l'envoi du
 * message : on garde le bouton, seul son lien devient inopérant (repli site).
 */
function safeButtonUrl(raw: unknown, opts: { webApp?: boolean } = {}): string {
  const base = (siteBaseUrl() || "https://telegram.org").replace(/\/+$/, "");
  const fallback = opts.webApp ? `${base}/` : `${base}/`;
  try {
    let out = replaceUrlSlugs(String(raw ?? "")).trim();
    // Supprime les tags {slug} non résolus
    out = out.replace(/\{[a-z0-9_-]+\}/gi, "").trim();
    if (!out) return fallback;
    if (out.startsWith("/")) out = `${base}${out}`;
    if (!opts.webApp && /^tg:\/\//i.test(out)) return out;
    if (!/^https?:\/\//i.test(out)) return fallback;
    const u = new URL(out);
    if (!u.hostname || !u.hostname.includes(".")) return fallback;
    // Telegram exige https pour les Mini Apps
    if (opts.webApp && u.protocol !== "https:") return fallback;
    return u.toString();
  } catch {
    return fallback;
  }
}

/** Détecte une erreur Telegram provoquée par le clavier inline. */
const BUTTON_STYLE_ALIASES: Record<string, string> = {
  primary: "primary", blue: "primary", bleu: "primary",
  success: "success", green: "success", vert: "success",
  danger: "danger", red: "danger", rouge: "danger",
};

/** 4.107.1 — reprend la couleur et l'émoji premium enregistrés sur le bouton. */
function applyButtonStyle(cell: any, b: any): any {
  const raw = String(b?.style ?? b?.color ?? "").toLowerCase().trim();
  const style = BUTTON_STYLE_ALIASES[raw];
  if (style) cell.style = style;
  const emoji = String(b?.icon_custom_emoji_id ?? b?.emoji_id ?? b?.custom_emoji_id ?? "").match(/\d{5,}/)?.[0];
  if (emoji) cell.icon_custom_emoji_id = emoji;
  return cell;
}

function stripButtonStyles(markup: any): any {
  if (!markup?.inline_keyboard) return markup;
  return {
    ...markup,
    inline_keyboard: markup.inline_keyboard.map((row: any[]) =>
      row.map(({ style: _s, icon_custom_emoji_id: _e, ...rest }: any) => rest)),
  };
}

function isKeyboardError(responseText: string): boolean {
  return /BUTTON_URL_INVALID|WEBAPP_URL_INVALID|BUTTON_TYPE_INVALID|reply\s*markup|inline keyboard/i.test(
    responseText || "",
  );
}

/**
 * Envoi tolérant : si Telegram refuse le clavier, on renvoie le message sans
 * clavier afin que l'utilisateur reçoive au moins le texte.
 */
async function sendTelegramWithKeyboardFallback(
  tgBase: string,
  method: "sendMessage" | "sendPhoto",
  body: Record<string, unknown>,
): Promise<string> {
  const post = async (payload: Record<string, unknown>) => {
    const res = await fetch(`${tgBase}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  };

  let r = await post(body);
  const hasStyles = JSON.stringify(body.reply_markup ?? "").match(/"(style|icon_custom_emoji_id)"/);
  if (!r.ok && hasStyles && r.status === 400) {
    console.warn(`[telegram] ${method} refusé avec couleurs/émojis, réessai sans:`, r.text);
    body = { ...body, reply_markup: stripButtonStyles(body.reply_markup) };
    r = await post(body);
  }
  if (!r.ok && body.reply_markup && isKeyboardError(r.text)) {
    console.warn(`[telegram] ${method} refusé à cause du clavier, réessai sans boutons:`, r.text);
    const { reply_markup: _drop, ...rest } = body;
    r = await post(rest);
  }
  console.log(`[telegram] ${method}:`, r.status, r.text);
  return r.text;
}



// Audit F14 : les noms choisis par l'utilisateur sont échappés (messages envoyés en HTML).
function htmlSafe(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function replaceTemplateTags(text: string, from: any): string {
  const first = htmlSafe(from.first_name || "");
  const last = htmlSafe(from.last_name || "");
  const uname = from.username ? `@${htmlSafe(from.username)}` : first;
  return text
    .replace(/\{first_name\}/g, () => first)
    .replace(/\{last_name\}/g, () => last)
    .replace(/\{username\}/g, () => uname)
    .replace(/\{user_id\}/g, () => String(Number(from.id) || ""))
    .replace(/\{language\}/g, () => htmlSafe(from.language_code || ""));
}

// Archive a Telegram message (text + media metadata + media file if any) — encrypted
async function archiveMessage(supabase: any, message: any, botToken: string | null = null): Promise<void> {
  const chatId = message.chat.id;
  const messageId = message.message_id;
  const date = message.date ? new Date(message.date * 1000).toISOString() : new Date().toISOString();
  const from = message.from || message.sender_chat || {};
  const senderName = [from.first_name, from.last_name].filter(Boolean).join(" ")
    || from.title
    || (from.username ? `@${from.username}` : "")
    || "Anonyme";

  // Determine type + file_id
  let messageType = "text";
  let fileId: string | null = null;
  let fileName: string | null = null;
  let mimeType: string | null = null;

  if (message.photo?.length) {
    messageType = "photo";
    fileId = message.photo[message.photo.length - 1].file_id; // largest
  } else if (message.video) {
    messageType = "video";
    fileId = message.video.file_id;
    fileName = message.video.file_name || null;
    mimeType = message.video.mime_type || null;
  } else if (message.document) {
    messageType = "document";
    fileId = message.document.file_id;
    fileName = message.document.file_name || null;
    mimeType = message.document.mime_type || null;
  } else if (message.audio) {
    messageType = "audio";
    fileId = message.audio.file_id;
    fileName = message.audio.file_name || null;
    mimeType = message.audio.mime_type || null;
  } else if (message.voice) {
    messageType = "voice";
    fileId = message.voice.file_id;
    mimeType = message.voice.mime_type || null;
  } else if (message.sticker) {
    messageType = "sticker";
    fileId = message.sticker.file_id;
  }

  const payload = {
    text: message.text || null,
    caption: message.caption || null,
    entities: message.entities || null,
    caption_entities: message.caption_entities || null,
    sender_name: senderName,
    file_name: fileName,
    mime_type: mimeType,
  };
  const encryptedPayload = await encrypt(JSON.stringify(payload));

  let encryptedMediaPath: string | null = null;

  // Download + encrypt + upload media if present
  if (fileId) {
    try {
      let tk: string | null = botToken;
      if (!tk) {
        const enc = await resolveBotTokenEncrypted(supabase, null);
        if (enc) tk = await decrypt(enc);
      }
      if (tk) {
        const fileRes = await fetch(`https://api.telegram.org/bot${tk}/getFile`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file_id: fileId }),
        });
        const fileData = await fileRes.json();
        if (fileData.ok && fileData.result?.file_path) {
          const dl = await fetch(`https://api.telegram.org/file/bot${tk}/${fileData.result.file_path}`);
          if (dl.ok) {
            const bytes = new Uint8Array(await dl.arrayBuffer());
            // Encrypt the bytes with AES-GCM
            const key = await getKey();
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes);
            const combined = new Uint8Array(iv.length + new Uint8Array(cipher).length);
            combined.set(iv);
            combined.set(new Uint8Array(cipher), iv.length);
            const path = `${chatId}/${messageId}-${crypto.randomUUID()}.bin`;
            const { error: upErr } = await supabase.storage
              .from("telegram-archives")
              .upload(path, combined, { contentType: "application/octet-stream", upsert: false });
            if (!upErr) {
              encryptedMediaPath = path;
            } else {
              console.error("Storage upload error:", upErr);
            }
          }
        }
      }
    } catch (e) {
      console.error("Media archive error:", e);
    }
  }

  await supabase.from("telegram_archived_messages").upsert({
    chat_id: chatId,
    telegram_message_id: messageId,
    message_type: messageType,
    encrypted_payload: encryptedPayload,
    encrypted_media_path: encryptedMediaPath,
    original_date: date,
  }, { onConflict: "chat_id,telegram_message_id" });

  // Background cleanup: scan a small batch of older messages and remove those deleted from Telegram
  cleanupDeletedMessages(supabase, chatId, botToken).catch((e) => console.error("Cleanup error:", e));
}

// Detect & remove archived messages that no longer exist on Telegram.
// Strategy: call editMessageReplyMarkup on a batch of messages.
//   - "message to edit not found" / "MESSAGE_ID_INVALID" → message deleted → remove from archive
//   - "message can't be edited" / "MESSAGE_NOT_MODIFIED" / OK → message still exists → keep
async function cleanupDeletedMessages(supabase: any, chatId: number, botToken: string | null = null): Promise<void> {
  let tk: string | null = botToken;
  if (!tk) {
    const enc = await resolveBotTokenEncrypted(supabase, null);
    if (!enc) return;
    tk = await decrypt(enc);
  }

  // Pick a small batch (oldest first to rotate through everything over time)
  const BATCH = 8;
  const { data: rows } = await supabase
    .from("telegram_archived_messages")
    .select("id, telegram_message_id, encrypted_media_path")
    .eq("chat_id", chatId)
    .order("original_date", { ascending: true })
    .limit(BATCH);

  if (!rows?.length) return;

  const toDelete: { id: string; media_path: string | null }[] = [];

  for (const row of rows) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${tk}/editMessageReplyMarkup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          message_id: row.telegram_message_id,
          reply_markup: { inline_keyboard: [] },
        }),
      });
      const data = await res.json();
      if (data.ok) continue; // exists (edit succeeded — unlikely for non-bot messages but ok)

      const desc = String(data.description || "").toLowerCase();
      // Definitive "deleted" signals
      const isDeleted =
        desc.includes("message to edit not found") ||
        desc.includes("message_id_invalid") ||
        desc.includes("message id is invalid") ||
        desc.includes("message to be edited not found");

      if (isDeleted) {
        toDelete.push({ id: row.id, media_path: row.encrypted_media_path });
      }
      // Otherwise (e.g. "message can't be edited", "not modified", chat blocked): keep
    } catch (e) {
      console.error("Cleanup probe error:", e);
    }
  }

  if (toDelete.length === 0) return;

  // Remove encrypted media files from storage
  const mediaPaths = toDelete.map((d) => d.media_path).filter((p): p is string => !!p);
  if (mediaPaths.length > 0) {
    await supabase.storage.from("telegram-archives").remove(mediaPaths);
  }

  // Delete archive rows
  const ids = toDelete.map((d) => d.id);
  await supabase.from("telegram_archived_messages").delete().in("id", ids);

  console.log(`Cleanup: removed ${toDelete.length} deleted message(s) from chat ${chatId}`);
}

// Bot qui a livré la mise à jour (validé par son secret), propre à CHAQUE requête.
// 4.147.0 : n'est plus une variable du module — deux mises à jour simultanées (bot principal
// et bot de secours, ex. /start dans les deux à la suite) se mélangeaient entre deux await.
// otherBot : bots Support / Annonces (autres conversations) → leurs messages ne sont jamais
// inscrits dans la liste de nettoyage du bot principal ou de secours.
const requestBot = new AsyncLocalStorage<{ backup: boolean; otherBot?: boolean }>();
function isOtherBot(): boolean {
  return requestBot.getStore()?.otherBot === true;
}
function isBackupReq(): boolean {
  return requestBot.getStore()?.backup ?? false;
}
function currentBotKind(): "main" | "backup" {
  return isBackupReq() ? "backup" : "main";
}

let __chatMemberCheckedAt = 0;
/** 4.125.0 — réenregistre le webhook principal si `chat_member` n'y figure pas (max 1×/h par instance). */
async function ensureChatMemberUpdates(sb: any, req: Request, secret: string): Promise<void> {
  if (Date.now() - __chatMemberCheckedAt < 3_600_000) return;
  __chatMemberCheckedAt = Date.now();
  const enc = await resolveBotTokenEncrypted(sb, req);
  if (!enc) return;
  const base = `https://api.telegram.org/bot${await decrypt(enc)}`;
  const info = await fetch(`${base}/getWebhookInfo`).then((r) => r.json()).catch(() => null);
  const res = info?.result;
  if (!res?.url) return;
  const cur: string[] = Array.isArray(res.allowed_updates) ? res.allowed_updates : [];
  if (cur.includes("chat_member")) return;
  // Liste vide = défaut Telegram, qui exclut chat_member : on repart de la liste complète.
  const baseList = cur.length ? cur : ["message", "edited_message", "channel_post", "callback_query", "my_chat_member", "pre_checkout_query"];
  const updates = Array.from(new Set([...baseList, "message", "chat_member", "my_chat_member"]));
  await fetch(`${base}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: res.url, secret_token: secret, allowed_updates: updates }),
  }).catch(() => null);
  console.log("[group-welcome] webhook réenregistré avec chat_member");
}

export async function handleTelegramWebhook(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return new Response("OK", { status: 200 });
  }

  // Authenticate Telegram: the secret_token registered with setWebhook is
  // echoed back as a header on every update. Chaque bot possède SON secret
  // (kit 4.56.x) ; les anciens secrets restent acceptés pour compatibilité.
  const incomingSecret = req.headers.get("x-telegram-bot-api-secret-token") || "";
  // 4.118.0 — Bot Annonces : traitement minimal et isolé.
  try {
    if (new URL(req.url).searchParams.get("bot") === "announcements") {
      return await handleAnnouncementsWebhook(req, incomingSecret);
    }
  } catch {
    /* url non parsable */
  }
  let queryBot: "main" | "backup" = "main";
  try {
    const q = new URL(req.url).searchParams.get("bot");
    if (q === "backup") queryBot = "backup";
  } catch {
    /* url non parsable : on reste sur main */
  }

  const perBotSecret = await deriveBotWebhookSecret(queryBot);
  const mainSecret = await deriveWebhookSecret();
  const backupSecret = await deriveWebhookSecret("backup");
  let backupReq: boolean;
  if (timingSafeEqual(incomingSecret, perBotSecret)) {
    backupReq = queryBot === "backup";
  } else if (timingSafeEqual(incomingSecret, mainSecret)) {
    backupReq = false;
  } else if (timingSafeEqual(incomingSecret, backupSecret)) {
    backupReq = true;
  } else {
    console.warn("Telegram webhook: invalid or missing secret_token header");
    return new Response("Unauthorized", { status: 401 });
  }
  return requestBot.run({ backup: backupReq }, () => handleVerifiedUpdate(req, perBotSecret));
}

async function handleVerifiedUpdate(req: Request, perBotSecret: string): Promise<Response> {
  try {
    const update = await req.json();
    console.log("Webhook received update:", (update as any)?.update_id ?? null);

    const supabaseForGroups = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!
    );
    await loadSiteBaseUrl(supabaseForGroups);
    await loadCustomPageSlugs(supabaseForGroups);


    // Dons en étoiles (kit 4.102.0) : validation de la facture, bot principal uniquement.
    if (update?.pre_checkout_query) {
      const sbPc = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
      const pcEnc = await resolveBotTokenEncrypted(sbPc, req);
      if (pcEnc) {
        const pcBase = `https://api.telegram.org/bot${await decrypt(pcEnc)}`;
        if (isBackupReq()) {
          await tgFetch(pcBase, "answerPreCheckoutQuery", { pre_checkout_query_id: update.pre_checkout_query.id, ok: false, error_message: "Indisponible." });
        } else {
          await Donations.handlePreCheckout(sbPc, pcBase, update.pre_checkout_query);
        }
      }
      return new Response("OK", { status: 200 });
    }

    // Handle callback_query (inline button presses) - used for "Verify subscription"
    if (update?.callback_query) {
      const cq = update.callback_query;
      const data = cq.data || "";
      const cbChatId = cq.message?.chat?.id;
      const cbFrom = cq.from || {};

      const supabaseCb = createClient<any>(
        process.env["SUPABASE_URL"]!,
        process.env["SUPABASE_SERVICE_ROLE_KEY"]!
      );

      const cbTokenEnc = await resolveBotTokenEncrypted(supabaseCb, req);
      const cbIsBackup = isBackupReq();

      if (cbTokenEnc && cbChatId) {
        const tk = await decrypt(cbTokenEnc);
        const tgB = `https://api.telegram.org/bot${tk}`;

        if (!cbIsBackup && data === "don:cancel") {
          // Annuler le don : renvoie /start puis efface toute la conversation précédente.
          await fetch(`${tgB}/answerCallbackQuery`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ callback_query_id: cq.id }),
          }).catch(() => null);
          // Repère : un message temporaire donne l'id le plus récent de la conversation
          // (y compris les messages postérieurs au bouton), puis il est supprimé avec les autres.
          let lastId = Number(cq.message?.message_id || 0);
          try {
            const mr = await fetch(`${tgB}/sendMessage`, {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ chat_id: cbChatId, text: "…", disable_notification: true }),
            }).then((r) => r.json()).catch(() => null);
            const mid = Number(mr?.result?.message_id || 0);
            if (mid > lastId) lastId = mid;
          } catch { /* ignore */ }
          await supabaseCb.from("telegram_interactions").update({ donation_awaiting_amount_at: null }).eq("chat_id", cbChatId);
          try {
            await loadSiteBaseUrl(supabaseCb);
            await loadCustomPageSlugs(supabaseCb).catch(() => {});
            const { data: w } = await supabaseCb.from("telegram_welcome").select("*").eq("id", 1).maybeSingle();
            await sendWelcomeMessage(tgB, cbChatId, cq.from, w, false, false);
          } catch (e) {
            console.error("[donations] cancel welcome failed:", e);
          }
          if (lastId > 0) {
            // Suppression groupée (deleteMessages, 100 ids/appel), des plus récents vers les plus anciens,
            // pour rester sous la limite de requêtes du serveur.
            for (let hi = lastId; hi > 0 && hi > lastId - 1500; hi -= 100) {
              const ids: number[] = [];
              for (let m = hi; m > Math.max(0, hi - 100); m--) ids.push(m);
              await fetch(`${tgB}/deleteMessages`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: cbChatId, message_ids: ids }),
              }).catch(() => null);
            }
          }
          return new Response("OK", { status: 200 });
        }

        if (!cbIsBackup && data.startsWith("don:")) {
          await Donations.handleDonationCallback(supabaseCb, tgB, cq);
          return new Response("OK", { status: 200 });
        }

        if (data === "verify_subscription") {
          const { data: w } = await supabaseCb
            .from("telegram_welcome")
            .select("*")
            .eq("id", 1)
            .maybeSingle();

          // Per-bot toggle: each bot can opt-out
          const subscriptionAllowedForBot = cbIsBackup
            ? (w?.backup_subscription_enabled ?? true)
            : (w?.main_subscription_enabled ?? true);

          const targets = buildSubscriptionTargets(w);
          const botTargetsRaw = subscriptionBotTargets(w);

          if ((targets.length === 0 && botTargetsRaw.length === 0) || !subscriptionAllowedForBot) {
            await fetch(`${tgB}/answerCallbackQuery`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ callback_query_id: cq.id, text: "Configuration manquante." }),
            });
            return new Response("OK", { status: 200 });
          }

          const telegramBases = await getTelegramBases(supabaseCb, tgB);
          const memberships = await checkChannelMemberships(telegramBases, targets, cbFrom.id);

          // Resolve bot targets and check usage
          const botTargets = await resolveBotTargets(supabaseCb, botTargetsRaw, cbFrom.id);
          const { passes, missingChannels, missingBots } = evaluateSubscriptionStatus(memberships, botTargets);

          if (passes) {
            // Persist validations for all members
            for (const m of memberships.filter((x) => x.isMember)) {
              await supabaseCb.from("telegram_subscription_validations").upsert(
                { chat_id: cbChatId, target_chat_id: m.target.chat_id, validated_at: new Date().toISOString() },
                { onConflict: "chat_id,target_chat_id" }
              );
            }

            // Delete the invitation message
            try {
              await fetch(`${tgB}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: cbChatId, message_id: cq.message.message_id }),
              });
            } catch { /* ignore */ }

            await fetch(`${tgB}/answerCallbackQuery`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ callback_query_id: cq.id, text: "✅ Abonnement vérifié !" }),
            });

            // Send confirmation message (always sent when verification succeeds)
            const successMsg = replaceTemplateTags(
              w?.subscription_success_message || "✅ Parfait ! Vous avez bien rejoint tous les canaux et bots requis. Bienvenue !",
              cbFrom
            );
            if (successMsg.trim()) {
              // Build "BOT PRINCIPAL" button if main bot username is configured
              const { data: cfgUname } = await supabaseCb
                .from("telegram_config")
                .select("bot_username")
                .eq("id", 1)
                .maybeSingle();
              const mainUname = (cfgUname?.bot_username || "").replace(/^@/, "");
              const successBody: Record<string, unknown> = {
                chat_id: cbChatId,
                text: successMsg,
                parse_mode: "HTML",
              };
              if (mainUname) {
                successBody.reply_markup = {
                  inline_keyboard: [[{ text: "🤖 BOT PRINCIPAL", url: `https://t.me/${mainUname}` }]],
                };
              }
              const successRes = await fetch(`${tgB}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(successBody),
              });
              await rememberBotSentMessage(cbChatId, await successRes.text(), "subscription_success");
            }

            // Send welcome (respect per-bot welcome toggle) - skip entirely if disabled
            const welcomeAllowedForCbBot = cbIsBackup ? (w?.backup_welcome_enabled ?? true) : true;
            if (welcomeAllowedForCbBot) {
              await sendWelcomeMessage(tgB, cbChatId, cbFrom, w, cbIsBackup, false);
            }
          } else {
            const missingChanNames = missingChannels.map((m) => m.target.title || `#${m.target.chat_id}`);
            const missingBotNames = missingBots.map((b) => b.button_label?.trim() || botKeyLabel(b.kind));
            const allMissingNames = [...missingChanNames, ...missingBotNames].join(", ");
            const baseMsg = w?.subscription_failed_message || "❌ Vous n'avez pas encore rejoint.";
            await fetch(`${tgB}/answerCallbackQuery`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                callback_query_id: cq.id,
                text: allMissingNames ? `${baseMsg}\nManquant : ${allMissingNames}` : baseMsg,
                show_alert: true,
              }),
            });
          }
        } else if (data === "review_start" || data === "review_back_product" || data.startsWith("review_page:")) {
          const page = data.startsWith("review_page:") ? Math.max(0, parseInt(data.split(":")[1] || "0", 10)) : 0;
          const products = await loadReviewableProducts(supabaseCb);
          if (products.length === 0) {
            await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id, text: "Aucun produit disponible.", show_alert: true });
            return new Response("OK", { status: 200 });
          }
          const markup = buildProductPickerMarkup(products, page);
          // Edit existing message if possible, else send new
          const editRes = await tgFetch(tgB, "editMessageText", {
            chat_id: cbChatId,
            message_id: cq.message.message_id,
            text: "📝 <b>Déposer un avis</b>\n\nSélectionnez le produit concerné :",
            parse_mode: "HTML",
            reply_markup: markup,
          });
          let msgId = cq.message.message_id;
          if (!editRes?.ok) {
            const sent = await tgFetch(tgB, "sendMessage", {
              chat_id: cbChatId,
              text: "📝 <b>Déposer un avis</b>\n\nSélectionnez le produit concerné :",
              parse_mode: "HTML",
              reply_markup: markup,
            });
            msgId = sent?.result?.message_id || msgId;
          }
          await supabaseCb.from("telegram_review_sessions").upsert({
            chat_id: cbChatId,
            step: "select_product",
            product_id: null,
            rating: null,
            page,
            message_id: msgId,
            expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: "chat_id" });
          await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id });
        } else if (data.startsWith("review_pick:")) {
          const productId = data.split(":")[1];
          const { data: prod } = await supabaseCb.from("products").select("id, name").eq("id", productId).maybeSingle();
          if (!prod) {
            await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id, text: "Produit introuvable.", show_alert: true });
            return new Response("OK", { status: 200 });
          }
          const productName = await decryptAES(prod.name || "");
          await supabaseCb.from("telegram_review_sessions").upsert({
            chat_id: cbChatId,
            step: "select_rating",
            product_id: productId,
            rating: null,
            message_id: cq.message.message_id,
            expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: "chat_id" });
          await tgFetch(tgB, "editMessageText", {
            chat_id: cbChatId,
            message_id: cq.message.message_id,
            text: `📝 <b>Déposer un avis</b>\n\nProduit : <b>${productName}</b>\n\nQuelle note donnez-vous ?`,
            parse_mode: "HTML",
            reply_markup: buildRatingMarkup(),
          });
          await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id });
        } else if (data.startsWith("review_rate:")) {
          const rating = Math.max(1, Math.min(5, parseInt(data.split(":")[1] || "0", 10)));
          const { data: sess } = await supabaseCb.from("telegram_review_sessions").select("product_id").eq("chat_id", cbChatId).maybeSingle();
          if (!sess?.product_id) {
            await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id, text: "Session expirée.", show_alert: true });
            return new Response("OK", { status: 200 });
          }
          await supabaseCb.from("telegram_review_sessions").update({
            step: "enter_comment",
            rating,
            expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          }).eq("chat_id", cbChatId);
          await tgFetch(tgB, "editMessageText", {
            chat_id: cbChatId,
            message_id: cq.message.message_id,
            text: `📝 <b>Déposer un avis</b>\n\nNote : ${"⭐".repeat(rating)}\n\n✍️ Envoyez maintenant votre commentaire en réponse à ce message (ou tapez <code>/skip</code> pour publier sans commentaire, <code>/cancel</code> pour annuler).`,
            parse_mode: "HTML",
          });
          await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id });
        } else if (data === "review_cancel") {
          await supabaseCb.from("telegram_review_sessions").delete().eq("chat_id", cbChatId);
          await tgFetch(tgB, "editMessageText", {
            chat_id: cbChatId,
            message_id: cq.message.message_id,
            text: "✖️ Dépôt d'avis annulé.",
          });
          await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id });
        } else if (data === "review_noop") {
          await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id });
        } else if (data.startsWith("invite_create:")) {
          // Obsolète : remplacé par le bouton web_app /tg-invite. On répond simplement.
          await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id, text: "Bouton mis à jour, ré-ouvre le message d'accueil." });
        } else if (data === "get_referral_link") {
          // Send the user's personal referral link (works even for non-registered users)
          try {
            // Ensure the interaction row exists (and thus has a referral_code via trigger)
            const { data: existingRow } = await supabaseCb
              .from("telegram_interactions")
              .select("referral_code")
              .eq("chat_id", cbChatId)
              .maybeSingle();
            let code = (existingRow as any)?.referral_code as string | null;
            if (!code) {
              await supabaseCb.from("telegram_interactions").insert({ chat_id: cbChatId });
              const { data: r } = await supabaseCb
                .from("telegram_interactions")
                .select("referral_code")
                .eq("chat_id", cbChatId)
                .maybeSingle();
              code = (r as any)?.referral_code || null;
            }
            const { data: cfg } = await supabaseCb
              .from("telegram_config")
              .select("bot_username")
              .eq("id", 1)
              .maybeSingle();
            const botUname = (cfg?.bot_username || "").replace(/^@/, "");
            if (!code || !botUname) {
              await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id, text: "Indisponible pour le moment.", show_alert: true });
            } else {
              // Count current referrals (both telegram + linked app)
              const { count: tgCount } = await supabaseCb
                .from("telegram_interactions")
                .select("chat_id", { count: "exact", head: true })
                .eq("referred_by_chat_id", cbChatId);
              const { data: linkedUser } = await supabaseCb
                .from("app_users")
                .select("id")
                .eq("telegram_id", cbChatId)
                .maybeSingle();
              let appCount = 0;
              if (linkedUser?.id) {
                const { count } = await supabaseCb
                  .from("telegram_interactions")
                  .select("chat_id", { count: "exact", head: true })
                  .eq("referred_by_user_id", linkedUser.id);
                appCount = count ?? 0;
              }
              const link = `https://t.me/${botUname}?start=${code}`;
              const total = (tgCount ?? 0) + appCount;
              const msg =
                `🎁 <b>Votre lien de parrainage personnel</b>\n\n` +
                `🔗 <code>${link}</code>\n\n` +
                `👥 Parrainés à ce jour : <b>${total}</b>\n\n` +
                `Partagez ce lien : chaque personne qui démarre le bot via votre lien sera comptée comme votre filleul.\n` +
                `💡 Liez votre compte Telegram à votre compte plugs market pour cumuler vos parrainages dans l'application.`;
              await tgFetch(tgB, "sendMessage", {
                chat_id: cbChatId,
                text: msg,
                parse_mode: "HTML",
                disable_web_page_preview: true,
              });
              await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id });
            }
          } catch (e) {
            console.error("get_referral_link error:", e);
            await tgFetch(tgB, "answerCallbackQuery", { callback_query_id: cq.id, text: "Erreur.", show_alert: true });
          }
        } else {
          await fetch(`${tgB}/answerCallbackQuery`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ callback_query_id: cq.id }),
          });
        }
      }
      return new Response("OK", { status: 200 });
    }

    // Handle my_chat_member updates (bot added/removed from groups/channels)
    if (update?.my_chat_member) {
      const mcm = update.my_chat_member;
      const chat = mcm.chat;
      const newStatus = mcm.new_chat_member?.status || "left";
      
      if (chat.type === "group" || chat.type === "supergroup" || chat.type === "channel") {
        if (newStatus === "member" || newStatus === "administrator") {
          await supabaseForGroups
            .from("telegram_groups")
            .upsert({
              chat_id: chat.id,
              chat_type: chat.type,
              title: chat.title || null,
              username: chat.username || null,
              bot_status: newStatus,
              last_seen_at: new Date().toISOString(),
              left_at: null,
            }, { onConflict: "chat_id" });
        } else if (newStatus === "left" || newStatus === "kicked") {
          await supabaseForGroups
            .from("telegram_groups")
            .upsert({
              chat_id: chat.id,
              chat_type: chat.type,
              title: chat.title || null,
              username: chat.username || null,
              bot_status: newStatus,
              last_seen_at: new Date().toISOString(),
              left_at: new Date().toISOString(),
            }, { onConflict: "chat_id" });
        }
      }
      return new Response("OK", { status: 200 });
    }

    // 4.124.0 — arrivée d'un membre via chat_member (lien d'invitation, entrée masquée)
    if (update?.chat_member) {
      const cm = update.chat_member;
      const ctype = cm?.chat?.type;
      if (ctype === "group" || ctype === "supergroup") {
        try {
          const { isChatMemberJoin, sendGroupWelcome } = await import("@/lib/webhooks/telegram-group-moderation.server");
          if (isChatMemberJoin(cm) && !cm.new_chat_member?.user?.is_bot) {
            const enc = await resolveBotTokenEncrypted(supabaseForGroups, req);
            const modToken = enc ? await decrypt(enc) : null;
            if (modToken) {
              await sendGroupWelcome(supabaseForGroups, cm.chat, cm.new_chat_member.user, {
                botToken: modToken,
                baseUrl: siteBaseUrl(),
              });
            }
          }
        } catch (e) {
          console.error("group welcome (chat_member) failed", e);
        }
      }
      return new Response("OK", { status: 200 });
    }

    // Support both regular messages and channel posts
    const message = update?.message || update?.channel_post;
    const isChannelPost = !!update?.channel_post;

    if (!message) {
      console.log("No message in update, ignoring");
      return new Response("OK", { status: 200 });
    }

    const chatId = message.chat.id;
    let text = message.text || "";
    const from = message.from || message.sender_chat || {};

    // Group/supergroup/channel handling: track + archive (if enabled), then return
    if (message.chat.type === "group" || message.chat.type === "supergroup" || message.chat.type === "channel") {
      await supabaseForGroups
        .from("telegram_groups")
        .upsert({
          chat_id: chatId,
          chat_type: message.chat.type,
          title: message.chat.title || null,
          username: message.chat.username || null,
          bot_status: "member",
          last_seen_at: new Date().toISOString(),
          left_at: null,
        }, { onConflict: "chat_id" });

      // 4.125.0 — groupe passé en supergroupe : on reporte réglages et identifiant
      if (message.migrate_to_chat_id) {
        try {
          const newId = Number(message.migrate_to_chat_id);
          const { data: oldRow } = await supabaseForGroups.from("telegram_groups").select("*").eq("chat_id", chatId).maybeSingle();
          if (oldRow && newId) {
            const { data: exists } = await supabaseForGroups.from("telegram_groups").select("chat_id").eq("chat_id", newId).maybeSingle();
            const { chat_id: _o, id: _i, ...rest } = oldRow as any;
            if (exists) {
              await supabaseForGroups.from("telegram_groups").update({
                moderation_settings: rest.moderation_settings,
                allowed_command_users: rest.allowed_command_users,
                chat_type: "supergroup",
                // 4.150.0 : l'approbation de la boutique suit le groupe devenu supergroupe.
                ...(rest.shop_approved === true ? { shop_approved: true } : {}),
              }).eq("chat_id", newId);
            } else {
              await supabaseForGroups.from("telegram_groups").insert({ ...rest, chat_id: newId, chat_type: "supergroup" });
            }
            await supabaseForGroups.from("telegram_groups").update({ bot_status: "left", left_at: new Date().toISOString() }).eq("chat_id", chatId);
          }
        } catch (e) { console.error("group migrate failed", e); }
        return new Response("OK", { status: 200 });
      }

      // 4.125.0 — auto-réparation : le webhook principal doit écouter chat_member
      if (!isBackupReq() && (message.chat.type === "group" || message.chat.type === "supergroup")) {
        try { await ensureChatMemberUpdates(supabaseForGroups, req, perBotSecret); } catch (e) { console.error("ensure chat_member failed", e); }
      }

      // Modération de groupe (bienvenue, nettoyage des messages de service, filtres)
      if (message.chat.type === "group" || message.chat.type === "supergroup") {
        try {
          const enc = await resolveBotTokenEncrypted(supabaseForGroups, req);
          const modToken = enc ? await decrypt(enc) : null;
          if (modToken) {
            const { applyGroupModeration } = await import("@/lib/webhooks/telegram-group-moderation.server");
            const removed = await applyGroupModeration(supabaseForGroups, message, {
              botToken: modToken,
              baseUrl: siteBaseUrl(),
            });
            if (removed) return new Response("OK", { status: 200 });
          }
        } catch (e) {
          console.error("group moderation failed", e);
        }
      }



      // Suivi des messages de groupe (permet !purge d'un membre et le nettoyage lors d'un ban)
      try {
        const senderId = Number(message.from?.id || 0);
        if (senderId && (message.chat.type === "group" || message.chat.type === "supergroup")) {
          await supabaseForGroups.from("telegram_group_messages").upsert({
            chat_id: chatId,
            user_id: senderId,
            message_id: Number(message.message_id),
            sent_at: message.date ? new Date(message.date * 1000).toISOString() : new Date().toISOString(),
          }, { onConflict: "chat_id,message_id" });
        }
      } catch (e) {
        console.error("group msg track failed", e);
      }

      // Commandes qui touchent à la boutique : seulement dans un groupe approuvé (audit F2/F4/F8/F12).
      {
        const gcmd = groupCommandName(message.text || message.caption || "");
        if (gcmd && SHOP_GROUP_COMMANDS.has(gcmd)) {
          const senderId = Number(message.from?.id || 0);
          const trusted = await ensureShopGroupTrusted(supabaseForGroups, Number(chatId), senderId);
          if (!trusted) {
            console.log("[group-trust] commande refusée dans un groupe non approuvé", JSON.stringify({ chatId, cmd: gcmd }));
            return new Response("OK", { status: 200 });
          }
        }
      }

      // Commande admin !giftpoints <valeur> : cadeau de points à récupérer
      if (/^!giftpoints(@[\w_]+)?\b/i.test(text.trim())) {
        try {
          let enabled = true;
          try {
            const { data: grp } = await supabaseForGroups
              .from("telegram_groups")
              .select("enabled_chat_commands")
              .eq("chat_id", chatId)
              .maybeSingle();
            enabled = (grp?.enabled_chat_commands as any)?.giftpoints !== false;
          } catch { /* défaut : activé */ }
          if (enabled) {
            const enc = await resolveBotTokenEncrypted(supabaseForGroups, req);
            const tk = enc ? await decrypt(enc) : null;
            if (tk) await handleGiftPointsCommand(supabaseForGroups, message, tk);
          }
        } catch (e) {
          console.error("giftpoints error:", e);
        }
        return new Response("OK", { status: 200 });
      }

      // Commandes de modération (!ban, !mute, !purge, …)
      try {
        const rawCmd = (message.text || message.caption || "").trim();
        if (/^![a-zA-Z]+/.test(rawCmd)) {
          const enc = await resolveBotTokenEncrypted(supabaseForGroups, req);
          const tk = enc ? await decrypt(enc) : null;
          if (tk) {
            const { handleAdminChatCommand } = await import("./telegram-commands.server");
            const { data: botCfg } = await supabaseForGroups
              .from("telegram_config")
              .select("bot_token_encrypted, backup_bot_token_encrypted")
              .eq("id", 1)
              .maybeSingle();
            let mainTk: string | null = null;
            let backupTk: string | null = null;
            try { if (botCfg?.bot_token_encrypted) mainTk = await decrypt(botCfg.bot_token_encrypted); } catch { /* ignore */ }
            try { if (botCfg?.backup_bot_token_encrypted) backupTk = await decrypt(botCfg.backup_bot_token_encrypted); } catch { /* ignore */ }
            const handled = await handleAdminChatCommand(supabaseForGroups, message, {
              active: tk,
              main: mainTk,
              backup: backupTk,
            });
            if (handled) return new Response("OK", { status: 200 });
          }
        }
      } catch (e) {
        console.error("admin chat command error:", e);
      }



      // Check if archiving is enabled for this chat
      try {
        const { data: archiveCfg } = await supabaseForGroups
          .from("telegram_chat_archives")
          .select("is_enabled")
          .eq("chat_id", chatId)
          .maybeSingle();

        if (archiveCfg?.is_enabled) {
          const enc = await resolveBotTokenEncrypted(supabaseForGroups, req);
          const tk = enc ? await decrypt(enc) : null;
          await archiveMessage(supabaseForGroups, message, tk);
        }
      } catch (e) {
        console.error("Archive error:", e);
      }

      return new Response("OK", { status: 200 });
    }

    const supabase = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!
    );

    // Get bot token (primary or backup depending on which bot delivered the update)
    const tokenEnc = await resolveBotTokenEncrypted(supabase, req);
    const botSource = currentBotKind();

    if (!tokenEnc) {
      console.log("No bot token found in config");
      return new Response("OK", { status: 200 });
    }

    const botToken = await decrypt(tokenEnc);
    const tgBase = `https://api.telegram.org/bot${botToken}`;

    // 4.149.0 — commandes renommées dans le panel (bouton de menu et commandes) : ramenées à la
    // commande intégrée avant traitement ; les anciens noms restent compris.
    if (botSource === "main" && message.chat?.type === "private" && text.startsWith("/") && !/^\/start\b/i.test(text)) {
      const { cachedBotMenuSettings } = await import("@/lib/telegram-admin/bot-menu.server");
      const { rewriteCommandAlias } = await import("@/lib/telegram-admin/bot-menu-settings");
      text = rewriteCommandAlias(text, await cachedBotMenuSettings());
    }

    // Dons en étoiles (kit 4.102.0) — bot principal, chats privés uniquement.
    if (botSource === "main" && message.chat?.type === "private") {
      if (message.successful_payment) {
        await Donations.handleSuccessfulDonation(supabase, tgBase, message);
        return new Response("OK", { status: 200 });
      }
      if (
        (text.startsWith("/start") && Donations.isDonationStart(text)) ||
        /^\/(donation|donnation|don)(@\S+)?\s*$/i.test(text.trim())
      ) {
        await Donations.sendDonationMenu(supabase, tgBase, chatId);
        return new Response("OK", { status: 200 });
      }
      // 4.103.1 — /start install : bouton Mini App qui ouvre la proposition d'ajout à l'écran d'accueil.
      if (/^\/start(@\S+)?\s+install\b/i.test(text.trim()) || /^\/install(@\S+)?\s*$/i.test(text.trim())) {
        const { data: ss } = await supabase.from("site_settings").select("pwa_tg_title, pwa_tg_button").limit(1).maybeSingle();
        const title = String((ss as any)?.pwa_tg_title || "Ajouter à l'écran d'accueil");
        const btn = String((ss as any)?.pwa_tg_button || "📲 Ajouter");
        await fetch(`${tgBase}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: title,
            reply_markup: { inline_keyboard: [[{ text: btn.slice(0, 64), web_app: { url: `${siteBaseUrl()}/?install=1` } }]] },
          }),
        }).catch(() => {});
        return new Response("OK", { status: 200 });
      }
      if (await Donations.handleDonationAmountReply(supabase, tgBase, chatId, text)) {
        return new Response("OK", { status: 200 });
      }
    }

    // Track user interaction with encrypted PII
    try {
      const encUsername = await encryptOrNull(from.username || null);
      const encFirstName = await encryptOrNull(from.first_name || null);
      const encLastName = await encryptOrNull(from.last_name || null);
      const encLangCode = await encryptOrNull(from.language_code || null);

      const { data: existing } = await supabase
        .from("telegram_interactions")
        .select("id, message_count")
        .eq("chat_id", chatId)
        .maybeSingle();

      if (existing) {
        const update: Record<string, unknown> = {
          username: encUsername,
          first_name: encFirstName,
          last_name: encLastName,
          language_code: encLangCode,
          last_seen_at: new Date().toISOString(),
          message_count: Number(existing.message_count || 0) + 1,
          bot_source: botSource,
          last_message_id: message.message_id ?? null,
        };
        if (botSource === "backup") update.used_backup_bot = true;
        else update.used_main_bot = true;
        const { error: updErr } = await supabase
          .from("telegram_interactions")
          .update(update)
          .eq("chat_id", chatId);
        if (updErr) console.error("Track interaction update error:", updErr);
      } else {
        const { error: insErr } = await supabase
          .from("telegram_interactions")
          .insert({
            chat_id: chatId,
            username: encUsername,
            first_name: encFirstName,
            last_name: encLastName,
            language_code: encLangCode,
            bot_source: botSource,
            used_main_bot: botSource === "main",
            used_backup_bot: botSource === "backup",
            last_message_id: message.message_id ?? null,
          });
        if (insErr) console.error("Track interaction insert error:", insErr);
      }
    } catch (e) {
      console.error("Track interaction error:", e);
    }

    // Check if user is banned
    const { data: interaction } = await supabase
      .from("telegram_interactions")
      .select("is_banned, ban_reason, ban_until")
      .eq("chat_id", chatId)
      .maybeSingle();

    if (interaction?.is_banned) {
      // Check if ban has expired
      if (interaction.ban_until && new Date(interaction.ban_until) < new Date()) {
        // Auto-unban
        await supabase
          .from("telegram_interactions")
          .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
          .eq("chat_id", chatId);
      } else {
        try {
          const { data: archivedRows } = await supabase
            .from("telegram_archived_messages")
            .select("id, telegram_message_id, encrypted_media_path")
            .eq("chat_id", chatId)
            .order("telegram_message_id", { ascending: true });
          const exactIds = (archivedRows || []).map((r: any) => Number(r.telegram_message_id)).filter((n: number) => n > 0);
          const latest = Math.max(Number(message.message_id || 0), ...exactIds, 0);
          const purged = await purgeTelegramPrivateMessages(tgBase, chatId, latest, exactIds);
          const mediaPaths = (archivedRows || [])
            .map((r: any) => r.encrypted_media_path)
            .filter((p: string | null): p is string => !!p);
          if (mediaPaths.length > 0) await supabase.storage.from("telegram-archives").remove(mediaPaths);
          await supabase.from("telegram_archived_messages").delete().eq("chat_id", chatId);
          console.log(`[ban] purged ${purged} Telegram message(s) for chat ${chatId}`);
        } catch (e) {
          console.error("[ban] private message purge failed:", e);
        }

        // Still banned - send ban message
        let banMsg = "🚫 <b>Vous êtes banni de ce bot.</b>";
        if (interaction.ban_reason) {
          banMsg += `\n\n<b>Raison :</b> ${htmlSafe(interaction.ban_reason)}`;
        }
        if (interaction.ban_until) {
          const until = new Date(interaction.ban_until).toLocaleString("fr-FR", {
            day: "2-digit", month: "2-digit", year: "numeric",
            hour: "2-digit", minute: "2-digit",
          });
          banMsg += `\n<b>Jusqu'au :</b> ${until}`;
        } else {
          banMsg += "\n<b>Durée :</b> Permanent";
        }
        const banRes = await fetch(`${tgBase}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: banMsg, parse_mode: "HTML" }),
        });
        await rememberBotSentMessage(chatId, await banRes.text(), "ban_notice");
        return new Response("OK", { status: 200 });
      }
    }

    // Get welcome config (including captcha + subscription settings)
    const { data: welcome } = await supabase
      .from("telegram_welcome")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    // Per-bot toggles for captcha & welcome message (backup bot only)
    const isBackup = botSource === "backup";
    const captchaAllowedForBot = isBackup ? (welcome?.backup_captcha_enabled ?? true) : true;
    const welcomeAllowedForBot = isBackup ? (welcome?.backup_welcome_enabled ?? true) : true;
    const captchaEnabled = (welcome?.captcha_enabled || false) && captchaAllowedForBot;

    // Handle review-comment input (active session waiting for text)
    if (text.trim() && !text.startsWith("/start")) {
      const { data: rsess } = await supabase
        .from("telegram_review_sessions")
        .select("step, product_id, rating, expires_at")
        .eq("chat_id", chatId)
        .maybeSingle();
      if (rsess && rsess.step === "enter_comment" && rsess.product_id && rsess.rating) {
        if (new Date(rsess.expires_at) < new Date()) {
          await supabase.from("telegram_review_sessions").delete().eq("chat_id", chatId);
          await tgFetch(tgBase, "sendMessage", { chat_id: chatId, text: "⏰ Session expirée. Relancez le bouton « Avis »." });
          return new Response("OK", { status: 200 });
        }
        const cmd = text.trim().toLowerCase();
        if (cmd === "/cancel") {
          await supabase.from("telegram_review_sessions").delete().eq("chat_id", chatId);
          await tgFetch(tgBase, "sendMessage", { chat_id: chatId, text: "✖️ Dépôt d'avis annulé." });
          return new Response("OK", { status: 200 });
        }
        const comment = cmd === "/skip" ? "" : text.trim().slice(0, 1000);

        // Try to link to an app account (optional — Telegram users may not be registered)
        const { data: appUser } = await supabase
          .from("app_users").select("id").eq("telegram_id", chatId).maybeSingle();

        const tgUsername = (from as any)?.username ? String((from as any).username).slice(0, 64) : null;
        const tgFirstName = (from as any)?.first_name ? String((from as any).first_name).slice(0, 64) : null;

        const { error: insErr } = await supabase.from("product_reviews").insert({
          product_id: rsess.product_id,
          user_id: appUser?.id ?? null,
          rating: rsess.rating,
          comment,
          is_anonymous: false,
          source: "telegram",
          status: "pending", // Telegram reviews require admin approval
          telegram_chat_id: chatId,
          telegram_username: tgUsername,
          telegram_first_name: tgFirstName,
        });
        await supabase.from("telegram_review_sessions").delete().eq("chat_id", chatId);
        if (insErr) {
          await tgFetch(tgBase, "sendMessage", { chat_id: chatId, text: `❌ Échec de la publication : ${insErr.message}` });
        } else {
          await tgFetch(tgBase, "sendMessage", {
            chat_id: chatId,
            text: `✅ <b>Avis envoyé !</b>\n\nMerci pour votre retour ${"⭐".repeat(rsess.rating)}\n\n⏳ Votre avis sera publié après validation par un administrateur.`,
            parse_mode: "HTML",
          });
        }
        return new Response("OK", { status: 200 });
      }
    }

    // Handle /start command
    if (text.startsWith("/start")) {

      // --- Cadeau de points (/start gift_<code>) ---
      {
        const giftParam = (text.trim().split(/\s+/)[1] || "").toLowerCase();
        if (/^gift_[a-z0-9]{6,40}$/.test(giftParam)) {
          const giftCode = giftParam.slice(5);
          try {
            const { data: gift } = await supabase
              .from("telegram_point_gifts")
              .select("points, status, expires_at")
              .eq("code", giftCode)
              .maybeSingle();

            if (!gift) {
              await tgFetch(tgBase, "sendMessage", {
                chat_id: chatId,
                text: "🎁 Ce cadeau n'existe plus. Un prochain sera bientôt lancé dans le chat.",
              });
            } else if (
              gift.status !== "open" ||
              new Date(gift.expires_at as string) < new Date()
            ) {
              await tgFetch(tgBase, "sendMessage", {
                chat_id: chatId,
                text:
                  "🎁 Ce cadeau a déjà été récupéré ou a expiré.\n\n" +
                  "⏳ Pas d'inquiétude : un prochain cadeau sera bientôt à récupérer dans le chat.",
              });
            } else {
              const pts = Number(gift.points || 0);
              await tgFetch(tgBase, "sendMessage", {
                chat_id: chatId,
                text:
                  `🎁 <b>${pts.toLocaleString("fr-FR")} points</b> t'attendent !\n\n` +
                  `⚡️ Premier arrivé, premier servi : appuie sur le bouton pour récupérer le cadeau.\n` +
                  `🛍 Il faut être connecté à ton compte boutique, avec ton compte Telegram lié.`,
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [[
                    {
                      text: `🎁 Récupérer ${pts.toLocaleString("fr-FR")} points`,
                      web_app: { url: safeButtonUrl(`${siteBaseUrl()}/gift/${giftCode}`, { webApp: true }) },
                    },
                  ]],
                },
              });
            }
          } catch (e) {
            console.error("[giftpoints] start param failed:", e);
          }
          return new Response("OK", { status: 200 });
        }
      }


      // --- Referral linking (/start refXXXX or /start tgXXXX) ---
      // Le profil Telegram ne peut être parrainé qu'une seule fois (par type).
      try {
        const startParam = (text.trim().split(/\s+/)[1] || "").toLowerCase();
        if (startParam && /^ref[a-z0-9]{4,32}$/i.test(startParam)) {
          const { data: sponsor } = await supabase
            .from("app_users")
            .select("id, telegram_id")
            .eq("referral_code", startParam)
            .maybeSingle();
          if (sponsor && Number(sponsor.telegram_id || 0) !== chatId) {
            const { data: interRow } = await supabase
              .from("telegram_interactions")
              .select("referred_by_user_id")
              .eq("chat_id", chatId)
              .maybeSingle();
            if (!interRow?.referred_by_user_id) {
              await supabase
                .from("telegram_interactions")
                .update({
                  referred_by_user_id: sponsor.id,
                  referred_at: new Date().toISOString(),
                })
                .eq("chat_id", chatId)
                .is("referred_by_user_id", null);
            }
          }
        } else if (startParam && /^tg[a-z0-9]{4,32}$/i.test(startParam)) {
          const { data: sponsorTg } = await supabase
            .from("telegram_interactions")
            .select("chat_id")
            .eq("referral_code", startParam)
            .maybeSingle();
          if (sponsorTg && Number(sponsorTg.chat_id) !== chatId) {
            const { data: interRow } = await supabase
              .from("telegram_interactions")
              .select("referred_by_chat_id")
              .eq("chat_id", chatId)
              .maybeSingle();
            if (!interRow?.referred_by_chat_id) {
              await supabase
                .from("telegram_interactions")
                .update({
                  referred_by_chat_id: Number(sponsorTg.chat_id),
                  tg_referred_at: new Date().toISOString(),
                })
                .eq("chat_id", chatId)
                .is("referred_by_chat_id", null);
            }
          }
        }
      } catch (e) {
        console.error("[referral] linking failed:", e);
      }

      // Note: even if welcome+captcha are disabled for this bot, the subscription gate
      // is still evaluated below via sendWelcomeMessage (with skipWelcomeContent=true).


      // v2.258.0 — vérification valable N jours (7 par défaut), puis redemandée.
      let alreadyVerified = false;
      if (captchaEnabled) {
        const { data: vRow } = await supabase.from("telegram_interactions")
          .select("captcha_verified_at").eq("chat_id", chatId).maybeSingle();
        const days = Math.max(1, Number((welcome as any)?.captcha_validity_days) || 7);
        const at = vRow?.captcha_verified_at ? new Date(vRow.captcha_verified_at).getTime() : 0;
        alreadyVerified = at > 0 && Date.now() - at < days * 86_400_000;
      }
      await cleanupBeforeSend(tgBase, chatId, Number(message?.message_id || 0));

      if (captchaEnabled && !alreadyVerified) {
        // 4.147.0 — une vérification en attente PAR BOT : démarrer le bot de secours ne doit plus
        // effacer celle du bot principal (sinon la bienvenue n'y part jamais et le puzzle est redemandé).
        const thisBot = isBackup ? "backup" : "main";
        await supabase.from("telegram_captcha").delete().eq("chat_id", chatId).eq("bot_kind", thisBot);
        if (!isBackup) await supabase.from("telegram_captcha").delete().eq("chat_id", chatId).is("bot_kind", null);
        const { data: captchaRow } = await supabase.from("telegram_captcha").insert({
          chat_id: chatId,
          code: "MINIAPP",
          bot_kind: thisBot,
        }).select("id").maybeSingle();

        let captchaMsg = String(welcome?.captcha_message || "Bienvenue {first_name} 👋\n\nConfirme que tu n'es pas un robot pour accéder au bot.")
          .replace(/\{captcha\}/g, "");
        captchaMsg = replaceTemplateTags(captchaMsg, from);
        const buttonText = String((welcome as any)?.captcha_button_text || "").trim() || "🧩 Je ne suis pas un robot";
        const verifyUrl = `${siteBaseUrl()}/tg-verify`;

        const res = await fetch(`${tgBase}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: captchaMsg,
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: buttonText.slice(0, 64), web_app: { url: verifyUrl } }],
                [
                  { text: "📜 Conditions d'utilisation", url: `${siteBaseUrl()}/terms` },
                  { text: "🔒 Confidentialité", url: `${siteBaseUrl()}/privacy` },
                ],
              ],
            },
          }),
        });
        const resData = await res.text();
        try {
          const resJson = JSON.parse(resData);
          if (resJson.ok && resJson.result?.message_id) {
            if (captchaRow?.id) {
              await supabase.from("telegram_captcha")
                .update({ message_id: resJson.result.message_id }).eq("id", captchaRow.id);
            }
            await trackCleanupMessage(chatId, Number(resJson.result.message_id));
          } else {
            console.error("captcha miniapp send failed:", resData);
          }
        } catch (e) {
          console.error("Failed to save captcha message_id:", e);
        }
        await flushPendingCleanup(chatId);
        return new Response("OK", { status: 200 });
      }

      // No captcha - send welcome (and/or subscription gate)
      await sendWelcomeMessage(tgBase, chatId, from, welcome, isBackup, !welcomeAllowedForBot);
      await flushPendingCleanup(chatId);
      return new Response("OK", { status: 200 });
    }

    // Handle captcha verification (non-/start text messages)
    if (captchaEnabled && text.trim()) {
      // Check if there's a pending captcha for this chat
      // Vérification en attente de CE bot (ancienne ligne sans bot = bot principal).
      const { data: pendingRows } = await supabase
        .from("telegram_captcha")
        .select("id, code, expires_at, message_id, bot_kind")
        .eq("chat_id", chatId)
        .order("created_at", { ascending: false })
        .limit(5);
      const pending = (pendingRows ?? []).find((r: any) => (r.bot_kind === "backup" ? "backup" : "main") === botSource) ?? null;

      if (pending && pending.code === "MINIAPP") {
        // v2.258.0 — la vérification se fait dans la Mini App : le texte tapé est ignoré.
        await tgFetch(tgBase, "deleteMessage", { chat_id: chatId, message_id: message.message_id });
        return new Response("OK", { status: 200 });
      }
      if (pending) {
        // Check expiry
        if (new Date(pending.expires_at) < new Date()) {
          await supabase.from("telegram_captcha").delete().eq("id", pending.id);
          await fetch(`${tgBase}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: chatId,
              text: "⏰ Code expiré. Envoyez /start pour réessayer.",
              parse_mode: "HTML",
            }),
          });
          return new Response("OK", { status: 200 });
        }

        // Check code (case-insensitive)
        if (text.trim().toUpperCase() === pending.code.toUpperCase()) {
          // Delete the user's code message
          try {
            await fetch(`${tgBase}/deleteMessage`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
            });
          } catch (e) {
            console.error("Failed to delete user code message:", e);
          }
          // Delete captcha image message from chat
          if (pending.message_id) {
            try {
              await fetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: pending.message_id }),
              });
            } catch (e) {
              console.error("Failed to delete captcha message:", e);
            }
          }

          // Delete captcha from DB
          await supabase.from("telegram_captcha").delete().eq("id", pending.id);

          // v2.257.0 — mémorise la vérification : plus jamais redemandée.
          await supabase.from("telegram_interactions")
            .update({ captcha_verified_at: new Date().toISOString() }).eq("chat_id", chatId);
          await cleanupBeforeSend(tgBase, chatId);

          // Send welcome (and/or subscription gate)
          await sendWelcomeMessage(tgBase, chatId, from, welcome, isBackup, !welcomeAllowedForBot);
          await flushPendingCleanup(chatId);
        } else {
          await trackCleanupMessage(chatId, Number(message?.message_id || 0));
          const wrongRes = await fetch(`${tgBase}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: chatId,
              text: "❌ Code incorrect. Réessayez ou envoyez /start pour un nouveau code.",
              parse_mode: "HTML",
            }),
          });
          await rememberBotSentMessage(chatId, await wrongRes.text(), "captcha_wrong");
        }
        return new Response("OK", { status: 200 });
      }
    }

    return new Response("OK", { status: 200 });
  } catch (error) {

    const reason = error instanceof Error ? error.message : String(error);
    // On loggue toujours le motif réel avant de répondre 200 (évite les
    // retries en boucle côté Telegram tout en gardant la trace de l'échec).
    console.error("Telegram webhook error:", reason, error);
    if (reason.startsWith("telegram_token_")) {
      const { recordTelegramTokenError } = await import("@/lib/server/telegram-token-crypto.server");
      recordTelegramTokenError(reason);
    }
    return new Response("OK", { status: 200 });
  }
}


/** Message de redirection vers le bot principal (bot de secours, annonces, support). */
async function sendMainBotRedirect(tgBase: string, chatId: number, from: any, welcome: any, tag: string) {
  try {
    const supaR = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
    const successMsg = replaceTemplateTags(
      welcome?.subscription_success_message || "✅ Parfait ! Vous avez bien rejoint tous les canaux et bots requis. Bienvenue !",
      from
    );
    if (!successMsg.trim()) return;
    const { data: cfgUname } = await supaR.from("telegram_config").select("bot_username").eq("id", 1).maybeSingle();
    const mainUname = (cfgUname?.bot_username || "").replace(/^@/, "");
    const body: Record<string, unknown> = { chat_id: chatId, text: successMsg, parse_mode: "HTML" };
    if (mainUname) {
      body.reply_markup = { inline_keyboard: [[{ text: "🤖 BOT PRINCIPAL", url: `https://t.me/${mainUname}` }]] };
    }
    const redirectRes = await fetch(`${tgBase}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    await rememberBotSentMessage(chatId, await redirectRes.text(), tag);
  } catch (e) {
    console.error("main bot redirect message error:", e);
  }
}

async function sendWelcomeMessage(tgBase: string, chatId: number, from: any, welcome: any, isBackup: boolean = false, skipWelcomeContent: boolean = false) {
  // Per-bot toggle: each bot can opt-out of sending the subscription gate
  const subscriptionAllowedForBot = isBackup
    ? (welcome?.backup_subscription_enabled ?? true)
    : (welcome?.main_subscription_enabled ?? true);
  // Subscription gate: if enabled and user not member & not previously validated -> send invite instead
  const targets = buildSubscriptionTargets(welcome);
  const subscriptionButtonsRaw = Array.isArray((welcome as any)?.subscription_buttons)
    ? ((welcome as any).subscription_buttons as Array<{ text: string; url?: string; type: string; row?: number; invite_chat_ids?: number[]; bot_kind?: string; bot_key?: string }>)
    : [];
  // Bots à démarrer : boutons « bot » (toutes les clés, 4.148.0), sinon anciennes cibles.
  const botTargetsRaw = subscriptionBotTargets(welcome);

  // Quand la vérification est déléguée à la page web (Mini App), le bot n'envoie
  // plus l'écran de vérification : le message d'accueil part normalement et le
  // blocage a lieu dans la boutique.
  const subscriptionInMiniApp = (welcome as any)?.subscription_miniapp_enabled === true;

  if (!subscriptionInMiniApp && subscriptionAllowedForBot && welcome?.subscription_enabled && (targets.length > 0 || botTargetsRaw.length > 0)) {
    const supa = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!
    );

    const targetIds = targets.map((t) => t.chat_id);
    if (targetIds.length > 0) {
      const { data: storedGroups } = await supa
        .from("telegram_groups")
        .select("chat_id, username")
        .in("chat_id", targetIds);
      const usernames = new Map((storedGroups || []).map((g: any) => [Number(g.chat_id), g.username || null]));
      targets.forEach((t) => {
        if (!t.username && usernames.has(t.chat_id)) t.username = usernames.get(t.chat_id);
      });
    }

    const telegramBases = await getTelegramBases(supa, tgBase);

    // Always re-verify every channel/group and every bot target.
    const memberships = await checkChannelMemberships(telegramBases, targets, from.id);

    // Resolve bot targets and check usage
    const botTargets = await resolveBotTargets(supa, botTargetsRaw, from.id);
    const { passes, missingChannels, missingBots } = evaluateSubscriptionStatus(memberships, botTargets);
    console.log("[subscription] gate evaluation isBackup=", isBackup, "passes=", passes, "missingChannels=", missingChannels.length, "missingBots=", missingBots.length, "targets=", targets.length, "botTargets=", botTargets.length);

    if (!passes) {
      // Build join buttons only for what is still missing.
      const toShow = missingChannels;

      // Resolve invite links per target with multiple fallbacks:
      // 1) Public username -> https://t.me/<username>  (always works)
      // 2) exportChatInviteLink (bot must be admin with can_invite_users)
      // 3) createChatInviteLink (creates a fresh one)
      // 4) chat.invite_link from getChat
      const withLinks = await Promise.all(
        toShow.map(async (m) => {
          let inviteLink: string | null = null;
          let publicUsername: string | null = null;

          for (const base of telegramBases) {
            try {
              const chatRes = await fetch(`${base}/getChat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: m.target.chat_id }),
              });
              const chatData = await chatRes.json();
              if (chatData.ok) {
                if (chatData.result.username) publicUsername = chatData.result.username;
                if (chatData.result.invite_link) inviteLink = chatData.result.invite_link;
                break;
              }
              console.warn("[subscription] getChat failed for", m.target.chat_id, chatData);
            } catch (e) { console.warn("[subscription] getChat error", e); }
          }

          // Public channel/group -> direct username link is the most reliable
          if (publicUsername) {
            inviteLink = `https://t.me/${publicUsername}`;
          }

          for (const base of telegramBases) {
            if (inviteLink) break;
            try {
              const linkRes = await fetch(`${base}/exportChatInviteLink`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: m.target.chat_id }),
              });
              const linkData = await linkRes.json();
              if (linkData.ok) inviteLink = linkData.result;
              else console.warn("[subscription] exportChatInviteLink failed", m.target.chat_id, linkData);
            } catch (e) { console.warn("[subscription] export error", e); }
          }

          for (const base of telegramBases) {
            if (inviteLink) break;
            try {
              const createRes = await fetch(`${base}/createChatInviteLink`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: m.target.chat_id, name: "PlugsMarket Welcome" }),
              });
              const createData = await createRes.json();
              if (createData.ok) inviteLink = createData.result.invite_link;
              else console.warn("[subscription] createChatInviteLink failed", m.target.chat_id, createData);
            } catch (e) { console.warn("[subscription] create error", e); }
          }

          return { ...m, inviteLink };
        })
      );

      const inviteText = replaceTemplateTags(welcome.subscription_invite_text || "Merci de rejoindre notre canal puis de cliquer sur Vérifier.", from);
      const verifyLabel = welcome.subscription_verify_button || "✅ Vérifier l'abonnement";

      // Build buttons grouped by `row`. Channels and bots share the same row index.
      type Btn = { text: string; url: string; row: number; sort: number };
      const allBtns: Btn[] = [];

      withLinks.forEach((m, idx) => {
        const storedUsername = (m.target.username || "").replace(/^@/, "");
        const fallbackChatPath = String(m.target.chat_id).startsWith("-100")
          ? `https://t.me/c/${String(m.target.chat_id).slice(4)}`
          : null;
        const configuredUrl = m.target.invite_url?.trim();
        const url = configuredUrl || m.inviteLink || (storedUsername ? `https://t.me/${storedUsername}` : fallbackChatPath);
        if (!url) {
          console.warn("[subscription] no invite link for target", m.target.chat_id, m.target.title);
          return;
        }
        const label = m.target.button_label?.trim()
          || (m.target.title ? `📢 ${m.target.title}` : "📢 Rejoindre");
        allBtns.push({
          text: label,
          url,
          row: typeof m.target.row === "number" ? m.target.row : idx,
          sort: m.target.sort_order ?? idx,
        });
      });

      // Bot targets must stay visible in the verification message even if the
      // user already started one of them; verification still uses missingBots,
      // but the keyboard reflects the admin-configured button layout.
      const botsToShow = botTargets;
      botsToShow.forEach((b, i) => {
        if (!b.resolvable || !b.url) {
          console.warn("[subscription] bot target username unavailable", b.kind);
          return;
        }
        const defaultBotLabel = defaultBotButtonLabel(b.kind);
        allBtns.push({
          text: b.button_label?.trim() || defaultBotLabel,
          url: b.url,
          row: typeof b.row === "number" ? b.row : (withLinks.length + i),
          sort: b.sort_order ?? (withLinks.length + i),
        });
      });

      // If admin configured custom subscription_buttons, use that layout instead
      // (same builder as welcome buttons: link / miniapp / invite). The
      // membership check (subscription_targets / bot_targets) still drives the
      // gate above — the buttons are purely visual.
      const subscriptionButtons = subscriptionButtonsRaw;

      let keyboard: any[][];
      if (subscriptionButtons.length > 0) {
        // Map bot_kind -> resolved URL using already-fetched botTargets
        const botUrlByKind = new Map<string, string>();
        botTargets.forEach((bt) => {
          if (bt.url) botUrlByKind.set(bt.kind, bt.url);
        });

        const valid: Array<{ b: typeof subscriptionButtons[number]; originalIndex: number }> = [];
        subscriptionButtons.forEach((b, i) => {
          if (!b?.text) return;
          if (b.type === "invite") {
            if (Array.isArray(b.invite_chat_ids) && b.invite_chat_ids.length > 0) {
              valid.push({ b, originalIndex: i });
            }
            return;
          }
          if (b.type === "bot") {
            const key = parseBotKey(b.bot_kind ?? b.bot_key);
            if (key && botUrlByKind.has(key)) {
              valid.push({ b, originalIndex: i });
            }
            return;
          }
          if (b.url) valid.push({ b, originalIndex: i });
        });
        const rowsMap = new Map<number, any[]>();
        valid.forEach(({ b, originalIndex }, i) => {
          const r = typeof b.row === "number" ? b.row : i;
          let cell: any;
          if (b.type === "invite") {
            cell = { text: b.text, web_app: { url: safeButtonUrl(`/tg-invite?s=${originalIndex}`, { webApp: true }) } };
          } else if (b.type === "miniapp") {
            cell = { text: b.text, web_app: { url: safeButtonUrl(b.url, { webApp: true }) } };
          } else if (b.type === "bot") {
            cell = { text: b.text, url: safeButtonUrl(botUrlByKind.get(parseBotKey(b.bot_kind ?? b.bot_key)!)) };
          } else {
            cell = { text: b.text, url: safeButtonUrl(b.url) };
          }
          applyButtonStyle(cell, b);
          if (!rowsMap.has(r)) rowsMap.set(r, []);
          rowsMap.get(r)!.push(cell);
        });

        keyboard = Array.from(rowsMap.keys()).sort((a, b) => a - b).map((rk) => rowsMap.get(rk)!);
      } else {
        // Legacy auto-generated keyboard from subscription_targets + bot_targets
        const grouped = new Map<number, Btn[]>();
        allBtns.forEach((b) => {
          const arr = grouped.get(b.row) || [];
          arr.push(b);
          grouped.set(b.row, arr);
        });
        const sortedRows = [...grouped.keys()].sort((a, b) => a - b);
        keyboard = sortedRows.map((r) =>
          grouped.get(r)!.sort((a, b) => a.sort - b.sort).map((b) => ({ text: b.text, url: safeButtonUrl(b.url) }))
        );
      }
      keyboard.push([{ text: verifyLabel, callback_data: "verify_subscription" }]);
      console.log("[subscription] keyboard rows:", keyboard.length, "subscriptionButtons:", subscriptionButtons.length, "channels:", withLinks.length, "bots:", botsToShow.length, "missingBots:", missingBots.length);

      const subImageUrl = (welcome as any)?.subscription_image_url || null;
      const inviteTextResult = subImageUrl
        ? await sendTelegramWithKeyboardFallback(tgBase, "sendPhoto", {
            chat_id: chatId,
            photo: subImageUrl,
            caption: inviteText,
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: keyboard },
          })
        : await sendTelegramWithKeyboardFallback(tgBase, "sendMessage", {
            chat_id: chatId,
            text: inviteText,
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: keyboard },
          });
      await rememberBotSentMessage(chatId, inviteTextResult, "subscription_invite");
      return;
    }
    // user passes -> persist validations silently (no confirmation message)
    // The success message is only sent when the user explicitly clicks the
    // "Vérifier l'abonnement" button (callback handler). When /start is sent
    // and everything is already validated, go straight to the welcome content.
    try {
      for (const m of memberships.filter((x) => x.isMember)) {
        await supa.from("telegram_subscription_validations").upsert(
          { chat_id: chatId, target_chat_id: m.target.chat_id, validated_at: new Date().toISOString() },
          { onConflict: "chat_id,target_chat_id" }
        );
      }
    } catch { /* ignore */ }
  }

  // Skip welcome message body (used when bot has welcome disabled but subscription still required).
  // In ce cas (bot de secours avec accueil désactivé), on envoie quand même un message de redirection
  // vers le bot principal — identique au message de succès de vérification d'abonnement.
  if (skipWelcomeContent) {
    if (isBackup) await sendMainBotRedirect(tgBase, chatId, from, welcome, "backup_redirect");
    return;
  }

  const text = replaceTemplateTags(welcome?.message_text || "Bienvenue ! 👋", from);
  const imageUrl = welcome?.image_url || null;
  const buttons = (welcome?.buttons as Array<{ text: string; url: string; type: string; row?: number; invite_chat_ids?: number[] }>) || [];

  let reply_markup: any = undefined;
  if (buttons.length > 0) {
    const valid: Array<{ b: typeof buttons[number]; originalIndex: number }> = [];
    buttons.forEach((b, i) => {
      if (!b?.text) return;
      if (b.type === "review") { valid.push({ b, originalIndex: i }); return; }
      if (b.type === "referral") { valid.push({ b, originalIndex: i }); return; }
      if (b.type === "invite") {
        if (Array.isArray(b.invite_chat_ids) && b.invite_chat_ids.length > 0) {
          valid.push({ b, originalIndex: i });
        }
        return;
      }
      valid.push({ b, originalIndex: i });
    });
    if (valid.length > 0) {
      const rowsMap = new Map<number, any[]>();
      valid.forEach(({ b, originalIndex }, i) => {
        const r = typeof b.row === "number" ? b.row : i;
        let cell: any;
        if (b.type === "review") {
          cell = { text: b.text, callback_data: "review_start" };
        } else if (b.type === "referral") {
          cell = { text: b.text, web_app: { url: safeButtonUrl("/referrals", { webApp: true }) } };
        } else if (b.type === "invite") {
          cell = { text: b.text, web_app: { url: safeButtonUrl(`/tg-invite?b=${originalIndex}`, { webApp: true }) } };
        } else if (b.type === "miniapp") {
          cell = { text: b.text, web_app: { url: safeButtonUrl(b.url, { webApp: true }) } };
        } else {
          cell = { text: b.text, url: safeButtonUrl(b.url) };
        }
        applyButtonStyle(cell, b);
        if (!rowsMap.has(r)) rowsMap.set(r, []);
        rowsMap.get(r)!.push(cell);
      });
      const keyboard = Array.from(rowsMap.keys()).sort((a, b) => a - b).map((rk) => rowsMap.get(rk)!);
      reply_markup = { inline_keyboard: keyboard };
    }
  }

  if (imageUrl) {
    const body: any = {
      chat_id: chatId,
      photo: imageUrl,
      caption: text,
      parse_mode: "HTML",
    };
    if (reply_markup) body.reply_markup = reply_markup;
    const resText = await sendTelegramWithKeyboardFallback(tgBase, "sendPhoto", body);
    await rememberBotSentMessage(chatId, resText, "welcome_photo");
  } else {
    const body: any = {
      chat_id: chatId,
      text: text,
      parse_mode: "HTML",
    };
    if (reply_markup) body.reply_markup = reply_markup;
    const resText = await sendTelegramWithKeyboardFallback(tgBase, "sendMessage", body);
    await rememberBotSentMessage(chatId, resText, "welcome_message");
  }
}

/* ------------------------------------------------------------------ */
/* !giftpoints — cadeau de points offert dans un groupe Telegram      */
/* ------------------------------------------------------------------ */

function randomGiftCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes).map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
}

function escapeHtml(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Traite `!giftpoints <valeur>` dans un groupe.
 * Seuls le créateur et les administrateurs du groupe peuvent l'utiliser.
 */
export async function handleGiftPointsCommand(
  supabase: any,
  message: any,
  botToken: string,
): Promise<void> {
  const tgBase = `https://api.telegram.org/bot${botToken}`;
  const chatId = Number(message.chat.id);
  const from = message.from || {};
  const userId = Number(from.id || 0);
  const text = String(message.text || "").trim();

  if (!userId) return;

  // Suppression du message de commande (best effort : nécessite le droit
  // « Supprimer les messages » du bot dans le groupe).
  const cmdMsgId = Number(message.message_id || 0);
  const deleteCmdMessage = async () => {
    if (!cmdMsgId) return;
    try {
      const r = await tgFetch(tgBase, "deleteMessage", { chat_id: chatId, message_id: cmdMsgId });
      if (!r?.ok) console.error("[giftpoints] deleteMessage failed:", JSON.stringify(r));
    } catch (e) {
      console.error("[giftpoints] deleteMessage error:", e);
    }
  };

  // 0) Groupe approuvé par la boutique (déjà contrôlé par l'appelant ; gardé ici par sécurité)
  const { ensureShopGroupTrusted: trustCheck } = await import("@/lib/webhooks/telegram-group-trust.server");
  if (!(await trustCheck(supabase, chatId, userId))) return;

  // 1) Vérification admin (creator / administrator) en direct auprès de Telegram
  const member = await tgFetch(tgBase, "getChatMember", { chat_id: chatId, user_id: userId });
  const status = member?.result?.status;
  if (status !== "creator" && status !== "administrator") {
    await tgFetch(tgBase, "sendMessage", {
      chat_id: chatId,
      text: "⛔️ Seuls les administrateurs du groupe peuvent offrir des points.",
    });
    await deleteCmdMessage();
    return;
  }

  // 2) Valeur
  const raw = text.replace(/^!giftpoints(@[\w_]+)?/i, "").trim().replace(/\s+/g, "");
  const points = Number.parseInt(raw, 10);
  if (!Number.isFinite(points) || points < 1 || points > 100000 || !/^\d+$/.test(raw)) {
    await tgFetch(tgBase, "sendMessage", {
      chat_id: chatId,
      text: "ℹ️ Utilisation : <code>!giftpoints 1000</code>\nValeur entière entre 1 et 100 000 points.",
      parse_mode: "HTML",
    });
    await deleteCmdMessage();
    return;
  }

  // 3) Création du cadeau
  const code = randomGiftCode();
  const { error } = await supabase.from("telegram_point_gifts").insert({
    code,
    chat_id: chatId,
    points,
    created_by_tg_id: userId,
    created_by_username: from.username ? String(from.username).slice(0, 64) : null,
  });
  if (error) {
    console.error("giftpoints insert error:", error);
    await tgFetch(tgBase, "sendMessage", {
      chat_id: chatId,
      text: "❌ Impossible de créer le cadeau pour le moment.",
    });
    await deleteCmdMessage();
    return;
  }

  // 4) Annonce + bouton vers le bot (les boutons Mini App sont refusés en groupe)
  const { data: cfgUname } = await supabase
    .from("telegram_config")
    .select("bot_username")
    .eq("id", 1)
    .maybeSingle();
  const botUname = String(cfgUname?.bot_username || "").replace(/^@/, "").trim();
  const deepLink = botUname ? `https://t.me/${encodeURIComponent(botUname)}?start=gift_${code}` : "";

  let announce =
    `🎁 <b>CHASSE AUX POINTS</b> 🎁\n\n` +
    `💎 <b>${points.toLocaleString("fr-FR")} points</b> sont en jeu !\n\n` +
    `⚡️ Premier arrivé, premier servi : le premier membre qui appuie sur le bouton et récupère le cadeau empoche la totalité des points sur son solde.\n\n` +
    `🛍 Conditions : avoir un compte sur la boutique connecté à ton compte Telegram.\n` +
    `🏁 À vos marques… prêts… <b>GO !</b>`;
  if (!deepLink) {
    announce += `\n\n🔗 <code>${escapeHtml(`${siteBaseUrl()}/gift/${code}`)}</code>`;
  }

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text: announce,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (deepLink) {
    payload["reply_markup"] = {
      inline_keyboard: [[{ text: `🎁 Récupérer ${points.toLocaleString("fr-FR")} points`, url: deepLink }]],
    };
  }

  const res = await tgFetch(tgBase, "sendMessage", payload);
  if (!res?.ok) {
    console.error("[giftpoints] sendMessage failed:", JSON.stringify(res));
  }


  const messageId = Number(res?.result?.message_id || 0);
  if (messageId) {
    await supabase.from("telegram_point_gifts").update({ message_id: messageId }).eq("code", code);
  }

  // Le message !giftpoints disparaît une fois l'annonce publiée.
  await deleteCmdMessage();
}

/**
 * Met à jour le message du groupe une fois le cadeau récupéré.
 * Appelé depuis la page de récupération (server function).
 */
export async function announceGiftPointsClaimed(
  botToken: string,
  chatId: number,
  messageId: number,
  points: number,
  username: string | null,
): Promise<void> {
  const tgBase = `https://api.telegram.org/bot${botToken}`;
  const who = username ? `<b>${escapeHtml(username)}</b>` : "un membre";
  await tgFetch(tgBase, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text:
      `🎁 <b>CHASSE AUX POINTS — TERMINÉE</b>\n\n` +
      `🏆 ${who} a été le plus rapide et remporte <b>${points.toLocaleString("fr-FR")} points</b> !\n\n` +
      `⏳ Un prochain cadeau sera lancé bientôt dans le chat, restez connectés.`,
    parse_mode: "HTML",
  });
}

/**
 * v2.258.0 — appelé par la Mini App de vérification après un puzzle réussi.
 * Supprime le message de vérification, nettoie la conversation puis envoie la
 * bienvenue (et le portail d'abonnement) avec le bot qui a demandé la vérification.
 */
/**
 * Puzzle réussi (ou déjà validé) dans la Mini App : bienvenue envoyée dans le bot qui a ouvert
 * la page ET dans chaque bot où une vérification attendait encore (4.147.0). Ex. : /start dans
 * le bot principal puis dans le bot de secours, puzzle fait dans le secours → la bienvenue part
 * aussi dans le principal et son message « Vérification anti-robot » est retiré : rien à refaire.
 */
export async function sendWelcomeAfterMiniappCaptcha(chatId: number, from: any, openedBot: "main" | "backup" | null = null): Promise<boolean> {
  const supabase = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
  const { data: rows } = await supabase.from("telegram_captcha")
    .select("id, message_id, bot_kind, code").eq("chat_id", chatId)
    .order("created_at", { ascending: false }).limit(10);
  const { getBotTokensByKind } = await import("@/lib/server/telegram-verify.server");
  const tokens = await getBotTokensByKind();
  const { data: cfg } = await supabase.from("telegram_config").select("backup_bot_enabled").eq("id", 1).maybeSingle();
  // Même token pour les deux = un seul bot (une seule conversation).
  const backupUsable = Boolean(tokens.backup && tokens.backup !== tokens.main && cfg?.backup_bot_enabled !== false);
  const kindOf = (k: unknown): "main" | "backup" => (k === "backup" && backupUsable ? "backup" : "main");
  // Messages « vérification » à retirer, par bot.
  const pendingMsg = new Map<"main" | "backup", number>();
  const targets = new Set<"main" | "backup">();
  if (openedBot) targets.add(kindOf(openedBot));
  for (const r of rows ?? []) {
    if (r.code !== "MINIAPP") continue;
    const k = kindOf(r.bot_kind);
    targets.add(k);
    if (r.message_id && !pendingMsg.has(k)) pendingMsg.set(k, Number(r.message_id));
  }
  if (targets.size === 0) targets.add("main");
  await loadSiteBaseUrl(supabase);
  await loadCustomPageSlugs(supabase).catch(() => {});
  // Les lignes en attente sont retirées AVANT l'envoi : une seconde validation simultanée
  // ne renvoie pas la bienvenue en double.
  const ids = (rows ?? []).filter((r: any) => targets.has(kindOf(r.bot_kind))).map((r: any) => r.id);
  if (ids.length) await supabase.from("telegram_captcha").delete().in("id", ids);
  const { data: welcome } = await supabase.from("telegram_welcome").select("*").eq("id", 1).maybeSingle();
  // Un bot après l'autre (celui qui a ouvert la page d'abord) : les deux écrivent la même liste
  // de nettoyage, en parallèle l'une effaçait l'ajout de l'autre.
  const order = [...targets].sort((a, b) => (a === openedBot ? -1 : b === openedBot ? 1 : 0));
  const results: boolean[] = [];
  for (const kind of order) {
    results.push(
      await requestBot.run({ backup: kind === "backup" }, async () => {
        const token = kind === "backup" ? tokens.backup : tokens.main;
        if (!token) return false;
        const tgBase = `https://api.telegram.org/bot${token}`;
        const isBackup = kind === "backup";
        try {
          await cleanupBeforeSend(tgBase, chatId, pendingMsg.get(kind) ?? 0);
          const welcomeAllowed = isBackup ? (welcome?.backup_welcome_enabled ?? true) : true;
          await sendWelcomeMessage(tgBase, chatId, from, welcome, isBackup, !welcomeAllowed);
          await flushPendingCleanup(chatId);
          return true;
        } catch (e) {
          console.error(`[tg-verify] welcome ${kind} failed`, e);
          return false;
        }
      }),
    );
  }
  return results.some(Boolean);
}


/** 4.118.0 — Bot Annonces : /start privé et présence dans les canaux/groupes uniquement. */
async function handleAnnouncementsWebhook(req: Request, incomingSecret: string): Promise<Response> {
  const sb = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
  const { data: cfg } = await sb.from("telegram_config").select("announcements_token, announcements_webhook_secret").eq("id", 1).maybeSingle();
  const expected = String(cfg?.announcements_webhook_secret ?? "");
  if (!expected || !timingSafeEqual(incomingSecret, expected)) return new Response("Unauthorized", { status: 401 });
  const update = (await req.json().catch(() => null)) as any;
  if (!update) return new Response("OK");
  const now = new Date().toISOString();
  try {
    const mcm = update.my_chat_member;
    if (mcm?.chat?.id && mcm.chat.type !== "private") {
      const status = String(mcm.new_chat_member?.status ?? "");
      const present = ["member", "administrator", "creator"].includes(status);
      const { data: existing } = await sb.from("telegram_groups").select("id").eq("chat_id", mcm.chat.id).maybeSingle();
      const values: Record<string, unknown> = {
        announcements_present: present,
        announcements_status: status || null,
        announcements_is_admin: status === "administrator" || status === "creator",
        announcements_updated_at: now,
        title: mcm.chat.title ?? null,
        username: mcm.chat.username ?? null,
        chat_type: mcm.chat.type,
      };
      if (existing) await sb.from("telegram_groups").update(values).eq("id", existing.id);
      else await sb.from("telegram_groups").insert({ chat_id: mcm.chat.id, bot_status: "left", first_seen_at: now, last_seen_at: now, ...values });
      return new Response("OK");
    }
    // 4.123.0 — bouton « réponse privée » d'une annonce de groupe : message
    // éphémère visible uniquement par la personne qui appuie (Bot API 10.3).
    const cq = update.callback_query;
    if (cq?.id && typeof cq.data === "string" && cq.data.startsWith("eph:")) {
      const [, jobId, idxRaw] = cq.data.split(":");
      const { tryDecryptTelegramToken } = await import("@/lib/server/telegram-token-crypto.server");
      const token = await tryDecryptTelegramToken(cfg?.announcements_token);
      if (!token) return new Response("OK");
      const call = (method: string, body: Record<string, unknown>) =>
        fetch(`https://api.telegram.org/bot${token}/${method}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        }).then((r) => r.json()).catch(() => ({ ok: false }));
      let reply = "";
      if (jobId && /^[0-9a-f-]{36}$/i.test(jobId)) {
        const { data: job } = await sb.from("telegram_broadcast_jobs").select("payload").eq("id", jobId).maybeSingle();
        const pl = (job?.payload ?? {}) as any;
        const list = pl.format === "rich"
          ? (Array.isArray(pl.rich_blocks) ? pl.rich_blocks : []).flatMap((b: any) => (b?.type === "buttons" ? b.buttons ?? [] : []))
          : Array.isArray(pl.buttons) ? pl.buttons : [];
        reply = String(list[Number(idxRaw)]?.reply ?? "").slice(0, 4000);
      }
      if (!reply) {
        await call("answerCallbackQuery", { callback_query_id: cq.id });
        return new Response("OK");
      }
      const chatId = cq.message?.chat?.id;
      const eph = chatId && cq.message?.chat?.type !== "channel"
        ? await call("sendMessage", {
            chat_id: chatId,
            text: reply,
            ephemeral_message_parameters: { receiver_user_id: cq.from?.id, callback_query_id: cq.id },
          })
        : { ok: false };
      if (!eph?.ok) {
        // Canal ou refus : alerte privée (limite Telegram 200 caractères).
        await call("answerCallbackQuery", { callback_query_id: cq.id, text: reply.slice(0, 200), show_alert: true });
      }
      return new Response("OK");
    }

    const msg = update.message;
    if (msg?.chat?.type === "private" && typeof msg.text === "string" && msg.text.startsWith("/start")) {
      const from = msg.from ?? {};
      const { data: existing } = await sb.from("telegram_interactions").select("id").eq("chat_id", msg.chat.id).maybeSingle();
      if (existing) {
        await sb.from("telegram_interactions").update({ used_announcements_bot: true, last_seen_at: now, username: from.username ?? null, first_name: from.first_name ?? null }).eq("id", existing.id);
      } else {
        await sb.from("telegram_interactions").insert({
          chat_id: msg.chat.id, username: from.username ?? null, first_name: from.first_name ?? null,
          last_name: from.last_name ?? null, language_code: from.language_code ?? null,
          bot_source: "announcements", used_announcements_bot: true, used_main_bot: false, used_backup_bot: false,
          first_seen_at: now, last_seen_at: now,
        });
      }
      const { tryDecryptTelegramToken } = await import("@/lib/server/telegram-token-crypto.server");
      const token = await tryDecryptTelegramToken(cfg?.announcements_token);
      if (token) {
        const sent = await sendSharedWelcomeForBot(token, msg.chat.id, from, "announcements");
        if (!sent) {
          await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: msg.chat.id, text: "Bienvenue ! Vous recevrez ici nos annonces importantes." }),
          }).catch(() => null);
        }
      }
    }
  } catch (e) {
    console.error("announcements webhook error:", e instanceof Error ? e.message : e);
  }
  return new Response("OK");
}

/**
 * 4.120.0 — Envoie le message d'accueil partagé (texte, image, boutons du bot
 * principal) via le bot Annonces ou Support, si l'admin l'a activé.
 * Sans captcha ni vérification d'abonnement : leurs boutons de réponse sont
 * traités par le webhook du bot principal uniquement.
 */
export async function sendSharedWelcomeForBot(
  token: string,
  chatId: number,
  from: any,
  bot: "announcements" | "support",
): Promise<boolean> {
  return requestBot.run({ backup: false, otherBot: true }, () => sendSharedWelcomeForBotInner(token, chatId, from, bot));
}

async function sendSharedWelcomeForBotInner(
  token: string,
  chatId: number,
  from: any,
  bot: "announcements" | "support",
): Promise<boolean> {
  try {
    const sb = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
    const { data: welcome } = await sb.from("telegram_welcome").select("*").eq("id", 1).maybeSingle();
    if (!welcome) return false;
    const w = welcome as any;
    const reception = w[`${bot}_reception`] === true;
    const captcha = w[`${bot}_captcha`] === true;
    const welcomeOn = w[`${bot}_welcome_enabled`] === true;
    // Rien d'activé : comportement historique (message court annonces / aucun message support).
    if (!reception && !captcha && !welcomeOn) return false;
    const tgBase = `https://api.telegram.org/bot${token}`;
    // Même logique que le bot de secours : réception désactivée → redirection vers le bot principal.
    if (!reception) {
      await sendMainBotRedirect(tgBase, chatId, from, w, `${bot}_redirect`);
      return true;
    }
    if (captcha && w.captcha_enabled) {
      const { data: vRow } = await sb.from("telegram_interactions")
        .select("captcha_verified_at").eq("chat_id", chatId).maybeSingle();
      const days = Math.max(1, Number(w.captcha_validity_days) || 7);
      const at = vRow?.captcha_verified_at ? new Date(vRow.captcha_verified_at).getTime() : 0;
      if (!(at > 0 && Date.now() - at < days * 86_400_000)) {
        const msg = replaceTemplateTags(
          String(w.captcha_message || "Bienvenue {first_name} 👋\n\nConfirme que tu n'es pas un robot pour accéder au bot.").replace(/\{captcha\}/g, ""),
          from,
        );
        const btn = String(w.captcha_button_text || "").trim() || "🧩 Je ne suis pas un robot";
        await fetch(`${tgBase}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId, text: msg, parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: btn.slice(0, 64), web_app: { url: `${siteBaseUrl()}/tg-verify` } }]] },
          }),
        }).catch(() => null);
        return true;
      }
    }
    if (!welcomeOn) {
      await sendMainBotRedirect(tgBase, chatId, from, w, `${bot}_redirect`);
      return true;
    }
    const safe = { ...w, subscription_enabled: false, captcha_enabled: false };
    await sendWelcomeMessage(tgBase, chatId, from, safe, false);
    return true;
  } catch (e) {
    console.error(`shared welcome (${bot}) failed:`, e instanceof Error ? e.message : e);
    return false;
  }
}
