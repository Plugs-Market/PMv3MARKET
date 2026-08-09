/**
 * Port TanStack Start de l'edge function `group-chat`.
 * Toute la logique tchat de groupe (messages chiffrés AES-256-GCM, médias,
 * réactions, membres, modération) tourne désormais dans les server functions.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { encryptAES, decryptAES } from "@/lib/crypto/aes.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";

const db = () => supabaseAdmin as any;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const ALLOWED_AUDIO_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"];
const MAX_IMAGE_SIZE = 25 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_AUDIO_SIZE = 10 * 1024 * 1024;
const ALLOWED_REACTION_EMOJIS = ["👍", "❤️", "🔥", "😂", "😮", "😢", "🙏", "👏", "🎉", "💯", "😍", "🤔", "😡", "👀", "🙌", "💪"];

type Json = Record<string, any>;
const ok = (extra: Json = {}) => ({ success: true, ...extra });
const fail = (error: string) => ({ success: false, error });

const isString = (v: unknown): v is string => typeof v === "string";
const isValidUUID = (v: unknown) => isString(v) && UUID_RE.test(v);
const isValidISODate = (v: unknown) => isString(v) && ISO_DATE_RE.test(v) && !isNaN(Date.parse(v));
const sanitizeText = (s: string) => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
const isVideoPath = (p: string) => /\.(mp4|webm|mov)$/i.test(p);

function deriveVideoPosterUrl(url: string, messageType: string): string | null {
  if (messageType !== "video") return null;
  try {
    const u = new URL(url);
    const nextPath = u.pathname.replace(/\.(mp4|webm|mov)$/i, ".poster.jpg");
    if (nextPath === u.pathname) return null;
    u.pathname = nextPath;
    u.search = "";
    return u.toString();
  } catch {
    return null;
  }
}

/* ── Chiffrement (compatibilité avec le format legacy base64(iv+ct)) ── */
async function encrypt(text: string): Promise<string> {
  return encryptAES(text);
}
async function decrypt(encrypted: string): Promise<string> {
  if (!isString(encrypted) || encrypted.length === 0) return "";
  const out = await decryptAES(encrypted);
  if (out !== encrypted) return out;
  return encrypted.includes(":") ? "[message chiffré]" : encrypted;
}

/* ── Auth ── */
async function authenticateUser(sessionToken: string) {
  if (!isString(sessionToken) || sessionToken.length < 10 || sessionToken.length > 512) return null;
  const { data: session } = await db()
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [await hashSessionToken(sessionToken), await legacySessionTokenHash(sessionToken)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await db()
    .from("app_users")
    .select("id, username, grade, grades")
    .eq("id", session.user_id)
    .maybeSingle();
  return user;
}

function isAdminUser(user: any): boolean {
  return user?.grade === "Admin" || (Array.isArray(user?.grades) && user.grades.includes("Admin"));
}

/* ── Telegram initData ── */
interface TgUser { id: number; username?: string; first_name?: string; last_name?: string }

let cachedTgKey: CryptoKey | null = null;
async function getTgKey(): Promise<CryptoKey> {
  if (cachedTgKey) return cachedTgKey;
  const raw = process.env["AES_ENCRYPTION_KEY"] || "";
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  cachedTgKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return cachedTgKey;
}
async function decryptTgToken(b64: string): Promise<string> {
  const key = await getTgKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12) }, key, combined.slice(12));
  return new TextDecoder().decode(plain);
}

let cachedBotTokens: string[] | null = null;
async function getBotTokens(): Promise<string[]> {
  if (cachedBotTokens) return cachedBotTokens;
  const { data: cfg } = await db()
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  const tokens: string[] = [];
  try { if (cfg?.bot_token_encrypted) tokens.push(await decryptTgToken(cfg.bot_token_encrypted)); } catch { /* ignore */ }
  try { if (cfg?.backup_bot_token_encrypted) tokens.push(await decryptTgToken(cfg.backup_bot_token_encrypted)); } catch { /* ignore */ }
  cachedBotTokens = tokens;
  return tokens;
}

async function verifyTelegramInitData(initData: string, botTokens: string[]): Promise<TgUser | null> {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const keys = Array.from(params.keys()).sort();
    const dataCheckString = keys.map((k) => `${k}=${params.get(k)}`).join("\n");
    for (const botToken of botTokens) {
      if (!botToken) continue;
      const secretKey = await crypto.subtle.importKey("raw", new TextEncoder().encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const secret = await crypto.subtle.sign("HMAC", secretKey, new TextEncoder().encode(botToken));
      const hmacKey = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const sig = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(dataCheckString));
      const computed = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
      if (computed === hash) {
        const userJson = params.get("user");
        if (!userJson) return null;
        const user = JSON.parse(userJson);
        if (!user?.id) return null;
        const authDate = parseInt(params.get("auth_date") || "0", 10);
        if (authDate && Date.now() / 1000 - authDate > 86400) return null;
        return user as TgUser;
      }
    }
    return null;
  } catch {
    return null;
  }
}

type Author =
  | { kind: "app"; user: { id: string; username: string; grade: string; grades?: string[] }; displayName: string }
  | { kind: "tg"; tg: TgUser; displayName: string };

async function getAuthor(body: Json): Promise<Author | null> {
  const sessionToken = body["session_token"];
  if (isString(sessionToken)) {
    const u = await authenticateUser(sessionToken);
    if (u) return { kind: "app", user: u as any, displayName: (u as any).username };
  }
  const initData = body["tg_init_data"];
  if (isString(initData) && initData.length > 0) {
    const tokens = await getBotTokens();
    if (tokens.length === 0) return null;
    const tg = await verifyTelegramInitData(initData, tokens);
    if (tg) {
      const fullName = [tg.first_name, tg.last_name].filter((v) => isString(v) && v.trim().length > 0).join(" ").trim();
      const displayName = tg.username && tg.username.trim().length > 0
        ? tg.username.trim()
        : (fullName.length > 0 ? fullName : "Utilisateur Telegram");
      return { kind: "tg", tg, displayName };
    }
  }
  return null;
}

const authorRateKey = (author: Author, prefix: string) =>
  author.kind === "app" ? `${prefix}:${author.user.id}` : `${prefix}:tg${author.tg.id}`;
const authorClientId = (author: Author) =>
  author.kind === "app" ? author.user.id : `tg:${author.tg.id}`;
const authorInsertBase = (author: Author): Json =>
  author.kind === "app"
    ? { user_id: author.user.id, source: "app" }
    : { user_id: null, telegram_chat_id: author.tg.id, source: "telegram" };
const authorFolderId = (author: Author) =>
  author.kind === "app" ? author.user.id : `tg${author.tg.id}`;

/* ── Statut du tchat ── */
async function getChatStatus(): Promise<{ chat_enabled: boolean; chat_reopen_at: string | null }> {
  const { data: settings } = await db()
    .from("site_settings")
    .select("chat_enabled, chat_reopen_at")
    .eq("id", 1)
    .maybeSingle();
  let enabled: boolean = settings?.chat_enabled ?? true;
  let reopenAt: string | null = settings?.chat_reopen_at ?? null;
  if (!enabled && reopenAt && new Date(reopenAt).getTime() <= Date.now()) {
    await db().from("site_settings").update({ chat_enabled: true, chat_reopen_at: null, updated_at: new Date().toISOString() }).eq("id", 1);
    enabled = true;
    reopenAt = null;
  }
  return { chat_enabled: enabled, chat_reopen_at: reopenAt };
}

