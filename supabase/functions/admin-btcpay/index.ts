import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// --- AES-GCM for API key storage ---
function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const keyHex = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    keyBytes = hexToBytes(keyHex);
  } else {
    const encoded = new TextEncoder().encode(keyHex);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _cachedKey;
}

async function encryptAES(plaintext: string): Promise<string> {
  const key = await getAESKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(ciphertext));
}

async function decryptAES(encrypted: string): Promise<string> {
  const key = await getAESKey();
  const [ivB64, ctB64] = encrypted.split(":");
  if (!ivB64 || !ctB64) return encrypted;
  try {
    const iv = base64ToBytes(ivB64);
    const ciphertext = base64ToBytes(ctB64);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new TextDecoder().decode(decrypted);
  } catch {
    return encrypted;
  }
}

// --- Auth ---
async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || (user.grade !== "Admin" && user.grade !== "Demo Admin")) return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { action, session_token, server_url, store_id, api_key } = await req.json();

    const admin = await validateAdmin(supabase, session_token);
    if (!admin) {
      return new Response(JSON.stringify({ success: false, error: "Non autorisé" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 401,
      });
    }

    const isReadOnly = admin.grade === "Demo Admin";

    // GET CONFIG
    if (action === "get_config") {
      const { data: cfg } = await supabase
        .from("btcpay_config")
        .select("*")
        .eq("id", 1)
        .maybeSingle();

      let apiKeyMasked = "";
      if (cfg?.api_key_encrypted) {
        try {
          const key = await decryptAES(cfg.api_key_encrypted);
          apiKeyMasked = "•".repeat(20) + key.slice(-4);
        } catch {
          apiKeyMasked = "•••• (erreur)";
        }
      }

      return new Response(JSON.stringify({
        success: true,
        config: {
          server_url: cfg?.server_url || "",
          store_id: cfg?.store_id || "",
          api_key_masked: apiKeyMasked,
          is_connected: cfg?.is_connected || false,
        },
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // SAVE CONFIG
    if (action === "save_config") {
      if (isReadOnly) {
        return new Response(JSON.stringify({ success: false, error: "Mode lecture seule" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!server_url || !store_id) {
        return new Response(JSON.stringify({ success: false, error: "URL et Store ID requis" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const updateData: Record<string, unknown> = {
        server_url,
        store_id,
        updated_at: new Date().toISOString(),
      };

      if (api_key) {
        updateData.api_key_encrypted = await encryptAES(api_key);
      }

      const { data: existing } = await supabase
        .from("btcpay_config")
        .select("id")
        .eq("id", 1)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase.from("btcpay_config").update(updateData).eq("id", 1);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("btcpay_config").insert({ id: 1, ...updateData });
        if (error) throw error;
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // TEST CONNECTION
    if (action === "test_connection") {
      const { data: cfg } = await supabase
        .from("btcpay_config")
        .select("*")
        .eq("id", 1)
        .maybeSingle();

      if (!cfg?.server_url || !cfg?.store_id || !cfg?.api_key_encrypted) {
        return new Response(JSON.stringify({ success: false, error: "Configuration incomplète" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const decryptedKey = await decryptAES(cfg.api_key_encrypted);

      const testRes = await fetch(`${cfg.server_url}/api/v1/stores/${cfg.store_id}`, {
        headers: { Authorization: `token ${decryptedKey}` },
      });

      if (!testRes.ok) {
        return new Response(JSON.stringify({ success: false, error: `BTCPay a répondu: ${testRes.status}` }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Mark as connected
      await supabase.from("btcpay_config").update({ is_connected: true }).eq("id", 1);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // DISCONNECT
    if (action === "disconnect") {
      if (isReadOnly) {
        return new Response(JSON.stringify({ success: false, error: "Mode lecture seule" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await supabase.from("btcpay_config").update({
        is_connected: false,
        api_key_encrypted: null,
        server_url: "",
        store_id: "",
      }).eq("id", 1);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: (e as Error).message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
