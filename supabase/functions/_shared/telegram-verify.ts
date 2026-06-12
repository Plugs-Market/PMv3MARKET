// Shared, secure Telegram WebApp initData verification.
// The Telegram bot token is decrypted from `telegram_config` and used to verify
// the HMAC signature of the initData string. The returned user is the one
// signed by Telegram — NEVER trust any telegram_id sent in clear by the client.

export interface VerifiedTgUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
  photo_url?: string;
}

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

let _cachedBotTokens: { tokens: string[]; at: number } | null = null;
const TOKEN_TTL_MS = 5 * 60 * 1000;

export async function getBotTokens(
  // deno-lint-ignore no-explicit-any
  supabase: any,
): Promise<string[]> {
  if (_cachedBotTokens && Date.now() - _cachedBotTokens.at < TOKEN_TTL_MS) {
    return _cachedBotTokens.tokens;
  }
  const { data: cfg } = await supabase
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  const tokens: string[] = [];
  try { if (cfg?.bot_token_encrypted) tokens.push(await decryptTgToken(cfg.bot_token_encrypted)); } catch {}
  try { if (cfg?.backup_bot_token_encrypted) tokens.push(await decryptTgToken(cfg.backup_bot_token_encrypted)); } catch {}
  _cachedBotTokens = { tokens, at: Date.now() };
  return tokens;
}

// Constant-time string equality
function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifies Telegram WebApp `initData` against the provided bot tokens.
 * Returns the signed Telegram user, or null if the signature is invalid /
 * the auth_date is older than `maxAgeSeconds` (default: 24h).
 */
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
      const secretKey = await crypto.subtle.importKey(
        "raw", enc.encode("WebAppData"),
        { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
      );
      const secret = await crypto.subtle.sign("HMAC", secretKey, enc.encode(botToken));
      const hmacKey = await crypto.subtle.importKey(
        "raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
      );
      const sig = await crypto.subtle.sign("HMAC", hmacKey, enc.encode(dataCheckString));
      const computed = Array.from(new Uint8Array(sig))
        .map((b) => b.toString(16).padStart(2, "0")).join("");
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

/**
 * Convenience: fetches bot tokens and verifies in one call. Returns null on
 * any failure (no tokens configured, bad signature, expired auth_date).
 */
export async function verifyInitDataWithSupabase(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  initData: string,
): Promise<VerifiedTgUser | null> {
  const tokens = await getBotTokens(supabase);
  if (tokens.length === 0) return null;
  return await verifyTelegramInitData(initData, tokens);
}