/* ── Membres, rate limit, bans ── */
async function recordChatMember(author: Author, encUsername: string, increment = 1): Promise<void> {
  try {
    const subjectKey = author.kind === "app" ? `u:${author.user.id}` : `tg:${author.tg.id}`;
    const nowIso = new Date().toISOString();
    const { data: existing } = await db().from("chat_members").select("message_count").eq("subject_key", subjectKey).maybeSingle();
    if (existing) {
      await db().from("chat_members").update({
        encrypted_username: encUsername,
        message_count: (existing.message_count || 0) + increment,
        last_message_at: nowIso,
      }).eq("subject_key", subjectKey);
    } else {
      await db().from("chat_members").insert({
        subject_key: subjectKey,
        app_user_id: author.kind === "app" ? author.user.id : null,
        telegram_chat_id: author.kind === "tg" ? author.tg.id : null,
        encrypted_username: encUsername,
        message_count: increment,
        first_message_at: nowIso,
        last_message_at: nowIso,
      });
    }
  } catch { /* ignore */ }
}

async function checkRateLimit(key: string, maxAttempts: number, windowMinutes: number): Promise<boolean> {
  const windowStart = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const { data: existing } = await db().from("rate_limits").select("id, attempts").eq("key", key).gte("window_start", windowStart).maybeSingle();
  if (existing) {
    if (existing.attempts >= maxAttempts) return false;
    await db().from("rate_limits").update({ attempts: existing.attempts + 1 }).eq("id", existing.id);
    return true;
  }
  await db().from("rate_limits").insert({ key, attempts: 1 });
  if (Math.random() < 0.01) await db().from("rate_limits").delete().lt("window_start", windowStart);
  return true;
}

async function isAuthorBanned(author: Author): Promise<boolean> {
  let query = db().from("chat_bans").select("id, expires_at").eq("is_active", true).limit(1);
  if (author.kind === "app") query = query.eq("user_id", author.user.id);
  else query = query.eq("telegram_chat_id", author.tg.id);
  const { data } = await query;
  if (!data || data.length === 0) return false;
  const ban = data[0];
  if (ban.expires_at && new Date(ban.expires_at) < new Date()) {
    await db().from("chat_bans").update({ is_active: false }).eq("id", ban.id);
    return false;
  }
  return true;
}

