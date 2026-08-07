import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isAutomationAuthorized, unauthorizedResponse } from "../_shared/automation-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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



    // 1) Sortie immédiate s'il n'y a aucune annonce due : évite la lecture de
    //    la config, le déchiffrement du token et tout appel Discord.
    const nowIso = new Date().toISOString();
    const { data: due } = await supabase
      .from("discord_announcements")
      .select("*")
      .eq("schedule_enabled", true)
      .eq("schedule_paused", false)
      .lte("schedule_next_run_at", nowIso)
      .limit(20);

    if (!due || due.length === 0) {
      return new Response(JSON.stringify({ ok: true, skipped: "nothing_due" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: cfg } = await supabase
      .from("discord_config")
      .select("bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();
    if (!cfg?.bot_token_encrypted) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_bot" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    let token: string;
    try { token = await decrypt(cfg.bot_token_encrypted); } catch {
      return new Response(JSON.stringify({ ok: false, error: "decrypt_failed" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }


    const results: any[] = [];
    for (const ann of (due || [])) {
      if (!ann.channel_id) continue;
      const payload: any = {};
      if (ann.content) payload.content = ann.content;
      if (Array.isArray(ann.embeds) && ann.embeds.length) payload.embeds = ann.embeds;
      if (Array.isArray(ann.components) && ann.components.length) payload.components = ann.components;
      if (!payload.content && !payload.embeds && !payload.components) continue;

      // Si le précédent message a été posté dans le même salon, le supprimer
      if (ann.last_message_id && ann.last_channel_id === ann.channel_id) {
        try {
          await fetch(`${DISCORD_API}/channels/${ann.last_channel_id}/messages/${ann.last_message_id}`, {
            method: "DELETE",
            headers: { Authorization: `Bot ${token}` },
          });
        } catch { /* ignore */ }
      }

      const res = await fetch(`${DISCORD_API}/channels/${ann.channel_id}/messages`, {
        method: "POST",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      let parsed: any = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }

      const interval = ann.schedule_interval_minutes || 60;

      if (res.status === 429) {
        // Rate-limited : on diffère de 60s, on ne décale pas le cycle
        await supabase.from("discord_announcements").update({
          schedule_next_run_at: new Date(Date.now() + 60_000).toISOString(),
          last_error: "rate_limited",
        }).eq("id", ann.id);
        await supabase.from("discord_announcement_runs").insert({
          announcement_id: ann.id, guild_id: ann.guild_id, channel_id: ann.channel_id,
          status: "failed", error: "rate_limited",
        });
        results.push({ id: ann.id, status: "rate_limited" });
        continue;
      }

      if (!res.ok) {
        await supabase.from("discord_announcements").update({
          last_error: typeof parsed === "string" ? parsed : JSON.stringify(parsed),
          schedule_next_run_at: new Date(Date.now() + interval * 60_000).toISOString(),
        }).eq("id", ann.id);
        await supabase.from("discord_announcement_runs").insert({
          announcement_id: ann.id, guild_id: ann.guild_id, channel_id: ann.channel_id,
          status: "failed", error: typeof parsed === "string" ? parsed : JSON.stringify(parsed),
        });
        results.push({ id: ann.id, status: "failed" });
        continue;
      }

      await supabase.from("discord_announcements").update({
        last_sent_at: new Date().toISOString(),
        last_message_id: parsed?.id || null,
        last_channel_id: ann.channel_id,
        last_error: null,
        schedule_next_run_at: new Date(Date.now() + interval * 60_000).toISOString(),
      }).eq("id", ann.id);
      await supabase.from("discord_announcement_runs").insert({
        announcement_id: ann.id, guild_id: ann.guild_id, channel_id: ann.channel_id,
        message_id: parsed?.id || null, status: "sent",
      });
      results.push({ id: ann.id, status: "sent" });
    }

    return new Response(JSON.stringify({ ok: true, processed: results.length, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
