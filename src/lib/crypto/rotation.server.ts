/**
 * Portage de l'edge function `admin-rotate-encryption` vers TanStack Start.
 * Rotation de la clé AES-256-GCM sur toutes les colonnes chiffrées.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

const ENCRYPTED_FIELDS: Array<{ table: string; columns: string[]; pk: string }> = [
  { table: "bitcoin_wallet", columns: ["private_key_encrypted", "seed_encrypted"], pk: "id" },
  { table: "ethereum_wallet", columns: ["private_key_encrypted", "seed_encrypted"], pk: "id" },
  { table: "litecoin_wallet", columns: ["private_key_encrypted", "seed_encrypted"], pk: "id" },
  { table: "ton_wallet", columns: ["private_key_encrypted", "seed_encrypted"], pk: "id" },
  { table: "order_shipping_fields", columns: ["encrypted_value"], pk: "id" },
  { table: "group_messages", columns: ["encrypted_content", "encrypted_username"], pk: "id" },
  { table: "group_message_reactions", columns: ["encrypted_username"], pk: "id" },
];

const db = () => supabaseAdmin as any;

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  return bytes;
}
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

async function deriveKey(raw: string): Promise<CryptoKey> {
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) keyBytes = hexToBytes(raw);
  else keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  return crypto.subtle.importKey("raw", keyBytes as unknown as ArrayBuffer, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function decryptWith(key: CryptoKey, encrypted: string): Promise<string | null> {
  try {
    const [ivB64, ctB64] = encrypted.split(":");
    if (!ivB64 || !ctB64) return null;
    const dec = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64ToBytes(ivB64) as unknown as ArrayBuffer },
      key,
      b64ToBytes(ctB64) as unknown as ArrayBuffer,
    );
    return new TextDecoder().decode(dec);
  } catch {
    return null;
  }
}

async function encryptWith(key: CryptoKey, plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as ArrayBuffer },
    key,
    new TextEncoder().encode(plaintext) as unknown as ArrayBuffer,
  );
  return bytesToB64(iv) + ":" + bytesToB64(new Uint8Array(ct));
}

/** Résumé du nombre de champs chiffrés par table (sans authentification : appelants déjà vérifiés). */
export async function previewEncryptedFields() {
  const supabase = db();
  const summary: Record<string, number> = {};
  for (const { table, columns } of ENCRYPTED_FIELDS) {
    let count = 0;
    for (const col of columns) {
      const { count: c } = await supabase
        .from(table)
        .select("id", { count: "exact", head: true })
        .not(col, "is", null);
      count += c || 0;
    }
    summary[table] = count;
  }
  return { success: true, summary };
}

/** Rotation effective de la clé AES (sans authentification : appelants déjà vérifiés). */
export async function rotateEncryptionKeys(oldKey: string, newKey: string) {
  if (!oldKey || !newKey) return { success: false, error: "old_key et new_key requis" };
  if (oldKey === newKey) return { success: false, error: "Les clés sont identiques" };

  const currentSecret = process.env["AES_ENCRYPTION_KEY"];
  if (currentSecret && currentSecret !== oldKey) {
    return { success: false, error: "L'ancienne clé fournie ne correspond pas à la clé actuelle configurée" };
  }

  const supabase = db();
  const oldK = await deriveKey(oldKey);
  const newK = await deriveKey(newKey);
  const results: Record<string, { total: number; rotated: number; failed: number; errors: string[] }> = {};

  for (const { table, columns, pk } of ENCRYPTED_FIELDS) {
    const r = { total: 0, rotated: 0, failed: 0, errors: [] as string[] };
    const { data: rows, error } = await supabase.from(table).select("*");
    if (error) {
      r.errors.push(`select: ${error.message}`);
      results[table] = r;
      continue;
    }
    for (const row of rows || []) {
      const update: Record<string, string> = {};
      let needsUpdate = false;
      for (const col of columns) {
        const val = row[col];
        if (!val || typeof val !== "string") continue;
        r.total++;
        const plain = await decryptWith(oldK, val);
        if (plain === null) {
          r.failed++;
          r.errors.push(`${col}#${row[pk]}: déchiffrement échoué`);
          continue;
        }
        update[col] = await encryptWith(newK, plain);
        needsUpdate = true;
      }
      if (needsUpdate) {
        const { error: upErr } = await supabase.from(table).update(update).eq(pk, row[pk]);
        if (upErr) {
          r.failed += Object.keys(update).length;
          r.errors.push(`update#${row[pk]}: ${upErr.message}`);
        } else {
          r.rotated += Object.keys(update).length;
        }
      }
    }
    if (r.errors.length > 10) r.errors = r.errors.slice(0, 10).concat([`… +${r.errors.length - 10} autres`]);
    results[table] = r;
  }

  const totalFailed = Object.values(results).reduce((s, r) => s + r.failed, 0);
  const totalRotated = Object.values(results).reduce((s, r) => s + r.rotated, 0);

  return {
    success: true,
    totalRotated,
    totalFailed,
    results,
    next_step:
      "Mettez à jour le secret AES_ENCRYPTION_KEY avec la nouvelle clé via Paramètres > Secrets, puis redéployez les fonctions sensibles.",
  };
}

export async function handleRotateEncryption(body: Record<string, any>): Promise<any> {
  try {
    await requireAdmin(body?.token ?? body?.session_token);
  } catch {
    return { success: false, error: "Non autorisé" };
  }

  const action = String(body?.action || "");

  try {
    if (action === "preview") return await previewEncryptedFields();
    if (action === "rotate") {
      return await rotateEncryptionKeys(String(body?.old_key || ""), String(body?.new_key || ""));
    }
    return { success: false, error: "Action inconnue" };
  } catch (e: any) {
    console.error("[rotate-encryption] error:", e);
    return { success: false, error: e?.message || "Erreur serveur" };
  }
}