/* ── Avatars Telegram (ré-hébergés, jamais d'URL contenant le token) ── */
async function loadTgAvatars(tgChatIds: number[]): Promise<Map<number, string | null>> {
  const tgAvatars = new Map<number, string | null>();
  if (tgChatIds.length === 0) return tgAvatars;

  const { data: tgRows } = await db()
    .from("telegram_interactions")
    .select("chat_id, photo_url, photo_fetched_at")
    .in("chat_id", tgChatIds);

  const STALE_MS = 24 * 60 * 60 * 1000;
  const toFetch: number[] = [];
  const isLeakyUrl = (u: string | null | undefined) => !!u && /api\.telegram\.org\/file\/bot/i.test(u);
  (tgRows || []).forEach((r: any) => {
    tgAvatars.set(Number(r.chat_id), isLeakyUrl(r.photo_url) ? null : (r.photo_url || null));
    const stale = !r.photo_fetched_at || Date.now() - new Date(r.photo_fetched_at).getTime() > STALE_MS;
    if (stale || isLeakyUrl(r.photo_url)) toFetch.push(Number(r.chat_id));
  });
  tgChatIds.forEach((id) => { if (!tgAvatars.has(id)) toFetch.push(id); });
  if (toFetch.length === 0) return tgAvatars;

  const tokens = await getBotTokens();
  if (tokens.length === 0) return tgAvatars;
  const botToken = tokens[0];
  const supabaseUrl = (process.env["SUPABASE_URL"] || "").replace(/\/+$/, "");

  await Promise.all(Array.from(new Set(toFetch)).slice(0, 25).map(async (chatId) => {
    try {
      const photosRes = await fetch(`https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${chatId}&limit=1`);
      const photosData: any = await photosRes.json();
      let photoUrl: string | null = null;
      const photoSizes = photosData?.result?.photos?.[0];
      if (Array.isArray(photoSizes) && photoSizes.length > 0) {
        const best = photoSizes[Math.min(1, photoSizes.length - 1)];
        const fileId = best?.file_id;
        if (fileId) {
          const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`);
          const fileData: any = await fileRes.json();
          const filePath = fileData?.result?.file_path;
          if (filePath) {
            const imgRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
            if (imgRes.ok) {
              const bytes = new Uint8Array(await imgRes.arrayBuffer());
              const extRaw = (String(filePath).split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
              const ext = ["png", "webp", "jpg", "jpeg"].includes(extRaw) ? extRaw : "jpg";
              const contentType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
              const objectPath = `tg-avatars/${chatId}.${ext}`;
              const up = await db().storage.from("chat-images").upload(objectPath, bytes, { contentType, upsert: true, cacheControl: "31536000, immutable" });
              if (!up.error) photoUrl = `${supabaseUrl}/storage/v1/object/public/chat-images/${objectPath}?v=${Date.now()}`;
            }
          }
        }
      }
      tgAvatars.set(chatId, photoUrl);
      await db().from("telegram_interactions").upsert(
        { chat_id: chatId, photo_url: photoUrl, photo_fetched_at: new Date().toISOString() },
        { onConflict: "chat_id" },
      );
    } catch { /* ignore */ }
  }));

  return tgAvatars;
}

/* ── Réactions ── */
function isValidEmoji(v: unknown): v is string {
  return isString(v) && ALLOWED_REACTION_EMOJIS.includes(v);
}

async function loadReactionsForMessages(messageIds: string[], selfKey: string | null) {
  const result = new Map<string, Array<{ emoji: string; count: number; users: string[]; mine: boolean }>>();
  if (messageIds.length === 0) return result;
  const { data: rows } = await db()
    .from("group_message_reactions")
    .select("message_id, user_key, encrypted_username, emoji")
    .in("message_id", messageIds);
  if (!rows || rows.length === 0) return result;

  const cache = new Map<string, string>();
  const decryptCached = async (enc: string) => {
    if (cache.has(enc)) return cache.get(enc)!;
    const u = await decrypt(enc);
    cache.set(enc, u);
    return u;
  };

  type Acc = { count: number; users: string[]; mine: boolean };
  const perMsg = new Map<string, Map<string, Acc>>();
  for (const r of rows as any[]) {
    const msgMap = perMsg.get(r.message_id) || new Map<string, Acc>();
    const acc = msgMap.get(r.emoji) || { count: 0, users: [], mine: false };
    acc.count += 1;
    acc.users.push(await decryptCached(r.encrypted_username));
    if (selfKey && r.user_key === selfKey) acc.mine = true;
    msgMap.set(r.emoji, acc);
    perMsg.set(r.message_id, msgMap);
  }
  perMsg.forEach((emojiMap, msgId) => {
    const arr = Array.from(emojiMap.entries()).map(([emoji, a]) => ({ emoji, count: a.count, users: a.users, mine: a.mine }));
    arr.sort((a, b) => b.count - a.count);
    result.set(msgId, arr);
  });
  return result;
}

/* ── Nettoyage storage ── */
const STORAGE_MARKER = "/storage/v1/object/public/chat-images/";

function urlToStoragePath(url: string): string | null {
  const idx = url.indexOf(STORAGE_MARKER);
  if (idx === -1) return null;
  const path = decodeURIComponent(url.slice(idx + STORAGE_MARKER.length).split("?")[0]);
  return path || null;
}

/** Toutes les URL de stockage portées par un message (multi-images + poster vidéo). */
async function collectMessagePaths(messageType: string | null, encryptedContent: string | null): Promise<string[]> {
  const paths: string[] = [];
  try {
    if (!encryptedContent) return paths;
    if (!["image", "voice", "gif", "video"].includes(messageType || "")) return paths;
    const raw = await decrypt(encryptedContent);
    if (!raw || raw === "[message chiffré]") return paths;
    const urls = raw.split(/[\s,\n]+/).filter((u) => u.includes(STORAGE_MARKER));
    for (const url of urls) {
      const p = urlToStoragePath(url);
      if (p) paths.push(p);
      const poster = deriveVideoPosterUrl(url, messageType || "");
      if (poster) {
        const pp = urlToStoragePath(poster);
        if (pp) paths.push(pp);
      }
    }
  } catch { /* ignore */ }
  return paths;
}

async function removeStoragePaths(paths: string[]): Promise<number> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (unique.length === 0) return 0;
  let removed = 0;
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    try {
      const { data } = await db().storage.from("chat-images").remove(chunk);
      removed += data?.length || 0;
    } catch { /* ignore */ }
  }
  return removed;
}

async function deleteMessageStorage(messageType: string | null, encryptedContent: string | null): Promise<void> {
  await removeStoragePaths(await collectMessagePaths(messageType, encryptedContent));
}


/* ── Aperçu de liens (protection SSRF) ── */
function isPrivateIp(ip: string): boolean {
  if (!ip) return true;
  if (ip.includes(":")) {
    const lo = ip.toLowerCase();
    if (lo === "::1" || lo === "::") return true;
    if (lo.startsWith("fc") || lo.startsWith("fd") || lo.startsWith("fe80")) return true;
    if (lo.startsWith("::ffff:")) return isPrivateIp(lo.slice(7));
    return false;
  }
  const p = ip.split(".").map((n) => parseInt(n, 10));
  if (p.length !== 4 || p.some((n) => isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isSafeUrl(u: string): boolean {
  let parsed: URL;
  try { parsed = new URL(u); } catch { return false; }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const blockedHosts = new Set(["localhost", "ip6-localhost", "ip6-loopback", "metadata.google.internal", "metadata"]);
  if (blockedHosts.has(host)) return false;
  if (host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^[0-9.]+$/.test(host) || host.includes(":")) return !isPrivateIp(host);
  return true;
}

/* ── Actions ── */

async function actionGetMessages(body: Json) {
  const rawLimit = body["limit"];
  const limit = typeof rawLimit === "number" && Number.isInteger(rawLimit) ? Math.max(1, Math.min(rawLimit, 200)) : 50;
  const before = body["before"];
  const since = body["since"];
  if (before != null && !isValidISODate(before)) return fail("Paramètre 'before' invalide");
  if (since != null && !isValidISODate(since)) return fail("Paramètre 'since' invalide");

  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");

  let msgQuery = db()
    .from("group_messages")
    .select("id, user_id, telegram_chat_id, encrypted_username, encrypted_content, message_type, created_at, reply_to_id, reply_to_username, reply_to_content, media_group_id")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (before) msgQuery = msgQuery.lt("created_at", before);
  if (since) msgQuery = msgQuery.gt("created_at", since);

  const msgRes = await msgQuery;
  if (msgRes.error) return fail("Erreur de lecture");
  void checkRateLimit(authorRateKey(author, "chat_read"), 60, 1).catch(() => {});

  const decrypted = await Promise.all((msgRes.data || []).map(async (m: any) => {
    const content = await decrypt(m.encrypted_content);
    return {
      id: m.id,
      user_id: m.user_id ?? (m.telegram_chat_id != null ? `tg:${m.telegram_chat_id}` : null),
      telegram_chat_id: m.telegram_chat_id ?? null,
      app_user_id: m.user_id ?? null,
      username: await decrypt(m.encrypted_username),
      content,
      poster_url: deriveVideoPosterUrl(content, m.message_type),
      message_type: m.message_type,
      created_at: m.created_at,
      media_group_id: m.media_group_id || null,
      reply_to_id: m.reply_to_id || null,
      reply_to_username: m.reply_to_username ? await decrypt(m.reply_to_username) : null,
      reply_to_content: m.reply_to_content ? await decrypt(m.reply_to_content) : null,
    };
  }));

  const appUserIds = Array.from(new Set(decrypted.map((m) => m.app_user_id).filter((v): v is string => !!v)));
  const tgChatIds = Array.from(new Set(decrypted.map((m) => m.telegram_chat_id).filter((v): v is number => v != null)));

  const appAvatars = new Map<string, string | null>();
  const appAdmins = new Map<string, boolean>();
  if (appUserIds.length > 0) {
    const { data: appUsers } = await db().from("app_users").select("id, avatar_url, grade, grades").in("id", appUserIds);
    (appUsers || []).forEach((u: any) => {
      appAvatars.set(u.id, u.avatar_url || null);
      appAdmins.set(u.id, isAdminUser(u));
    });
  }
  const tgAvatars = await loadTgAvatars(tgChatIds);

  const enriched = decrypted.map((m) => {
    let avatar_url: string | null = null;
    if (m.app_user_id) avatar_url = appAvatars.get(m.app_user_id) || null;
    else if (m.telegram_chat_id != null) avatar_url = tgAvatars.get(Number(m.telegram_chat_id)) || null;
    const is_admin = m.app_user_id ? !!appAdmins.get(m.app_user_id) : false;
    const { app_user_id: _a, telegram_chat_id: _t, ...rest } = m as any;
    return { ...rest, avatar_url, is_admin };
  });

  const reactionsMap = await loadReactionsForMessages(enriched.map((m) => m.id), authorClientId(author));
  return ok({ messages: enriched.map((m) => ({ ...m, reactions: reactionsMap.get(m.id) || [] })).reverse() });
}

async function onlineSets(appUserIds: string[], tgChatIds: number[]) {
  const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const onlineApp = new Set<string>();
  const onlineTg = new Set<number>();
  if (appUserIds.length > 0) {
    const { data: us } = await db().from("user_session_history").select("user_id").in("user_id", appUserIds).gte("last_seen_at", threeHoursAgo);
    (us || []).forEach((r: any) => { if (r.user_id) onlineApp.add(r.user_id); });
  }
  if (tgChatIds.length > 0) {
    const { data: ts } = await db().from("user_session_history").select("telegram_chat_id").in("telegram_chat_id", tgChatIds).gte("last_seen_at", threeHoursAgo);
    (ts || []).forEach((r: any) => { if (r.telegram_chat_id != null) onlineTg.add(Number(r.telegram_chat_id)); });
  }
  return { onlineApp, onlineTg };
}

async function actionGetMembers(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
  void checkRateLimit(authorRateKey(author, "chat_members"), 30, 1).catch(() => {});

  const { data: rows, error } = await db()
    .from("chat_members")
    .select("subject_key, app_user_id, telegram_chat_id, encrypted_username, last_message_at, message_count")
    .order("last_message_at", { ascending: false })
    .limit(5000);
  if (error) return fail("Erreur de lecture");

  const members = rows || [];
  const appUserIds = members.map((m: any) => m.app_user_id).filter((v: any): v is string => !!v);
  const tgChatIds = members.map((m: any) => m.telegram_chat_id).filter((v: any): v is number => v != null);

  const appAvatars = new Map<string, string | null>();
  if (appUserIds.length > 0) {
    const { data: appUsers } = await db().from("app_users").select("id, avatar_url").in("id", appUserIds);
    (appUsers || []).forEach((u: any) => appAvatars.set(u.id, u.avatar_url || null));
  }
  const tgAvatars = await loadTgAvatars(tgChatIds);
  const { onlineApp, onlineTg } = await onlineSets(appUserIds, tgChatIds);

  const enriched = await Promise.all(members.map(async (m: any) => {
    let avatar_url: string | null = null;
    if (m.app_user_id) avatar_url = appAvatars.get(m.app_user_id) || null;
    else if (m.telegram_chat_id != null) avatar_url = tgAvatars.get(Number(m.telegram_chat_id)) || null;
    const is_online = m.app_user_id
      ? onlineApp.has(m.app_user_id)
      : (m.telegram_chat_id != null ? onlineTg.has(Number(m.telegram_chat_id)) : false);
    return {
      id: m.subject_key,
      username: await decrypt(m.encrypted_username),
      avatar_url,
      last_seen_at: m.last_message_at,
      message_count: m.message_count,
      source: m.telegram_chat_id != null ? "telegram" : "app",
      is_online,
    };
  }));

  return ok({ members: enriched, online_count: enriched.filter((e) => e.is_online).length, total_count: enriched.length });
}

async function actionGetChatStats(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  const { data: members } = await db().from("chat_members").select("app_user_id, telegram_chat_id");
  const list = members || [];
  const appUserIds = list.map((m: any) => m.app_user_id).filter((v: any): v is string => !!v);
  const tgChatIds = list.map((m: any) => m.telegram_chat_id).filter((v: any): v is number => v != null);
  const { onlineApp, onlineTg } = await onlineSets(appUserIds, tgChatIds);
  let online = 0;
  for (const m of list as any[]) {
    if (m.app_user_id && onlineApp.has(m.app_user_id)) online++;
    else if (m.telegram_chat_id != null && onlineTg.has(Number(m.telegram_chat_id))) online++;
  }
  return ok({ total: list.length, online });
}

async function actionGetMedia(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
  void checkRateLimit(authorRateKey(author, "chat_media"), 30, 1).catch(() => {});
  const { data: rows, error } = await db()
    .from("group_messages")
    .select("id, encrypted_content, message_type, created_at")
    .in("message_type", ["image"])
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return fail("Erreur de lecture");
  const media = await Promise.all((rows || []).map(async (m: any) => ({
    id: m.id,
    url: await decrypt(m.encrypted_content),
    message_type: m.message_type,
    created_at: m.created_at,
  })));
  return ok({ media });
}

async function actionGetAudio(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
  void checkRateLimit(authorRateKey(author, "chat_audio"), 30, 1).catch(() => {});
  const { data: rows, error } = await db()
    .from("group_messages")
    .select("id, user_id, telegram_chat_id, encrypted_username, encrypted_content, message_type, created_at")
    .eq("message_type", "voice")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return fail("Erreur de lecture");
  const audio = await Promise.all((rows || []).map(async (m: any) => ({
    id: m.id,
    url: await decrypt(m.encrypted_content),
    username: m.encrypted_username ? await decrypt(m.encrypted_username) : "Inconnu",
    message_type: m.message_type,
    created_at: m.created_at,
  })));
  return ok({ audio });
}

async function actionGetLinks(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
  void checkRateLimit(authorRateKey(author, "chat_links"), 30, 1).catch(() => {});

  const { data: rows, error } = await db()
    .from("group_messages")
    .select("id, encrypted_username, encrypted_content, message_type, created_at")
    .eq("message_type", "text")
    .order("created_at", { ascending: false })
    .limit(800);
  if (error) return fail("Erreur de lecture");

  const urlRegex = /(https?:\/\/[^\s<>"']+)/gi;
  type LinkItem = { id: string; url: string; domain: string; username: string; created_at: string; title?: string; description?: string; image?: string };
  const items: LinkItem[] = [];
  const seen = new Set<string>();

  for (const m of (rows || []) as any[]) {
    const text = await decrypt(m.encrypted_content);
    if (!text) continue;
    const matches = text.match(urlRegex);
    if (!matches) continue;
    const username = m.encrypted_username ? await decrypt(m.encrypted_username) : "Inconnu";
    for (const raw of matches) {
      const url = raw.replace(/[),.;!?]+$/, "");
      const key = `${m.id}|${url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let domain = "";
      try { domain = new URL(url).hostname.replace(/^www\./, ""); } catch { continue; }
      items.push({ id: `${m.id}-${items.length}`, url, domain, username, created_at: m.created_at });
    }
  }

  const decodeEntities = (s: string) => s
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  const pickMeta = (html: string, names: string[]): string | undefined => {
    for (const name of names) {
      const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']+)["']`, "i");
      const m1 = html.match(re);
      if (m1) return decodeEntities(m1[1]);
      const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${name}["']`, "i");
      const m2 = html.match(re2);
      if (m2) return decodeEntities(m2[1]);
    }
    return undefined;
  };

  await Promise.all(items.slice(0, 40).map(async (it) => {
    try {
      if (!isSafeUrl(it.url)) return;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4000);
      let response = await fetch(it.url, {
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; PlugsMarketBot/1.0; +https://plugs-market.fr)" },
      });
      clearTimeout(t);
      let hops = 0;
      while (response.status >= 300 && response.status < 400 && hops < 3) {
        const loc = response.headers.get("location");
        if (!loc) break;
        const next = new URL(loc, it.url).toString();
        if (!isSafeUrl(next)) { try { await response.body?.cancel(); } catch { /* ignore */ } return; }
        try { await response.body?.cancel(); } catch { /* ignore */ }
        response = await fetch(next, {
          redirect: "manual",
          headers: { "User-Agent": "Mozilla/5.0 (compatible; PlugsMarketBot/1.0; +https://plugs-market.fr)" },
        });
        hops++;
      }
      if (!response.ok) return;
      const ct = response.headers.get("content-type") || "";
      if (!ct.includes("text/html")) return;
      const buf = await response.arrayBuffer();
      const html = new TextDecoder("utf-8", { fatal: false }).decode(buf.slice(0, 200_000));
      const title = pickMeta(html, ["og:title", "twitter:title"]) || html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
      const description = pickMeta(html, ["og:description", "twitter:description", "description"]);
      let image = pickMeta(html, ["og:image", "twitter:image"]);
      if (image && image.startsWith("//")) image = "https:" + image;
      if (image && image.startsWith("/")) { try { image = new URL(image, it.url).toString(); } catch { image = undefined; } }
      it.title = title ? decodeEntities(title) : undefined;
      it.description = description;
      it.image = image;
    } catch { /* ignore */ }
  }));

  return ok({ links: items });
}

async function buildReply(author: Author, replyToId: unknown) {
  if (!isValidUUID(replyToId)) return { replyToId: null, replyToUsername: null, replyToContent: null };
  const { data: replyMsg } = await db()
    .from("group_messages")
    .select("id, encrypted_username, encrypted_content, message_type")
    .eq("id", replyToId)
    .maybeSingle();
  if (!replyMsg) return { replyToId: null, replyToUsername: null, replyToContent: null };
  const [decUser, decContent] = await Promise.all([decrypt(replyMsg.encrypted_username), decrypt(replyMsg.encrypted_content)]);
  const previewMap: Record<string, string> = { image: "📷 Image", video: "🎥 Vidéo", voice: "🎤 Vocal", sticker: "💟 Sticker", gif: "🎞️ GIF" };
  const preview = previewMap[replyMsg.message_type] || decContent.substring(0, 100);
  return {
    replyToId: replyMsg.id as string,
    replyToUsername: await encrypt(decUser),
    replyToContent: await encrypt(preview),
  };
}

async function actionSendMessage(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");

  const status = await getChatStatus();
  const isAdmin = author.kind === "app" && isAdminUser(author.user);
  if (!status.chat_enabled && !isAdmin) return fail("Le tchat est temporairement fermé");
  if (!(await checkRateLimit(authorRateKey(author, "chat_send"), 30, 1))) return fail("Trop de messages, réessayez dans un instant");

  const rawContent = body["content"];
  if (!isString(rawContent)) return fail("Contenu invalide");
  const content = sanitizeText(rawContent.trim());
  if (content.length === 0 || content.length > 2000) return fail("Message invalide (1-2000 caractères)");

  const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(content)]);
  const { replyToId, replyToUsername, replyToContent } = await buildReply(author, body["reply_to_id"]);

  const { data: msg, error } = await db().from("group_messages").insert({
    ...authorInsertBase(author),
    encrypted_username: encUsername,
    encrypted_content: encContent,
    message_type: "text",
    reply_to_id: replyToId,
    reply_to_username: replyToUsername,
    reply_to_content: replyToContent,
  }).select().single();
  if (error) return fail("Erreur d'envoi");
  await recordChatMember(author, encUsername);

  return ok({
    message: {
      id: msg.id,
      user_id: authorClientId(author),
      username: author.displayName,
      content,
      message_type: "text",
      created_at: msg.created_at,
      reply_to_id: replyToId,
      reply_to_username: replyToId ? await decrypt(replyToUsername!) : null,
      reply_to_content: replyToId ? await decrypt(replyToContent!) : null,
    },
  });
}

