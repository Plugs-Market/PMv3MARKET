// Webhook receiver called by an EXTERNAL Discord Gateway worker.
// The worker maintains the WebSocket connection to Discord, listens for
// VOICE_STATE_UPDATE events, then POSTs them here so we can create / delete
// temporary voice channels on behalf of the bot.
//
// Auth: per-guild `x-hub-secret` header that must match `webhook_secret`
// stored in `discord_voice_hubs`.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hub-secret",
};

const DISCORD_API = "https://discord.com/api/v10";

async function getKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function decrypt(payload: string): Promise<string> {
  const key = await getKey();
  const bin = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  const iv = bin.slice(0, 12);
  const ct = bin.slice(12);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

async function discordFetch(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`${DISCORD_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: res.ok, status: res.status, body };
}

function json(data: any, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json();
    const type = String(body.type || "");
    const guildId = String(body.guild_id || "");
    if (!guildId) return json({ error: "guild_id requis" }, 400);

    const { data: hub } = await supabase.from("discord_voice_hubs").select("*").eq("guild_id", guildId).maybeSingle();
    if (!hub) return json({ error: "Hub introuvable" }, 404);

    const secret = req.headers.get("x-hub-secret");
    if (!secret || secret !== hub.webhook_secret) return json({ error: "Secret invalide" }, 401);
    if (!hub.enabled) return json({ ok: true, skipped: "disabled" });

    // Load bot token
    const { data: cfg } = await supabase.from("discord_config").select("bot_token_encrypted").maybeSingle();
    if (!cfg?.bot_token_encrypted) return json({ error: "Bot non configuré" }, 400);
    const token = await decrypt(cfg.bot_token_encrypted as string);

    if (type === "voice_state_update") {
      const userId = String(body.user_id || "");
      const username = String(body.username || "user");
      const oldChannelId = body.old_channel_id ? String(body.old_channel_id) : null;
      const newChannelId = body.new_channel_id ? String(body.new_channel_id) : null;

      // 1) User joined the HUB channel → create a temp channel and move them.
      if (newChannelId && newChannelId === hub.hub_channel_id) {
        const safeName = (hub.default_name_template || "🔊 Salon de {username}")
          .replace(/\{username\}/g, username)
          .replace(/\{user\}/g, username)
          .slice(0, 90);
        const payload: any = {
          name: safeName,
          type: 2, // GUILD_VOICE
          parent_id: hub.category_id || null,
          user_limit: Math.max(0, Math.min(99, hub.default_user_limit || 0)),
          bitrate: Math.max(8000, Math.min(384000, hub.default_bitrate || 64000)),
          permission_overwrites: [
            {
              id: userId,
              type: 1, // member
              allow: String((1n << 4n) | (1n << 10n) | (1n << 16n) | (1n << 24n) | (1n << 28n)),
              // MANAGE_CHANNELS | VIEW_CHANNEL | CONNECT | MOVE_MEMBERS | MUTE_MEMBERS
            },
          ],
        };
        const created = await discordFetch(`/guilds/${guildId}/channels`, token, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (!created.ok) return json({ error: "Création salon échouée", details: created.body }, 500);
        const newId = created.body?.id;

        // Move the user into the freshly created channel
        await discordFetch(`/guilds/${guildId}/members/${userId}`, token, {
          method: "PATCH",
          body: JSON.stringify({ channel_id: newId }),
        });

        await supabase.from("discord_voice_temp_channels").insert({
          guild_id: guildId,
          hub_id: hub.id,
          channel_id: newId,
          channel_name: safeName,
          owner_discord_id: userId,
          owner_username: username,
        });

        // Fall through to also handle cleanup of the previous channel below.
      }

      // 2) User left a tracked TEMP channel → if empty, delete.
      if (oldChannelId && hub.delete_when_empty) {
        const { data: temp } = await supabase
          .from("discord_voice_temp_channels")
          .select("*")
          .eq("channel_id", oldChannelId)
          .maybeSingle();
        if (temp) {
          // Check current voice state of the channel by fetching guild voice states isn't a single API call —
          // simplest reliable approach: query the channel; if no members remain, the worker should also
          // include `remaining_members` count. Trust that if provided.
          const remaining = typeof body.remaining_members === "number" ? body.remaining_members : 0;
          if (remaining <= 0) {
            await discordFetch(`/channels/${oldChannelId}`, token, { method: "DELETE" });
            await supabase.from("discord_voice_temp_channels").delete().eq("channel_id", oldChannelId);
          }
        }
      }

      return json({ ok: true });
    }

    return json({ error: "Type d'évènement inconnu" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
