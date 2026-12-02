/**
 * Helpers serveur partagés (TanStack Start) : hachage des session tokens,
 * validation admin et déchiffrement AES-256-GCM des libellés produits.
 * Reproduit exactement le comportement des edge functions historiques.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const encoder = new TextEncoder();
let hmacKey: CryptoKey | null = null;
let aesKey: CryptoKey | null = null;

function getSecret() {
  const secret = process.env["AES_ENCRYPTION_KEY"];
  if (!secret) throw new Error("Configuration backend incomplète");
  return secret;
}

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (value) => value.toString(16).padStart(2, "0")).join("");
}

async function getHmacKey() {
  if (hmacKey) return hmacKey;
  hmacKey = await crypto.subtle.importKey("raw", encoder.encode(getSecret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hmacKey;
}

export async function hashSessionToken(token: string) {
  return toHex(await crypto.subtle.sign("HMAC", await getHmacKey(), encoder.encode(token)));
}

export async function legacySessionTokenHash(token: string) {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}

/** Même dérivation que src/lib/crypto/aes.server.ts : hex 64 → octets bruts, sinon SHA-256. */
export async function deriveCatalogKeyBytes(secret: string): Promise<ArrayBuffer> {
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) bytes[i] = parseInt(secret.substring(i * 2, i * 2 + 2), 16);
    return bytes.buffer;
  }
  return crypto.subtle.digest("SHA-256", encoder.encode(secret));
}

async function getAesKey() {
  if (aesKey) return aesKey;
  aesKey = await crypto.subtle.importKey("raw", await deriveCatalogKeyBytes(getSecret()), "AES-GCM", false, ["decrypt"]);
  return aesKey;
}

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

/** Déchiffre une valeur "iv:ciphertext" ; renvoie la valeur brute si ce n'est pas chiffré. */
export async function decryptAES(value: unknown): Promise<string> {
  if (typeof value !== "string" || !value.includes(":")) return String(value ?? "");
  const [iv, ciphertext] = value.split(":");
  if (!iv || !ciphertext) return value;
  try {
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(iv) }, await getAesKey(), base64ToBytes(ciphertext));
    return new TextDecoder().decode(plaintext);
  } catch {
    return value;
  }
}

/** Résout l'utilisateur courant depuis un session token valide (ou null). */
export async function resolveSessionUser(token: unknown): Promise<{ id: string; grade: string | null } | null> {
  if (!token || typeof token !== "string") return null;
  const db = supabaseAdmin as any;
  const { data: session } = await db
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [await hashSessionToken(token), await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await db.from("app_users").select("id, grade").eq("id", session.user_id).maybeSingle();
  return (user as { id: string; grade: string | null } | null) ?? null;
}

/** Lève une erreur si le token ne correspond pas à un administrateur actif. */
export async function requireAdmin(token: unknown) {
  const { isBridgeActor, bridgeAdminId } = await import("@/lib/server/bridge-actor.server");
  if (isBridgeActor(token)) {
    return { id: (await bridgeAdminId()) ?? "bridge", grade: "Admin" as string | null };
  }
  const user = await resolveSessionUser(token);
  if (!user || user.grade !== "Admin") throw new Error("Accès refusé");
  return user;
}

export function storagePublicUrl(path: string, bucket = "chat-images") {
  const base = (process.env["SUPABASE_URL"] || "").replace(/\/+$/, "");
  return `${base}/storage/v1/object/public/${bucket}/${path}`;
}
