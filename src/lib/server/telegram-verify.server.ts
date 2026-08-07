/**
 * Vérification sécurisée de Telegram WebApp initData (server-only).
 * Port fidèle de `supabase/functions/_shared/telegram-verify.ts`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export interface VerifiedTgUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
  photo_url?: string;
}

let cachedTgKey: CryptoKey | null = null;
async function getTgKey(): Promise<CryptoKey> {
  if (cachedTgKey) return cachedTgKey;
  const raw = process.env["AES_ENCRYPTION_KEY"] || "";
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  cachedTgKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return cachedTgKey;
}

/** Déchiffre une valeur "legacy Telegram" (base64 iv+ciphertext concaténés). */
export async function decryptTelegramValue(b64: string | null): Promise<string | null> {
  if (!b64) return b64;
  try {
    const key = await getTgKey();
    const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12) }, key, combined.slice(12));
    return new TextDecoder().decode(plain);
  } catch {
    return b64;
  }
}

let cachedBotTokens: { tokens: string[]; at: number } | null = null;
const TOKEN_TTL_MS = 5 * 60 * 1000;

export async function getBotTokens(): Promise<string[]> {
  if (cachedBotTokens && Date.now() - cachedBotTokens.at < TOKEN_TTL_MS) return cachedBotTokens.tokens;
  const db = supabaseAdmin as any;
  const { data: cfg } = await db
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  const tokens: string[] = [];
  for (const raw of [cfg?.bot_token_encrypted, cfg?.backup_bot_token_encrypted]) {
    if (!raw) continue;
    const value = await decryptTelegramValue(raw as string);
    if (value && value !== raw) tokens.push(value);
    else if (value) tokens.push(value);
  }
  cachedBotTokens = { tokens, at: Date.now() };
  return tokens;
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