async function actionSendMedia(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");

  const status = await getChatStatus();
  const isAdmin = author.kind === "app" && isAdminUser(author.user);
  if (!status.chat_enabled && !isAdmin) return fail("Le tchat est temporairement fermé");
  if (!(await checkRateLimit(authorRateKey(author, "chat_send"), 30, 1))) return fail("Trop de messages, réessayez dans un instant");

  const mediaType = body["media_type"];
  const url = body["url"];
  if (mediaType !== "sticker" && mediaType !== "gif") return fail("Type média invalide");
  if (!isString(url) || url.length > 1024) return fail("URL invalide");

  const allowedHosts = ["supabase.co", "tenor.com", "tenor.googleapis.com", "media.tenor.com", "c.tenor.com"];
  try {
    const u = new URL(url);
    if (!allowedHosts.some((h) => u.hostname === h || u.hostname.endsWith("." + h))) return fail("Source média non autorisée");
  } catch {
    return fail("URL invalide");
  }

  const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(url)]);
  const { replyToId, replyToUsername, replyToContent } = await buildReply(author, body["reply_to_id"]);

  const { data: msg, error } = await db().from("group_messages").insert({
    ...authorInsertBase(author),
    encrypted_username: encUsername,
    encrypted_content: encContent,
    message_type: mediaType,
    reply_to_id: replyToId,
    reply_to_username: replyToUsername,
    reply_to_content: replyToContent,
  }).select().single();
  if (error) return fail("Erreur d'envoi");
  await recordChatMember(author, encUsername);

  return ok({
    message: {
      id: msg.id,
      user_id: authorClientId(author),
      username: author.displayName,
      content: url,
      message_type: mediaType,
      created_at: msg.created_at,
      reply_to_id: replyToId,
      reply_to_username: replyToId ? await decrypt(replyToUsername!) : null,
      reply_to_content: replyToId ? await decrypt(replyToContent!) : null,
    },
  });
}

