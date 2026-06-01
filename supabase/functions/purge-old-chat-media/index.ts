// Purge des médias de tchat.
// Modes:
//  - cron auto (Bearer SUPABASE_SERVICE_ROLE_KEY) => purge > RETENTION_DAYS
//  - admin manuel (session_token + grade Admin) => purge totale OU > N jours
// Supprime fichiers du bucket chat-images ET lignes group_messages associées.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_RETENTION_DAYS = 90;
const BATCH = 200;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  return bytes;
}

let _key: CryptoKey | null = null;
async function getKey(): Promise<CryptoKey> {
  if (_key) return _key;
  const raw = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!raw) throw new Error("AES_ENCRYPTION_KEY missing");
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) keyBytes = hexToBytes(raw);
  else {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    keyBytes = new Uint8Array(hash);
  }
  _key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _key;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decrypt(encrypted: string): Promise<string | null> {
  try {
    const key = await getKey();
    const [ivB64, ctB64] = encrypted.split(":");
    let iv: Uint8Array, data: Uint8Array;
    if (ivB64 && ctB64) {
      iv = b64ToBytes(ivB64);
      data = b64ToBytes(ctB64);
    } else {
      const raw = b64ToBytes(encrypted);
      iv = raw.slice(0, 12);
      data = raw.slice(12);
    }
    const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    return new TextDecoder().decode(dec);
  } catch {
    return null;
  }
}

function extractStoragePath(publicUrl: string): string | null {
  const marker = "/chat-images/";
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(publicUrl.slice(idx + marker.length));
}

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyAdmin(supabase: any, token: string): Promise<boolean> {
  if (!token) return false;
  const tokenHash = await hashTokenSHA256(token);
  const { data: sessions } = await supabase
    .from("session_tokens").select("user_id")
    .eq("token_hash", tokenHash).gt("expires_at", new Date().toISOString()).limit(1);
  if (!sessions?.length) return false;
  const { data: user } = await supabase
    .from("app_users").select("grade").eq("id", sessions[0].user_id).single();
  return user?.grade === "Admin";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);

  // --- Auth: service-role (cron) OU admin session token ---
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const isCron = bearer && bearer === serviceKey;

  let mode: "all" | "older" = "older";
  let retentionDays = DEFAULT_RETENTION_DAYS;

  if (!isCron) {
    let body: any = {};
    try { body = await req.json(); } catch { /* ignore */ }
    const sessionToken = body?.session_token || "";
    const ok = await verifyAdmin(supabase, sessionToken);
    if (!ok) {
      return new Response(
        JSON.stringify({ error: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (body?.mode === "all") mode = "all";
    if (typeof body?.days === "number" && body.days >= 0) retentionDays = body.days;
  }

  const cutoff = mode === "all"
    ? new Date().toISOString()
    : new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  let totalRows = 0;
  let totalFiles = 0;

  try {
    while (true) {
      const { data, error } = await supabase
        .from("group_messages")
        .select("id, encrypted_content, message_type")
        .in("message_type", ["image", "voice"])
        .lt("created_at", cutoff)
        .limit(BATCH);
      if (error) throw error;
      if (!data || data.length === 0) break;

      const paths: string[] = [];
      const ids: string[] = [];
      for (const row of data) {
        ids.push(row.id);
        const url = await decrypt(row.encrypted_content);
        if (!url) continue;
        const p = extractStoragePath(url);
        if (p) paths.push(p);
      }

      if (paths.length > 0) {
        const { data: removed } = await supabase.storage.from("chat-images").remove(paths);
        totalFiles += removed?.length || 0;
      }
      if (ids.length > 0) {
        await supabase.from("group_messages").delete().in("id", ids);
        totalRows += ids.length;
      }
      if (data.length < BATCH) break;
    }

    // Mode "all": purge aussi les messages texte
    if (mode === "all") {
      const { count } = await supabase
        .from("group_messages").delete({ count: "exact" })
        .neq("id", "00000000-0000-0000-0000-000000000000");
      totalRows += count || 0;
    }

    return new Response(
      JSON.stringify({ success: true, mode, cutoff, deleted_rows: totalRows, deleted_files: totalFiles }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("purge error", err);
    return new Response(
      JSON.stringify({ success: false, error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
