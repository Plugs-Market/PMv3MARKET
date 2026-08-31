/**
 * Vérification sécurisée de Telegram WebApp initData (server-only).
 * Source unique de vérité : tout le déchiffrement passe par
 * `@/lib/server/telegram-token-crypto.server` (formats `iv:ciphertext` ET legacy).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  telegramTokenFormat,
  tryDecryptTelegramToken,
  type TelegramTokenFormat,
} from "@/lib/server/telegram-token-crypto.server";

export interface VerifiedTgUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
  photo_url?: string;
}

const TG_COLUMNS = {
  main: "bot_token_encrypted",
  backup: "backup_bot_token_encrypted",
  support: "support_bot_token_encrypted",
} as const;

type BotKey = keyof typeof TG_COLUMNS;

/**
 * Déchiffre une valeur Telegram chiffrée. Ne retourne JAMAIS la valeur
 * chiffrée en cas d'échec : `null` à la place.
 */
export async function decryptTelegramValue(value: string | null): Promise<string | null> {
  if (!value) return null;
  return await tryDecryptTelegramToken(value);
}

/**
 * Version tolérante pour les champs d'affichage (pseudo, prénom) : si le
 * déchiffrement échoue, on considère que la valeur est déjà en clair.
 */
export async function decryptTelegramField(value: string | null): Promise<string | null> {
  if (!value) return value;
  const plain = await tryDecryptTelegramToken(value);
  return plain ?? value;
}

let cachedBotTokens: { tokens: string[]; at: number } | null = null;
const TOKEN_TTL_MS = 5 * 60 * 1000;

async function telegramConfigRow(): Promise<Record<string, any> | null> {
  const db = supabaseAdmin as any;
  const { data } = await db
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted, support_bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  return (data ?? null) as Record<string, any> | null;
}

export async function getBotTokens(): Promise<string[]> {
  if (cachedBotTokens && Date.now() - cachedBotTokens.at < TOKEN_TTL_MS) return cachedBotTokens.tokens;
  const cfg = await telegramConfigRow();
  const tokens: string[] = [];
  for (const column of Object.values(TG_COLUMNS)) {
    const encrypted = cfg?.[column];
    if (!encrypted) continue;
    const token = await tryDecryptTelegramToken(encrypted as string);
    if (token && !tokens.includes(token)) tokens.push(token);
  }
  cachedBotTokens = { tokens, at: Date.now() };
  return tokens;
}

/**
 * 4.67.0 — Jetons indexés PAR IDENTITÉ de bot.
 *
 * `getBotTokens()` reste la liste globale utilisée pour valider un `initData`
 * (on ignore quel bot a ouvert la Mini App). Toute opération propre à un bot
 * (résolution du lien `t.me`, `getMe`, webhook) doit en revanche utiliser
 * EXCLUSIVEMENT le jeton de ce bot : jamais un repli sur un autre.
 */
export async function getBotTokensByKind(): Promise<{
  main: string | null;
  backup: string | null;
  support: string | null;
}> {
  const cfg = await telegramConfigRow();
  const out = { main: null, backup: null, support: null } as Record<BotKey, string | null>;
  for (const [bot, column] of Object.entries(TG_COLUMNS) as Array<[BotKey, string]>) {
    const encrypted = cfg?.[column] as string | null | undefined;
    out[bot] = encrypted ? await tryDecryptTelegramToken(encrypted) : null;
  }
  return out;
}


/** Diagnostic sans jamais exposer le token. */
export async function diagnoseBotTokens(): Promise<
  Record<BotKey, { hasToken: boolean; tokenFormat: TelegramTokenFormat; decryptOk: boolean }>
> {
  const cfg = await telegramConfigRow();
  const out = {} as Record<BotKey, { hasToken: boolean; tokenFormat: TelegramTokenFormat; decryptOk: boolean }>;
  for (const [bot, column] of Object.entries(TG_COLUMNS) as Array<[BotKey, string]>) {
    const encrypted = cfg?.[column] as string | null | undefined;
    const hasToken = Boolean(encrypted);
    const token = hasToken ? await tryDecryptTelegramToken(encrypted as string) : null;
    out[bot] = {
      hasToken,
      tokenFormat: telegramTokenFormat(encrypted ?? null),
      decryptOk: Boolean(token),
    };
  }
  return out;
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyTelegramInitData(
  initData: string,
  botTokens: string[],
  maxAgeSeconds = 86400,
): Promise<VerifiedTgUser | null> {
  try {
    if (!initData || typeof initData !== "string") return null;
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const keys = Array.from(params.keys()).sort();
    const dataCheckString = keys.map((k) => `${k}=${params.get(k)}`).join("\n");
    const enc = new TextEncoder();
    for (const botToken of botTokens) {
      if (!botToken) continue;
      const secretKey = await crypto.subtle.importKey("raw", enc.encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const secret = await crypto.subtle.sign("HMAC", secretKey, enc.encode(botToken));
      const hmacKey = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const sig = await crypto.subtle.sign("HMAC", hmacKey, enc.encode(dataCheckString));
      const computed = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
      if (safeEqualHex(computed, hash)) {
        const userJson = params.get("user");
        if (!userJson) return null;
        const user = JSON.parse(userJson);
        if (!user?.id || typeof user.id !== "number") return null;
        const authDate = parseInt(params.get("auth_date") || "0", 10);
        if (!authDate || Date.now() / 1000 - authDate > maxAgeSeconds) return null;
        return user as VerifiedTgUser;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function verifyInitData(initData: string): Promise<VerifiedTgUser | null> {
  const tokens = await getBotTokens();
  if (tokens.length === 0) return null;
  return verifyTelegramInitData(initData, tokens);
}
