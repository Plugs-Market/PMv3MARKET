// Discord Interactions endpoint
// Verifies Ed25519 signatures from Discord and handles button clicks.
// Must be deployed with verify_jwt = false (set in config.toml).

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-signature-ed25519, x-signature-timestamp",
};

// ===== Ed25519 verification (Web Crypto) =====
const hexToBytes = (hex: string): Uint8Array => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
};

async function verifySignature(publicKeyHex: string, signatureHex: string, timestamp: string, body: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(publicKeyHex),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const data = new TextEncoder().encode(timestamp + body);
    return await crypto.subtle.verify("Ed25519", key, hexToBytes(signatureHex), data);
  } catch (e) {
    console.error("verifySignature error", e);
    return false;
  }
}

// ===== Discord API helper (bot token) =====
async function discordBot(path: string, token: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    ...init,
    headers: {
      "Authorization": `Bot ${token}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  let body: any = null;
  try { body = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok, status: res.status, body };
}

// ===== Decrypt bot token (mirror of admin-discord) =====
async function decrypt(encrypted: string): Promise<string> {
  const keyHex = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = hexToBytes(keyHex);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const data = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
  const iv = data.slice(0, 12);
  const ct = data.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(plain);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const signature = req.headers.get("x-signature-ed25519");
  const timestamp = req.headers.get("x-signature-timestamp");
  const rawBody = await req.text();

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Load Discord config (public_key + bot token)
  const { data: cfg } = await supabase
    .from("discord_config")
    .select("public_key, bot_token_encrypted, application_id")
    .eq("id", 1)
    .maybeSingle();

  if (!cfg?.public_key) {
    return new Response("Public key not configured", { status: 401 });
  }

  if (!signature || !timestamp) {
    return new Response("Missing signature", { status: 401 });
  }

  const valid = await verifySignature(cfg.public_key, signature, timestamp, rawBody);
  if (!valid) {
    return new Response("Invalid request signature", { status: 401 });
  }

  let interaction: any;
  try { interaction = JSON.parse(rawBody); } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  // Type 1 = PING
  if (interaction.type === 1) {
    return new Response(JSON.stringify({ type: 1 }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Type 3 = MESSAGE_COMPONENT (button click)
  if (interaction.type === 3) {
    const customId: string = interaction.data?.custom_id || "";
    const guildId: string | undefined = interaction.guild_id;
    const memberUserId: string | undefined = interaction.member?.user?.id;

    const { data: act } = await supabase
      .from("discord_button_actions")
      .select("action_type, payload, guild_id")
      .eq("custom_id", customId)
      .maybeSingle();

    if (!act) {
      return new Response(JSON.stringify({
        type: 4,
        data: { content: "⚠️ Aucune action configurée pour ce bouton.", flags: 64 },
      }), { headers: { "Content-Type": "application/json" } });
    }

    const payload = act.payload || {};

    // ----- ephemeral_link: reply with ephemeral message + link button -----
    if (act.action_type === "ephemeral_link") {
      const text: string = payload.text || "Voici votre lien :";
      const url: string = payload.url || "";
      const label: string = payload.label || "Ouvrir";
      const components = url
        ? [{ type: 1, components: [{ type: 2, style: 5, label: label.slice(0, 80), url }] }]
        : [];
      return new Response(JSON.stringify({
        type: 4,
        data: { content: text.slice(0, 2000), flags: 64, components },
      }), { headers: { "Content-Type": "application/json" } });
    }

    // ----- public_message: post a public message in the channel -----
    if (act.action_type === "public_message") {
      const text: string = payload.text || "";
      return new Response(JSON.stringify({
        type: 4,
        data: { content: text.slice(0, 2000) },
      }), { headers: { "Content-Type": "application/json" } });
    }

    // ----- toggle_role: add or remove a role from the clicker -----
    if (act.action_type === "toggle_role") {
      const roleId: string = payload.role_id || "";
      const mode: string = payload.mode || "toggle"; // add | remove | toggle
      if (!guildId || !memberUserId || !roleId || !cfg.bot_token_encrypted) {
        return new Response(JSON.stringify({
          type: 4,
          data: { content: "⚠️ Configuration incomplète pour cette action.", flags: 64 },
        }), { headers: { "Content-Type": "application/json" } });
      }
      let token: string;
      try { token = await decrypt(cfg.bot_token_encrypted); }
      catch {
        return new Response(JSON.stringify({
          type: 4,
          data: { content: "⚠️ Bot token indisponible.", flags: 64 },
        }), { headers: { "Content-Type": "application/json" } });
      }

      const hasRole = (interaction.member?.roles || []).includes(roleId);
      let willAdd = mode === "add" ? true : mode === "remove" ? false : !hasRole;

      const path = `/guilds/${guildId}/members/${memberUserId}/roles/${roleId}`;
      const r = await discordBot(path, token, { method: willAdd ? "PUT" : "DELETE" });

      const msg = r.ok
        ? (willAdd ? `✅ Rôle <@&${roleId}> ajouté.` : `✅ Rôle <@&${roleId}> retiré.`)
        : `❌ Échec (${r.status}). Vérifiez que le rôle du bot est au-dessus de <@&${roleId}>.`;

      return new Response(JSON.stringify({
        type: 4,
        data: { content: msg, flags: 64 },
      }), { headers: { "Content-Type": "application/json" } });
    }

    // ----- none / fallback -----
    return new Response(JSON.stringify({
      type: 4,
      data: { content: "Action non configurée.", flags: 64 },
    }), { headers: { "Content-Type": "application/json" } });
  }

  // Unknown interaction type
  return new Response(JSON.stringify({ type: 4, data: { content: "Type d'interaction non supporté.", flags: 64 } }), {
    headers: { "Content-Type": "application/json" },
  });
});
