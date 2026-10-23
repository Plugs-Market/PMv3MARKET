import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isAutomationAuthorized, unauthorizedResponse } from "../_shared/automation-auth.ts";

const DISCORD_API = "https://discord.com/api/v10";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: res.ok, status: res.status, body };
}

async function fetchGuildStatValue(token: string, gid: string, statType: string, cache: Map<string, any>): Promise<number> {
  if (statType === "members_total" || statType === "online" || statType === "boosts") {
    let g = cache.get(`g:${gid}`);
    if (!g) {
      const r = await discordFetch(`/guilds/${gid}?with_counts=true`, token);
      if (!r.ok) throw new Error("guild fetch: " + JSON.stringify(r.body));
      g = r.body; cache.set(`g:${gid}`, g);
    }
    if (statType === "members_total") return Number(g.approximate_member_count) || 0;
    if (statType === "online") return Number(g.approximate_presence_count) || 0;
    return Number(g.premium_subscription_count) || 0;
  }
  if (statType === "role_count") {
    let r = cache.get(`r:${gid}`);
    if (!r) {
      const x = await discordFetch(`/guilds/${gid}/roles`, token);
      if (!x.ok) throw new Error("roles fetch: " + JSON.stringify(x.body));
      r = x.body; cache.set(`r:${gid}`, r);
    }
    return (r || []).filter((x: any) => x.id !== gid).length;
  }
  if (statType === "channel_count") {
    let c = cache.get(`c:${gid}`);
    if (!c) {
      const x = await discordFetch(`/guilds/${gid}/channels`, token);
      if (!x.ok) throw new Error("channels fetch: " + JSON.stringify(x.body));
      c = x.body; cache.set(`c:${gid}`, c);
    }
    return (c || []).filter((x: any) => x.type !== 4).length;
  }
  return 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    if (!(await isAutomationAuthorized(supabase, req, body))) {
      return unauthorizedResponse(corsHeaders);
    }

    // Load decrypted bot token
    const { data: cfg } = await supabase.from("discord_config").select("bot_token_encrypted").maybeSingle();
    if (!cfg?.bot_token_encrypted) {
      return new Response(JSON.stringify({ skipped: "no_bot" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const token = await decrypt(cfg.bot_token_encrypted);

    // Pick enabled rows that haven't been refreshed in >=10 minutes (or never)
    const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: rows } = await supabase
      .from("discord_stats_channels")
      .select("*")
      .eq("enabled", true)
      .or(`last_updated_at.is.null,last_updated_at.lt.${cutoff}`);

    let updated = 0; let skipped = 0; const errors: any[] = [];
    const cache = new Map<string, any>();

    for (const r of rows || []) {
      try {
        const value = await fetchGuildStatValue(token, r.guild_id, r.stat_type, cache);
        const rendered = String(r.name_template || "{count}").replaceAll("{count}", String(value)).slice(0, 100);
        if (rendered === r.last_rendered_name) {
          // Aucune écriture si rien n'a changé (la cadence reste celle de la tâche).
          if (Number(r.last_value) !== value || r.last_error) {
            await supabase.from("discord_stats_channels").update({
              last_value: value, last_updated_at: new Date().toISOString(), last_error: null,
            }).eq("id", r.id);
          }
          skipped++;
          continue;
        }
        const upd = await discordFetch(`/channels/${r.channel_id}`, token, {
          method: "PATCH", body: JSON.stringify({ name: rendered }),
        });
        if (!upd.ok) {
          await supabase.from("discord_stats_channels").update({ last_error: JSON.stringify(upd.body).slice(0, 500) }).eq("id", r.id);
          errors.push({ id: r.id, status: upd.status, body: upd.body });
          continue;
        }
        await supabase.from("discord_stats_channels").update({
          last_value: value, last_rendered_name: rendered, last_updated_at: new Date().toISOString(), last_error: null,
        }).eq("id", r.id);
        updated++;
      } catch (e: any) {
        errors.push({ id: r.id, err: e?.message });
        await supabase.from("discord_stats_channels").update({ last_error: String(e?.message || e).slice(0, 500) }).eq("id", r.id);
      }
    }

    return new Response(JSON.stringify({ updated, skipped, errors_count: errors.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
