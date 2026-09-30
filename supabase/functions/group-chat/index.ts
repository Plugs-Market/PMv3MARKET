import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

// CORS dynamique : reflète l'origine de la requête pour supporter automatiquement
// tous les domaines (preview Lovable, lovableproject.com, domaines custom, remix).
// L'authentification est faite via session_token dans le body (pas de cookies),
// donc il n'y a pas de risque CSRF lié à un Access-Control-Allow-Origin permissif.
function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

// Récupère le statut effectif du tchat. Si une heure de réouverture auto est passée, réactive et nettoie.
async function getChatStatus(supabase: any): Promise<{ chat_enabled: boolean; chat_reopen_at: string | null }> {
  const { data: settings } = await supabase
    .from("site_settings")
    .select("chat_enabled, chat_reopen_at")
    .eq("id", 1)
    .maybeSingle();
  let enabled: boolean = settings?.chat_enabled ?? true;
  let reopenAt: string | null = settings?.chat_reopen_at ?? null;
  if (!enabled && reopenAt && new Date(reopenAt).getTime() <= Date.now()) {
    await supabase
      .from("site_settings")
      .update({ chat_enabled: true, chat_reopen_at: null, updated_at: new Date().toISOString() })
      .eq("id", 1);
    enabled = true;
    reopenAt = null;
  }
  return { chat_enabled: enabled, chat_reopen_at: reopenAt };
}


const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const ALLOWED_AUDIO_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"];
const MAX_IMAGE_SIZE = 25 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_AUDIO_SIZE = 10 * 1024 * 1024;

function isVideoPath(p: string): boolean { return /\.(mp4|webm|mov)$/i.test(p); }
function deriveVideoPosterUrl(url: string, messageType: string): string | null {
  if (messageType !== "video") return null;
  try {
    const u = new URL(url);
    const nextPath = u.pathname.replace(/\.(mp4|webm|mov)$/i, ".poster.jpg");
    if (nextPath === u.pathname) return null;
    u.pathname = nextPath;
    u.search = "";
    return u.toString();
  } catch { return null; }
}

function isString(v: unknown): v is string { return typeof v === "string"; }
function isValidUUID(v: unknown): boolean { return isString(v) && UUID_RE.test(v); }
function isValidISODate(v: unknown): boolean { return isString(v) && ISO_DATE_RE.test(v) && !isNaN(Date.parse(v)); }
function sanitizeText(s: string): string { return s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ""); }

/* ── Origin check ── */
function isOriginAllowed(_req: Request): boolean {
  // CORS est volontairement dynamique pour que tous les domaines remix/custom
  // puissent utiliser la fonction sans allowlist codée en dur.
  return true;
}

/* ── AES helpers ── */
function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const raw = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!raw) throw new Error("AES_ENCRYPTION_KEY missing");
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    keyBytes = hexToBytes(raw);
  } else {
    const encoded = new TextEncoder().encode(raw);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _cachedKey;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(enc));
}

async function decrypt(encrypted: string): Promise<string> {
  try {
    const key = await getKey();
    const [ivB64, ctB64] = encrypted.split(":");
    if (!ivB64 || !ctB64) {
      const raw = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
      const iv = raw.slice(0, 12);
      const data = raw.slice(12);
      const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
      return new TextDecoder().decode(dec);
    }
    const iv = base64ToBytes(ivB64);
    const ciphertext = base64ToBytes(ctB64);
    const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new TextDecoder().decode(dec);
  } catch { return "[message chiffré]"; }
}

/* ── Storage cleanup helper ── */
async function deleteMessageStorage(
  supabase: ReturnType<typeof createClient>,
  messageType: string | null,
  encryptedContent: string | null,
): Promise<void> {
  try {
    if (!encryptedContent) return;
    // GIF/stickers = URL fournies par l'utilisateur : jamais supprimées du stockage.
    if (messageType !== "image" && messageType !== "voice" && messageType !== "video") return;
    const url = await decrypt(encryptedContent);
    if (!url || url === "[message chiffré]") return;
    const marker = "/storage/v1/object/public/chat-images/";
    const idx = url.indexOf(marker);
    if (idx === -1) return;
    const path = decodeURIComponent(url.slice(idx + marker.length).split("?")[0]);
    if (!path) return;
    const { error } = await supabase.storage.from("chat-images").remove([path]);
    if (error) console.error("storage cleanup failed", { path, error: error.message });
  } catch (e) {
    console.error("deleteMessageStorage exception", e);
  }
}


/* ── Auth helper ── */
async function authenticateUser(supabase: ReturnType<typeof createClient>, sessionToken: string) {
  if (!isString(sessionToken) || sessionToken.length < 10 || sessionToken.length > 512) return null;
  const tokenHash = await hashSessionToken(sessionToken);

  const { data: session } = await supabase.from("session_tokens").select("user_id, expires_at").in("token_hash", [tokenHash, await legacySessionTokenHash(sessionToken)]).maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;

  const { data: user } = await supabase.from("app_users").select("id, username, grade, grades").eq("id", session.user_id).maybeSingle();
  return user;
}

function isAdminUser(user: any): boolean {
  return user?.grade === "Admin" || (Array.isArray(user?.grades) && user.grades.includes("Admin"));
}

/* ── Telegram initData verification ── */
let _cachedTgKey: CryptoKey | null = null;
async function getTgKey(): Promise<CryptoKey> {
  if (_cachedTgKey) return _cachedTgKey;
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  _cachedTgKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return _cachedTgKey;
}
async function decryptTgToken(b64: string): Promise<string> {
  const key = await getTgKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

interface TgUser { id: number; username?: string; first_name?: string; last_name?: string; }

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
        return user;
      }
    }
    return null;
  } catch { return null; }
}

let _cachedBotTokens: string[] | null = null;
async function getBotTokens(supabase: ReturnType<typeof createClient>): Promise<string[]> {
  if (_cachedBotTokens) return _cachedBotTokens;
  const { data: cfg } = await supabase.from("telegram_config").select("bot_token_encrypted, backup_bot_token_encrypted").eq("id", 1).maybeSingle();
  const tokens: string[] = [];
  try { if (cfg?.bot_token_encrypted) tokens.push(await decryptTgToken(cfg.bot_token_encrypted)); } catch {}
  try { if (cfg?.backup_bot_token_encrypted) tokens.push(await decryptTgToken(cfg.backup_bot_token_encrypted)); } catch {}
  _cachedBotTokens = tokens;
  return tokens;
}

