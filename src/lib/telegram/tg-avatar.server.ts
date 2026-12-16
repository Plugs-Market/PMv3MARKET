/**
 * Photos de profil Telegram — relais à la volée, sans stockage cloud.
 *
 * Le token du bot ne doit jamais apparaître dans une URL côté client :
 * on expose donc une URL interne `/api/public/tg-avatar?id=<chat_id>` que
 * le serveur relaie vers l'API Telegram, avec un cache navigateur/CDN long.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptTelegramValue } from "@/lib/server/telegram-verify.server";

// Audit F11 : l'adresse du relais porte une signature (HMAC de l'identifiant) ; sans elle le relais
// répond 404 comme pour un inconnu. On ne peut donc plus tester si un compte Telegram donné est
// client de la boutique en essayant des identifiants.
import { createHmac, timingSafeEqual } from "node:crypto";

function avatarKey(): string {
  return `tg-avatar:${process.env["SUPABASE_SERVICE_ROLE_KEY"] || process.env["SUPABASE_JWT_SECRET"] || ""}`;
}

export function tgAvatarSignature(chatId: number | string): string {
  return createHmac("sha256", avatarKey()).update(String(chatId)).digest("hex").slice(0, 32);
}

export function isValidTgAvatarSignature(chatId: number | string, sig: string): boolean {
  if (!/^[a-f0-9]{32}$/.test(sig)) return false;
  const want = Buffer.from(tgAvatarSignature(chatId));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function tgAvatarRelayUrl(chatId: number | string, version?: string | null): string {
  const v = version ? `&v=${encodeURIComponent(version)}` : "";
  return `/api/public/tg-avatar?id=${encodeURIComponent(String(chatId))}${v}&s=${tgAvatarSignature(chatId)}`;
}

/**
 * Adresse de relais enregistrée, re-signée avec la clé actuelle (anciennes adresses sans signature,
 * clé changée, sauvegarde d'une autre boutique) : aucun nouvel appel à Telegram n'est nécessaire.
 */
function currentRelayUrl(url: string | null | undefined, chatId: number): string | null {
  if (!url || !url.startsWith("/api/public/tg-avatar")) return null;
  const v = /[?&]v=([^&]*)/.exec(url)?.[1];
  let version: string | null = null;
  try { version = v ? decodeURIComponent(v) : null; } catch { version = null; }
  return tgAvatarRelayUrl(chatId, version);
}

/** Vraie URL de stockage héritée (ancien ré-hébergement) à ne plus utiliser. */
export function isLegacyStoredAvatar(url: string | null | undefined): boolean {
  return !!url && /\/chat-images\/tg-avatars\//i.test(url);
}

export function isLeakyTelegramUrl(url: string | null | undefined): boolean {
  return !!url && /api\.telegram\.org\/file\/bot/i.test(url);
}

let cachedTokens: string[] | null = null;

const knownChatCache = new Map<number, { ok: boolean; at: number }>();

/** True only if the chat id belongs to a user who interacted with this shop's bot. */
export async function isKnownTelegramChat(chatId: number): Promise<boolean> {
  const c = knownChatCache.get(chatId);
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c.ok;
  const { data } = await (supabaseAdmin as any)
    .from("telegram_interactions")
    .select("chat_id")
    .eq("chat_id", chatId)
    .limit(1)
    .maybeSingle();
  const ok = !!data;
  if (knownChatCache.size > 5000) knownChatCache.clear();
  knownChatCache.set(chatId, { ok, at: Date.now() });
  return ok;
}

export async function getTelegramBotTokens(): Promise<string[]> {
  if (cachedTokens) return cachedTokens;
  const db = supabaseAdmin as any;
  const { data: cfg } = await db
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  const tokens: string[] = [];
  for (const enc of [cfg?.bot_token_encrypted, cfg?.backup_bot_token_encrypted]) {
    if (!enc) continue;
    try {
      const tok = await decryptTelegramValue(enc as string);
      if (tok) tokens.push(tok);
    } catch { /* ignore */ }
  }
  cachedTokens = tokens;
  return tokens;
}

type PhotoRef = { fileId: string; uniqueId: string } | null;

const photoRefCache = new Map<number, { ref: PhotoRef; at: number }>();
const PHOTO_REF_TTL = 5 * 60 * 1000;

/** Résout la photo de profil publique actuelle (aucun téléchargement). */
export async function resolveTelegramPhotoRef(chatId: number, botToken: string): Promise<PhotoRef> {
  const cached = photoRefCache.get(chatId);
  if (cached && Date.now() - cached.at < PHOTO_REF_TTL) return cached.ref;
  let ref: PhotoRef = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${chatId}&limit=1`,
      { signal: ctrl.signal },
    );
    clearTimeout(timer);
    const data: any = await res.json();
    const sizes = data?.result?.photos?.[0];
    if (Array.isArray(sizes) && sizes.length > 0) {
      const best = sizes[Math.min(1, sizes.length - 1)];
      if (best?.file_id) ref = { fileId: best.file_id, uniqueId: String(best.file_unique_id || best.file_id).slice(0, 24) };
    }
  } catch { /* ignore */ }
  photoRefCache.set(chatId, { ref, at: Date.now() });
  return ref;
}

/**
 * Renvoie, pour une liste de chat_id Telegram, l'URL d'avatar à afficher
 * (relais interne) ou `null` si l'utilisateur n'a pas de photo publique.
 * Aucun fichier n'est stocké dans le cloud.
 */
export async function loadTelegramAvatarUrls(
  chatIds: number[],
  rows?: Array<{ chat_id: number; photo_url: string | null; photo_fetched_at: string | null }>,
): Promise<Map<number, string | null>> {
  const out = new Map<number, string | null>();
  const ids = Array.from(new Set(chatIds.filter((v) => Number.isFinite(v))));
  if (ids.length === 0) return out;

  const db = supabaseAdmin as any;
  let known = rows;
  if (!known) {
    const { data } = await db
      .from("telegram_interactions")
      .select("chat_id, photo_url, photo_fetched_at")
      .in("chat_id", ids);
    known = (data || []) as any[];
  }

  const STALE_MS = 24 * 60 * 60 * 1000;
  const toCheck: number[] = [];
  for (const r of known || []) {
    const id = Number(r.chat_id);
    const usable = currentRelayUrl(r.photo_url, id);
    out.set(id, usable);
    const stale = !r.photo_fetched_at || Date.now() - new Date(r.photo_fetched_at).getTime() > STALE_MS;
    if (stale) toCheck.push(id);
  }
  ids.forEach((id) => { if (!out.has(id)) toCheck.push(id); });
  if (toCheck.length === 0) return out;

  const tokens = await getTelegramBotTokens();
  if (tokens.length === 0) return out;
  const botToken = tokens[0];

  await Promise.all(
    Array.from(new Set(toCheck)).slice(0, 25).map(async (chatId) => {
      try {
        const ref = await resolveTelegramPhotoRef(chatId, botToken);
        const url = ref ? tgAvatarRelayUrl(chatId, ref.uniqueId) : null;
        out.set(chatId, url);
        await db
          .from("telegram_interactions")
          .upsert(
            { chat_id: chatId, photo_url: url, photo_fetched_at: new Date().toISOString() },
            { onConflict: "chat_id" },
          );
      } catch { /* ignore */ }
    }),
  );

  return out;
}
