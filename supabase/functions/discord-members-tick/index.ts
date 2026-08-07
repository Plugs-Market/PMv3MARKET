// Polling membres Discord : détecte arrivées/départs en comparant snapshot d'IDs.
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

async function fetchAllMembers(guildId: string, token: string): Promise<{ id: string; username: string | null; global_name: string | null }[]> {
  const out: { id: string; username: string | null; global_name: string | null }[] = [];
  let after = "0";
  // garde-fou: 100 pages * 1000 = 100 000 membres
  for (let i = 0; i < 100; i++) {
    const r = await fetch(`${DISCORD_API}/guilds/${guildId}/members?limit=1000&after=${after}`, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (r.status === 429) {
      const retry = Number(r.headers.get("retry-after") || "1");
      await new Promise((res) => setTimeout(res, Math.min(retry * 1000, 5000)));
      continue;
    }
    if (!r.ok) throw new Error(`members fetch ${r.status}: ${await r.text()}`);
    const arr = await r.json();
    if (!Array.isArray(arr) || arr.length === 0) break;
    for (const m of arr) {
      if (!m?.user?.id || m.user.bot) continue;
      out.push({ id: m.user.id, username: m.user.username || null, global_name: m.user.global_name || null });
    }
    if (arr.length < 1000) break;
    after = arr[arr.length - 1].user.id;
  }
  return out;
}

/**
 * Sonde légère : un seul appel Discord renvoie le nombre approximatif de
 * membres du serveur. S'il est identique à celui du dernier scan complet ET
 * qu'un scan complet a eu lieu il y a moins de 15 minutes, on saute la
 * pagination complète (jusqu'à 100 appels Discord). Le scan complet reste
 * garanti au moins toutes les 15 minutes, ce qui rattrape le cas rare d'un
 * départ et d'une arrivée simultanés.
 */
const FULL_SCAN_MAX_AGE_MS = 15 * 60 * 1000;

async function probeMemberCount(guildId: string, token: string): Promise<number | null> {
  try {
    const r = await fetch(`${DISCORD_API}/guilds/${guildId}?with_counts=true`, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!r.ok) return null;
    const guild = await r.json();
    const approx = Number(guild?.approximate_member_count);
    return Number.isFinite(approx) && approx > 0 ? approx : null;
  } catch {
    return null;
  }
}

function fullScanIsRecent(lastPolledAt: string | null): boolean {
  if (!lastPolledAt) return false;
  const age = Date.now() - new Date(lastPolledAt).getTime();
  return Number.isFinite(age) && age >= 0 && age < FULL_SCAN_MAX_AGE_MS;
}



function substitute(template: string, vars: Record<string, string>): string {
  return (template || "").replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}
function substituteEmbeds(embeds: any[], vars: Record<string, string>): any[] {
  return (embeds || []).map((e) => JSON.parse(substitute(JSON.stringify(e), vars)));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json().catch(() => ({}));
    if (!(await isAutomationAuthorized(supabase, req, body))) {
      return unauthorizedResponse(corsHeaders);
    }
    // 1) Sortie immédiate si aucune config active : évite le déchiffrement du
    //    token et tout appel Discord.
    const { data: configs } = await supabase
      .from("discord_member_events_config")
      .select("*")
      .eq("enabled", true);

    if (!configs || configs.length === 0) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_config" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: cfg } = await supabase.from("discord_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
    if (!cfg?.bot_token_encrypted) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_bot" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const token = await decrypt(cfg.bot_token_encrypted);

    const results: any[] = [];
    for (const conf of configs) {
      const guildId = conf.guild_id;
      try {
        // 2) Sonde légère (1 appel) : si le nombre de membres n'a pas bougé et
        //    qu'un scan complet a eu lieu récemment, on ne repagine pas la
        //    liste entière (jusqu'à 100 appels Discord).
        let probedCount: number | null = null;
        if (conf.primed && fullScanIsRecent(conf.last_polled_at)) {
          probedCount = await probeMemberCount(guildId, token);
          if (probedCount !== null && probedCount === conf.last_member_count) {
            results.push({ guild_id: guildId, skipped: "unchanged", members: probedCount });
            continue;
          }
        }

        const currentMembers = await fetchAllMembers(guildId, token);


        const currentIds = new Set(currentMembers.map((m) => m.id));
        const memberMeta = new Map(currentMembers.map((m) => [m.id, m]));

        // Charger snapshot existant (avec username/global_name pour conserver l'info après départ)
        const prevMeta = new Map<string, { username: string | null; global_name: string | null }>();
        const prevIds = new Set<string>();
        const pageSize = 1000;
        let from = 0;
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { data: snap } = await supabase
            .from("discord_member_snapshot")
            .select("member_id, username, global_name")
            .eq("guild_id", guildId)
            .range(from, from + pageSize - 1);
          if (!snap || snap.length === 0) break;
          for (const r of snap) {
            prevIds.add(r.member_id);
            prevMeta.set(r.member_id, { username: r.username ?? null, global_name: r.global_name ?? null });
          }
          if (snap.length < pageSize) break;
          from += pageSize;
        }

        // Première passe : amorcer sans envoyer
        if (!conf.primed) {
          const rows = currentMembers.map((m) => ({ guild_id: guildId, member_id: m.id, username: m.username, global_name: m.global_name }));
          // upsert par chunks de 1000
          for (let i = 0; i < rows.length; i += 1000) {
            await supabase.from("discord_member_snapshot").upsert(rows.slice(i, i + 1000), { onConflict: "guild_id,member_id" });
          }
          await supabase.from("discord_member_events_config").update({
            primed: true,
            last_polled_at: new Date().toISOString(),
            last_error: null,
            last_member_count: await probeMemberCount(guildId, token),
          }).eq("guild_id", guildId);

          results.push({ guild_id: guildId, primed: true, members: currentIds.size });
          continue;
        }


        const joined: string[] = [];
        const left: string[] = [];
        for (const id of currentIds) if (!prevIds.has(id)) joined.push(id);
        for (const id of prevIds) if (!currentIds.has(id)) left.push(id);

        // Envoi messages — limité par tick pour éviter rate limit
        const MAX_PER_TICK = 25;
        const sendJoin = conf.join_enabled && conf.join_channel_id && (conf.join_content || (conf.join_embeds || []).length);
        const sendLeave = conf.leave_enabled && conf.leave_channel_id && (conf.leave_content || (conf.leave_embeds || []).length);

        const totalMembers = currentIds.size;

        if (sendJoin) {
          for (const id of joined.slice(0, MAX_PER_TICK)) {
            const meta = memberMeta.get(id);
            const vars = {
              user: meta?.global_name || meta?.username || id,
              username: meta?.username || id,
              mention: `<@${id}>`,
              id,
              server: conf.guild_name || guildId,
              count: String(totalMembers),
            };
            const payload: any = {};
            if (conf.join_content) payload.content = substitute(conf.join_content, vars);
            if ((conf.join_embeds || []).length) payload.embeds = substituteEmbeds(conf.join_embeds, vars);
            if ((conf.join_components || []).length) payload.components = conf.join_components;
            payload.allowed_mentions = { users: [id] };
            const r = await fetch(`${DISCORD_API}/channels/${conf.join_channel_id}/messages`, {
              method: "POST",
              headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            const txt = await r.text();
            const parsed = txt ? (() => { try { return JSON.parse(txt); } catch { return txt; } })() : null;
            await supabase.from("discord_member_event_runs").insert({
              guild_id: guildId, member_id: id, event_type: "join",
              channel_id: conf.join_channel_id, message_id: r.ok ? (parsed?.id || null) : null,
              status: r.ok ? "sent" : "failed",
              error: r.ok ? null : (typeof parsed === "string" ? parsed : JSON.stringify(parsed)),
            });
          }
        }

        if (sendLeave) {
          for (const id of left.slice(0, MAX_PER_TICK)) {
            const prev = prevMeta.get(id);
            const vars = {
              user: prev?.global_name || prev?.username || id,
              username: prev?.username || id,
              mention: `<@${id}>`, id,
              server: conf.guild_name || guildId,
              count: String(totalMembers),
            };
            const payload: any = {};
            if (conf.leave_content) payload.content = substitute(conf.leave_content, vars);
            if ((conf.leave_embeds || []).length) payload.embeds = substituteEmbeds(conf.leave_embeds, vars);
            if ((conf.leave_components || []).length) payload.components = conf.leave_components;
            payload.allowed_mentions = { parse: [] };
            const r = await fetch(`${DISCORD_API}/channels/${conf.leave_channel_id}/messages`, {
              method: "POST",
              headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            const txt = await r.text();
            const parsed = txt ? (() => { try { return JSON.parse(txt); } catch { return txt; } })() : null;
            await supabase.from("discord_member_event_runs").insert({
              guild_id: guildId, member_id: id, event_type: "leave",
              channel_id: conf.leave_channel_id, message_id: r.ok ? (parsed?.id || null) : null,
              status: r.ok ? "sent" : "failed",
              error: r.ok ? null : (typeof parsed === "string" ? parsed : JSON.stringify(parsed)),
            });
          }
        }

        // Mise à jour snapshot : upsert joined (avec meta), delete left
        if (joined.length) {
          const rows = joined.map((id) => {
            const m = memberMeta.get(id);
            return { guild_id: guildId, member_id: id, username: m?.username ?? null, global_name: m?.global_name ?? null };
          });
          for (let i = 0; i < rows.length; i += 1000) {
            await supabase.from("discord_member_snapshot").upsert(rows.slice(i, i + 1000), { onConflict: "guild_id,member_id" });
          }
        }

        // Rafraîchir les meta des membres existants dont username/global_name a changé
        const metaUpdates: any[] = [];
        for (const m of currentMembers) {
          const prev = prevMeta.get(m.id);
          if (prev && (prev.username !== m.username || prev.global_name !== m.global_name)) {
            metaUpdates.push({ guild_id: guildId, member_id: m.id, username: m.username, global_name: m.global_name });
          }
        }
        for (let i = 0; i < metaUpdates.length; i += 500) {
          await supabase.from("discord_member_snapshot").upsert(metaUpdates.slice(i, i + 500), { onConflict: "guild_id,member_id" });
        }

        if (left.length) {
          for (let i = 0; i < left.length; i += 200) {
            await supabase.from("discord_member_snapshot")
              .delete()
              .eq("guild_id", guildId)
              .in("member_id", left.slice(i, i + 200));
          }
        }

        await supabase.from("discord_member_events_config").update({
          last_polled_at: new Date().toISOString(),
          last_error: null,
          guild_name: conf.guild_name,
          // Référence pour la sonde légère du prochain tick.
          last_member_count: probedCount ?? (await probeMemberCount(guildId, token)),
        }).eq("guild_id", guildId);


        results.push({ guild_id: guildId, joined: joined.length, left: left.length, members: totalMembers });
      } catch (e) {
        await supabase.from("discord_member_events_config").update({
          last_polled_at: new Date().toISOString(), last_error: (e as Error).message,
        }).eq("guild_id", guildId);
        results.push({ guild_id: guildId, error: (e as Error).message });
      }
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