async function actionPrepareImageUploads(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
  const status = await getChatStatus();
  if (!status.chat_enabled) return fail("Le tchat est temporairement fermé");

  const files = body["files"];
  if (!Array.isArray(files) || files.length === 0) return fail("files requis");
  if (files.length > 9) return fail("Maximum 9 fichiers par envoi");

  const isAuthorAdmin = author.kind === "app" && isAdminUser(author.user);
  let hasVideo = false;
  for (const f of files as any[]) {
    const t = f?.type;
    const s = f?.size;
    if (!isString(t)) return fail("Format non supporté");
    if (ALLOWED_IMAGE_TYPES.includes(t)) {
      if (typeof s !== "number" || s <= 0 || s > MAX_IMAGE_SIZE) return fail("Image trop volumineuse");
    } else if (ALLOWED_VIDEO_TYPES.includes(t)) {
      if (!isAuthorAdmin) return fail("Seuls les administrateurs peuvent envoyer des vidéos");
      if (typeof s !== "number" || s <= 0 || s > MAX_VIDEO_SIZE) return fail("Vidéo trop volumineuse (max 50 Mo)");
      hasVideo = true;
    } else {
      return fail("Format non supporté");
    }
  }
  if (hasVideo && files.length > 1) return fail("Envoyez la vidéo seule");
  if (!(await checkRateLimit(authorRateKey(author, hasVideo ? "chat_vid" : "chat_img"), hasVideo ? 3 : 10, 1))) {
    return fail("Trop d'envois, réessayez dans un instant");
  }

  const folderId = authorFolderId(author);
  const uploads: { path: string; token: string; posterPath?: string; posterToken?: string }[] = [];
  for (const f of files as any[]) {
    const mime: string = f.type;
    const isVideo = ALLOWED_VIDEO_TYPES.includes(mime);
    const ext = isVideo
      ? (mime === "video/webm" ? "webm" : mime === "video/quicktime" ? "mov" : "mp4")
      : (mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : mime === "image/gif" ? "gif" : "jpg");
    const baseName = crypto.randomUUID();
    const path = `${folderId}/${baseName}.${ext}`;
    const { data, error } = await db().storage.from("chat-images").createSignedUploadUrl(path);
    if (error || !data?.token) return fail("Préparation upload échouée");
    if (isVideo) {
      const posterPath = `${folderId}/${baseName}.poster.jpg`;
      const poster = await db().storage.from("chat-images").createSignedUploadUrl(posterPath);
      if (!poster.error && poster.data?.token) uploads.push({ path, token: data.token, posterPath, posterToken: poster.data.token });
      else uploads.push({ path, token: data.token });
    } else {
      uploads.push({ path, token: data.token });
    }
  }
  return ok({ uploads });
}

