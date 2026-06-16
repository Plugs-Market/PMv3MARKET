/**
 * Coffre local pour sauvegarder pseudo + mot de passe de connexion.
 * Chiffrement AES-GCM 256 bits, clé dérivée via PBKDF2 d'un secret
 * device-specific (stocké dans localStorage) + pepper applicatif.
 *
 * NOTE: Aucun stockage local ne peut être considéré comme "sûr" face à
 * un attaquant ayant accès à la machine — ce chiffrement protège contre
 * la lecture casuelle/extraction simple du localStorage. L'utilisateur
 * opt-in explicitement via une case à cocher.
 */

const STORAGE_KEY = "pmv2.creds.v1";
const DEVICE_KEY = "pmv2.device.v1";
const PEPPER = "pmv2:credentials-vault:v1:pepper";
const PBKDF2_ITERATIONS = 150_000;

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64encode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getDeviceSecret(): string {
  try {
    let v = localStorage.getItem(DEVICE_KEY);
    if (!v) {
      const rand = crypto.getRandomValues(new Uint8Array(32));
      v = b64encode(rand);
      localStorage.setItem(DEVICE_KEY, v);
    }
    return v;
  } catch {
    return PEPPER;
  }
}

async function deriveKey(salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(getDeviceSecret() + "|" + PEPPER),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export interface SavedCredentials {
  username: string;
  password: string;
}

export async function saveCredentials(creds: SavedCredentials): Promise<void> {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(salt);
    const ct = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      enc.encode(JSON.stringify(creds)),
    );
    const payload = {
      v: 1,
      s: b64encode(salt),
      i: b64encode(iv),
      c: b64encode(ct),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (e) {
    console.warn("[credentialsVault] save failed", e);
  }
}

export async function loadCredentials(): Promise<SavedCredentials | null> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const payload = JSON.parse(raw) as { v: number; s: string; i: string; c: string };
    if (payload.v !== 1) return null;
    const salt = b64decode(payload.s);
    const iv = b64decode(payload.i);
    const ct = b64decode(payload.c);
    const key = await deriveKey(salt);
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ct as BufferSource,
    );
    return JSON.parse(dec.decode(pt)) as SavedCredentials;
  } catch (e) {
    console.warn("[credentialsVault] load failed", e);
    return null;
  }
}

export function clearCredentials(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function hasSavedCredentials(): boolean {
  try {
    return !!localStorage.getItem(STORAGE_KEY);
  } catch {
    return false;
  }
}
