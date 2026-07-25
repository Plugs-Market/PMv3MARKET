// Edge function réservée aux admins (et aux automatisations serveur) :
// publie le dernier changelog dans le salon/forum Discord configuré.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isAutomationAuthorized, unauthorizedResponse } from "../_shared/automation-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DISCORD_API = "https://discord.com/api/v10";
const EMBED_COLOR = 0x8b5cf6;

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

function buildEmbed(entry: { version: string; date: string; title: string; changes: string[] }) {
  const lines = (entry.changes || [])
    .map((c) => String(c || "").trim())
    .filter((c) => c && !/^[━─=*\-_\s]{3,}$/.test(c));

  const isSectionHeader = (line: string): boolean => {
    const t = line.trim();
    return /^[━─]{3,}/.test(t) && !/^[━─\s]+$/.test(t);
  };

  const sections: { title: string; items: string[] }[] = [];
  let current: { title: string; items: string[] } | null = null;

  for (const raw of lines) {
    if (isSectionHeader(raw)) {
      const cleanTitle = raw.trim().replace(/[━─]/g, "").trim();
      if (current) sections.push(current);
      current = { title: cleanTitle, items: [] };
      continue;
    }

    const cleanItem = raw.replace(/^[•\-\*]\s*/, "").trim();
    if (!cleanItem) continue;

    if (!current) current = { title: "", items: [] };
    current.items.push(cleanItem);
  }
  if (current) sections.push(current);

  let description = "";
  for (const section of sections) {
    if (description.length > 3800) break;

    if (section.title) {
      description += `**${section.title}**\n`;
    }
    for (const item of section.items) {
      const bullet = `• ${item}\n`;
      if ((description + bullet).length > 3900) break;
      description += bullet;
    }
    description += "\n";
  }

  if (!description.trim()) {
    description = "Mise à jour publiée.";
  }

  return {
    title: `🆕 ${entry.title}`.slice(0, 256),
    description: description.trim(),
    color: EMBED_COLOR,
    footer: { text: `Version ${entry.version} • ${entry.date}` },
    timestamp: new Date().toISOString(),
  };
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
    const latest = body?.latest;
    if (!latest?.version || !latest?.title) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_entry" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: cfg } = await supabase
      .from("discord_changelog_config")
      .select("enabled, guild_id, channel_id, channel_type")
      .eq("id", 1).maybeSingle();
    if (!cfg?.enabled || !cfg.channel_id) {
      return new Response(JSON.stringify({ ok: true, skipped: "disabled" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const version = String(latest.version);
    const { data: existing } = await supabase
      .from("discord_changelog_posts")
      .select("version").eq("version", version).maybeSingle();
    if (existing) {
      return new Response(JSON.stringify({ ok: true, skipped: "already_posted" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Réserve la version immédiatement pour éviter les doubles posts concurrents
    const { error: reserveErr } = await supabase
      .from("discord_changelog_posts")
      .insert({ version, channel_id: cfg.channel_id });
    if (reserveErr) {
      return new Response(JSON.stringify({ ok: true, skipped: "race" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: dcfg } = await supabase
      .from("discord_config")
      .select("bot_token_encrypted").eq("id", 1).maybeSingle();
    if (!dcfg?.bot_token_encrypted) {
      await supabase.from("discord_changelog_posts").delete().eq("version", version);
      return new Response(JSON.stringify({ ok: false, error: "no_bot" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    let token: string;
    try { token = await decrypt(dcfg.bot_token_encrypted); } catch {
      await supabase.from("discord_changelog_posts").delete().eq("version", version);
      return new Response(JSON.stringify({ ok: false, error: "decrypt_failed" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const embed = buildEmbed(latest);
    let res: Response;
    if (cfg.channel_type === 15) {
      // Forum : créer un nouveau thread avec un message contenant l'embed
      res = await fetch(`${DISCORD_API}/channels/${cfg.channel_id}/threads`, {
        method: "POST",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `v${latest.version} — ${latest.title}`.slice(0, 100),
          auto_archive_duration: 10080,
          message: { embeds: [embed] },
        }),
      });
    } else {
      res = await fetch(`${DISCORD_API}/channels/${cfg.channel_id}/messages`, {
        method: "POST",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ embeds: [embed] }),
      });
    }

    const text = await res.text();
    let parsed: any = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }

    if (!res.ok) {
      // libère la réservation pour permettre un retry plus tard
      await supabase.from("discord_changelog_posts").delete().eq("version", version);
      return new Response(JSON.stringify({ ok: false, status: res.status, error: parsed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const messageId = parsed?.id || parsed?.message?.id || null;
    await supabase.from("discord_changelog_posts").update({ message_id: messageId }).eq("version", version);

    return new Response(JSON.stringify({ ok: true, posted: version, message_id: messageId }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