async function actionCommitImageUploads(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");

  const paths = body["paths"];
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 9) return fail("paths invalide");

  const folderId = authorFolderId(author);
  const isAuthorAdmin = author.kind === "app" && isAdminUser(author.user);
  let containsVideo = false;
  for (const p of paths) {
    if (!isString(p) || !p.startsWith(`${folderId}/`) || p.includes("..")) return fail("Path non autorisé");
    if (isVideoPath(p)) {
      if (!isAuthorAdmin) return fail("Vidéo non autorisée");
      containsVideo = true;
    }
  }
  if (containsVideo && paths.length > 1) return fail("Vidéo seule autorisée");

  const groupId = paths.length > 1 && !containsVideo ? crypto.randomUUID() : null;
  const sentMessages: any[] = [];
  const clientId = authorClientId(author);

  for (const path of paths as string[]) {
    const msgType = isVideoPath(path) ? "video" : "image";
    const { data: urlData } = db().storage.from("chat-images").getPublicUrl(path);
    const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(urlData.publicUrl)]);
    const insertRow: Json = {
      ...authorInsertBase(author),
      encrypted_username: encUsername,
      encrypted_content: encContent,
      message_type: msgType,
    };
    if (groupId) insertRow["media_group_id"] = groupId;
    const { data: msg, error } = await db().from("group_messages").insert(insertRow).select().single();
    if (error) return fail("Erreur d'envoi");
    await recordChatMember(author, encUsername);
    sentMessages.push({
      id: msg.id,
      user_id: clientId,
      username: author.displayName,
      content: urlData.publicUrl,
      message_type: msgType,
      created_at: msg.created_at,
      poster_url: deriveVideoPosterUrl(urlData.publicUrl, msgType),
      media_group_id: groupId,
    });
  }

  return ok({ message: sentMessages[0], messages: sentMessages });
}

async function actionDeleteMessage(body: Json) {
  const user = isString(body["session_token"]) ? await authenticateUser(body["session_token"]) : null;
  if (!user || !isAdminUser(user)) return fail("Non autorisé");
  const messageId = body["message_id"];
  if (!isValidUUID(messageId)) return fail("ID de message invalide");

  const { data: existing, error: readError } = await db()
    .from("group_messages")
    .select("id, encrypted_content, message_type")
    .eq("id", messageId)
    .maybeSingle();
  if (readError) return fail("Erreur de vérification du message");
  if (!existing) return ok({ already_deleted: true });

  await deleteMessageStorage(existing.message_type, existing.encrypted_content);
  const { data: deleted, error } = await db().from("group_messages").delete().eq("id", messageId).select("id").maybeSingle();
  if (error || !deleted) return fail("Erreur de suppression");
  return ok({ deleted_id: deleted.id });
}

async function actionToggleChat(body: Json) {
  const user = isString(body["session_token"]) ? await authenticateUser(body["session_token"]) : null;
  if (!user || !isAdminUser(user)) return fail("Non autorisé");
  const enabled = body["enabled"] === true;
  const update: Json = { chat_enabled: enabled, updated_at: new Date().toISOString() };
  if (enabled) update["chat_reopen_at"] = null;
  const { error } = await db().from("site_settings").update(update).eq("id", 1);
  if (error) return fail("Erreur");
  return ok({ chat_enabled: enabled });
}

async function actionSetChatReopenAt(body: Json) {
  const user = isString(body["session_token"]) ? await authenticateUser(body["session_token"]) : null;
  if (!user || !isAdminUser(user)) return fail("Non autorisé");
  const raw = body["reopen_at"];
  let reopenAt: string | null = null;
  if (raw === null || raw === "" || typeof raw === "undefined") {
    reopenAt = null;
  } else if (isString(raw)) {
    const d = new Date(raw);
    if (isNaN(d.getTime())) return fail("Date invalide");
    if (d.getTime() <= Date.now()) return fail("L'heure doit être dans le futur");
    reopenAt = d.toISOString();
  } else {
    return fail("Format invalide");
  }
  const { error } = await db().from("site_settings").update({ chat_reopen_at: reopenAt, updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) return fail("Erreur");
  return ok({ chat_reopen_at: reopenAt });
}

async function actionBanUser(body: Json) {
  const user = isString(body["session_token"]) ? await authenticateUser(body["session_token"]) : null;
  if (!user || !isAdminUser(user)) return fail("Non autorisé");

  const reason = isString(body["reason"]) ? sanitizeText(body["reason"]).substring(0, 200) : "";
  const durationHours = typeof body["duration_hours"] === "number" ? body["duration_hours"] : null;
  const expiresAt = durationHours ? new Date(Date.now() + durationHours * 3600_000).toISOString() : null;

  const banTelegramChat = async (tgChatId: number) => {
    await db().from("telegram_interactions").update({
      is_banned: true, ban_reason: reason || null, ban_until: expiresAt, banned_at: new Date().toISOString(),
    }).eq("chat_id", tgChatId);
    await db().from("group_messages").delete().eq("telegram_chat_id", tgChatId);
  };

  const tgChatIdRaw = body["telegram_chat_id"];
  const tgChatId = typeof tgChatIdRaw === "number"
    ? tgChatIdRaw
    : (isString(tgChatIdRaw) && /^\d+$/.test(tgChatIdRaw) ? Number(tgChatIdRaw) : null);

  if (tgChatId) {
    const displayName = isString(body["username"]) && body["username"].trim().length > 0
      ? body["username"].trim().substring(0, 100)
      : `tg:${tgChatId}`;
    await db().from("chat_bans").update({ is_active: false }).eq("telegram_chat_id", tgChatId).eq("is_active", true);
    const { error } = await db().from("chat_bans").insert({
      user_id: null, telegram_chat_id: tgChatId, username: displayName,
      reason, banned_by: user.id, expires_at: expiresAt, is_active: true,
    });
    if (error) return fail("Erreur de bannissement");
    await banTelegramChat(tgChatId);
    return ok();
  }

  const username = body["username"];
  if (!isString(username) || username.length < 1 || username.length > 100) return fail("Pseudo invalide");

  const { data: targetUser } = await db().from("app_users").select("id, username, telegram_id").eq("username", username.trim()).maybeSingle();
  if (!targetUser) return fail("Utilisateur introuvable (pour bannir un membre Telegram, utilisez l'option depuis le tchat)");

  await db().from("chat_bans").update({ is_active: false }).eq("user_id", targetUser.id).eq("is_active", true);
  const { error } = await db().from("chat_bans").insert({
    user_id: targetUser.id, username: targetUser.username, reason, banned_by: user.id, expires_at: expiresAt, is_active: true,
  });
  if (error) return fail("Erreur de bannissement");

  await db().from("app_users").update({
    is_banned: true, ban_reason: reason || null, ban_until: expiresAt, banned_at: new Date().toISOString(),
  }).eq("id", targetUser.id);
  await db().from("session_tokens").delete().eq("user_id", targetUser.id);
  await db().from("group_messages").delete().eq("user_id", targetUser.id);
  if (targetUser.telegram_id) await banTelegramChat(Number(targetUser.telegram_id));

  return ok();
}

async function actionUnbanUser(body: Json) {
  const user = isString(body["session_token"]) ? await authenticateUser(body["session_token"]) : null;
  if (!user || !isAdminUser(user)) return fail("Non autorisé");

  const banId = body["ban_id"];
  const tgChatIdRaw = body["telegram_chat_id"];
  const tgChatId = typeof tgChatIdRaw === "number"
    ? tgChatIdRaw
    : (isString(tgChatIdRaw) && /^\d+$/.test(tgChatIdRaw) ? Number(tgChatIdRaw) : null);
  const username = isString(body["username"]) ? body["username"].trim() : "";

  let targetQuery = db().from("chat_bans").select("id, user_id, telegram_chat_id").eq("is_active", true);
  if (isValidUUID(banId)) {
    targetQuery = targetQuery.eq("id", banId);
  } else if (tgChatId) {
    targetQuery = targetQuery.eq("telegram_chat_id", tgChatId);
  } else if (username.length > 0) {
    const { data: targetUser } = await db().from("app_users").select("id").eq("username", username).maybeSingle();
    if (!targetUser) return fail("Utilisateur introuvable");
    targetQuery = targetQuery.eq("user_id", targetUser.id);
  } else {
    return fail("Cible invalide");
  }
  const { data: targetBans } = await targetQuery;

  if (targetBans && targetBans.length > 0) {
    const ids = targetBans.map((b: any) => b.id);
    const { error } = await db().from("chat_bans").update({ is_active: false }).in("id", ids);
    if (error) return fail("Erreur");

    const userIds = Array.from(new Set(targetBans.map((b: any) => b.user_id).filter(Boolean)));
    const tgIds = Array.from(new Set(targetBans.map((b: any) => b.telegram_chat_id).filter(Boolean))) as number[];

    if (userIds.length > 0) {
      await db().from("app_users").update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null }).in("id", userIds);
      const { data: linkedUsers } = await db().from("app_users").select("telegram_id").in("id", userIds);
      (linkedUsers || []).forEach((u: any) => { if (u.telegram_id) tgIds.push(Number(u.telegram_id)); });
    }
    if (tgIds.length > 0) {
      await db().from("telegram_interactions").update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null }).in("chat_id", tgIds);
    }
  }
  return ok();
}

