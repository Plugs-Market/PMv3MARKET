// Webhook receiver appelé par un worker Discord Gateway EXTERNE.
// Porté depuis l'ancienne fonction Cloud `discord-voice-hub`.
// Auth: header `x-hub-secret` par guilde.

import { createClient } from "@supabase/supabase-js";

const DISCORD_API = "https://discord.com/api/v10";

async function decrypt(payload: string): Promise<string> {
  const raw = process.env["AES_ENCRYPTION_KEY"]!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const bin = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bin.slice(0, 12) }, key, bin.slice(12));
  return new TextDecoder().decode(pt);
}

async function discordFetch(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`${DISCORD_API}${path}`, {
    ...init,
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: res.ok, status: res.status, body };
}

export const voiceHubCors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hub-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: any, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...voiceHubCors, "Content-Type": "application/json" },
  });
}

export async function handleDiscordVoiceHub(request: Request): Promise<Response> {
  try {
    const supabase = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
      { auth: { persistSession: false } },
    );
    const body = await request.json().catch(() => ({} as any));
    const type = String(body?.type || "");
    const guildId = String(body?.guild_id || "");
    if (!guildId) return json({ error: "guild_id requis" }, 400);

    const { data: hub } = await supabase.from("discord_voice_hubs").select("*").eq("guild_id", guildId).maybeSingle();
    if (!hub) return json({ error: "Hub introuvable" }, 404);

    const secret = request.headers.get("x-hub-secret");
    if (!secret || secret !== hub.webhook_secret) return json({ error: "Secret invalide" }, 401);
    if (!hub.enabled) return json({ ok: true, skipped: "disabled" });

    const { data: cfg } = await supabase.from("discord_config").select("bot_token_encrypted").maybeSingle();
    if (!cfg?.bot_token_encrypted) return json({ error: "Bot non configuré" }, 400);
    const token = await decrypt(cfg.bot_token_encrypted as string);

    if (type !== "voice_state_update") return json({ error: "Type d'évènement inconnu" }, 400);

    const userId = String(body.user_id || "");
    const username = String(body.username || "user");
    const oldChannelId = body.old_channel_id ? String(body.old_channel_id) : null;
    const newChannelId = body.new_channel_id ? String(body.new_channel_id) : null;

    if (newChannelId && newChannelId === hub.hub_channel_id) {
      const safeName = (hub.default_name_template || "🔊 Salon de {username}")
        .replace(/\{username\}/g, username)
        .replace(/\{user\}/g, username)
        .slice(0, 90);
      const payload: any = {
        name: safeName,
        type: 2,
        parent_id: hub.category_id || null,
        user_limit: Math.max(0, Math.min(99, hub.default_user_limit || 0)),
        bitrate: Math.max(8000, Math.min(384000, hub.default_bitrate || 64000)),
        permission_overwrites: [
          {
            id: userId,
            type: 1,
            allow: String((1n << 4n) | (1n << 10n) | (1n << 16n) | (1n << 24n) | (1n << 28n)),
          },
        ],
      };
      const created = await discordFetch(`/guilds/${guildId}/channels`, token, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!created.ok) return json({ error: "Création salon échouée", details: created.body }, 500);
      const newId = created.body?.id;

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
    }

    if (oldChannelId && hub.delete_when_empty) {
      const { data: temp } = await supabase
        .from("discord_voice_temp_channels")
        .select("*")
        .eq("channel_id", oldChannelId)
        .maybeSingle();
      if (temp) {
        const remaining = typeof body.remaining_members === "number" ? body.remaining_members : 0;
        if (remaining <= 0) {
          await discordFetch(`/channels/${oldChannelId}`, token, { method: "DELETE" });
          await supabase.from("discord_voice_temp_channels").delete().eq("channel_id", oldChannelId);
        }
      }
    }

    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}
