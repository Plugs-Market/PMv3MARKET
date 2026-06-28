import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const DISCORD_API = "https://discord.com/api/v10";

async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

async function getKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!raw) throw new Error("AES_ENCRYPTION_KEY is not configured");
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ct), iv.length);
  return btoa(String.fromCharCode(...combined));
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

// Fetch & store all new messages from a ticket Discord channel
async function syncTicketMessages(supabase: any, token: string, ticket: any): Promise<number> {
  let after = ticket.last_synced_message_id || "0";
  let total = 0;
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`${DISCORD_API}/channels/${ticket.channel_id}/messages?limit=100&after=${after}`, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!r.ok) break;
    const arr = await r.json();
    if (!Array.isArray(arr) || arr.length === 0) break;
    // Discord returns newest first; sort ascending by id
    const sorted = [...arr].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    const rows = sorted.map((m: any) => ({
      ticket_id: ticket.id,
      discord_message_id: m.id,
      author_discord_id: m.author?.id || null,
      author_username: m.author?.global_name || m.author?.username || null,
      author_avatar_url: m.author?.avatar
        ? `https://cdn.discordapp.com/avatars/${m.author.id}/${m.author.avatar}.png`
        : (m.author?.id ? `https://cdn.discordapp.com/embed/avatars/${(BigInt(m.author.id) >> 22n) % 6n}.png` : null),
      author_is_bot: m.author?.bot === true,
      content: m.content || "",
      attachments: Array.isArray(m.attachments) ? m.attachments.map((a: any) => ({
        id: a.id, filename: a.filename, url: a.url, proxy_url: a.proxy_url, content_type: a.content_type, size: a.size,
      })) : [],
      embeds: Array.isArray(m.embeds) ? m.embeds : [],
      message_created_at: m.timestamp || null,
    }));
    if (rows.length) {
      await supabase.from("discord_ticket_messages").upsert(rows, { onConflict: "ticket_id,discord_message_id" });
      total += rows.length;
      after = sorted[sorted.length - 1].id;
    }
    if (arr.length < 100) break;
  }
  if (total > 0 || !ticket.last_synced_at) {
    await supabase.from("discord_tickets").update({
      last_synced_message_id: after !== "0" ? after : ticket.last_synced_message_id,
      last_synced_at: new Date().toISOString(),
    }).eq("id", ticket.id);
  }
  return total;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json();
    const { action, session_token, bot_token, guild_id, after: afterCursor, limit: pageLimitArg, query: searchQuery } = body;

    const user = await validateAdmin(supabase, session_token || null);
    if (!user) {
      return new Response(JSON.stringify({ error: "Non autorisé", requires_auth: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }



    if (action === "get_config") {
      const { data: cfg } = await supabase
        .from("discord_config")
        .select("application_id, bot_username, bot_name, bot_avatar, is_connected, bot_token_encrypted, public_key")
        .eq("id", 1)
        .maybeSingle();
      const config = cfg ? {
        application_id: cfg.application_id,
        bot_username: cfg.bot_username,
        bot_name: cfg.bot_name,
        bot_avatar: cfg.bot_avatar,
        is_connected: cfg.is_connected,
        bot_token_masked: cfg.bot_token_encrypted ? "••••••••••••••••••••" : "",
        public_key: cfg.public_key || "",
      } : null;
      return new Response(JSON.stringify({ config }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "save_public_key") {
      const pk = String(body.public_key || "").trim();
      if (!/^[0-9a-f]{64}$/i.test(pk)) {
        return new Response(JSON.stringify({ error: "Clé publique invalide (64 caractères hexadécimaux attendus)" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      await supabase.from("discord_config").upsert({ id: 1, public_key: pk.toLowerCase(), updated_at: new Date().toISOString() });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "save_button_actions") {
      const actionsList = Array.isArray(body.actions) ? body.actions : [];
      const announcementId = body.announcement_id || null;
      const guildId = body.guild_id || null;
      // Remove existing actions for this announcement, then insert new ones
      if (announcementId) {
        await supabase.from("discord_button_actions").delete().eq("announcement_id", announcementId);
      }
      const rows = actionsList
        .filter((a: any) => a && a.custom_id && a.action_type)
        .map((a: any) => ({
          custom_id: String(a.custom_id),
          announcement_id: announcementId,
          guild_id: guildId,
          action_type: a.action_type,
          payload: a.payload || {},
        }));
      if (rows.length > 0) {
        await supabase.from("discord_button_actions").upsert(rows, { onConflict: "custom_id" });
      }
      return new Response(JSON.stringify({ success: true, saved: rows.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "get_button_actions") {
      const announcementId = body.announcement_id || null;
      if (!announcementId) return new Response(JSON.stringify({ actions: [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase
        .from("discord_button_actions")
        .select("custom_id, action_type, payload")
        .eq("announcement_id", announcementId);
      return new Response(JSON.stringify({ actions: data || [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    if (action === "save_token") {
      const token = String(bot_token || "").trim();
      if (!token) {
        return new Response(JSON.stringify({ error: "Token requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const me = await discordFetch("/users/@me", token);
      if (!me.ok) {
        return new Response(JSON.stringify({ error: "Token Discord invalide" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const encrypted = await encrypt(token);
      const botInfo = me.body;
      await supabase.from("discord_config").upsert({
        id: 1,
        bot_token_encrypted: encrypted,
        application_id: botInfo?.id ?? null,
        bot_username: botInfo?.username ?? null,
        bot_name: botInfo?.global_name ?? botInfo?.username ?? null,
        bot_avatar: botInfo?.avatar
          ? `https://cdn.discordapp.com/avatars/${botInfo.id}/${botInfo.avatar}.png`
          : null,
        is_connected: true,
        updated_at: new Date().toISOString(),
      });
      return new Response(JSON.stringify({
        bot_info: {
          id: botInfo?.id,
          username: botInfo?.username,
          global_name: botInfo?.global_name,
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "disconnect") {
      await supabase.from("discord_config").update({
        bot_token_encrypted: null,
        is_connected: false,
        bot_username: null,
        bot_name: null,
        bot_avatar: null,
        application_id: null,
        updated_at: new Date().toISOString(),
      }).eq("id", 1);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Helper for actions needing the token
    const loadToken = async (): Promise<string | null> => {
      const { data } = await supabase
        .from("discord_config")
        .select("bot_token_encrypted")
        .eq("id", 1).maybeSingle();
      if (!data?.bot_token_encrypted) return null;
      try { return await decrypt(data.bot_token_encrypted); } catch { return null; }
    };

    if (action === "test_bot") {
      const token = await loadToken();
      if (!token) {
        return new Response(JSON.stringify({ error: "Aucun bot connecté" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const r = await discordFetch("/users/@me", token);
      if (!r.ok) {
        return new Response(JSON.stringify({ error: "Le bot ne répond pas" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ success: true, bot_info: r.body }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list_guilds") {
      const token = await loadToken();
      if (!token) {
        return new Response(JSON.stringify({ error: "Aucun bot connecté" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Pagination /users/@me/guilds
      const guilds: any[] = [];
      let after: string | null = null;
      for (let i = 0; i < 20; i++) {
        const qs = new URLSearchParams({ limit: "200", with_counts: "true" });
        if (after) qs.set("after", after);
        const r = await discordFetch(`/users/@me/guilds?${qs.toString()}`, token);
        if (!r.ok) {
          return new Response(JSON.stringify({ error: "Erreur Discord: " + (r.body?.message || r.status) }), {
            status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const batch: any[] = Array.isArray(r.body) ? r.body : [];
        guilds.push(...batch);
        if (batch.length < 200) break;
        after = batch[batch.length - 1].id;
      }

      // Récupérer l'ID du bot pour query /guilds/{id}/members/{bot_id}
      const meRes = await discordFetch("/users/@me", token);
      const botId = meRes.ok ? meRes.body?.id : null;

      // Enrichir avec owner info + joined_at
      // (parallèle, max 8 simultanés pour éviter rate-limit)
      const enriched: any[] = [];
      const queue = [...guilds];
      const workers = Array.from({ length: Math.min(8, queue.length) }, async () => {
        while (queue.length) {
          const g = queue.shift();
          if (!g) break;
          const out: any = {
            id: g.id,
            name: g.name,
            icon: g.icon
              ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png`
              : null,
            approximate_member_count: g.approximate_member_count ?? null,
            approximate_presence_count: g.approximate_presence_count ?? null,
            owner_is_bot: g.owner === true,
            permissions: g.permissions ?? null,
            joined_at: null,
            owner_id: null,
            owner_username: null,
          };
          // joined_at via bot member (bot tokens cannot use /users/@me/guilds/{id}/member)
          if (botId) {
            const m = await discordFetch(`/guilds/${g.id}/members/${botId}`, token);
            if (m.ok && m.body?.joined_at) out.joined_at = m.body.joined_at;
          }
          // owner via /guilds/{id}
          const gd = await discordFetch(`/guilds/${g.id}?with_counts=true`, token);
          if (gd.ok) {
            out.owner_id = gd.body?.owner_id ?? null;
            if (out.approximate_member_count == null) {
              out.approximate_member_count = gd.body?.approximate_member_count ?? null;
            }
            if (out.owner_id) {
              const ow = await discordFetch(`/users/${out.owner_id}`, token);
              if (ow.ok) {
                out.owner_username = ow.body?.global_name || ow.body?.username || null;
              }
            }
          }
          enriched.push(out);
        }
      });
      await Promise.all(workers);

      // Sort by name
      enriched.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

      return new Response(JSON.stringify({ guilds: enriched }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "get_guild") {
      const token = await loadToken();
      if (!token) {
        return new Response(JSON.stringify({ error: "Aucun bot connecté" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!guild_id) {
        return new Response(JSON.stringify({ error: "guild_id requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const gd = await discordFetch(`/guilds/${guild_id}?with_counts=true`, token);
      if (!gd.ok) {
        return new Response(JSON.stringify({ error: "Erreur Discord: " + (gd.body?.message || gd.status) }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const g = gd.body;
      let owner_username: string | null = null;
      if (g?.owner_id) {
        const ow = await discordFetch(`/users/${g.owner_id}`, token);
        if (ow.ok) owner_username = ow.body?.global_name || ow.body?.username || null;
      }
      const channels = await discordFetch(`/guilds/${guild_id}/channels`, token);
      const guild = {
        id: g.id,
        name: g.name,
        description: g.description ?? null,
        icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null,
        banner: g.banner ? `https://cdn.discordapp.com/banners/${g.id}/${g.banner}.png?size=1024` : null,
        approximate_member_count: g.approximate_member_count ?? null,
        approximate_presence_count: g.approximate_presence_count ?? null,
        owner_id: g.owner_id ?? null,
        owner_username,
        preferred_locale: g.preferred_locale ?? null,
        verification_level: g.verification_level ?? null,
        premium_tier: g.premium_tier ?? null,
        premium_subscription_count: g.premium_subscription_count ?? null,
        channels_count: Array.isArray(channels.body) ? channels.body.length : null,
        roles_count: Array.isArray(g.roles) ? g.roles.length : null,
      };
      return new Response(JSON.stringify({ guild }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list_members" || action === "list_members_page") {
      const token = await loadToken();
      if (!token) {
        return new Response(JSON.stringify({ error: "Aucun bot connecté" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!guild_id) {
        return new Response(JSON.stringify({ error: "guild_id requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const paginated = action === "list_members_page";
      const pageLimit = paginated ? Math.min(Math.max(Number(pageLimitArg) || 100, 1), 1000) : 0;
      // Requires GUILD_MEMBERS privileged intent enabled on the bot
      const all: any[] = [];
      let cursor: string | null = afterCursor || null;
      const maxLoops = paginated ? 1 : 25;
      const fetchLimit = paginated ? String(pageLimit) : "1000";
      let lastBatchSize = 0;
      let lastCursor: string | null = null;
      for (let i = 0; i < maxLoops; i++) {
        const qs = new URLSearchParams({ limit: fetchLimit });
        if (cursor) qs.set("after", cursor);
        const r = await discordFetch(`/guilds/${guild_id}/members?${qs.toString()}`, token);
        if (!r.ok) {
          const msg = r.body?.message || `HTTP ${r.status}`;
          const hint = r.status === 403
            ? " — Activez l'intent privilégié 'SERVER MEMBERS INTENT' dans le Discord Developer Portal."
            : "";
          return new Response(JSON.stringify({ error: "Erreur Discord: " + msg + hint }), {
            status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const batch: any[] = Array.isArray(r.body) ? r.body : [];
        all.push(...batch);
        lastBatchSize = batch.length;
        lastCursor = batch.length ? (batch[batch.length - 1]?.user?.id || null) : null;
        if (batch.length < Number(fetchLimit)) { cursor = null; break; }
        cursor = lastCursor;
        if (!cursor) break;
      }
      const members = all.map((m: any) => ({
        id: m.user?.id,
        username: m.user?.username || null,
        global_name: m.user?.global_name || null,
        nick: m.nick || null,
        avatar: m.user?.avatar
          ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png`
          : (m.user?.id ? `https://cdn.discordapp.com/embed/avatars/${(BigInt(m.user.id) >> 22n) % 6n}.png` : null),
        is_bot: m.user?.bot === true,
        joined_at: m.joined_at || null,
        roles: Array.isArray(m.roles) ? m.roles : [],
      }));
      if (!paginated) {
        members.sort((a, b) => (a.global_name || a.username || "").localeCompare(b.global_name || b.username || ""));
      }
      const hasMore = paginated ? (lastBatchSize >= Number(fetchLimit) && !!lastCursor) : false;
      return new Response(JSON.stringify({
        members,
        count: members.length,
        next_cursor: paginated ? lastCursor : null,
        has_more: hasMore,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list_roles") {
      const token = await loadToken();
      if (!token) {
        return new Response(JSON.stringify({ error: "Aucun bot connecté" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!guild_id) {
        return new Response(JSON.stringify({ error: "guild_id requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const r = await discordFetch(`/guilds/${guild_id}/roles`, token);
      if (!r.ok) {
        return new Response(JSON.stringify({ error: "Erreur Discord: " + (r.body?.message || r.status) }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const raw: any[] = Array.isArray(r.body) ? r.body : [];
      const roles = raw.map((rl: any) => ({
        id: rl.id,
        name: rl.name,
        color: typeof rl.color === "number" ? rl.color : 0,
        position: typeof rl.position === "number" ? rl.position : 0,
        managed: rl.managed === true,
      }));
      return new Response(JSON.stringify({ roles }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    if (action === "search_members") {
      const token = await loadToken();
      if (!token) {
        return new Response(JSON.stringify({ error: "Aucun bot connecté" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!guild_id) {
        return new Response(JSON.stringify({ error: "guild_id requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const q = String(searchQuery || "").trim();
      if (!q) {
        return new Response(JSON.stringify({ members: [] }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // If the query is a Discord ID (snowflake), try direct member lookup first
      const results: any[] = [];
      const seen = new Set<string>();
      if (/^\d{15,21}$/.test(q)) {
        const direct = await discordFetch(`/guilds/${guild_id}/members/${q}`, token);
        if (direct.ok && direct.body?.user?.id) {
          results.push(direct.body);
          seen.add(direct.body.user.id);
        }
      }

      // Discord's prefix search on username/nickname
      const qs = new URLSearchParams({ query: q, limit: "1000" });
      const r = await discordFetch(`/guilds/${guild_id}/members/search?${qs.toString()}`, token);
      if (!r.ok) {
        const msg = r.body?.message || `HTTP ${r.status}`;
        const hint = r.status === 403
          ? " — Activez l'intent privilégié 'SERVER MEMBERS INTENT' dans le Discord Developer Portal."
          : "";
        return new Response(JSON.stringify({ error: "Erreur Discord: " + msg + hint }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const batch: any[] = Array.isArray(r.body) ? r.body : [];
      for (const m of batch) {
        const id = m.user?.id;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        results.push(m);
      }

      const members = results.map((m: any) => ({
        id: m.user?.id,
        username: m.user?.username || null,
        global_name: m.user?.global_name || null,
        nick: m.nick || null,
        avatar: m.user?.avatar
          ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png`
          : (m.user?.id ? `https://cdn.discordapp.com/embed/avatars/${(BigInt(m.user.id) >> 22n) % 6n}.png` : null),
        is_bot: m.user?.bot === true,
        joined_at: m.joined_at || null,
        roles: Array.isArray(m.roles) ? m.roles : [],
      }));
      members.sort((a, b) => (a.global_name || a.username || "").localeCompare(b.global_name || b.username || ""));
      return new Response(JSON.stringify({ members, count: members.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "get_guild_verified_stats") {
      const token = await loadToken();
      if (!token) {
        return new Response(JSON.stringify({ error: "Aucun bot connecté" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!guild_id) {
        return new Response(JSON.stringify({ error: "guild_id requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Distinct verified users that had a successful verification on this guild
      const { data: uses } = await supabase
        .from("discord_verification_uses")
        .select("verified_user_id")
        .eq("guild_id", guild_id)
        .eq("success", true);

      const verifiedUserIds = Array.from(new Set((uses || []).map((u: any) => u.verified_user_id).filter(Boolean)));
      if (verifiedUserIds.length === 0) {
        return new Response(JSON.stringify({ total: 0, present: 0, left: 0 }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: users } = await supabase
        .from("discord_verified_users")
        .select("id, discord_id")
        .in("id", verifiedUserIds);

      const discordIds = Array.from(new Set((users || []).map((u: any) => u.discord_id).filter(Boolean)));
      const total = discordIds.length;

      let present = 0;
      const queue = [...discordIds];
      const workers = Array.from({ length: Math.min(8, queue.length) }, async () => {
        while (queue.length) {
          const did = queue.shift();
          if (!did) break;
          const r = await discordFetch(`/guilds/${guild_id}/members/${did}`, token);
          if (r.ok && r.body?.user?.id) present++;
        }
      });
      await Promise.all(workers);

      return new Response(JSON.stringify({ total, present, left: total - present }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ============ ANNONCES ============
    if (action === "announcement_list_channels") {
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const r = await discordFetch(`/guilds/${gid}/channels`, token);
      if (!r.ok) return new Response(JSON.stringify({ error: "Erreur Discord", details: r.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const all = Array.isArray(r.body) ? r.body : [];
      // type 4 = category, 0 = text, 5 = announcement, 15 = forum
      const categories = new Map<string, { position: number; name: string }>();
      for (const c of all) {
        if (c.type === 4) categories.set(c.id, { position: c.position ?? 0, name: c.name });
      }
      const postable = all.filter((c: any) => [0, 5, 15].includes(c.type));
      // Discord ordering: uncategorized first (by position), then each category (by category position) with its children (by position)
      postable.sort((a: any, b: any) => {
        const ap = a.parent_id ? (categories.get(a.parent_id)?.position ?? 1e9) : -1;
        const bp = b.parent_id ? (categories.get(b.parent_id)?.position ?? 1e9) : -1;
        if (ap !== bp) return ap - bp;
        return (a.position ?? 0) - (b.position ?? 0);
      });
      const channels = postable.map((c: any) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        parent_id: c.parent_id,
        position: c.position,
        category_name: c.parent_id ? (categories.get(c.parent_id)?.name ?? null) : null,
      }));
      return new Response(JSON.stringify({ channels }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_list") {
      const { data } = await supabase
        .from("discord_announcements")
        .select("*")
        .order("updated_at", { ascending: false });
      return new Response(JSON.stringify({ announcements: data || [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_get") {
      const id = String(body.id || "");
      const { data } = await supabase.from("discord_announcements").select("*").eq("id", id).maybeSingle();
      return new Response(JSON.stringify({ announcement: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_save") {
      const a = body.announcement || {};
      const payload: any = {
        name: String(a.name || "Nouvelle annonce").slice(0, 200),
        guild_id: a.guild_id || null,
        channel_id: a.channel_id || null,
        content: String(a.content || "").slice(0, 4000),
        embeds: Array.isArray(a.embeds) ? a.embeds.slice(0, 10) : [],
        components: Array.isArray(a.components) ? a.components.slice(0, 5) : [],
        schedule_enabled: !!a.schedule_enabled,
        schedule_paused: !!a.schedule_paused,
        schedule_interval_minutes: Math.max(1, Math.min(60 * 24 * 30, Number(a.schedule_interval_minutes) || 60)),
      };
      if (payload.schedule_enabled && !payload.schedule_paused) {
        payload.schedule_next_run_at = new Date(Date.now() + payload.schedule_interval_minutes * 60_000).toISOString();
      } else {
        payload.schedule_next_run_at = null;
      }
      if (a.id) {
        const { data, error } = await supabase.from("discord_announcements").update(payload).eq("id", a.id).select().maybeSingle();
        if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        return new Response(JSON.stringify({ announcement: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } else {
        const { data, error } = await supabase.from("discord_announcements").insert(payload).select().maybeSingle();
        if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        return new Response(JSON.stringify({ announcement: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    if (action === "announcement_delete") {
      const id = String(body.id || "");
      await supabase.from("discord_announcements").delete().eq("id", id);
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_duplicate") {
      const id = String(body.id || "");
      const { data: src } = await supabase.from("discord_announcements").select("*").eq("id", id).maybeSingle();
      if (!src) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { id: _id, created_at: _c, updated_at: _u, last_sent_at: _ls, last_message_id: _lm, last_error: _le, schedule_next_run_at: _sn, ...rest } = src as any;
      const { data } = await supabase.from("discord_announcements").insert({ ...rest, name: `${src.name} (copie)`, schedule_enabled: false, schedule_paused: false }).select().maybeSingle();
      return new Response(JSON.stringify({ announcement: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_schedule_toggle") {
      const id = String(body.id || "");
      const paused = !!body.paused;
      const { data: ann } = await supabase.from("discord_announcements").select("*").eq("id", id).maybeSingle();
      if (!ann) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const patch: any = { schedule_paused: paused };
      if (!paused && ann.schedule_enabled) {
        patch.schedule_next_run_at = new Date(Date.now() + (ann.schedule_interval_minutes || 60) * 60_000).toISOString();
      }
      const { data } = await supabase.from("discord_announcements").update(patch).eq("id", id).select().maybeSingle();
      return new Response(JSON.stringify({ announcement: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_send_now") {
      const id = String(body.id || "");
      const { data: ann } = await supabase.from("discord_announcements").select("*").eq("id", id).maybeSingle();
      if (!ann) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!ann.channel_id) return new Response(JSON.stringify({ error: "Salon requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      const payload: any = {};
      if (ann.content) payload.content = ann.content;
      if (Array.isArray(ann.embeds) && ann.embeds.length) payload.embeds = ann.embeds;
      if (Array.isArray(ann.components) && ann.components.length) payload.components = ann.components;
      if (!payload.content && !payload.embeds && !payload.components) {
        return new Response(JSON.stringify({ error: "Message vide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      // Si on republie dans le même salon que la dernière fois, supprimer l'ancien message
      if (ann.last_message_id && ann.last_channel_id === ann.channel_id) {
        try {
          await discordFetch(`/channels/${ann.last_channel_id}/messages/${ann.last_message_id}`, token, { method: "DELETE" });
        } catch { /* ignore: déjà supprimé ou introuvable */ }
      }

      const r = await discordFetch(`/channels/${ann.channel_id}/messages`, token, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!r.ok) {
        await supabase.from("discord_announcements").update({ last_error: typeof r.body === "string" ? r.body : JSON.stringify(r.body) }).eq("id", id);
        await supabase.from("discord_announcement_runs").insert({ announcement_id: id, guild_id: ann.guild_id, channel_id: ann.channel_id, status: "failed", error: typeof r.body === "string" ? r.body : JSON.stringify(r.body) });
        return new Response(JSON.stringify({ error: "Échec envoi Discord", details: r.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      await supabase.from("discord_announcements").update({
        last_sent_at: new Date().toISOString(),
        last_message_id: r.body?.id || null,
        last_channel_id: ann.channel_id,
        last_error: null,
      }).eq("id", id);
      await supabase.from("discord_announcement_runs").insert({ announcement_id: id, guild_id: ann.guild_id, channel_id: ann.channel_id, message_id: r.body?.id || null, status: "sent" });

      return new Response(JSON.stringify({ success: true, message_id: r.body?.id }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_runs") {
      const id = String(body.id || "");
      const { data } = await supabase
        .from("discord_announcement_runs")
        .select("*")
        .eq("announcement_id", id)
        .order("sent_at", { ascending: false })
        .limit(50);
      return new Response(JSON.stringify({ runs: data || [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "announcement_image_upload_url") {
      const filename = String(body.filename || "image.png").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
      const contentType = String(body.content_type || "image/png");
      if (!/^image\//.test(contentType)) {
        return new Response(JSON.stringify({ error: "Type de fichier invalide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const path = `discord/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${filename}`;
      const { data, error } = await (supabase.storage.from("site-banners") as any).createSignedUploadUrl(path);
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data: pub } = supabase.storage.from("site-banners").getPublicUrl(path);
      return new Response(JSON.stringify({ path, token: (data as any).token, publicUrl: pub.publicUrl, contentType }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ DÉPARTS & ARRIVÉES ============
    if (action === "member_events_get") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase.from("discord_member_events_config").select("*").eq("guild_id", gid).maybeSingle();
      const { data: runs } = await supabase.from("discord_member_event_runs").select("*").eq("guild_id", gid).order("sent_at", { ascending: false }).limit(30);
      return new Response(JSON.stringify({ config: data, runs: runs || [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "member_events_save") {
      const c = body.config || {};
      const gid = String(c.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const payload: any = {
        guild_id: gid,
        guild_name: c.guild_name || null,
        enabled: !!c.enabled,
        join_enabled: !!c.join_enabled,
        join_channel_id: c.join_channel_id || null,
        join_content: String(c.join_content || "").slice(0, 2000),
        join_embeds: Array.isArray(c.join_embeds) ? c.join_embeds.slice(0, 10) : [],
        join_components: Array.isArray(c.join_components) ? c.join_components.slice(0, 5) : [],
        leave_enabled: !!c.leave_enabled,
        leave_channel_id: c.leave_channel_id || null,
        leave_content: String(c.leave_content || "").slice(0, 2000),
        leave_embeds: Array.isArray(c.leave_embeds) ? c.leave_embeds.slice(0, 10) : [],
        leave_components: Array.isArray(c.leave_components) ? c.leave_components.slice(0, 5) : [],
      };
      const { data, error } = await supabase
        .from("discord_member_events_config")
        .upsert(payload, { onConflict: "guild_id" })
        .select()
        .maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "member_events_reset_snapshot") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      await supabase.from("discord_member_snapshot").delete().eq("guild_id", gid);
      await supabase.from("discord_member_events_config").update({ primed: false }).eq("guild_id", gid);
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ AUTO-MODÉRATION : FILTRE DE MOTS ============
    if (action === "automod_words_get") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase
        .from("discord_automod_word_filters")
        .select("*")
        .eq("guild_id", gid)
        .maybeSingle();
      return new Response(JSON.stringify({
        config: data || {
          guild_id: gid,
          enabled: false,
          words: [],
          ignored_role_ids: [],
          ignored_channel_ids: [],
          censor: false,
          silent: false,
          block_before_send: true,
          alert_channel_id: null,
          timeout_enabled: false,
          timeout_seconds: 600,
          kick_enabled: false,
          ban_enabled: false,
          ban_seconds: 0,
          custom_block_message: null,
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "automod_words_save") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      const cfgIn = body.config || {};
      const words: string[] = Array.isArray(cfgIn.words)
        ? cfgIn.words.map((w: any) => String(w).trim()).filter((w: string) => w.length > 0 && w.length <= 60).slice(0, 1000)
        : [];
      const ignoredRoles: string[] = Array.isArray(cfgIn.ignored_role_ids)
        ? cfgIn.ignored_role_ids.map((r: any) => String(r)).slice(0, 20)
        : [];
      const ignoredChannels: string[] = Array.isArray(cfgIn.ignored_channel_ids)
        ? cfgIn.ignored_channel_ids.map((c: any) => String(c)).slice(0, 50)
        : [];
      const enabled = !!cfgIn.enabled;
      const censor = !!cfgIn.censor;
      const silent = !!cfgIn.silent;
      // Le filtre de mots repose sur Discord AutoMod natif : sans action BLOCK_MESSAGE,
      // Discord laisse le message passer si seules les alertes/timeouts sont configurés.
      // Pour ce module, le blocage avant envoi est donc obligatoire dès qu'il est actif.
      const blockBeforeSend = enabled && words.length > 0 ? true : cfgIn.block_before_send !== false;
      const alertChannelId = cfgIn.alert_channel_id ? String(cfgIn.alert_channel_id) : null;
      const timeoutEnabled = !!cfgIn.timeout_enabled;
      const timeoutSeconds = Math.max(0, Math.min(2419200, Number(cfgIn.timeout_seconds) || 0));
      const kickEnabled = !!cfgIn.kick_enabled;
      const banEnabled = !!cfgIn.ban_enabled;
      const banSeconds = Math.max(0, Math.min(31536000, Number(cfgIn.ban_seconds) || 0));
      const customMsg = cfgIn.custom_block_message ? String(cfgIn.custom_block_message).slice(0, 150) : null;

      // Récupère config existante pour rule_id
      const { data: existing } = await supabase
        .from("discord_automod_word_filters")
        .select("discord_rule_id")
        .eq("guild_id", gid)
        .maybeSingle();

      let discordRuleId: string | null = existing?.discord_rule_id || null;
      let syncError: string | null = null;
      let lastSyncedAt: string | null = null;

      // Synchronisation avec l'API Discord Auto-Moderation
      try {
        const token = await loadToken();
        if (!token) throw new Error("Aucun bot connecté");

        if (!enabled || words.length === 0) {
          // Désactivation : supprime la règle côté Discord si elle existe
          if (discordRuleId) {
            await discordFetch(`/guilds/${gid}/auto-moderation/rules/${discordRuleId}`, token, { method: "DELETE" });
            discordRuleId = null;
          }
        } else {
          const actions: any[] = [];
          actions.push({
            type: 1, // BLOCK_MESSAGE
            metadata: customMsg ? { custom_message: customMsg } : {},
          });
          if (alertChannelId) {
            actions.push({
              type: 2, // SEND_ALERT_MESSAGE
              metadata: { channel_id: alertChannelId },
            });
          }
          if (timeoutEnabled && timeoutSeconds > 0) {
            actions.push({
              type: 3, // TIMEOUT
              metadata: { duration_seconds: timeoutSeconds },
            });
          }
          if (actions.length === 0) {
            // Au moins une action requise par Discord
            actions.push({ type: 1, metadata: {} });
          }

          const rulePayload: any = {
            name: "Filtre de mots interdits (Plugs Market)",
            event_type: 1, // MESSAGE_SEND
            trigger_type: 1, // KEYWORD
            trigger_metadata: {
              keyword_filter: words,
            },
            actions,
            enabled: true,
            exempt_roles: ignoredRoles,
            exempt_channels: ignoredChannels,
          };

          let synced = false;
          if (discordRuleId) {
            const upd = await discordFetch(`/guilds/${gid}/auto-moderation/rules/${discordRuleId}`, token, {
              method: "PATCH", body: JSON.stringify(rulePayload),
            });
            if (upd.ok && upd.body?.id) {
              discordRuleId = String(upd.body.id);
              synced = true;
            } else if (upd.status === 404) {
              discordRuleId = null;
            } else {
              throw new Error(`Discord: ${upd.body?.message || upd.status}`);
            }
          }
          if (!synced) {
            const created = await discordFetch(`/guilds/${gid}/auto-moderation/rules`, token, {
              method: "POST", body: JSON.stringify(rulePayload),
            });
            if (!created.ok || !created.body?.id) {
              throw new Error(`Discord: ${created.body?.message || created.status}`);
            }
            discordRuleId = String(created.body.id);
          }
        }
        lastSyncedAt = new Date().toISOString();
      } catch (e) {
        syncError = (e as Error).message;
      }

      const payload = {
        guild_id: gid,
        enabled,
        words,
        ignored_role_ids: ignoredRoles,
        ignored_channel_ids: ignoredChannels,
        censor,
        silent,
        block_before_send: blockBeforeSend,
        alert_channel_id: alertChannelId,
        timeout_enabled: timeoutEnabled,
        timeout_seconds: timeoutSeconds,
        kick_enabled: kickEnabled,
        ban_enabled: banEnabled,
        ban_seconds: banSeconds,
        custom_block_message: customMsg,
        discord_rule_id: discordRuleId,
        last_sync_error: syncError,
        last_synced_at: lastSyncedAt,
      };

      const { data, error } = await supabase
        .from("discord_automod_word_filters")
        .upsert(payload, { onConflict: "guild_id" })
        .select()
        .maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data, sync_error: syncError }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }







    // ============ AUTO-MODÉRATION : FILTRE DE LIENS ============
    if (action === "automod_links_get") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase
        .from("discord_automod_link_filters")
        .select("*")
        .eq("guild_id", gid)
        .maybeSingle();
      return new Response(JSON.stringify({
        config: data || {
          guild_id: gid,
          enabled: false,
          allowed_links: [],
          ignored_role_ids: [],
          ignored_channel_ids: [],
          censor: false,
          silent: false,
          block_before_send: true,
          alert_channel_id: null,
          timeout_enabled: false,
          timeout_seconds: 600,
          kick_enabled: false,
          ban_enabled: false,
          ban_seconds: 0,
          custom_block_message: null,
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "automod_links_save") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      const cfgIn = body.config || {};
      const allowedLinks: string[] = Array.isArray(cfgIn.allowed_links)
        ? cfgIn.allowed_links.map((w: any) => String(w).trim().toLowerCase()).filter((w: string) => w.length > 0 && w.length <= 80).slice(0, 100)
        : [];
      const ignoredRoles: string[] = Array.isArray(cfgIn.ignored_role_ids)
        ? cfgIn.ignored_role_ids.map((r: any) => String(r)).slice(0, 20)
        : [];
      const ignoredChannels: string[] = Array.isArray(cfgIn.ignored_channel_ids)
        ? cfgIn.ignored_channel_ids.map((c: any) => String(c)).slice(0, 50)
        : [];
      const enabled = !!cfgIn.enabled;
      const censor = !!cfgIn.censor;
      const silent = !!cfgIn.silent;
      const blockBeforeSend = true;
      const alertChannelId = cfgIn.alert_channel_id ? String(cfgIn.alert_channel_id) : null;
      const timeoutEnabled = !!cfgIn.timeout_enabled;
      const timeoutSeconds = Math.max(0, Math.min(2419200, Number(cfgIn.timeout_seconds) || 0));
      const kickEnabled = !!cfgIn.kick_enabled;
      const banEnabled = !!cfgIn.ban_enabled;
      const banSeconds = Math.max(0, Math.min(31536000, Number(cfgIn.ban_seconds) || 0));
      const customMsg = cfgIn.custom_block_message ? String(cfgIn.custom_block_message).slice(0, 150) : null;

      const { data: existing } = await supabase
        .from("discord_automod_link_filters")
        .select("discord_rule_id")
        .eq("guild_id", gid)
        .maybeSingle();

      let discordRuleId: string | null = existing?.discord_rule_id || null;
      let syncError: string | null = null;
      let lastSyncedAt: string | null = null;

      try {
        const token = await loadToken();
        if (!token) throw new Error("Aucun bot connecté");

        if (!enabled) {
          if (discordRuleId) {
            await discordFetch(`/guilds/${gid}/auto-moderation/rules/${discordRuleId}`, token, { method: "DELETE" });
            discordRuleId = null;
          }
        } else {
          const actions: any[] = [{ type: 1, metadata: customMsg ? { custom_message: customMsg } : {} }];
          if (alertChannelId) actions.push({ type: 2, metadata: { channel_id: alertChannelId } });
          if (timeoutEnabled && timeoutSeconds > 0) actions.push({ type: 3, metadata: { duration_seconds: timeoutSeconds } });

          const rulePayload: any = {
            name: "Filtre de liens (Plugs Market)",
            event_type: 1,
            trigger_type: 1, // KEYWORD
            trigger_metadata: {
              keyword_filter: [],
              regex_patterns: ["https?:\\/\\/\\S+", "discord\\.gg\\/\\S+"],
              allow_list: allowedLinks,
            },
            actions,
            enabled: true,
            exempt_roles: ignoredRoles,
            exempt_channels: ignoredChannels,
          };

          let synced = false;
          if (discordRuleId) {
            const upd = await discordFetch(`/guilds/${gid}/auto-moderation/rules/${discordRuleId}`, token, {
              method: "PATCH", body: JSON.stringify(rulePayload),
            });
            if (upd.ok && upd.body?.id) { discordRuleId = String(upd.body.id); synced = true; }
            else if (upd.status === 404) { discordRuleId = null; }
            else throw new Error(`Discord: ${upd.body?.message || upd.status}`);
          }
          if (!synced) {
            const created = await discordFetch(`/guilds/${gid}/auto-moderation/rules`, token, {
              method: "POST", body: JSON.stringify(rulePayload),
            });
            if (!created.ok || !created.body?.id) throw new Error(`Discord: ${created.body?.message || created.status}`);
            discordRuleId = String(created.body.id);
          }
        }
        lastSyncedAt = new Date().toISOString();
      } catch (e) {
        syncError = (e as Error).message;
      }

      const payload = {
        guild_id: gid,
        enabled,
        allowed_links: allowedLinks,
        ignored_role_ids: ignoredRoles,
        ignored_channel_ids: ignoredChannels,
        censor,
        silent,
        block_before_send: blockBeforeSend,
        alert_channel_id: alertChannelId,
        timeout_enabled: timeoutEnabled,
        timeout_seconds: timeoutSeconds,
        kick_enabled: kickEnabled,
        ban_enabled: banEnabled,
        ban_seconds: banSeconds,
        custom_block_message: customMsg,
        discord_rule_id: discordRuleId,
        last_sync_error: syncError,
        last_synced_at: lastSyncedAt,
      };

      const { data, error } = await supabase
        .from("discord_automod_link_filters")
        .upsert(payload, { onConflict: "guild_id" })
        .select()
        .maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data, sync_error: syncError }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ AUTO-MODÉRATION : FILTRE D'INVITATIONS ============
    if (action === "automod_invites_get") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase
        .from("discord_automod_invite_filters")
        .select("*")
        .eq("guild_id", gid)
        .maybeSingle();
      return new Response(JSON.stringify({
        config: data || {
          guild_id: gid,
          enabled: false,
          allowed_invites: [],
          allowed_guild_ids: [],
          ignored_role_ids: [],
          ignored_channel_ids: [],
          censor: false,
          silent: false,
          block_before_send: true,
          alert_channel_id: null,
          timeout_enabled: false,
          timeout_seconds: 600,
          kick_enabled: false,
          ban_enabled: false,
          ban_seconds: 0,
          custom_block_message: null,
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "automod_invites_save") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      const cfgIn = body.config || {};
      const allowedInvites: string[] = Array.isArray(cfgIn.allowed_invites)
        ? cfgIn.allowed_invites
            .map((w: any) => String(w).trim().replace(/^https?:\/\//i, "").replace(/^www\./i, ""))
            .map((w: string) => {
              const m = w.match(/^(?:discord\.gg|discord(?:app)?\.com\/invite)\/([a-zA-Z0-9-]{2,32})/i);
              return m ? m[1] : (/^[a-zA-Z0-9-]{2,32}$/.test(w) ? w : "");
            })
            .filter((w: string) => w.length > 0)
            .slice(0, 100)
        : [];
      const allowedGuildIds: string[] = Array.isArray(cfgIn.allowed_guild_ids)
        ? cfgIn.allowed_guild_ids.map((g: any) => String(g)).filter((g: string) => /^\d{5,32}$/.test(g)).slice(0, 50)
        : [];
      const ignoredRoles: string[] = Array.isArray(cfgIn.ignored_role_ids)
        ? cfgIn.ignored_role_ids.map((r: any) => String(r)).slice(0, 20)
        : [];
      const ignoredChannels: string[] = Array.isArray(cfgIn.ignored_channel_ids)
        ? cfgIn.ignored_channel_ids.map((c: any) => String(c)).slice(0, 50)
        : [];
      const enabled = !!cfgIn.enabled;
      const censor = !!cfgIn.censor;
      const silent = !!cfgIn.silent;
      const blockBeforeSend = true;
      const alertChannelId = cfgIn.alert_channel_id ? String(cfgIn.alert_channel_id) : null;
      const timeoutEnabled = !!cfgIn.timeout_enabled;
      const timeoutSeconds = Math.max(0, Math.min(2419200, Number(cfgIn.timeout_seconds) || 0));
      const kickEnabled = !!cfgIn.kick_enabled;
      const banEnabled = !!cfgIn.ban_enabled;
      const banSeconds = Math.max(0, Math.min(31536000, Number(cfgIn.ban_seconds) || 0));
      const customMsg = cfgIn.custom_block_message ? String(cfgIn.custom_block_message).slice(0, 150) : null;

      const { data: existing } = await supabase
        .from("discord_automod_invite_filters")
        .select("discord_rule_id")
        .eq("guild_id", gid)
        .maybeSingle();

      let discordRuleId: string | null = (existing as any)?.discord_rule_id || null;
      let syncError: string | null = null;
      let lastSyncedAt: string | null = null;

      try {
        const token = await loadToken();
        if (!token) throw new Error("Aucun bot connecté");

        if (!enabled) {
          if (discordRuleId) {
            await discordFetch(`/guilds/${gid}/auto-moderation/rules/${discordRuleId}`, token, { method: "DELETE" });
            discordRuleId = null;
          }
        } else {
          const actions: any[] = [{ type: 1, metadata: customMsg ? { custom_message: customMsg } : {} }];
          if (alertChannelId) actions.push({ type: 2, metadata: { channel_id: alertChannelId } });
          if (timeoutEnabled && timeoutSeconds > 0) actions.push({ type: 3, metadata: { duration_seconds: timeoutSeconds } });

          // Allow_list contient les variantes URL des codes whitelisted
          const allowListPatterns: string[] = [];
          for (const code of allowedInvites) {
            allowListPatterns.push(`discord.gg/${code}`);
            allowListPatterns.push(`discord.com/invite/${code}`);
          }

          const rulePayload: any = {
            name: "Filtre d'invitations (Plugs Market)",
            event_type: 1,
            trigger_type: 1, // KEYWORD
            trigger_metadata: {
              keyword_filter: [],
              regex_patterns: ["discord\\.gg\\/[a-zA-Z0-9-]+", "discord(?:app)?\\.com\\/invite\\/[a-zA-Z0-9-]+"],
              allow_list: allowListPatterns.slice(0, 100),
            },
            actions,
            enabled: true,
            exempt_roles: ignoredRoles,
            exempt_channels: ignoredChannels,
          };

          let synced = false;
          if (discordRuleId) {
            const upd = await discordFetch(`/guilds/${gid}/auto-moderation/rules/${discordRuleId}`, token, {
              method: "PATCH", body: JSON.stringify(rulePayload),
            });
            if (upd.ok && upd.body?.id) { discordRuleId = String(upd.body.id); synced = true; }
            else if (upd.status === 404) { discordRuleId = null; }
            else throw new Error(`Discord: ${upd.body?.message || upd.status}`);
          }
          if (!synced) {
            const created = await discordFetch(`/guilds/${gid}/auto-moderation/rules`, token, {
              method: "POST", body: JSON.stringify(rulePayload),
            });
            if (!created.ok || !created.body?.id) throw new Error(`Discord: ${created.body?.message || created.status}`);
            discordRuleId = String(created.body.id);
          }
        }
        lastSyncedAt = new Date().toISOString();
      } catch (e) {
        syncError = (e as Error).message;
      }

      const payload = {
        guild_id: gid,
        enabled,
        allowed_invites: allowedInvites,
        allowed_guild_ids: allowedGuildIds,
        ignored_role_ids: ignoredRoles,
        ignored_channel_ids: ignoredChannels,
        censor,
        silent,
        block_before_send: blockBeforeSend,
        alert_channel_id: alertChannelId,
        timeout_enabled: timeoutEnabled,
        timeout_seconds: timeoutSeconds,
        kick_enabled: kickEnabled,
        ban_enabled: banEnabled,
        ban_seconds: banSeconds,
        custom_block_message: customMsg,
        discord_rule_id: discordRuleId,
        last_sync_error: syncError,
        last_synced_at: lastSyncedAt,
      };

      const { data, error } = await supabase
        .from("discord_automod_invite_filters")
        .upsert(payload, { onConflict: "guild_id" })
        .select()
        .maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data, sync_error: syncError }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "automod_spam_get") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase
        .from("discord_automod_spam_filters")
        .select("*")
        .eq("guild_id", gid)
        .maybeSingle();
      return new Response(JSON.stringify({
        config: data || {
          guild_id: gid,
          enabled: false,
          interval_seconds: 5,
          message_limit: 5,
          ignored_role_ids: [],
          ignored_channel_ids: [],
          alert_channel_id: null,
          censor: false,
          silent: false,
          timeout_enabled: true,
          timeout_seconds: 600,
          kick_enabled: false,
          ban_enabled: false,
          ban_seconds: 0,
          delete_messages: true,
          custom_block_message: null,
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "automod_spam_save") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const cfgIn = body.config || {};
      const payload = {
        guild_id: gid,
        enabled: !!cfgIn.enabled,
        interval_seconds: Math.max(1, Math.min(300, Number(cfgIn.interval_seconds) || 5)),
        message_limit: Math.max(2, Math.min(100, Number(cfgIn.message_limit) || 5)),
        ignored_role_ids: Array.isArray(cfgIn.ignored_role_ids) ? cfgIn.ignored_role_ids.map((r: any) => String(r)).slice(0, 20) : [],
        ignored_channel_ids: Array.isArray(cfgIn.ignored_channel_ids) ? cfgIn.ignored_channel_ids.map((c: any) => String(c)).slice(0, 50) : [],
        alert_channel_id: cfgIn.alert_channel_id ? String(cfgIn.alert_channel_id) : null,
        censor: !!cfgIn.censor,
        silent: !!cfgIn.silent,
        timeout_enabled: cfgIn.timeout_enabled !== false,
        timeout_seconds: Math.max(0, Math.min(2419200, Number(cfgIn.timeout_seconds) || 0)),
        kick_enabled: !!cfgIn.kick_enabled,
        ban_enabled: !!cfgIn.ban_enabled,
        ban_seconds: Math.max(0, Math.min(31536000, Number(cfgIn.ban_seconds) || 0)),
        delete_messages: cfgIn.delete_messages !== false,
        custom_block_message: cfgIn.custom_block_message ? String(cfgIn.custom_block_message).slice(0, 150) : null,
        last_synced_at: new Date().toISOString(),
        last_sync_error: null,
      };
      const { data, error } = await supabase
        .from("discord_automod_spam_filters")
        .upsert(payload, { onConflict: "guild_id" })
        .select()
        .maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "automod_mentions_get") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase
        .from("discord_automod_mention_filters")
        .select("*")
        .eq("guild_id", gid)
        .maybeSingle();
      return new Response(JSON.stringify({
        config: data || {
          guild_id: gid,
          enabled: false,
          block_everyone: true,
          block_here: true,
          blocked_role_ids: [],
          ignored_role_ids: [],
          ignored_channel_ids: [],
          alert_channel_id: null,
          censor: false,
          silent: false,
          timeout_enabled: true,
          timeout_seconds: 600,
          kick_enabled: false,
          ban_enabled: false,
          ban_seconds: 0,
          delete_messages: true,
          custom_block_message: null,
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "automod_mentions_save") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const cfgIn = body.config || {};
      const payload = {
        guild_id: gid,
        enabled: !!cfgIn.enabled,
        block_everyone: cfgIn.block_everyone !== false,
        block_here: cfgIn.block_here !== false,
        blocked_role_ids: Array.isArray(cfgIn.blocked_role_ids) ? cfgIn.blocked_role_ids.map((r: any) => String(r)).slice(0, 20) : [],
        ignored_role_ids: Array.isArray(cfgIn.ignored_role_ids) ? cfgIn.ignored_role_ids.map((r: any) => String(r)).slice(0, 20) : [],
        ignored_channel_ids: Array.isArray(cfgIn.ignored_channel_ids) ? cfgIn.ignored_channel_ids.map((c: any) => String(c)).slice(0, 50) : [],
        alert_channel_id: cfgIn.alert_channel_id ? String(cfgIn.alert_channel_id) : null,
        censor: !!cfgIn.censor,
        silent: !!cfgIn.silent,
        timeout_enabled: cfgIn.timeout_enabled !== false,
        timeout_seconds: Math.max(0, Math.min(2419200, Number(cfgIn.timeout_seconds) || 0)),
        kick_enabled: !!cfgIn.kick_enabled,
        ban_enabled: !!cfgIn.ban_enabled,
        ban_seconds: Math.max(0, Math.min(31536000, Number(cfgIn.ban_seconds) || 0)),
        delete_messages: cfgIn.delete_messages !== false,
        custom_block_message: cfgIn.custom_block_message ? String(cfgIn.custom_block_message).slice(0, 150) : null,
        last_synced_at: new Date().toISOString(),
        last_sync_error: null,
      };
      const { data, error } = await supabase
        .from("discord_automod_mention_filters")
        .upsert(payload, { onConflict: "guild_id" })
        .select()
        .maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ TICKETS ============
    if (action === "ticket_list_categories") {
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const r = await discordFetch(`/guilds/${gid}/channels`, token);
      if (!r.ok) return new Response(JSON.stringify({ error: "Erreur Discord", details: r.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const categories = (r.body || []).filter((c: any) => c.type === 4)
        .map((c: any) => ({ id: c.id, name: c.name, position: c.position }))
        .sort((a: any, b: any) => a.position - b.position);
      return new Response(JSON.stringify({ categories }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_list_panels") {
      const { data: panels } = await supabase
        .from("discord_ticket_panels")
        .select("*")
        .order("created_at", { ascending: false });
      const ids = (panels || []).map((p: any) => p.id);
      let buttonsMap: Record<string, any[]> = {};
      if (ids.length) {
        const { data: btns } = await supabase
          .from("discord_ticket_buttons")
          .select("*")
          .in("panel_id", ids)
          .order("position", { ascending: true });
        for (const b of btns || []) {
          (buttonsMap[b.panel_id] ||= []).push(b);
        }
      }
      const enriched = (panels || []).map((p: any) => ({ ...p, buttons: buttonsMap[p.id] || [] }));
      return new Response(JSON.stringify({ panels: enriched }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_get_panel") {
      const id = String(body.id || "");
      const { data: panel } = await supabase.from("discord_ticket_panels").select("*").eq("id", id).maybeSingle();
      if (!panel) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data: buttons } = await supabase.from("discord_ticket_buttons").select("*").eq("panel_id", id).order("position", { ascending: true });
      return new Response(JSON.stringify({ panel: { ...panel, buttons: buttons || [] } }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_save_panel") {
      const p = body.panel || {};
      const panelPayload: any = {
        name: String(p.name || "Nouveau panneau").slice(0, 100),
        guild_id: String(p.guild_id || ""),
        channel_id: p.channel_id || null,
        category_id: p.category_id || null,
        log_channel_id: p.log_channel_id || null,
        title: String(p.title || "Support").slice(0, 256),
        description: String(p.description || "").slice(0, 4000),
        color: Math.max(0, Math.min(16777215, Number(p.color) || 5793266)),
        enabled: p.enabled !== false,
      };
      if (!panelPayload.guild_id) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      let panelId = p.id || null;
      if (panelId) {
        const { error } = await supabase.from("discord_ticket_panels").update(panelPayload).eq("id", panelId);
        if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } else {
        const { data, error } = await supabase.from("discord_ticket_panels").insert(panelPayload).select("id").maybeSingle();
        if (error || !data) return new Response(JSON.stringify({ error: error?.message || "Insert failed" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        panelId = data.id;
      }

      // Sync buttons : delete + reinsert (max 5)
      const buttons = Array.isArray(p.buttons) ? p.buttons.slice(0, 5) : [];
      await supabase.from("discord_ticket_buttons").delete().eq("panel_id", panelId);
      if (buttons.length) {
        const rows = buttons.map((b: any, idx: number) => ({
          panel_id: panelId,
          position: idx,
          label: String(b.label || "Ouvrir un ticket").slice(0, 80),
          emoji: b.emoji ? String(b.emoji).slice(0, 32) : null,
          style: [1, 2, 3, 4].includes(Number(b.style)) ? Number(b.style) : 1,
          allowed_role_ids: Array.isArray(b.allowed_role_ids) ? b.allowed_role_ids.map((x: any) => String(x)).slice(0, 20) : [],
          required_role_ids: Array.isArray(b.required_role_ids) ? b.required_role_ids.map((x: any) => String(x)).slice(0, 20) : [],
          channel_prefix: String(b.channel_prefix || "ticket-").slice(0, 30).replace(/[^a-z0-9-]/gi, "-").toLowerCase() || "ticket-",
          welcome_message: String(b.welcome_message || "").slice(0, 2000),
        }));
        const { error: bErr } = await supabase.from("discord_ticket_buttons").insert(rows);
        if (bErr) return new Response(JSON.stringify({ error: bErr.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const { data: full } = await supabase.from("discord_ticket_panels").select("*").eq("id", panelId).maybeSingle();
      const { data: btns } = await supabase.from("discord_ticket_buttons").select("*").eq("panel_id", panelId).order("position");
      return new Response(JSON.stringify({ panel: { ...full, buttons: btns || [] } }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_delete_panel") {
      const id = String(body.id || "");
      // Best effort: delete embed message on Discord
      const { data: panel } = await supabase.from("discord_ticket_panels").select("*").eq("id", id).maybeSingle();
      if (panel?.channel_id && panel?.message_id) {
        const token = await loadToken();
        if (token) {
          try { await discordFetch(`/channels/${panel.channel_id}/messages/${panel.message_id}`, token, { method: "DELETE" }); } catch { /* ignore */ }
        }
      }
      await supabase.from("discord_ticket_panels").delete().eq("id", id);
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_publish_panel") {
      const id = String(body.id || "");
      const { data: panel } = await supabase.from("discord_ticket_panels").select("*").eq("id", id).maybeSingle();
      if (!panel) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!panel.channel_id) return new Response(JSON.stringify({ error: "Salon de publication requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!panel.category_id) return new Response(JSON.stringify({ error: "Catégorie requise" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data: buttons } = await supabase.from("discord_ticket_buttons").select("*").eq("panel_id", id).order("position");
      if (!buttons || buttons.length === 0) return new Response(JSON.stringify({ error: "Ajoutez au moins un bouton" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      const embed: any = {
        title: panel.title,
        description: panel.description,
        color: panel.color,
      };
      const componentsRow: any = {
        type: 1,
        components: (buttons || []).map((b: any) => {
          const c: any = {
            type: 2,
            style: b.style,
            label: b.label,
            custom_id: `ticket_open_${b.id}`,
          };
          if (b.emoji) {
            const m = String(b.emoji).match(/^<a?:([a-zA-Z0-9_]+):(\d+)>$/);
            if (m) c.emoji = { name: m[1], id: m[2], animated: b.emoji.startsWith("<a:") };
            else c.emoji = { name: b.emoji };
          }
          return c;
        }),
      };
      const payload: any = { embeds: [embed], components: [componentsRow] };

      // If we already have a message, try to PATCH it. If 404, post a new one.
      let messageId: string | null = panel.message_id || null;
      if (messageId) {
        const r = await discordFetch(`/channels/${panel.channel_id}/messages/${messageId}`, token, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (!r.ok) messageId = null;
      }
      if (!messageId) {
        const r = await discordFetch(`/channels/${panel.channel_id}/messages`, token, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (!r.ok) {
          await supabase.from("discord_ticket_panels").update({ last_error: typeof r.body === "string" ? r.body : JSON.stringify(r.body) }).eq("id", id);
          return new Response(JSON.stringify({ error: "Erreur Discord", details: r.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        messageId = r.body?.id || null;
      }

      await supabase.from("discord_ticket_panels").update({
        message_id: messageId,
        last_published_at: new Date().toISOString(),
        last_error: null,
      }).eq("id", id);

      return new Response(JSON.stringify({ success: true, message_id: messageId }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_list_tickets") {
      const statusFilter = body.status ? String(body.status) : null;
      const panelFilter = body.panel_id ? String(body.panel_id) : null;
      let q = supabase.from("discord_tickets").select("*").order("opened_at", { ascending: false }).limit(200);
      if (statusFilter) q = q.eq("status", statusFilter);
      if (panelFilter) q = q.eq("panel_id", panelFilter);
      const { data: tickets } = await q;
      return new Response(JSON.stringify({ tickets: tickets || [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_get_transcript") {
      const id = String(body.id || "");
      const { data: ticket } = await supabase.from("discord_tickets").select("*").eq("id", id).maybeSingle();
      if (!ticket) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data: messages } = await supabase
        .from("discord_ticket_messages")
        .select("*")
        .eq("ticket_id", id)
        .order("message_created_at", { ascending: true });
      return new Response(JSON.stringify({ ticket, messages: messages || [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_export_html") {
      const id = String(body.id || "");
      const { data: ticket } = await supabase.from("discord_tickets").select("*").eq("id", id).maybeSingle();
      if (!ticket) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data: messages } = await supabase
        .from("discord_ticket_messages")
        .select("*")
        .eq("ticket_id", id)
        .order("message_created_at", { ascending: true });

      const esc = (s: string) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
      const rows = (messages || []).map((m: any) => {
        const avatar = m.author_avatar_url || `https://cdn.discordapp.com/embed/avatars/0.png`;
        const time = m.message_created_at ? new Date(m.message_created_at).toLocaleString("fr-FR") : "";
        const attachments = Array.isArray(m.attachments) ? m.attachments : [];
        const attHtml = attachments.map((a: any) => {
          const url = esc(a.url || "");
          const name = esc(a.filename || "fichier");
          if (a.content_type && String(a.content_type).startsWith("image/")) {
            return `<a href="${url}" target="_blank"><img src="${url}" alt="${name}" style="max-width:300px;max-height:200px;margin-top:6px;border-radius:6px;display:block;"/></a>`;
          }
          return `<a href="${url}" target="_blank" style="color:#5dd0ff;display:inline-block;margin-top:6px;">📎 ${name}</a>`;
        }).join("");
        return `<div class="msg"><img class="avatar" src="${esc(avatar)}" alt=""/><div class="body"><div class="meta"><span class="author">${esc(m.author_username || "Inconnu")}</span><span class="time">${esc(time)}</span></div><div class="content">${esc(m.content || "")}</div>${attHtml}</div></div>`;
      }).join("\n");

      const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ticket ${esc(ticket.channel_name || ticket.id)}</title>
<style>
body{font-family:'Segoe UI',Arial,sans-serif;background:#0e1116;color:#e6e6e6;margin:0;padding:24px;}
.header{border-bottom:1px solid #2a2f37;padding-bottom:16px;margin-bottom:16px;}
.header h1{margin:0 0 4px 0;font-size:20px;color:#5dd0ff;}
.header p{margin:2px 0;font-size:13px;color:#a5b0bd;}
.msg{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid #1a1f26;}
.avatar{width:40px;height:40px;border-radius:50%;flex-shrink:0;}
.body{flex:1;min-width:0;}
.meta{display:flex;align-items:baseline;gap:10px;}
.author{font-weight:600;color:#fff;}
.time{font-size:11px;color:#8a94a3;}
.content{margin-top:2px;white-space:pre-wrap;word-wrap:break-word;font-size:14px;line-height:1.5;}
</style></head><body>
<div class="header">
<h1>Ticket — ${esc(ticket.channel_name || ticket.id)}</h1>
<p><strong>Panneau :</strong> ${esc(ticket.panel_name || "")} ${ticket.button_label ? "— " + esc(ticket.button_label) : ""}</p>
<p><strong>Créateur :</strong> ${esc(ticket.creator_username || "")} (${esc(ticket.creator_discord_id)})</p>
<p><strong>Ouvert :</strong> ${esc(new Date(ticket.opened_at).toLocaleString("fr-FR"))}${ticket.closed_at ? " &nbsp; <strong>Fermé :</strong> " + esc(new Date(ticket.closed_at).toLocaleString("fr-FR")) : ""}</p>
<p><strong>Messages :</strong> ${(messages || []).length}</p>
</div>
${rows}
</body></html>`;

      return new Response(JSON.stringify({ html, filename: `ticket-${ticket.channel_name || ticket.id}.html` }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "ticket_sync_messages") {
      const id = String(body.id || "");
      const { data: ticket } = await supabase.from("discord_tickets").select("*").eq("id", id).maybeSingle();
      if (!ticket) return new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const synced = await syncTicketMessages(supabase, token, ticket);
      return new Response(JSON.stringify({ success: true, synced }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ HUB VOCAL ============
    if (action === "voice_hub_get") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      let { data } = await supabase.from("discord_voice_hubs").select("*").eq("guild_id", gid).maybeSingle();
      if (!data) {
        const ins = await supabase.from("discord_voice_hubs").insert({ guild_id: gid, guild_name: body.guild_name || null }).select().maybeSingle();
        data = ins.data;
      }
      const { data: active } = await supabase.from("discord_voice_temp_channels").select("*").eq("guild_id", gid).order("created_at", { ascending: false });
      return new Response(JSON.stringify({ config: data, active: active || [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "voice_hub_save") {
      const c = body.config || {};
      const gid = String(c.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const payload: any = {
        guild_id: gid,
        guild_name: c.guild_name || null,
        enabled: !!c.enabled,
        hub_channel_id: c.hub_channel_id || null,
        category_id: c.category_id || null,
        default_name_template: String(c.default_name_template || "🔊 Salon de {username}").slice(0, 90),
        default_user_limit: Math.max(0, Math.min(99, Number(c.default_user_limit) || 0)),
        default_bitrate: Math.max(8000, Math.min(384000, Number(c.default_bitrate) || 64000)),
        allow_rename: c.allow_rename !== false,
        allow_limit_change: c.allow_limit_change !== false,
        allow_lock: c.allow_lock !== false,
        allow_kick: c.allow_kick !== false,
        delete_when_empty: c.delete_when_empty !== false,
      };
      const { data, error } = await supabase.from("discord_voice_hubs").upsert(payload, { onConflict: "guild_id" }).select().maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "voice_hub_list_voice_channels") {
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const gid = String(body.guild_id || "");
      const r = await discordFetch(`/guilds/${gid}/channels`, token);
      if (!r.ok) return new Response(JSON.stringify({ error: "Erreur Discord", details: r.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const voice = (r.body || []).filter((c: any) => c.type === 2)
        .map((c: any) => ({ id: c.id, name: c.name, parent_id: c.parent_id, position: c.position }))
        .sort((a: any, b: any) => a.position - b.position);
      const categories = (r.body || []).filter((c: any) => c.type === 4)
        .map((c: any) => ({ id: c.id, name: c.name, position: c.position }))
        .sort((a: any, b: any) => a.position - b.position);
      return new Response(JSON.stringify({ voice, categories }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "voice_hub_regen_secret") {
      const gid = String(body.guild_id || "");
      const newSecret = Array.from(crypto.getRandomValues(new Uint8Array(24))).map(b => b.toString(16).padStart(2, "0")).join("");
      const { data, error } = await supabase.from("discord_voice_hubs").update({ webhook_secret: newSecret }).eq("guild_id", gid).select().maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ config: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "voice_hub_force_delete") {
      const channelId = String(body.channel_id || "");
      const token = await loadToken();
      if (token && channelId) {
        await discordFetch(`/channels/${channelId}`, token, { method: "DELETE" });
      }
      await supabase.from("discord_voice_temp_channels").delete().eq("channel_id", channelId);
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ STATS CHANNELS ============
    const STAT_TYPES = new Set(["members_total", "online", "boosts", "role_count", "channel_count"]);
    const CHANNEL_TYPES_MAP: Record<string, number> = { voice: 2, text: 0, category: 4, stage: 13 };

    const fetchGuildStatValue = async (token: string, gid: string, statType: string): Promise<number> => {
      if (statType === "members_total" || statType === "online" || statType === "boosts") {
        const r = await discordFetch(`/guilds/${gid}?with_counts=true`, token);
        if (!r.ok) throw new Error("Discord: " + JSON.stringify(r.body));
        if (statType === "members_total") return Number(r.body.approximate_member_count) || 0;
        if (statType === "online") return Number(r.body.approximate_presence_count) || 0;
        return Number(r.body.premium_subscription_count) || 0;
      }
      if (statType === "role_count") {
        const r = await discordFetch(`/guilds/${gid}/roles`, token);
        if (!r.ok) throw new Error("Discord: " + JSON.stringify(r.body));
        return (r.body || []).filter((x: any) => x.id !== gid).length;
      }
      if (statType === "channel_count") {
        const r = await discordFetch(`/guilds/${gid}/channels`, token);
        if (!r.ok) throw new Error("Discord: " + JSON.stringify(r.body));
        return (r.body || []).filter((c: any) => c.type !== 4).length;
      }
      return 0;
    };

    if (action === "stats_list") {
      const gid = String(body.guild_id || "");
      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data } = await supabase.from("discord_stats_channels").select("*").eq("guild_id", gid).order("sort_order").order("created_at");
      return new Response(JSON.stringify({ items: data || [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "stats_list_categories") {
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const gid = String(body.guild_id || "");
      const r = await discordFetch(`/guilds/${gid}/channels`, token);
      if (!r.ok) return new Response(JSON.stringify({ error: "Erreur Discord", details: r.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const categories = (r.body || []).filter((c: any) => c.type === 4)
        .map((c: any) => ({ id: c.id, name: c.name, position: c.position }))
        .sort((a: any, b: any) => a.position - b.position);
      return new Response(JSON.stringify({ categories }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "stats_create") {
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const gid = String(body.guild_id || "");
      const guildName = body.guild_name || null;
      const channelType = String(body.channel_type || "voice");
      const statType = String(body.stat_type || "members_total");
      const nameTemplate = String(body.name_template || "{count} membres").slice(0, 90);
      const parentMode = String(body.parent_mode || "none"); // none | create | existing
      const parentName = String(body.parent_name || "📊 Statistiques").slice(0, 90);
      const parentId = body.parent_id ? String(body.parent_id) : null;

      if (!gid) return new Response(JSON.stringify({ error: "guild_id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!CHANNEL_TYPES_MAP[channelType]) return new Response(JSON.stringify({ error: "Type de salon invalide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!STAT_TYPES.has(statType)) return new Response(JSON.stringify({ error: "Type de statistique invalide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      // Compute initial value & rendered name
      let value = 0;
      try { value = await fetchGuildStatValue(token, gid, statType); } catch (_) { /* ignore */ }
      const renderedName = nameTemplate.replaceAll("{count}", String(value)).slice(0, 100);

      // Resolve parent category
      let finalParentId: string | null = null;
      if (channelType !== "category") {
        if (parentMode === "existing" && parentId) {
          finalParentId = parentId;
        } else if (parentMode === "create") {
          const catRes = await discordFetch(`/guilds/${gid}/channels`, token, {
            method: "POST",
            body: JSON.stringify({ name: parentName.slice(0, 90), type: 4 }),
          });
          if (!catRes.ok) return new Response(JSON.stringify({ error: "Création catégorie échouée", details: catRes.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
          finalParentId = catRes.body.id;
        }
      }

      // Create the actual channel
      const payload: any = {
        name: channelType === "category" ? renderedName.slice(0, 90) : renderedName,
        type: CHANNEL_TYPES_MAP[channelType],
      };
      if (finalParentId) payload.parent_id = finalParentId;
      // Lock voice/stage channels so members can't connect (display only)
      if (channelType === "voice" || channelType === "stage") {
        payload.permission_overwrites = [{ id: gid, type: 0, deny: "1048576" }]; // CONNECT
      }
      const cr = await discordFetch(`/guilds/${gid}/channels`, token, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!cr.ok) return new Response(JSON.stringify({ error: "Création salon échouée", details: cr.body }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      const { data, error } = await supabase.from("discord_stats_channels").insert({
        guild_id: gid, guild_name: guildName,
        channel_id: cr.body.id,
        channel_type: channelType,
        stat_type: statType,
        name_template: nameTemplate,
        parent_id: finalParentId,
        enabled: true,
        last_rendered_name: renderedName,
        last_value: value,
        last_updated_at: new Date().toISOString(),
      }).select().maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ item: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "stats_update") {
      const id = String(body.id || "");
      if (!id) return new Response(JSON.stringify({ error: "id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const patch: any = {};
      if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
      if (typeof body.name_template === "string") patch.name_template = body.name_template.slice(0, 90);
      if (typeof body.stat_type === "string" && STAT_TYPES.has(body.stat_type)) patch.stat_type = body.stat_type;
      const { data, error } = await supabase.from("discord_stats_channels").update(patch).eq("id", id).select().maybeSingle();
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ item: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "stats_delete") {
      const id = String(body.id || "");
      const alsoDeleteDiscord = body.delete_on_discord !== false;
      const { data: row } = await supabase.from("discord_stats_channels").select("*").eq("id", id).maybeSingle();
      if (row && alsoDeleteDiscord) {
        const token = await loadToken();
        if (token) await discordFetch(`/channels/${row.channel_id}`, token, { method: "DELETE" });
      }
      await supabase.from("discord_stats_channels").delete().eq("id", id);
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "stats_refresh_now") {
      const token = await loadToken();
      if (!token) return new Response(JSON.stringify({ error: "Aucun bot connecté" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const gid = String(body.guild_id || "");
      const { data: rows } = await supabase.from("discord_stats_channels").select("*").eq("guild_id", gid).eq("enabled", true);
      let updated = 0; const errors: any[] = [];
      for (const r of rows || []) {
        try {
          const value = await fetchGuildStatValue(token, gid, r.stat_type);
          const rendered = String(r.name_template || "{count}").replaceAll("{count}", String(value)).slice(0, 100);
          if (rendered !== r.last_rendered_name) {
            const upd = await discordFetch(`/channels/${r.channel_id}`, token, { method: "PATCH", body: JSON.stringify({ name: rendered }) });
            if (!upd.ok) { errors.push({ id: r.id, err: upd.body }); continue; }
          }
          await supabase.from("discord_stats_channels").update({
            last_value: value, last_rendered_name: rendered, last_updated_at: new Date().toISOString(), last_error: null,
          }).eq("id", r.id);
          updated++;
        } catch (e: any) {
          errors.push({ id: r.id, err: e?.message });
          await supabase.from("discord_stats_channels").update({ last_error: String(e?.message || e) }).eq("id", r.id);
        }
      }
      return new Response(JSON.stringify({ updated, errors }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ CHANGELOG AUTO-POST ============
    if (action === "changelog_config_get") {
      const { data: cfg } = await supabase
        .from("discord_changelog_config")
        .select("enabled, guild_id, channel_id, channel_type, updated_at")
        .eq("id", 1).maybeSingle();
      const { count } = await supabase
        .from("discord_changelog_posts")
        .select("version", { count: "exact", head: true });
      return new Response(JSON.stringify({ config: cfg || { enabled: false }, posted_count: count || 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "changelog_config_save") {
      const patch: any = {
        enabled: !!body.enabled,
        guild_id: body.guild_id || null,
        channel_id: body.channel_id || null,
        channel_type: typeof body.channel_type === "number" ? body.channel_type : null,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from("discord_changelog_config")
        .upsert({ id: 1, ...patch });
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Si activation + activation : seed les versions existantes pour ne pas spammer l'historique
      if (patch.enabled && Array.isArray(body.seed_versions) && body.seed_versions.length) {
        const rows = body.seed_versions
          .map((v: any) => String(v || "").trim())
          .filter((v: string) => v.length > 0)
          .slice(1) // garde la dernière (index 0) pour qu'elle soit publiée si pas encore présente
          .map((v: string) => ({ version: v }));
        if (rows.length) {
          await supabase.from("discord_changelog_posts").upsert(rows, { onConflict: "version" });
        }
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ============ PRODUCT AUTO-POST ============
    if (action === "product_autopost_config_get") {
      // Tolérant aux remix anciens où les tables auto-post n'existent pas encore :
      // on renvoie des valeurs par défaut au lieu d'erreurer, pour que la combolist
      // « Serveur Discord » reste affichée et utilisable.
      let cfg: any = null;
      let count = 0;
      try {
        const r = await supabase
          .from("discord_product_autopost_config")
          .select("enabled, guild_id, channel_id, channel_type, support_button_id, updated_at")
          .eq("id", 1).maybeSingle();
        cfg = r.data || null;
      } catch (_) { /* table missing on legacy remix */ }
      try {
        const r = await supabase
          .from("discord_product_autopost_posts")
          .select("product_id", { count: "exact", head: true });
        count = r.count || 0;
      } catch (_) { /* table missing on legacy remix */ }
      return new Response(JSON.stringify({ config: cfg || { enabled: false }, posted_count: count }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    if (action === "product_autopost_config_save") {
      const patch: any = {
        enabled: !!body.enabled,
        guild_id: body.guild_id || null,
        channel_id: body.channel_id || null,
        channel_type: typeof body.channel_type === "number" ? body.channel_type : null,
        support_button_id: body.support_button_id || null,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from("discord_product_autopost_config")
        .upsert({ id: 1, ...patch });
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // À la 1re activation : seed tous les produits existants pour ne pas spammer
      if (patch.enabled && body.seed_existing) {
        const { data: existingProducts } = await supabase
          .from("products").select("id");
        const rows = (existingProducts || []).map((p: any) => ({ product_id: p.id }));
        if (rows.length) {
          await supabase.from("discord_product_autopost_posts")
            .upsert(rows, { onConflict: "product_id" });
        }
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list_ticket_buttons") {
      const guildId = body.guild_id || null;
      let q = supabase
        .from("discord_ticket_buttons")
        .select("id, label, panel:discord_ticket_panels(name, guild_id)");
      const { data } = await q;
      const rows = (data || [])
        .filter((b: any) => !guildId || b?.panel?.guild_id === guildId)
        .map((b: any) => ({
          id: b.id,
          label: b.label,
          panel_name: b?.panel?.name || "",
        }));
      return new Response(JSON.stringify({ buttons: rows }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Action inconnue" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (e) {
    const rawMessage = (e as Error).message || "Erreur serveur";
    const message = rawMessage.includes("AES_ENCRYPTION_KEY")
      ? "Configuration backend incomplète : AES_ENCRYPTION_KEY manque sur ce remix"
      : rawMessage;
    return new Response(JSON.stringify({ error: message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