async function actionGetBans(body: Json) {
  const user = isString(body["session_token"]) ? await authenticateUser(body["session_token"]) : null;
  if (!user || !isAdminUser(user)) return fail("Non autorisé");
  const { data: bans } = await db().from("chat_bans").select("*").order("banned_at", { ascending: false }).limit(50);
  return ok({ bans: bans || [] });
}

/** Liste récursive des objets du bucket chat-images (hors dossiers exclus). */
async function listBucketPaths(prefix: string, skip: string[] = [], depth = 0): Promise<string[]> {
  if (depth > 4) return [];
  const out: string[] = [];
  try {
    const { data } = await db().storage.from("chat-images").list(prefix, { limit: 1000 });
    for (const entry of data || []) {
      const full = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (skip.includes(entry.name)) continue;
      if ((entry as any).id) out.push(full);
      else out.push(...(await listBucketPaths(full, skip, depth + 1)));
    }
  } catch { /* ignore */ }
  return out;
}

async function purgeMessagesStorage(rows: any[]): Promise<number> {
  const paths: string[] = [];
  for (const row of rows) {
    paths.push(...(await collectMessagePaths(row.message_type, row.encrypted_content)));
  }
  return removeStoragePaths(paths);
}

async function actionBulkDeleteMessages(body: Json) {
  const user = isString(body["session_token"]) ? await authenticateUser(body["session_token"]) : null;
  if (!user || !isAdminUser(user)) return fail("Non autorisé");
  const mode = body["mode"];
  if (mode === "all") {
    const { data: media } = await db()
      .from("group_messages")
      .select("message_type, encrypted_content")
      .in("message_type", ["image", "voice", "gif", "video"]);
    let files = await purgeMessagesStorage(media || []);
    // Balayage de sécurité : supprime les orphelins restants du bucket.
    files += await removeStoragePaths(await listBucketPaths("", ["tg-avatars"]));
    const { data: deleted } = await db().from("group_messages").delete().neq("id", "00000000-0000-0000-0000-000000000000").select("id");
    return ok({ deleted_count: deleted?.length || 0, deleted_files: files });
  }
  if (mode === "period") {
    const days = typeof body["days"] === "number" && body["days"] > 0 ? Math.min(body["days"], 365) : 7;
    const cutoff = new Date(Date.now() - days * 86400_000).toISOString();
    const { data: media } = await db()
      .from("group_messages")
      .select("message_type, encrypted_content")
      .in("message_type", ["image", "voice", "gif", "video"])
      .lt("created_at", cutoff);
    const files = await purgeMessagesStorage(media || []);
    const { data: deleted } = await db().from("group_messages").delete().lt("created_at", cutoff).select("id");
    return ok({ deleted_count: deleted?.length || 0, deleted_files: files });
  }
  return fail("Mode invalide");
}


function isOwner(author: Author, existing: any): boolean {
  return author.kind === "app"
    ? existing.user_id === author.user.id
    : existing.telegram_chat_id != null && Number(existing.telegram_chat_id) === Number(author.tg.id);
}

async function actionEditMessage(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  const messageId = body["message_id"];
  if (!isValidUUID(messageId)) return fail("ID de message invalide");
  const rawContent = body["content"];
  if (!isString(rawContent)) return fail("Contenu invalide");
  const content = sanitizeText(rawContent.trim());
  if (content.length === 0 || content.length > 2000) return fail("Message invalide (1-2000 caractères)");

  const { data: existing } = await db().from("group_messages").select("id, user_id, telegram_chat_id, message_type").eq("id", messageId).maybeSingle();
  if (!existing) return fail("Message introuvable");
  if (!isOwner(author, existing)) return fail("Non autorisé");
  if (existing.message_type !== "text") return fail("Seuls les messages texte peuvent être modifiés");

  const { error } = await db().from("group_messages").update({ encrypted_content: await encrypt(content) }).eq("id", messageId);
  if (error) return fail("Erreur de modification");
  return ok({ message: { id: messageId, content } });
}

async function actionDeleteOwnMessage(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  const messageId = body["message_id"];
  if (!isValidUUID(messageId)) return fail("ID de message invalide");

  const { data: existing } = await db()
    .from("group_messages")
    .select("id, user_id, telegram_chat_id, encrypted_content, message_type")
    .eq("id", messageId)
    .maybeSingle();
  if (!existing) return ok();
  if (!isOwner(author, existing)) return fail("Non autorisé");

  await deleteMessageStorage(existing.message_type, existing.encrypted_content);
  const { error } = await db().from("group_messages").delete().eq("id", messageId);
  if (error) return fail("Erreur de suppression");
  return ok();
}

