/**
 * Session token cryptography
 *
 * Stored session token references are key-bound via HMAC-SHA256 with the
 * server-side AES_ENCRYPTION_KEY as the secret (pepper). This protects the
 * `session_tokens.token_hash` column at rest: even if the database is
 * exfiltrated, the hashes cannot be brute-forced or precomputed without
 * access to the AES_ENCRYPTION_KEY secret stored on the Edge Function host.
 *
 * Companion AES-GCM helpers are exposed for callers that need to
 * encrypt/decrypt arbitrary token-related material at rest.
 */

const ENC = new TextEncoder();
const DEC = new TextDecoder();

let _hmacKey: CryptoKey | null = null;
let _aesKey: CryptoKey | null = null;

function getSecret(): string {
  const k = Deno.env.get("AES_ENCRYPTION_KEY") ?? "";
  if (!k) throw new Error("AES_ENCRYPTION_KEY is not configured");
  return k;
}

async function deriveAesRawKey(): Promise<Uint8Array> {
  // Derive a deterministic 32-byte key from the configured secret.
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(getSecret()));
  return new Uint8Array(digest);
}

async function getHmacKey(): Promise<CryptoKey> {
  if (_hmacKey) return _hmacKey;
  _hmacKey = await crypto.subtle.importKey(
    "raw",
    ENC.encode(getSecret()).buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return _hmacKey;
}

async function getAesKey(): Promise<CryptoKey> {
  if (_aesKey) return _aesKey;
  const raw = await deriveAesRawKey();
  _aesKey = await crypto.subtle.importKey(
    "raw",
    raw.buffer as ArrayBuffer,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
  return _aesKey;
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

/**
 * Key-bound hash for `session_tokens.token_hash` (new format).
 * HMAC-SHA256(AES_ENCRYPTION_KEY, rawToken) → hex string.
 */
export async function hashSessionToken(rawToken: string): Promise<string> {
  const key = await getHmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, ENC.encode(rawToken));
  return toHex(sig);
}

/**
 * Legacy SHA-256(rawToken) hex — used to look up sessions persisted before
 * the migration to the key-bound HMAC format.
 */
export async function legacySessionTokenHash(rawToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(rawToken));
  return toHex(digest);
}

/**
 * Returns both the new HMAC hash and the legacy SHA-256 hash, so callers
 * can transparently look up sessions created before the upgrade.
 *
 *   .in("token_hash", await sessionTokenLookupHashes(token))
 */
export async function sessionTokenLookupHashes(rawToken: string): Promise<string[]> {
  const [h1, h2] = await Promise.all([
    hashSessionToken(rawToken),
    legacySessionTokenHash(rawToken),
  ]);
  return [h1, h2];
}

/**
 * AES-GCM encrypt arbitrary string. Returns "ivHex:cipherHex".
 */
export async function aesEncryptString(plaintext: string): Promise<string> {
  const key = await getAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    ENC.encode(plaintext),
  );
  return `${toHex(iv)}:${toHex(cipher)}`;
}

/**
 * AES-GCM decrypt the output of {@link aesEncryptString}.
 */
export async function aesDecryptString(payload: string): Promise<string> {
  const [ivHex, dataHex] = payload.split(":");
  if (!ivHex || !dataHex) throw new Error("Invalid AES payload");
  const key = await getAesKey();
  const ivBytes = fromHex(ivHex);
  const dataBytes = fromHex(dataHex);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBytes.buffer as ArrayBuffer },
    key,
    dataBytes.buffer as ArrayBuffer,
  );
  return DEC.decode(plain);
}