// Récupère les avatars Telegram, en rafraîchissant ceux périmés (>24h) ou manquants depuis l'API Telegram.
// SÉCURITÉ: Le token du bot ne doit JAMAIS apparaître dans une URL renvoyée au client.
// On télécharge la photo via l'API Telegram puis on la ré-upload dans le bucket public `chat-images`
// sous `tg-avatars/{chatId}.{ext}` et on ne stocke que cette URL publique sans token.
async function loadTgAvatars(
  supabase: ReturnType<typeof createClient>,
  tgChatIds: number[],
): Promise<Map<number, string | null>> {
  const tgAvatars = new Map<number, string | null>();
  if (tgChatIds.length === 0) return tgAvatars;

  const { data: tgRows } = await supabase
    .from("telegram_interactions")
    .select("chat_id, photo_url, photo_fetched_at")
    .in("chat_id", tgChatIds);

  const STALE_MS = 24 * 60 * 60 * 1000; // 24h
  const toFetch: number[] = [];
  const isLeakyUrl = (u: string | null | undefined) =>
    !!u && /api\.telegram\.org\/file\/bot/i.test(u);
  (tgRows || []).forEach((r: any) => {
    // Ne JAMAIS exposer une URL contenant le token: on masque et on force le rafraîchissement.
    const safe = isLeakyUrl(r.photo_url) ? null : (r.photo_url || null);
    tgAvatars.set(Number(r.chat_id), safe);
    const stale = !r.photo_fetched_at || (Date.now() - new Date(r.photo_fetched_at).getTime()) > STALE_MS;
    if (stale || isLeakyUrl(r.photo_url)) toFetch.push(Number(r.chat_id));
  });
  tgChatIds.forEach((id) => { if (!tgAvatars.has(id)) toFetch.push(id); });

  if (toFetch.length === 0) return tgAvatars;

  const tokens = await getBotTokens(supabase);
  if (tokens.length === 0) return tgAvatars;
  const botToken = tokens[0];

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";

  await Promise.all(Array.from(new Set(toFetch)).slice(0, 25).map(async (chatId) => {
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 3500);
      const photosRes = await fetch(`https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${chatId}&limit=1`, { signal: ctrl.signal });
      const photosData = await photosRes.json();
      clearTimeout(timeout);
      let photoUrl: string | null = null;
      const photoSizes = photosData?.result?.photos?.[0];
      if (Array.isArray(photoSizes) && photoSizes.length > 0) {
        const best = photoSizes[Math.min(1, photoSizes.length - 1)];
        const fileId = best?.file_id;
        if (fileId) {
          const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`);
          const fileData = await fileRes.json();
          const filePath = fileData?.result?.file_path;
          if (filePath) {
            // Téléchargement serveur (le token reste côté serveur) puis ré-upload dans Storage.
            const imgRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
            if (imgRes.ok) {
              const bytes = new Uint8Array(await imgRes.arrayBuffer());
              const extRaw = (filePath.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
              const ext = ["png", "webp", "jpg", "jpeg"].includes(extRaw) ? extRaw : "jpg";
              const contentType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
              const objectPath = `tg-avatars/${chatId}.${ext}`;
              const up = await supabase.storage.from("chat-images").upload(objectPath, bytes, {
                contentType,
                upsert: true,
                cacheControl: "86400",
              });
              if (!up.error) {
                photoUrl = `${supabaseUrl}/storage/v1/object/public/chat-images/${objectPath}?v=${Date.now()}`;
              }
            }
          }
        }
      }
      tgAvatars.set(chatId, photoUrl);
      await supabase.from("telegram_interactions").upsert({
        chat_id: chatId, photo_url: photoUrl, photo_fetched_at: new Date().toISOString(),
      }, { onConflict: "chat_id" });
    } catch { /* ignore */ }
  }));

  return tgAvatars;
}

type Author =
  | { kind: "app"; user: { id: string; username: string; grade: string; grades?: string[] }; displayName: string }
  | { kind: "tg"; tg: TgUser; displayName: string };

async function getAuthor(supabase: ReturnType<typeof createClient>, body: Record<string, unknown> | FormData): Promise<Author | null> {
  const get = (k: string): unknown => body instanceof FormData ? body.get(k) : body[k];
  const sessionToken = get("session_token");
  if (isString(sessionToken)) {
    const u = await authenticateUser(supabase, sessionToken);
    if (u) return { kind: "app", user: u as any, displayName: (u as any).username };
  }
  const initData = get("tg_init_data");
  if (isString(initData) && initData.length > 0) {
    const tokens = await getBotTokens(supabase);
    if (tokens.length === 0) return null;
    const tg = await verifyTelegramInitData(initData, tokens);
    if (tg) {
      const fullName = [tg.first_name, tg.last_name].filter((v) => typeof v === "string" && v.trim().length > 0).join(" ").trim();
      // Pas de @ devant le pseudo Telegram, pas d'exposition publique de l'ID
      const displayName = (tg.username && tg.username.trim().length > 0)
        ? tg.username.trim()
        : (fullName.length > 0 ? fullName : "Utilisateur Telegram");
      return { kind: "tg", tg, displayName };
    }
  }
  return null;
}

function authorRateKey(author: Author, prefix: string): string {
  return author.kind === "app" ? `${prefix}:${author.user.id}` : `${prefix}:tg${author.tg.id}`;
}

function authorClientId(author: Author): string {
  return author.kind === "app" ? author.user.id : `tg:${author.tg.id}`;
}

/**
 * Enregistre / met à jour un membre du tchat dans `chat_members`.
 * Cette table conserve l'auteur même si tous ses messages sont supprimés.
 * Appelé en fire-and-forget après chaque insertion réussie d'un message.
 */
function recordChatMember(
  supabase: ReturnType<typeof createClient>,
  author: Author,
  encUsername: string,
  increment = 1,
): void {
  try {
    const subjectKey = author.kind === "app" ? `u:${author.user.id}` : `tg:${author.tg.id}`;
    const appUserId = author.kind === "app" ? author.user.id : null;
    const tgChatId = author.kind === "tg" ? author.tg.id : null;
    const nowIso = new Date().toISOString();
    (async () => {
      const { data: existing } = await supabase
        .from("chat_members")
        .select("message_count")
        .eq("subject_key", subjectKey)
        .maybeSingle();
      if (existing) {
        await supabase
          .from("chat_members")
          .update({
            encrypted_username: encUsername,
            message_count: (existing.message_count || 0) + increment,
            last_message_at: nowIso,
          })
          .eq("subject_key", subjectKey);
      } else {
        await supabase.from("chat_members").insert({
          subject_key: subjectKey,
          app_user_id: appUserId,
          telegram_chat_id: tgChatId,
          encrypted_username: encUsername,
          message_count: increment,
          first_message_at: nowIso,
          last_message_at: nowIso,
        });
      }
    })().catch(() => {});
  } catch { /* ignore */ }
}

/* ── Rate limiting ── */
async function checkRateLimit(supabase: ReturnType<typeof createClient>, key: string, maxAttempts: number, windowMinutes: number): Promise<boolean> {
  const windowStart = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const { data: existing } = await supabase.from("rate_limits").select("id, attempts").eq("key", key).gte("window_start", windowStart).maybeSingle();

  if (existing) {
    if (existing.attempts >= maxAttempts) return false;
    supabase.from("rate_limits").update({ attempts: existing.attempts + 1 }).eq("id", existing.id).then(() => {});
    return true;
  }
  supabase.from("rate_limits").insert({ key, attempts: 1 }).then(() => {});
  if (Math.random() < 0.01) {
    supabase.from("rate_limits").delete().lt("window_start", windowStart).then(() => {});
  }
  return true;
}


/* ── Check ban ── */
async function isAuthorBanned(supabase: ReturnType<typeof createClient>, author: Author): Promise<boolean> {
  let query = supabase.from("chat_bans").select("id, expires_at").eq("is_active", true).limit(1);
  if (author.kind === "app") query = query.eq("user_id", author.user.id);
  else query = query.eq("telegram_chat_id", author.tg.id);
  const { data } = await query;
  if (!data || data.length === 0) return false;
  const ban = data[0];
  if (ban.expires_at && new Date(ban.expires_at) < new Date()) {
    await supabase.from("chat_bans").update({ is_active: false }).eq("id", ban.id);
    return false;
  }
  return true;
}

/* ── Reactions helpers ── */
const ALLOWED_REACTION_EMOJIS = ["👍","❤️","🔥","😂","😮","😢","🙏","👏","🎉","💯","😍","🤔","😡","👀","🙌","💪"];
function isValidEmoji(v: unknown): v is string {
  return isString(v) && ALLOWED_REACTION_EMOJIS.includes(v);
}

async function loadReactionsForMessages(
  supabase: ReturnType<typeof createClient>,
  messageIds: string[],
  selfKey: string | null,
): Promise<Map<string, Array<{ emoji: string; count: number; users: string[]; mine: boolean }>>> {
  const result = new Map<string, Array<{ emoji: string; count: number; users: string[]; mine: boolean }>>();
  if (messageIds.length === 0) return result;
  const { data: rows } = await supabase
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
    const uname = await decryptCached(r.encrypted_username);
    acc.users.push(uname);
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

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Block requests from unauthorized origins
  if (!isOriginAllowed(req)) {
    return json({ success: false, error: "Origine non autorisée" }, 403, cors);
  }

  if (req.method !== "POST") return json({ success: false, error: "Méthode non autorisée" }, 405, cors);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    const contentType = req.headers.get("content-type") || "";

    /* ── Image upload (multipart/form-data) ── */
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const imageFile = formData.get("image") as File | null;
      const voiceFile = formData.get("voice") as File | null;

      const author = await getAuthor(supabase, formData);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);

      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      const status = await getChatStatus(supabase);
      if (!status.chat_enabled) return json({ success: false, error: "Le tchat est temporairement fermé" }, 403, cors);

      const folderId = author.kind === "app" ? author.user.id : `tg${author.tg.id}`;
      const insertBase: Record<string, unknown> = author.kind === "app"
        ? { user_id: author.user.id, source: "app" }
        : { user_id: null, telegram_chat_id: author.tg.id, source: "telegram" };

      /* ── Voice upload ── */
      if (voiceFile && voiceFile instanceof File) {
        const allowed = await checkRateLimit(supabase, authorRateKey(author, "chat_voice"), 10, 1);
        if (!allowed) return json({ success: false, error: "Trop de vocaux, réessayez dans un instant" }, 429, cors);

        if (!ALLOWED_AUDIO_TYPES.some((t) => voiceFile.type.startsWith(t.split("/")[0]))) {
          return json({ success: false, error: "Format audio non supporté" }, 400, cors);
        }
        if (voiceFile.size > MAX_AUDIO_SIZE) return json({ success: false, error: "Audio trop volumineux (max 10 Mo)" }, 400, cors);

        const ext = voiceFile.name.split(".").pop()?.toLowerCase() || "webm";
        const safeName = `${crypto.randomUUID()}.${ext.replace(/[^a-z0-9]/g, "")}`;
        const path = `voice/${folderId}/${safeName}`;

        const arrayBuffer = await voiceFile.arrayBuffer();
        const { error: uploadError } = await supabase.storage.from("chat-images").upload(path, arrayBuffer, { contentType: voiceFile.type, upsert: false });
        if (uploadError) return json({ success: false, error: "Erreur d'upload audio" }, 500, cors);

        const { data: urlData } = supabase.storage.from("chat-images").getPublicUrl(path);
        const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(urlData.publicUrl)]);

        const { data: msg, error } = await supabase.from("group_messages").insert({
          ...insertBase, encrypted_username: encUsername, encrypted_content: encContent, message_type: "voice",
        }).select().single();

        if (error) return json({ success: false, error: "Erreur d'envoi" }, 500, cors);
        recordChatMember(supabase, author, encUsername);

        return json({
          success: true,
          message: { id: msg.id, user_id: authorClientId(author), username: author.displayName, content: urlData.publicUrl, message_type: "voice", created_at: msg.created_at },
        }, 200, cors);
      }

      /* ── Image upload (1 à 9 fichiers) ── */
      // Collecte: image (legacy single) + image0..image8 (multi)
      const imageFiles: File[] = [];
      if (imageFile && imageFile instanceof File) imageFiles.push(imageFile);
      for (let i = 0; i < 9; i++) {
        const f = formData.get(`image${i}`);
        if (f && f instanceof File) imageFiles.push(f);
      }
      if (imageFiles.length === 0) return json({ success: false, error: "Image requise" }, 400, cors);
      if (imageFiles.length > 9) return json({ success: false, error: "Maximum 9 images par envoi" }, 400, cors);

      const allowed = await checkRateLimit(supabase, authorRateKey(author, "chat_img"), 10, 1);
      if (!allowed) return json({ success: false, error: "Trop d'images, réessayez dans un instant" }, 429, cors);

      for (const f of imageFiles) {
        if (!ALLOWED_IMAGE_TYPES.includes(f.type)) return json({ success: false, error: "Format non supporté (JPG, PNG, WebP, GIF)" }, 400, cors);
        if (f.size > MAX_IMAGE_SIZE) return json({ success: false, error: "Image trop volumineuse (max 25 Mo)" }, 400, cors);
      }

      const groupId = imageFiles.length > 1 ? crypto.randomUUID() : null;
      const sentMessages: any[] = [];
      const clientId = authorClientId(author);

      for (const f of imageFiles) {
        const ext = f.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeName = `${crypto.randomUUID()}.${ext.replace(/[^a-z0-9]/g, "")}`;
        const path = `${folderId}/${safeName}`;
        const arrayBuffer = await f.arrayBuffer();
        const { error: uploadError } = await supabase.storage.from("chat-images").upload(path, arrayBuffer, { contentType: f.type, upsert: false });
        if (uploadError) return json({ success: false, error: "Erreur d'upload" }, 500, cors);
        const { data: urlData } = supabase.storage.from("chat-images").getPublicUrl(path);
        const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(urlData.publicUrl)]);
        const insertRow: Record<string, unknown> = {
          ...insertBase,
          encrypted_username: encUsername,
          encrypted_content: encContent,
          message_type: "image",
        };
        if (groupId) insertRow.media_group_id = groupId;
        const { data: msg, error } = await supabase.from("group_messages").insert(insertRow).select().single();
        if (error) return json({ success: false, error: "Erreur d'envoi" }, 500, cors);
        recordChatMember(supabase, author, encUsername);
        sentMessages.push({
          id: msg.id, user_id: clientId, username: author.displayName,
          content: urlData.publicUrl, message_type: "image", created_at: msg.created_at,
          media_group_id: groupId,
        });
      }

      // Compat: si un seul fichier, on renvoie aussi `message`
      return json({
        success: true,
        message: sentMessages[0],
        messages: sentMessages,
      }, 200, cors);
    }

    /* ── JSON actions ── */
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ success: false, error: "Corps de requête invalide" }, 400, cors); }

    const { action } = body;
    if (!isString(action)) return json({ success: false, error: "Action requise" }, 400, cors);

    if (action === "get_chat_status") {
      const status = await getChatStatus(supabase);
      return json({ success: true, chat_enabled: status.chat_enabled, chat_reopen_at: status.chat_reopen_at }, 200, cors);
    }

    /* ── prepare_image_uploads: génère des signed upload URLs (uploads directs client → bucket) ── */
    if (action === "prepare_image_uploads") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      const status2 = await getChatStatus(supabase);
      if (!status2.chat_enabled) return json({ success: false, error: "Le tchat est temporairement fermé" }, 403, cors);

      const files = body.files;
      if (!Array.isArray(files) || files.length === 0) return json({ success: false, error: "files requis" }, 400, cors);
      if (files.length > 9) return json({ success: false, error: "Maximum 9 fichiers par envoi" }, 400, cors);

      const isAuthorAdmin = author.kind === "app" && isAdminUser(author.user);
      let hasVideo = false;
      for (const f of files) {
        const t = (f as any)?.type;
        const s = (f as any)?.size;
        if (!isString(t)) return json({ success: false, error: "Format non supporté" }, 400, cors);
        if (ALLOWED_IMAGE_TYPES.includes(t)) {
          if (typeof s !== "number" || s <= 0 || s > MAX_IMAGE_SIZE) return json({ success: false, error: "Image trop volumineuse" }, 400, cors);
        } else if (ALLOWED_VIDEO_TYPES.includes(t)) {
          if (!isAuthorAdmin) return json({ success: false, error: "Seuls les administrateurs peuvent envoyer des vidéos" }, 403, cors);
          if (typeof s !== "number" || s <= 0 || s > MAX_VIDEO_SIZE) return json({ success: false, error: "Vidéo trop volumineuse (max 50 Mo)" }, 400, cors);
          hasVideo = true;
        } else {
          return json({ success: false, error: "Format non supporté" }, 400, cors);
        }
      }
      // Pas de mix vidéo + autres fichiers (simplifie le rendu et évite les media groups mixtes)
      if (hasVideo && files.length > 1) return json({ success: false, error: "Envoyez la vidéo seule" }, 400, cors);

      const allowed = await checkRateLimit(supabase, authorRateKey(author, hasVideo ? "chat_vid" : "chat_img"), hasVideo ? 3 : 10, 1);
      if (!allowed) return json({ success: false, error: "Trop d'envois, réessayez dans un instant" }, 429, cors);

      const folderId = author.kind === "app" ? author.user.id : `tg${author.tg.id}`;
      const uploads: { path: string; token: string; posterPath?: string; posterToken?: string }[] = [];
      for (const f of files) {
        const mime: string = (f as any).type;
        let ext = "jpg";
        const isVideo = ALLOWED_VIDEO_TYPES.includes(mime);
        if (ALLOWED_VIDEO_TYPES.includes(mime)) {
          ext = mime === "video/webm" ? "webm" : mime === "video/quicktime" ? "mov" : "mp4";
        } else {
          ext = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : mime === "image/gif" ? "gif" : "jpg";
        }
        const baseName = crypto.randomUUID();
        const path = `${folderId}/${baseName}.${ext}`;
        const { data, error } = await (supabase.storage.from("chat-images") as any).createSignedUploadUrl(path);
        if (error || !data?.token) return json({ success: false, error: "Préparation upload échouée" }, 500, cors);
        if (isVideo) {
          const posterPath = `${folderId}/${baseName}.poster.jpg`;
          const poster = await (supabase.storage.from("chat-images") as any).createSignedUploadUrl(posterPath);
          if (!poster.error && poster.data?.token) uploads.push({ path, token: data.token, posterPath, posterToken: poster.data.token });
          else uploads.push({ path, token: data.token });
        } else uploads.push({ path, token: data.token });
      }
      return json({ success: true, uploads }, 200, cors);
    }

    /* ── commit_image_uploads: chiffre + insère les messages pour des fichiers déjà uploadés ── */
    if (action === "commit_image_uploads") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      const paths = body.paths;
      if (!Array.isArray(paths) || paths.length === 0 || paths.length > 9) {
        return json({ success: false, error: "paths invalide" }, 400, cors);
      }
      const folderId = author.kind === "app" ? author.user.id : `tg${author.tg.id}`;
      const insertBase: Record<string, unknown> = author.kind === "app"
        ? { user_id: author.user.id, source: "app" }
        : { user_id: null, telegram_chat_id: author.tg.id, source: "telegram" };

      const isAuthorAdmin = author.kind === "app" && isAdminUser(author.user);
      let containsVideo = false;
      for (const p of paths) {
        if (!isString(p) || !p.startsWith(`${folderId}/`) || p.includes("..")) {
          return json({ success: false, error: "Path non autorisé" }, 403, cors);
        }
        if (isVideoPath(p)) {
          if (!isAuthorAdmin) return json({ success: false, error: "Vidéo non autorisée" }, 403, cors);
          containsVideo = true;
        }
      }
      if (containsVideo && paths.length > 1) return json({ success: false, error: "Vidéo seule autorisée" }, 400, cors);

      const groupId = (paths.length > 1 && !containsVideo) ? crypto.randomUUID() : null;
      const sentMessages: any[] = [];
      const clientId = authorClientId(author);

      for (const path of paths) {
        const isVid = isVideoPath(path as string);
        const msgType = isVid ? "video" : "image";
        const { data: urlData } = supabase.storage.from("chat-images").getPublicUrl(path as string);
        const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(urlData.publicUrl)]);
        const insertRow: Record<string, unknown> = {
          ...insertBase,
          encrypted_username: encUsername,
          encrypted_content: encContent,
          message_type: msgType,
        };
        if (groupId) insertRow.media_group_id = groupId;
        const { data: msg, error } = await supabase.from("group_messages").insert(insertRow).select().single();
        if (error) return json({ success: false, error: "Erreur d'envoi" }, 500, cors);
        recordChatMember(supabase, author, encUsername);
        sentMessages.push({
          id: msg.id, user_id: clientId, username: author.displayName,
          content: urlData.publicUrl, message_type: msgType, created_at: msg.created_at,
          poster_url: deriveVideoPosterUrl(urlData.publicUrl, msgType),
          media_group_id: groupId,
        });
      }

      return json({ success: true, message: sentMessages[0], messages: sentMessages }, 200, cors);
    }


    /* ── get_messages: AUTH (session ou Telegram) ── */
    if (action === "get_messages") {
      const rawLimit = body.limit;
      const limit = typeof rawLimit === "number" && Number.isInteger(rawLimit) ? Math.max(1, Math.min(rawLimit, 200)) : 50;
      const before = body.before;
      const since = body.since;
      if (before !== undefined && before !== null && !isValidISODate(before)) {
        return json({ success: false, error: "Paramètre 'before' invalide" }, 400, cors);
      }
      if (since !== undefined && since !== null && !isValidISODate(since)) {
        return json({ success: false, error: "Paramètre 'since' invalide" }, 400, cors);
      }

      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      let msgQuery = supabase
        .from("group_messages")
        .select("id, user_id, telegram_chat_id, encrypted_username, encrypted_content, message_type, created_at, reply_to_id, reply_to_username, reply_to_content, media_group_id")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (before) msgQuery = msgQuery.lt("created_at", before as string);
      if (since) msgQuery = msgQuery.gt("created_at", since as string);

      const msgRes = await msgQuery;
      if (msgRes.error) return json({ success: false, error: "Erreur de lecture" }, 500, cors);

      checkRateLimit(supabase, authorRateKey(author, "chat_read"), 60, 1).catch(() => {});

      const messages = msgRes.data || [];
      const decrypted = await Promise.all(
        messages.map(async (m: any) => {
          const content = await decrypt(m.encrypted_content);
          return {
            id: m.id,
            user_id: m.user_id ?? (m.telegram_chat_id != null ? `tg:${m.telegram_chat_id}` : null),
            telegram_chat_id: m.telegram_chat_id ?? null,
            app_user_id: m.user_id ?? null,
            username: await decrypt(m.encrypted_username),
            content,
            poster_url: deriveVideoPosterUrl(content, m.message_type),
            message_type: m.message_type, created_at: m.created_at,
            media_group_id: m.media_group_id || null,
            reply_to_id: m.reply_to_id || null,
            reply_to_username: m.reply_to_username ? await decrypt(m.reply_to_username) : null,
            reply_to_content: m.reply_to_content ? await decrypt(m.reply_to_content) : null,
          };
        })
      );

      // ----- Enrichissement des avatars -----
      const appUserIds = Array.from(new Set(decrypted.map((m) => m.app_user_id).filter((v): v is string => !!v)));
      const tgChatIds = Array.from(new Set(decrypted.map((m) => m.telegram_chat_id).filter((v): v is number => v != null)));

      const appAvatars = new Map<string, string | null>();
      const appAdmins = new Map<string, boolean>();
      if (appUserIds.length > 0) {
        const { data: appUsers } = await supabase.from("app_users").select("id, avatar_url, grade, grades").in("id", appUserIds);
        (appUsers || []).forEach((u: any) => {
          appAvatars.set(u.id, u.avatar_url || null);
          const isAdmin = u.grade === "Admin" || (Array.isArray(u.grades) && u.grades.includes("Admin"));
          appAdmins.set(u.id, !!isAdmin);
        });
      }

      const tgAvatars = await loadTgAvatars(supabase, tgChatIds);

      const enriched = decrypted.map((m) => {
        let avatar_url: string | null = null;
        if (m.app_user_id) avatar_url = appAvatars.get(m.app_user_id) || null;
        else if (m.telegram_chat_id != null) avatar_url = tgAvatars.get(Number(m.telegram_chat_id)) || null;
        const is_admin = m.app_user_id ? !!appAdmins.get(m.app_user_id) : false;
        const { app_user_id, telegram_chat_id, ...rest } = m as any;
        return { ...rest, avatar_url, is_admin };
      });

      // ----- Reactions -----
      const selfKey = authorClientId(author);
      const reactionsMap = await loadReactionsForMessages(supabase, enriched.map((m) => m.id), selfKey);
      const enrichedWithReactions = enriched.map((m) => ({ ...m, reactions: reactionsMap.get(m.id) || [] }));

      return json({ success: true, messages: enrichedWithReactions.reverse() }, 200, cors);
    }



    /* ── get_members: liste persistante des membres ayant déjà discuté ── */
    if (action === "get_members") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      checkRateLimit(supabase, authorRateKey(author, "chat_members"), 30, 1).catch(() => {});

      const { data: rows, error } = await supabase
        .from("chat_members")
        .select("subject_key, app_user_id, telegram_chat_id, encrypted_username, last_message_at, message_count")
        .order("last_message_at", { ascending: false })
        .limit(5000);
      if (error) return json({ success: false, error: "Erreur de lecture" }, 500, cors);

      const members = rows || [];
      const appUserIds = members.map((m: any) => m.app_user_id).filter((v: any): v is string => !!v);
      const tgChatIds = members.map((m: any) => m.telegram_chat_id).filter((v: any): v is number => v != null);

      const appAvatars = new Map<string, string | null>();
      if (appUserIds.length > 0) {
        const { data: appUsers } = await supabase.from("app_users").select("id, avatar_url").in("id", appUserIds);
        (appUsers || []).forEach((u: any) => appAvatars.set(u.id, u.avatar_url || null));
      }

      const tgAvatars = await loadTgAvatars(supabase, tgChatIds);

      // Sessions actives au cours des 3 dernières heures
      const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      const onlineApp = new Set<string>();
      const onlineTg = new Set<number>();
      if (appUserIds.length > 0) {
        const { data: us } = await supabase
          .from("user_session_history")
          .select("user_id")
          .in("user_id", appUserIds)
          .gte("last_seen_at", threeHoursAgo);
        (us || []).forEach((r: any) => { if (r.user_id) onlineApp.add(r.user_id); });
      }
      if (tgChatIds.length > 0) {
        const { data: ts } = await supabase
          .from("user_session_history")
          .select("telegram_chat_id")
          .in("telegram_chat_id", tgChatIds)
          .gte("last_seen_at", threeHoursAgo);
        (ts || []).forEach((r: any) => { if (r.telegram_chat_id != null) onlineTg.add(r.telegram_chat_id); });
      }

      const enriched = await Promise.all(members.map(async (m: any) => {
        let avatar_url: string | null = null;
        if (m.app_user_id) avatar_url = appAvatars.get(m.app_user_id) || null;
        else if (m.telegram_chat_id != null) avatar_url = tgAvatars.get(m.telegram_chat_id) || null;
        const is_online = m.app_user_id
          ? onlineApp.has(m.app_user_id)
          : (m.telegram_chat_id != null ? onlineTg.has(m.telegram_chat_id) : false);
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

      const online_count = enriched.filter((e) => e.is_online).length;
      return json({ success: true, members: enriched, online_count, total_count: enriched.length }, 200, cors);
    }

    /* ── get_chat_stats: comptes légers (total + en ligne 3h) pour le header du tchat ── */
    if (action === "get_chat_stats") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);

      const { data: members } = await supabase
        .from("chat_members")
        .select("app_user_id, telegram_chat_id");
      const list = members || [];
      const appUserIds = list.map((m: any) => m.app_user_id).filter((v: any): v is string => !!v);
      const tgChatIds = list.map((m: any) => m.telegram_chat_id).filter((v: any): v is number => v != null);

      const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      const onlineApp = new Set<string>();
      const onlineTg = new Set<number>();
      if (appUserIds.length > 0) {
        const { data: us } = await supabase
          .from("user_session_history")
          .select("user_id")
          .in("user_id", appUserIds)
          .gte("last_seen_at", threeHoursAgo);
        (us || []).forEach((r: any) => { if (r.user_id) onlineApp.add(r.user_id); });
      }
      if (tgChatIds.length > 0) {
        const { data: ts } = await supabase
          .from("user_session_history")
          .select("telegram_chat_id")
          .in("telegram_chat_id", tgChatIds)
          .gte("last_seen_at", threeHoursAgo);
        (ts || []).forEach((r: any) => { if (r.telegram_chat_id != null) onlineTg.add(r.telegram_chat_id); });
      }

      let online = 0;
      for (const m of list) {
        if ((m as any).app_user_id && onlineApp.has((m as any).app_user_id)) online++;
        else if ((m as any).telegram_chat_id != null && onlineTg.has((m as any).telegram_chat_id)) online++;
      }
      return json({ success: true, total: list.length, online }, 200, cors);
    }

    /* ── get_media: liste des médias (photos) partagés dans le tchat ── */
    if (action === "get_media") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      checkRateLimit(supabase, authorRateKey(author, "chat_media"), 30, 1).catch(() => {});

      const { data: rows, error } = await supabase
        .from("group_messages")
        .select("id, encrypted_content, message_type, created_at")
        .in("message_type", ["image"])
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) return json({ success: false, error: "Erreur de lecture" }, 500, cors);

      const media = await Promise.all((rows || []).map(async (m: any) => ({
        id: m.id,
        url: await decrypt(m.encrypted_content),
        message_type: m.message_type,
        created_at: m.created_at,
      })));

      return json({ success: true, media }, 200, cors);
    }

    /* ── get_audio: liste des messages vocaux partagés dans le tchat ── */
    if (action === "get_audio") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      checkRateLimit(supabase, authorRateKey(author, "chat_audio"), 30, 1).catch(() => {});

      const { data: rows, error } = await supabase
        .from("group_messages")
        .select("id, user_id, telegram_chat_id, encrypted_username, encrypted_content, message_type, created_at")
        .eq("message_type", "voice")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) return json({ success: false, error: "Erreur de lecture" }, 500, cors);

      const audio = await Promise.all((rows || []).map(async (m: any) => ({
        id: m.id,
        url: await decrypt(m.encrypted_content),
        username: m.encrypted_username ? await decrypt(m.encrypted_username) : "Inconnu",
        message_type: m.message_type,
        created_at: m.created_at,
      })));

      return json({ success: true, audio }, 200, cors);
    }

    /* ── get_links: liste des liens partagés dans les messages texte ── */
    if (action === "get_links") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      checkRateLimit(supabase, authorRateKey(author, "chat_links"), 30, 1).catch(() => {});

      const { data: rows, error } = await supabase
        .from("group_messages")
        .select("id, encrypted_username, encrypted_content, message_type, created_at")
        .eq("message_type", "text")
        .order("created_at", { ascending: false })
        .limit(800);
      if (error) return json({ success: false, error: "Erreur de lecture" }, 500, cors);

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

      // Fetch OG metadata (cap to 40 to limit latency)
      const TO_FETCH = items.slice(0, 40);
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
      const isPrivateIp = (ip: string): boolean => {
        if (!ip) return true;
        // IPv6
        if (ip.includes(":")) {
          const lo = ip.toLowerCase();
          if (lo === "::1" || lo === "::" ) return true;
          if (lo.startsWith("fc") || lo.startsWith("fd")) return true; // ULA
          if (lo.startsWith("fe80")) return true; // link-local
          if (lo.startsWith("::ffff:")) return isPrivateIp(lo.slice(7));
          return false;
        }
        const p = ip.split(".").map((n) => parseInt(n, 10));
        if (p.length !== 4 || p.some((n) => isNaN(n) || n < 0 || n > 255)) return true;
        const [a, b] = p;
        if (a === 10) return true;
        if (a === 127) return true;
        if (a === 0) return true;
        if (a === 169 && b === 254) return true; // link-local + cloud metadata 169.254.169.254
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
        if (a >= 224) return true; // multicast / reserved
        return false;
      };
      const isSafeUrl = async (u: string): Promise<boolean> => {
        let parsed: URL;
        try { parsed = new URL(u); } catch { return false; }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
        const host = parsed.hostname.replace(/^\[|\]$/g, "");
        const blockedHosts = new Set(["localhost", "ip6-localhost", "ip6-loopback", "metadata.google.internal", "metadata"]);
        if (blockedHosts.has(host.toLowerCase())) return false;
        // If literal IP
        if (/^[0-9.]+$/.test(host) || host.includes(":")) {
          return !isPrivateIp(host);
        }
        try {
          const [a, aaaa] = await Promise.all([
            Deno.resolveDns(host, "A").catch(() => [] as string[]),
            Deno.resolveDns(host, "AAAA").catch(() => [] as string[]),
          ]);
          const ips = [...a, ...aaaa];
          if (ips.length === 0) return false;
          return ips.every((ip) => !isPrivateIp(ip));
        } catch {
          return false;
        }
      };

      await Promise.all(TO_FETCH.map(async (it) => {
        try {
          if (!(await isSafeUrl(it.url))) return;
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 4000);
          const res = await fetch(it.url, {
            redirect: "manual",
            signal: ctrl.signal,
            headers: { "User-Agent": "Mozilla/5.0 (compatible; ShopLinkPreviewBot/1.0)" },
          });
          clearTimeout(t);
          // Manually follow up to 3 safe redirects
          let response = res;
          let hops = 0;
          while (response.status >= 300 && response.status < 400 && hops < 3) {
            const loc = response.headers.get("location");
            if (!loc) break;
            const next = new URL(loc, it.url).toString();
            if (!(await isSafeUrl(next))) { try { await response.body?.cancel(); } catch {} return; }
            const ctrl2 = new AbortController();
            const t2 = setTimeout(() => ctrl2.abort(), 4000);
            try { await response.body?.cancel(); } catch {}
            response = await fetch(next, {
              redirect: "manual",
              signal: ctrl2.signal,
              headers: { "User-Agent": "Mozilla/5.0 (compatible; ShopLinkPreviewBot/1.0)" },
            });
            clearTimeout(t2);
            hops++;
          }
          if (!response.ok) return;
          const ct = response.headers.get("content-type") || "";
          if (!ct.includes("text/html")) return;
          const buf = await response.arrayBuffer();
          const html = new TextDecoder("utf-8", { fatal: false }).decode(buf.slice(0, 200_000));
          const title = pickMeta(html, ["og:title", "twitter:title"]) || (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim());
          const description = pickMeta(html, ["og:description", "twitter:description", "description"]);
          let image = pickMeta(html, ["og:image", "twitter:image"]);
          if (image && image.startsWith("//")) image = "https:" + image;
          if (image && image.startsWith("/")) { try { image = new URL(image, it.url).toString(); } catch { image = undefined; } }
          it.title = title ? decodeEntities(title) : undefined;
          it.description = description;
          it.image = image;
        } catch { /* ignore */ }
      }));

      return json({ success: true, links: items }, 200, cors);
    }





    if (action === "send_message") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);

      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      const sendStatus = await getChatStatus(supabase);
      const isAdmin = author.kind === "app" && isAdminUser(author.user);
      if (!sendStatus.chat_enabled && !isAdmin) {
        return json({ success: false, error: "Le tchat est temporairement fermé" }, 403, cors);
      }

      const allowed = await checkRateLimit(supabase, authorRateKey(author, "chat_send"), 30, 1);
      if (!allowed) return json({ success: false, error: "Trop de messages, réessayez dans un instant" }, 429, cors);

      const rawContent = body.content;
      if (!isString(rawContent)) return json({ success: false, error: "Contenu invalide" }, 400, cors);
      const content = sanitizeText(rawContent.trim());
      if (content.length === 0 || content.length > 2000) return json({ success: false, error: "Message invalide (1-2000 caractères)" }, 400, cors);

      const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(content)]);

      // Handle reply
      let replyToId: string | null = null;
      let replyToUsername: string | null = null;
      let replyToContent: string | null = null;
      if (isValidUUID(body.reply_to_id)) {
        const { data: replyMsg } = await supabase.from("group_messages").select("id, encrypted_username, encrypted_content, message_type").eq("id", body.reply_to_id as string).maybeSingle();
        if (replyMsg) {
          replyToId = replyMsg.id;
          const [decUser, decContent] = await Promise.all([decrypt(replyMsg.encrypted_username), decrypt(replyMsg.encrypted_content)]);
          replyToUsername = await encrypt(decUser);
          replyToContent = replyMsg.message_type === "image" ? await encrypt("📷 Image") : replyMsg.message_type === "video" ? await encrypt("🎥 Vidéo") : await encrypt(decContent.substring(0, 100));
        }
      }

      const insertBase: Record<string, unknown> = author.kind === "app"
        ? { user_id: author.user.id, source: "app" }
        : { user_id: null, telegram_chat_id: author.tg.id, source: "telegram" };

      const { data: msg, error } = await supabase.from("group_messages").insert({
        ...insertBase, encrypted_username: encUsername, encrypted_content: encContent, message_type: "text",
        reply_to_id: replyToId, reply_to_username: replyToUsername, reply_to_content: replyToContent,
      }).select().single();

      if (error) return json({ success: false, error: "Erreur d'envoi" }, 500, cors);
      recordChatMember(supabase, author, encUsername);
      return json({
        success: true,
        message: {
          id: msg.id, user_id: authorClientId(author), username: author.displayName, content, message_type: "text", created_at: msg.created_at,
          reply_to_id: replyToId,
          reply_to_username: replyToId ? await decrypt(replyToUsername!) : null,
          reply_to_content: replyToId ? await decrypt(replyToContent!) : null,
        },
      }, 200, cors);
    }

    if (action === "send_media") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      const mediaStatus = await getChatStatus(supabase);
      const isAdmin = author.kind === "app" && isAdminUser(author.user);
      if (!mediaStatus.chat_enabled && !isAdmin) {
        return json({ success: false, error: "Le tchat est temporairement fermé" }, 403, cors);
      }

      const allowed = await checkRateLimit(supabase, authorRateKey(author, "chat_send"), 30, 1);
      if (!allowed) return json({ success: false, error: "Trop de messages, réessayez dans un instant" }, 429, cors);

      const mediaType = (body as any).media_type;
      const url = (body as any).url;
      if (mediaType !== "sticker" && mediaType !== "gif") return json({ success: false, error: "Type média invalide" }, 400, cors);
      if (!isString(url) || url.length > 1024) return json({ success: false, error: "URL invalide" }, 400, cors);

      const allowedHosts = ["supabase.co", "tenor.com", "tenor.googleapis.com", "media.tenor.com", "c.tenor.com"];
      try {
        const u = new URL(url);
        if (!allowedHosts.some((h) => u.hostname === h || u.hostname.endsWith("." + h))) {
          return json({ success: false, error: "Source média non autorisée" }, 400, cors);
        }
      } catch {
        return json({ success: false, error: "URL invalide" }, 400, cors);
      }

      const [encUsername, encContent] = await Promise.all([encrypt(author.displayName), encrypt(url)]);

      let replyToId: string | null = null;
      let replyToUsername: string | null = null;
      let replyToContent: string | null = null;
      if (isValidUUID(body.reply_to_id)) {
        const { data: replyMsg } = await supabase.from("group_messages").select("id, encrypted_username, encrypted_content, message_type").eq("id", body.reply_to_id as string).maybeSingle();
        if (replyMsg) {
          replyToId = replyMsg.id;
          const [decUser, decContent] = await Promise.all([decrypt(replyMsg.encrypted_username), decrypt(replyMsg.encrypted_content)]);
          replyToUsername = await encrypt(decUser);
          const previewMap: Record<string, string> = { image: "📷 Image", video: "🎥 Vidéo", voice: "🎤 Vocal", sticker: "💟 Sticker", gif: "🎞️ GIF" };
          const preview = previewMap[replyMsg.message_type] || decContent.substring(0, 100);
          replyToContent = await encrypt(preview);
        }
      }

      const insertBase: Record<string, unknown> = author.kind === "app"
        ? { user_id: author.user.id, source: "app" }
        : { user_id: null, telegram_chat_id: author.tg.id, source: "telegram" };

      const { data: msg, error } = await supabase.from("group_messages").insert({
        ...insertBase, encrypted_username: encUsername, encrypted_content: encContent, message_type: mediaType,
        reply_to_id: replyToId, reply_to_username: replyToUsername, reply_to_content: replyToContent,
      }).select().single();

      if (error) return json({ success: false, error: "Erreur d'envoi" }, 500, cors);
      recordChatMember(supabase, author, encUsername);
      return json({
        success: true,
        message: {
          id: msg.id, user_id: authorClientId(author), username: author.displayName, content: url, message_type: mediaType, created_at: msg.created_at,
          reply_to_id: replyToId,
          reply_to_username: replyToId ? await decrypt(replyToUsername!) : null,
          reply_to_content: replyToId ? await decrypt(replyToContent!) : null,
        },
      }, 200, cors);
    }



    if (action === "delete_message") {
      const sessionToken = body.session_token;
      if (!isString(sessionToken)) return json({ success: false, error: "Non authentifié" }, 401, cors);
      const user = await authenticateUser(supabase, sessionToken);
      if (!user || !isAdminUser(user)) return json({ success: false, error: "Non autorisé" }, 403, cors);

      const messageId = body.message_id;
      if (!isValidUUID(messageId)) return json({ success: false, error: "ID de message invalide" }, 400, cors);

      const { data: existing, error: readError } = await supabase.from("group_messages").select("id, encrypted_content, message_type").eq("id", messageId).maybeSingle();
      if (readError) {
        console.error("delete_message read failed", { messageId, error: readError.message });
        return json({ success: false, error: "Erreur de vérification du message" }, 500, cors);
      }
      if (!existing) return json({ success: true, already_deleted: true }, 200, cors);

      await deleteMessageStorage(supabase, existing.message_type, existing.encrypted_content);

      const { data: deleted, error } = await supabase.from("group_messages").delete().eq("id", messageId).select("id").maybeSingle();
      if (error || !deleted) {
        console.error("delete_message failed", { messageId, error: error?.message || "No row deleted" });
        return json({ success: false, error: error?.message ? `Erreur de suppression: ${error.message}` : "Erreur de suppression" }, 500, cors);
      }
      return json({ success: true, deleted_id: deleted.id }, 200, cors);
    }

    if (action === "toggle_chat") {
      const sessionToken = body.session_token;
      if (!isString(sessionToken)) return json({ success: false, error: "Non authentifié" }, 401, cors);
      const user = await authenticateUser(supabase, sessionToken);
      if (!user || !isAdminUser(user)) return json({ success: false, error: "Non autorisé" }, 403, cors);

      const enabled = body.enabled === true;
      // Quand on rouvre manuellement, on efface l'éventuelle heure de réouverture programmée.
      const update: Record<string, unknown> = { chat_enabled: enabled, updated_at: new Date().toISOString() };
      if (enabled) update.chat_reopen_at = null;
      const { error } = await supabase.from("site_settings").update(update).eq("id", 1);
      if (error) return json({ success: false, error: "Erreur" }, 500, cors);
      return json({ success: true, chat_enabled: enabled }, 200, cors);
    }

    if (action === "set_chat_reopen_at") {
      const sessionToken = body.session_token;
      if (!isString(sessionToken)) return json({ success: false, error: "Non authentifié" }, 401, cors);
      const user = await authenticateUser(supabase, sessionToken);
      if (!user || !isAdminUser(user)) return json({ success: false, error: "Non autorisé" }, 403, cors);

      const raw = body.reopen_at;
      let reopenAt: string | null = null;
      if (raw === null || raw === "" || typeof raw === "undefined") {
        reopenAt = null;
      } else if (isString(raw)) {
        const d = new Date(raw);
        if (isNaN(d.getTime())) return json({ success: false, error: "Date invalide" }, 400, cors);
        if (d.getTime() <= Date.now()) return json({ success: false, error: "L'heure doit être dans le futur" }, 400, cors);
        reopenAt = d.toISOString();
      } else {
        return json({ success: false, error: "Format invalide" }, 400, cors);
      }

      const { error } = await supabase
        .from("site_settings")
        .update({ chat_reopen_at: reopenAt, updated_at: new Date().toISOString() })
        .eq("id", 1);
      if (error) return json({ success: false, error: "Erreur" }, 500, cors);
      return json({ success: true, chat_reopen_at: reopenAt }, 200, cors);
    }

    if (action === "ban_user") {
      const sessionToken = body.session_token;
      if (!isString(sessionToken)) return json({ success: false, error: "Non authentifié" }, 401, cors);
      const user = await authenticateUser(supabase, sessionToken);
      if (!user || !isAdminUser(user)) return json({ success: false, error: "Non autorisé" }, 403, cors);

      const reason = isString(body.reason) ? sanitizeText(body.reason).substring(0, 200) : "";
      const durationHours = typeof body.duration_hours === "number" ? body.duration_hours : null;
      const expiresAt = durationHours ? new Date(Date.now() + durationHours * 3600_000).toISOString() : null;

      // Helper: ban telegram interaction + delete its chat messages
      const banTelegramChat = async (tgChatId: number) => {
        await supabase
          .from("telegram_interactions")
          .update({ is_banned: true, ban_reason: reason || null, ban_until: expiresAt, banned_at: new Date().toISOString() })
          .eq("chat_id", tgChatId);
        await supabase.from("group_messages").delete().eq("telegram_chat_id", tgChatId);
      };

      // Ban par telegram_chat_id (utilisateur Telegram sans compte app)
      const tgChatIdRaw = body.telegram_chat_id;
      const tgChatId = typeof tgChatIdRaw === "number"
        ? tgChatIdRaw
        : (typeof tgChatIdRaw === "string" && /^\d+$/.test(tgChatIdRaw) ? Number(tgChatIdRaw) : null);

      if (tgChatId) {
        const displayName = isString(body.username) && body.username.trim().length > 0
          ? body.username.trim().substring(0, 100)
          : `tg:${tgChatId}`;
        await supabase.from("chat_bans").update({ is_active: false }).eq("telegram_chat_id", tgChatId).eq("is_active", true);
        const { error } = await supabase.from("chat_bans").insert({
          user_id: null, telegram_chat_id: tgChatId, username: displayName,
          reason, banned_by: user.id, expires_at: expiresAt, is_active: true,
        });
        if (error) return json({ success: false, error: "Erreur de bannissement" }, 500, cors);

        await banTelegramChat(tgChatId);
        return json({ success: true }, 200, cors);
      }

      const username = body.username;
      if (!isString(username) || username.length < 1 || username.length > 100) return json({ success: false, error: "Pseudo invalide" }, 400, cors);

      const { data: targetUser } = await supabase
        .from("app_users")
        .select("id, username, telegram_id")
        .eq("username", username.trim())
        .maybeSingle();
      if (!targetUser) return json({ success: false, error: "Utilisateur introuvable (pour bannir un membre Telegram, utilisez l'option depuis le tchat)" }, 404, cors);

      await supabase.from("chat_bans").update({ is_active: false }).eq("user_id", targetUser.id).eq("is_active", true);

      const { error } = await supabase.from("chat_bans").insert({
        user_id: targetUser.id, username: targetUser.username, reason, banned_by: user.id, expires_at: expiresAt, is_active: true,
      });

      if (error) return json({ success: false, error: "Erreur de bannissement" }, 500, cors);

      // Bannir le compte du site + invalider toutes les sessions
      await supabase
        .from("app_users")
        .update({ is_banned: true, ban_reason: reason || null, ban_until: expiresAt, banned_at: new Date().toISOString() })
        .eq("id", targetUser.id);
      await supabase.from("session_tokens").delete().eq("user_id", targetUser.id);

      // Supprimer tous ses messages du tchat (par user_id)
      await supabase.from("group_messages").delete().eq("user_id", targetUser.id);

      // Bannir aussi côté bot Telegram s'il a un compte lié + supprimer messages tg liés
      if (targetUser.telegram_id) {
        await banTelegramChat(Number(targetUser.telegram_id));
      }

      return json({ success: true }, 200, cors);
    }

    if (action === "unban_user") {
      const sessionToken = body.session_token;
      if (!isString(sessionToken)) return json({ success: false, error: "Non authentifié" }, 401, cors);
      const user = await authenticateUser(supabase, sessionToken);
      if (!user || !isAdminUser(user)) return json({ success: false, error: "Non autorisé" }, 403, cors);

      const banId = body.ban_id;
      const tgChatIdRaw = body.telegram_chat_id;
      const tgChatId = typeof tgChatIdRaw === "number"
        ? tgChatIdRaw
        : (typeof tgChatIdRaw === "string" && /^\d+$/.test(tgChatIdRaw) ? Number(tgChatIdRaw) : null);
      const username = isString(body.username) ? body.username.trim() : "";

      // Récupérer les bans concernés pour propager le déban
      let targetQuery = supabase.from("chat_bans").select("id, user_id, telegram_chat_id").eq("is_active", true);
      if (isValidUUID(banId)) {
        targetQuery = targetQuery.eq("id", banId);
      } else if (tgChatId) {
        targetQuery = targetQuery.eq("telegram_chat_id", tgChatId);
      } else if (username.length > 0) {
        const { data: targetUser } = await supabase.from("app_users").select("id").eq("username", username).maybeSingle();
        if (!targetUser) return json({ success: false, error: "Utilisateur introuvable" }, 404, cors);
        targetQuery = targetQuery.eq("user_id", targetUser.id);
      } else {
        return json({ success: false, error: "Cible invalide" }, 400, cors);
      }
      const { data: targetBans } = await targetQuery;

      // Désactiver les bans
      if (targetBans && targetBans.length > 0) {
        const ids = targetBans.map((b: any) => b.id);
        const { error } = await supabase.from("chat_bans").update({ is_active: false }).in("id", ids);
        if (error) return json({ success: false, error: "Erreur" }, 500, cors);

        // Propager le déban
        const userIds = Array.from(new Set(targetBans.map((b: any) => b.user_id).filter(Boolean)));
        const tgIds = Array.from(new Set(targetBans.map((b: any) => b.telegram_chat_id).filter(Boolean)));

        if (userIds.length > 0) {
          await supabase
            .from("app_users")
            .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
            .in("id", userIds);

          // Récupérer les telegram_id liés pour débanner aussi côté bot
          const { data: linkedUsers } = await supabase
            .from("app_users")
            .select("telegram_id")
            .in("id", userIds);
          const linkedTg = (linkedUsers || []).map((u: any) => u.telegram_id).filter(Boolean);
          for (const t of linkedTg) tgIds.push(Number(t));
        }

        if (tgIds.length > 0) {
          await supabase
            .from("telegram_interactions")
            .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
            .in("chat_id", tgIds);
        }
      }

      return json({ success: true }, 200, cors);
    }

    if (action === "get_bans") {
      const sessionToken = body.session_token;
      if (!isString(sessionToken)) return json({ success: false, error: "Non authentifié" }, 401, cors);
      const user = await authenticateUser(supabase, sessionToken);
      if (!user || !isAdminUser(user)) return json({ success: false, error: "Non autorisé" }, 403, cors);

      const { data: bans } = await supabase.from("chat_bans").select("*").order("banned_at", { ascending: false }).limit(50);
      return json({ success: true, bans: bans || [] }, 200, cors);
    }

    if (action === "bulk_delete_messages") {
      const sessionToken = body.session_token;
      if (!isString(sessionToken)) return json({ success: false, error: "Non authentifié" }, 401, cors);
      const user = await authenticateUser(supabase, sessionToken);
      if (!user || !isAdminUser(user)) return json({ success: false, error: "Non autorisé" }, 403, cors);

      const mode = body.mode;
      if (mode === "all") {
        const { data: deleted } = await supabase.from("group_messages").delete().neq("id", "00000000-0000-0000-0000-000000000000").select("id");
        return json({ success: true, deleted_count: deleted?.length || 0 }, 200, cors);
      }

      if (mode === "period") {
        const days = typeof body.days === "number" && body.days > 0 ? Math.min(body.days, 365) : 7;
        const cutoff = new Date(Date.now() - days * 86400_000).toISOString();
        const { data: deleted } = await supabase.from("group_messages").delete().lt("created_at", cutoff).select("id");
        return json({ success: true, deleted_count: deleted?.length || 0 }, 200, cors);
      }

      return json({ success: false, error: "Mode invalide" }, 400, cors);
    }

    if (action === "edit_message") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);

      const messageId = body.message_id;
      if (!isValidUUID(messageId)) return json({ success: false, error: "ID de message invalide" }, 400, cors);

      const rawContent = body.content;
      if (!isString(rawContent)) return json({ success: false, error: "Contenu invalide" }, 400, cors);
      const content = sanitizeText(rawContent.trim());
      if (content.length === 0 || content.length > 2000) return json({ success: false, error: "Message invalide (1-2000 caractères)" }, 400, cors);

      const { data: existing } = await supabase.from("group_messages").select("id, user_id, telegram_chat_id, message_type").eq("id", messageId).maybeSingle();
      if (!existing) return json({ success: false, error: "Message introuvable" }, 200, cors);
      const isOwner = author.kind === "app"
        ? existing.user_id === author.user.id
        : existing.telegram_chat_id != null && Number(existing.telegram_chat_id) === Number(author.tg.id);
      if (!isOwner) return json({ success: false, error: "Non autorisé" }, 403, cors);
      if (existing.message_type !== "text") return json({ success: false, error: "Seuls les messages texte peuvent être modifiés" }, 400, cors);

      const encContent = await encrypt(content);
      const { error } = await supabase.from("group_messages").update({ encrypted_content: encContent }).eq("id", messageId);
      if (error) return json({ success: false, error: "Erreur de modification" }, 500, cors);

      return json({ success: true, message: { id: messageId, content } }, 200, cors);
    }

    if (action === "delete_own_message") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);

      const messageId = body.message_id;
      if (!isValidUUID(messageId)) return json({ success: false, error: "ID de message invalide" }, 400, cors);

      const { data: existing } = await supabase.from("group_messages").select("id, user_id, telegram_chat_id, encrypted_content, message_type").eq("id", messageId).maybeSingle();
      if (!existing) return json({ success: true }, 200, cors);
      const isOwner = author.kind === "app"
        ? existing.user_id === author.user.id
        : existing.telegram_chat_id != null && Number(existing.telegram_chat_id) === Number(author.tg.id);
      if (!isOwner) return json({ success: false, error: "Non autorisé" }, 403, cors);

      await deleteMessageStorage(supabase, existing.message_type, existing.encrypted_content);

      const { error } = await supabase.from("group_messages").delete().eq("id", messageId);
      if (error) return json({ success: false, error: "Erreur de suppression" }, 500, cors);

      return json({ success: true }, 200, cors);
    }

    if (action === "toggle_reaction") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      const status = await getChatStatus(supabase);
      if (!status.chat_enabled) return json({ success: false, error: "Le tchat est temporairement fermé" }, 403, cors);

      const messageId = body.message_id;
      const emoji = body.emoji;
      if (!isValidUUID(messageId)) return json({ success: false, error: "ID de message invalide" }, 400, cors);
      if (!isValidEmoji(emoji)) return json({ success: false, error: "Emoji non autorisé" }, 400, cors);

      const allowed = await checkRateLimit(supabase, authorRateKey(author, "chat_react"), 60, 1);
      if (!allowed) return json({ success: false, error: "Trop de réactions, réessayez plus tard" }, 429, cors);

      const { data: msg } = await supabase.from("group_messages").select("id").eq("id", messageId).maybeSingle();
      if (!msg) return json({ success: false, error: "Message introuvable" }, 404, cors);

      const userKey = authorClientId(author);

      // Limit: max 5 distinct emojis per user per message
      const { data: mine } = await supabase
        .from("group_message_reactions")
        .select("id, emoji")
        .eq("message_id", messageId)
        .eq("user_key", userKey);
      const existing = (mine || []).find((r: any) => r.emoji === emoji);
      let added = false;
      if (existing) {
        await supabase.from("group_message_reactions").delete().eq("id", existing.id);
      } else {
        if ((mine || []).length >= 5) {
          return json({ success: false, error: "Maximum 5 réactions différentes par message" }, 400, cors);
        }
        const encUsername = await encrypt(author.displayName);
        const { error } = await supabase.from("group_message_reactions").insert({
          message_id: messageId,
          user_key: userKey,
          encrypted_username: encUsername,
          emoji,
        });
        if (error) {
          // Race condition: la réaction existe déjà (double-clic / requêtes parallèles)
          if ((error as any).code === "23505") {
            added = true;
          } else {
            return json({ success: false, error: "Erreur d'ajout" }, 500, cors);
          }
        } else {
          added = true;
        }
      }

      const reactionsMap = await loadReactionsForMessages(supabase, [messageId], userKey);
      return json({ success: true, added, reactions: reactionsMap.get(messageId) || [] }, 200, cors);
    }

    if (action === "get_reactions") {
      const author = await getAuthor(supabase, body);
      if (!author) return json({ success: false, error: "Non authentifié" }, 401, cors);
      if (await isAuthorBanned(supabase, author)) return json({ success: false, error: "Vous êtes banni du tchat" }, 403, cors);

      const messageId = body.message_id;
      if (!isValidUUID(messageId)) return json({ success: false, error: "ID de message invalide" }, 400, cors);

      const reactionsMap = await loadReactionsForMessages(supabase, [messageId], authorClientId(author));
      return json({ success: true, reactions: reactionsMap.get(messageId) || [] }, 200, cors);
    }

    return json({ success: false, error: "Action inconnue" }, 400, cors);
  } catch { return json({ success: false, error: "Erreur interne" }, 500, cors); }
});

