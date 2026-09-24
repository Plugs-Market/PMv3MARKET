// AES-256-GCM helpers (server-only) — port of the edge-function implementation.

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let cachedKey: CryptoKey | null = null;

export async function getAESKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const keyHex = process.env["AES_ENCRYPTION_KEY"];
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: Uint8Array<ArrayBuffer>;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    keyBytes = hexToBytes(keyHex);
  } else {
    const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(keyHex));
    keyBytes = new Uint8Array(hashBuffer) as Uint8Array<ArrayBuffer>;
  }
  cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return cachedKey;
}

export async function decryptAES(encrypted: string): Promise<string> {
  const [ivB64, ctB64] = String(encrypted ?? "").split(":");
  if (!ivB64 || !ctB64) return encrypted;
  if (!process.env["AES_ENCRYPTION_KEY"]) return "";
  try {
    const key = await getAESKey();
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(ivB64) },
      key,
      base64ToBytes(ctB64),
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    return encrypted;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export async function encryptAES(plain: string): Promise<string> {
  const key = await getAESKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(String(plain ?? "")),
  );
  return `${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ct))}`;
}
