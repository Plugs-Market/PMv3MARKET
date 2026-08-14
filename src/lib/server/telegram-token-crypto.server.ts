/**
 * Déchiffrement unifié des tokens Telegram (server-only).
 *
 * Deux formats coexistent en base :
 *  - format courant  : "ivBase64:ciphertextBase64" (voir @/lib/crypto/aes.server)
 *  - format legacy   : base64(iv || ciphertext), clé = AES_ENCRYPTION_KEY
 *                      tronquée / complétée à 32 octets.
 *
 * Ne JAMAIS logger le token en clair : seule la raison de l'échec est loggée.
 */

export type TelegramTokenFormat = "current" | "legacy" | "unknown";

export function telegramTokenFormat(encrypted: string | null | undefined): TelegramTokenFormat {
  if (!encrypted || typeof encrypted !== "string") return "unknown";
  return encrypted.includes(":") ? "current" : "legacy";
}

let lastTokenError: { reason: string; format: TelegramTokenFormat; at: string } | null = null;

export function getLastTelegramTokenError() {
  return lastTokenError;
}

export function recordTelegramTokenError(reason: string, format: TelegramTokenFormat = "unknown") {
  lastTokenError = { reason, format, at: new Date().toISOString() };
}

let cachedLegacyKey: CryptoKey | null = null;
async function getLegacyKey(): Promise<CryptoKey> {
  if (cachedLegacyKey) return cachedLegacyKey;
  const raw = process.env["AES_ENCRYPTION_KEY"];
  if (!raw) throw new Error("telegram_token_missing_key");
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  cachedLegacyKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return cachedLegacyKey;
}

/** Déchiffre un token Telegram quel que soit son format de stockage. */
export async function decryptTelegramToken(encrypted: string): Promise<string> {
  if (!encrypted || typeof encrypted !== "string") {
    recordTelegramTokenError("telegram_token_missing");
    throw new Error("telegram_token_missing");
  }

  const format = telegramTokenFormat(encrypted);

  if (format === "current") {
    try {
      const { decryptAES } = await import("@/lib/crypto/aes.server");
      const plain = await decryptAES(encrypted);
      // decryptAES renvoie la valeur d'origine en cas d'échec silencieux.
      if (plain && plain !== encrypted) {
        lastTokenError = null;
        return plain;
      }
    } catch {
      /* on tombe dans l'erreur explicite ci-dessous */
    }
    recordTelegramTokenError("telegram_token_decryption_failed_current_format", "current");
    console.error("[telegram-token] telegram_token_decryption_failed_current_format");
    throw new Error("telegram_token_decryption_failed_current_format");
  }

  try {
    const key = await getLegacyKey();
    const combined = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: combined.slice(0, 12) },
      key,
      combined.slice(12),
    );
    lastTokenError = null;
    return new TextDecoder().decode(plain);
  } catch {
    recordTelegramTokenError("telegram_token_decryption_failed_legacy_format", "legacy");
    console.error("[telegram-token] telegram_token_decryption_failed_legacy_format");
    throw new Error("telegram_token_decryption_failed_legacy_format");
  }
}

/** Variante non levante : renvoie null et enregistre le motif. */
export async function tryDecryptTelegramToken(encrypted: string | null | undefined): Promise<string | null> {
  if (!encrypted) return null;
  try {
    return await decryptTelegramToken(encrypted);
  } catch {
    return null;
  }
}
