import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Tables + colonnes contenant des données chiffrées AES-GCM (format "iv_b64:ct_b64")
const ENCRYPTED_FIELDS: Array<{ table: string; columns: string[]; pk?: string }> = [
  { table: "btcpay_config", columns: ["api_key_encrypted"], pk: "id" },
  { table: "bitcoin_wallet", columns: ["private_key_encrypted", "seed_encrypted"], pk: "id" },
  { table: "ethereum_wallet", columns: ["private_key_encrypted", "seed_encrypted"], pk: "id" },
  { table: "litecoin_wallet", columns: ["private_key_encrypted", "seed_encrypted"], pk: "id" },
  { table: "order_shipping_fields", columns: ["encrypted_value"], pk: "id" },
  { table: "group_messages", columns: ["encrypted_content", "encrypted_username"], pk: "id" },
  { table: "group_message_reactions", columns: ["encrypted_username"], pk: "id" },
];

// --- Helpers ---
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
  else {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    keyBytes = new Uint8Array(hash);
  }
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function decryptWith(key: CryptoKey, encrypted: string): Promise<string | null> {
  try {
    const [ivB64, ctB64] = encrypted.split(":");
    if (!ivB64 || !ctB64) return null;
    const iv = b64ToBytes(ivB64);
    const ct = b64ToBytes(ctB64);
    const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new TextDecoder().decode(dec);
  } catch {
    return null;
  }
}

async function encryptWith(key: CryptoKey, plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return bytesToB64(iv) + ":" + bytesToB64(new Uint8Array(ct));
}

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifyAdmin(supabase: any, token: string) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: sessions } = await supabase
    .from("session_tokens").select("user_id")
    .eq("token_hash", tokenHash).gt("expires_at", new Date().toISOString()).limit(1);
  if (!sessions?.length) return null;
  const { data: user } = await supabase
    .from("app_users").select("grade").eq("id", sessions[0].user_id).single();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { action, token, old_key, new_key } = await req.json();

    const admin = await verifyAdmin(supabase, token);
    if (!admin) {
      return new Response(JSON.stringify({ success: false, error: "Non autorisé" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ===== PREVIEW : compte les lignes à rechiffrer =====
    if (action === "preview") {
      const summary: Record<string, number> = {};
      for (const { table, columns } of ENCRYPTED_FIELDS) {
        let count = 0;
        for (const col of columns) {
          const { count: c } = await supabase
            .from(table).select("id", { count: "exact", head: true }).not(col, "is", null);
          count += c || 0;
        }
        summary[table] = count;
      }
      return new Response(JSON.stringify({ success: true, summary }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ===== ROTATE =====
    if (action === "rotate") {
      if (!old_key || !new_key) {
        return new Response(JSON.stringify({ success: false, error: "old_key et new_key requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (old_key === new_key) {
        return new Response(JSON.stringify({ success: false, error: "Les clés sont identiques" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Vérifie que l'ancienne clé correspond à la clé courante du secret
      const currentSecret = Deno.env.get("AES_ENCRYPTION_KEY");
      if (currentSecret && currentSecret !== old_key) {
        return new Response(JSON.stringify({
          success: false,
          error: "L'ancienne clé fournie ne correspond pas à la clé actuelle configurée",
        }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const oldK = await deriveKey(old_key);
      const newK = await deriveKey(new_key);

      const results: Record<string, { total: number; rotated: number; failed: number; errors: string[] }> = {};

      for (const { table, columns, pk } of ENCRYPTED_FIELDS) {
        const r = { total: 0, rotated: 0, failed: 0, errors: [] as string[] };
        const { data: rows, error } = await supabase.from(table).select("*");
        if (error) { r.errors.push(`select: ${error.message}`); results[table] = r; continue; }
        if (!rows?.length) { results[table] = r; continue; }

        for (const row of rows) {
          const update: Record<string, string> = {};
          let needsUpdate = false;
          for (const col of columns) {
            const val = row[col];
            if (!val || typeof val !== "string") continue;
            r.total++;
            const plain = await decryptWith(oldK, val);
            if (plain === null) {
              r.failed++;
              r.errors.push(`${col}#${row[pk!]}: déchiffrement échoué`);
              continue;
            }
            update[col] = await encryptWith(newK, plain);
            needsUpdate = true;
          }
          if (needsUpdate) {
            const { error: upErr } = await supabase.from(table).update(update).eq(pk!, row[pk!]);
            if (upErr) {
              r.failed += Object.keys(update).length;
              r.errors.push(`update#${row[pk!]}: ${upErr.message}`);
            } else {
              r.rotated += Object.keys(update).length;
            }
          }
        }
        // Limite les erreurs renvoyées
        if (r.errors.length > 10) r.errors = r.errors.slice(0, 10).concat([`… +${r.errors.length - 10} autres`]);
        results[table] = r;
      }

      const totalFailed = Object.values(results).reduce((s, r) => s + r.failed, 0);
      const totalRotated = Object.values(results).reduce((s, r) => s + r.rotated, 0);

      return new Response(JSON.stringify({
        success: true,
        totalRotated,
        totalFailed,
        results,
        next_step: "Mettez à jour le secret AES_ENCRYPTION_KEY avec la nouvelle clé via Paramètres > Secrets, puis redéployez les fonctions sensibles.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