async function actionToggleReaction(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
  const status = await getChatStatus();
  if (!status.chat_enabled) return fail("Le tchat est temporairement fermé");

  const messageId = body["message_id"];
  const emoji = body["emoji"];
  if (!isValidUUID(messageId)) return fail("ID de message invalide");
  if (!isValidEmoji(emoji)) return fail("Emoji non autorisé");
  if (!(await checkRateLimit(authorRateKey(author, "chat_react"), 60, 1))) return fail("Trop de réactions, réessayez plus tard");

  const { data: msg } = await db().from("group_messages").select("id").eq("id", messageId).maybeSingle();
  if (!msg) return fail("Message introuvable");

  const userKey = authorClientId(author);
  const { data: mine } = await db()
    .from("group_message_reactions")
    .select("id, emoji")
    .eq("message_id", messageId)
    .eq("user_key", userKey);
  const existing = (mine || []).find((r: any) => r.emoji === emoji);
  let added = false;
  if (existing) {
    await db().from("group_message_reactions").delete().eq("id", existing.id);
  } else {
    if ((mine || []).length >= 5) return fail("Maximum 5 réactions différentes par message");
    const { error } = await db().from("group_message_reactions").insert({
      message_id: messageId,
      user_key: userKey,
      encrypted_username: await encrypt(author.displayName),
      emoji,
    });
    if (error && (error as any).code !== "23505") return fail("Erreur d'ajout");
    added = true;
  }

  const reactionsMap = await loadReactionsForMessages([messageId as string], userKey);
  return ok({ added, reactions: reactionsMap.get(messageId as string) || [] });
}

async function actionGetReactions(body: Json) {
  const author = await getAuthor(body);
  if (!author) return fail("Non authentifié");
  if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
  const messageId = body["message_id"];
  if (!isValidUUID(messageId)) return fail("ID de message invalide");
  const reactionsMap = await loadReactionsForMessages([messageId as string], authorClientId(author));
  return ok({ reactions: reactionsMap.get(messageId as string) || [] });
}

/* ── Dispatcher ── */
export async function handleChatAction(body: Json): Promise<Json> {
  try {
    const action = body?.["action"];
    if (!isString(action)) return fail("Action requise");
    switch (action) {
      case "get_chat_status": {
        const status = await getChatStatus();
        return ok(status);
      }
      case "get_messages": return actionGetMessages(body);
      case "get_members": return actionGetMembers(body);
      case "get_chat_stats": return actionGetChatStats(body);
      case "get_media": return actionGetMedia(body);
      case "get_audio": return actionGetAudio(body);
      case "get_links": return actionGetLinks(body);
      case "send_message": return actionSendMessage(body);
      case "send_media": return actionSendMedia(body);
      case "prepare_image_uploads": return actionPrepareImageUploads(body);
      case "commit_image_uploads": return actionCommitImageUploads(body);
      case "delete_message": return actionDeleteMessage(body);
      case "toggle_chat": return actionToggleChat(body);
      case "set_chat_reopen_at": return actionSetChatReopenAt(body);
      case "ban_user": return actionBanUser(body);
      case "unban_user": return actionUnbanUser(body);
      case "get_bans": return actionGetBans(body);
      case "bulk_delete_messages": return actionBulkDeleteMessages(body);
      case "edit_message": return actionEditMessage(body);
      case "delete_own_message": return actionDeleteOwnMessage(body);
      case "toggle_reaction": return actionToggleReaction(body);
      case "get_reactions": return actionGetReactions(body);
      default: return fail("Action inconnue");
    }
  } catch (e) {
    console.error("[group-chat] error", e);
    return fail("Erreur interne");
  }
}

/* ── Upload multipart (images / vocaux) ── */
export type UploadFileInput = { name: string; type: string; size: number; bytes: ArrayBuffer };

export async function handleChatUpload(auth: Json, files: { voice?: UploadFileInput; images?: UploadFileInput[] }): Promise<Json> {
  try {
    const author = await getAuthor(auth);
    if (!author) return fail("Non authentifié");
    if (await isAuthorBanned(author)) return fail("Vous êtes banni du tchat");
    const status = await getChatStatus();
    if (!status.chat_enabled) return fail("Le tchat est temporairement fermé");

    const folderId = authorFolderId(author);
    const insertBase = authorInsertBase(author);

    if (files.voice) {
      const voice = files.voice;
      if (!(await checkRateLimit(authorRateKey(author, "chat_voice"), 10, 1))) return fail("Trop de vocaux, réessayez dans un instant");
      if (!ALLOWED_AUDIO_TYPES.some((t) => voice.type.startsWith(t.split("/")[0]))) return fail("Format audio non supporté");
      if (voice.size > MAX_AUDIO_SIZE) return fail("Audio trop volumineux (max 10 Mo)");

      const ext = (voice.name.split(".").pop() || "webm").toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = `voice/${folderId}/${crypto.randomUUID()}.${ext || "webm"}`;
      const { error: uploadError } = await db().storage.from("chat-images").upload(path, voice.bytes, { contentType: voice.type, upsert: false, cacheControl: "31536000, immutable" });
      if (uploadError) return fail("Erreur d'upload audio");

      const { data: urlData } = db().storage.from("chat-images").getPublicUrl(path);
      const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(urlData.publicUrl)]);
      const { data: msg, error } = await db().from("group_messages").insert({
        ...insertBase, encrypted_username: encUsername, encrypted_content: encContent, message_type: "voice",
      }).select().single();
      if (error) return fail("Erreur d'envoi");
      await recordChatMember(author, encUsername);
      return ok({
        message: {
          id: msg.id, user_id: authorClientId(author), username: author.displayName,
          content: urlData.publicUrl, message_type: "voice", created_at: msg.created_at,
        },
      });
    }

    const images = files.images || [];
    if (images.length === 0) return fail("Image requise");
    if (images.length > 9) return fail("Maximum 9 images par envoi");
    if (!(await checkRateLimit(authorRateKey(author, "chat_img"), 10, 1))) return fail("Trop d'images, réessayez dans un instant");
    for (const f of images) {
      if (!ALLOWED_IMAGE_TYPES.includes(f.type)) return fail("Format non supporté (JPG, PNG, WebP, GIF)");
      if (f.size > MAX_IMAGE_SIZE) return fail("Image trop volumineuse (max 25 Mo)");
    }

    const groupId = images.length > 1 ? crypto.randomUUID() : null;
    const sentMessages: any[] = [];
    const clientId = authorClientId(author);

    for (const f of images) {
      const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = `${folderId}/${crypto.randomUUID()}.${ext || "jpg"}`;
      const { error: uploadError } = await db().storage.from("chat-images").upload(path, f.bytes, { contentType: f.type, upsert: false, cacheControl: "31536000, immutable" });
      if (uploadError) return fail("Erreur d'upload");
      const { data: urlData } = db().storage.from("chat-images").getPublicUrl(path);
      const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(urlData.publicUrl)]);
      const insertRow: Json = { ...insertBase, encrypted_username: encUsername, encrypted_content: encContent, message_type: "image" };
      if (groupId) insertRow["media_group_id"] = groupId;
      const { data: msg, error } = await db().from("group_messages").insert(insertRow).select().single();
      if (error) return fail("Erreur d'envoi");
      await recordChatMember(author, encUsername);
      sentMessages.push({
        id: msg.id, user_id: clientId, username: author.displayName,
        content: urlData.publicUrl, message_type: "image", created_at: msg.created_at,
        media_group_id: groupId,
      });
    }

    return ok({ message: sentMessages[0], messages: sentMessages });
  } catch (e) {
    console.error("[group-chat upload] error", e);
    return fail("Erreur interne");
  }
}
