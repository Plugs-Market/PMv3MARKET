import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { isAutomationAuthorized, unauthorizedResponse } from "../_shared/automation-auth.ts";

const DISCORD_API = "https://discord.com/api/v10";
const MAX_CHANNELS_PER_GUILD = 80;
const MAX_MESSAGES_PER_CHANNEL = 25;
const RECENT_WINDOW_MS = 10 * 60 * 1000;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function discordSnowflakeTime(id: string): number {
  try { return Number((BigInt(id) >> 22n) + 1420070400000n); } catch { return 0; }
}

function normalizeForMatch(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("fr-FR");
}

function wildcardToRegExp(pattern: string): RegExp | null {
  const normalized = normalizeForMatch(pattern.trim());
  if (!normalized) return null;
  const escaped = normalized.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  const hasWildcard = normalized.includes("*");
  return new RegExp(hasWildcard ? escaped : `(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, "iu");
}

function findMatchedWord(content: string, words: string[]): string | null {
  const normalized = normalizeForMatch(content);
  for (const word of words) {
    const rx = wildcardToRegExp(word);
    if (rx?.test(normalized)) return word;
  }
  return null;
}

function censorContent(content: string, matched: string): string {
  const rx = wildcardToRegExp(matched);
  if (!rx) return content;
  return content.replace(rx, (hit) => "•".repeat(Math.max(3, hit.length)));
}

const URL_RX = /(https?:\/\/[^\s<>"']+|discord\.gg\/[^\s<>"']+|[a-z0-9-]+\.[a-z]{2,}(?:\/[^\s<>"']*)?)/gi;

function extractUrls(content: string): string[] {
  const out: string[] = [];
  const matches = String(content || "").matchAll(URL_RX);
  for (const m of matches) {
    const u = m[0];
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}

function isUrlAllowed(url: string, allowed: string[]): boolean {
  const lower = url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
  for (const entry of allowed) {
    const e = entry.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
    if (!e) continue;
    if (lower === e || lower.startsWith(e + "/") || lower.startsWith(e + "?") || lower.startsWith(e + "#") || lower.includes("/" + e) || lower.startsWith(e)) {
      // simple substring of domain-prefix
      if (lower.startsWith(e)) return true;
    }
  }
  return false;
}

function findDisallowedUrl(content: string, allowed: string[]): string | null {
  const urls = extractUrls(content);
  for (const u of urls) {
    if (!isUrlAllowed(u, allowed)) return u;
  }
  return null;
}

function censorUrl(content: string, matched: string): string {
  return content.split(matched).join("•".repeat(Math.max(3, matched.length)));
}

const INVITE_RX = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/([a-zA-Z0-9-]{2,32})/gi;

function extractInviteCodes(content: string): { code: string; raw: string }[] {
  const out: { code: string; raw: string }[] = [];
  const seen = new Set<string>();
  const matches = String(content || "").matchAll(INVITE_RX);
  for (const m of matches) {
    const code = m[1];
    if (!code || seen.has(code.toLowerCase())) continue;
    seen.add(code.toLowerCase());
    out.push({ code, raw: m[0] });
  }
  return out;
}

async function findDisallowedInvite(
  content: string,
  filter: any,
  token: string,
  inviteResolveCache: Map<string, string | null>,
): Promise<string | null> {
  const codes = extractInviteCodes(content);
  if (codes.length === 0) return null;
  const allowedCodes = new Set<string>((filter.allowed_invites || []).map((c: string) => String(c).toLowerCase()));
  const allowedGuilds = new Set<string>((filter.allowed_guild_ids || []).map(String));
  const currentGuildId = String(filter.guild_id || "");

  for (const { code, raw } of codes) {
    if (allowedCodes.has(code.toLowerCase())) continue;
    let resolvedGuildId: string | null;
    if (inviteResolveCache.has(code)) {
      resolvedGuildId = inviteResolveCache.get(code) ?? null;
    } else {
      const r = await discordFetch(`/invites/${encodeURIComponent(code)}`, token);
      resolvedGuildId = r.ok && r.body?.guild?.id ? String(r.body.guild.id) : null;
      inviteResolveCache.set(code, resolvedGuildId);
    }
    if (resolvedGuildId && (resolvedGuildId === currentGuildId || allowedGuilds.has(resolvedGuildId))) continue;
    return raw;
  }
  return null;
}


function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return "définitif";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} j`;
}

async function sendModerationLog(token: string, filter: any, channel: any, message: any, matched: string, actions: string[], kind: "word" | "link" | "invite" | "spam" | "mention" = "word") {
  const alertChannelId = filter.alert_channel_id ? String(filter.alert_channel_id) : "";
  if (!alertChannelId) return false;

  const userId = String(message.author?.id || "");
  const username = message.author?.global_name || message.author?.username || userId || "Utilisateur inconnu";
  const rawContent = String(message.content || "").slice(0, 900);
  const displayedContent = filter.censor
    ? (kind === "word" ? censorContent(rawContent, matched) : censorUrl(rawContent, matched))
    : rawContent;
  const detectedLabel = kind === "link" ? "Lien non autorisé" : kind === "invite" ? "Invitation non autorisée" : kind === "spam" ? "Spam détecté" : kind === "mention" ? "Mention interdite" : "Mot détecté";
  const payload = {
    content: `🛡️ **Action Auto‑Modération effectuée**\nUtilisateur : ${userId ? `<@${userId}>` : username} (${username})\nSalon : <#${channel.id}>\n${detectedLabel} : \`${matched.replace(/`/g, "ʼ")}\`\nActions :\n${actions.map((a) => `• ${a}`).join("\n")}\nMessage : ${displayedContent ? `\`${displayedContent.replace(/`/g, "ʼ")}\`` : "*(contenu vide ou indisponible)*"}`.slice(0, 2000),
    allowed_mentions: { users: userId ? [userId] : [], roles: [], parse: [] },
  };
  const res = await discordFetch(`/channels/${alertChannelId}/messages`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) console.warn("[automod] moderation log send failed", { guild_id: filter.guild_id, alert_channel_id: alertChannelId, status: res.status, body: res.body });
  return res.ok;
}

async function ensureDiscordAlertAction(token: string, filter: any) {
  const guildId = String(filter.guild_id || "");
  const ruleId = filter.discord_rule_id ? String(filter.discord_rule_id) : "";
  const alertChannelId = filter.alert_channel_id ? String(filter.alert_channel_id) : "";
  if (!guildId || !ruleId || !alertChannelId) return false;

  const current = await discordFetch(`/guilds/${guildId}/auto-moderation/rules/${ruleId}`, token);
  if (!current.ok || !current.body) return false;
  const actions = Array.isArray(current.body.actions) ? current.body.actions : [];
  const alreadyConfigured = actions.some((a: any) => Number(a?.type) === 2 && String(a?.metadata?.channel_id || "") === alertChannelId);
  if (alreadyConfigured) return true;

  const updatedActions = [
    ...actions.filter((a: any) => Number(a?.type) !== 2),
    { type: 2, metadata: { channel_id: alertChannelId } },
  ];
  const patched = await discordFetch(`/guilds/${guildId}/auto-moderation/rules/${ruleId}`, token, {
    method: "PATCH",
    body: JSON.stringify({ actions: updatedActions }),
  });
  if (!patched.ok) console.warn("[automod] alert action sync failed", { guild_id: guildId, rule_id: ruleId, status: patched.status, body: patched.body });
  return patched.ok;
}

async function applyMute(token: string, guildId: string, userId: string, seconds: number, matched: string) {
  const until = new Date(Date.now() + seconds * 1000).toISOString();
  const res = await discordFetch(`/guilds/${guildId}/members/${userId}`, token, {
    method: "PATCH",
    body: JSON.stringify({ communication_disabled_until: until }),
    headers: { "X-Audit-Log-Reason": `Plugs Market Auto-Mod (mute): ${matched}` },
  });
  return res.ok;
}

async function applyKick(token: string, guildId: string, userId: string, matched: string) {
  const res = await discordFetch(`/guilds/${guildId}/members/${userId}`, token, {
    method: "DELETE",
    headers: { "X-Audit-Log-Reason": `Plugs Market Auto-Mod (kick): ${matched}` },
  });
  return res.ok;
}

async function applyBan(token: string, supabase: any, guildId: string, userId: string, seconds: number, matched: string) {
  const res = await discordFetch(`/guilds/${guildId}/bans/${userId}`, token, {
    method: "PUT",
    body: JSON.stringify({ delete_message_seconds: 0 }),
    headers: { "X-Audit-Log-Reason": `Plugs Market Auto-Mod (ban): ${matched}` },
  });
  if (!res.ok) return false;
  if (seconds > 0) {
    const unban_at = new Date(Date.now() + seconds * 1000).toISOString();
    await supabase.from("discord_pending_unbans").upsert(
      { guild_id: guildId, user_id: userId, unban_at, reason: matched },
      { onConflict: "guild_id,user_id" },
    );
  } else {
    // Permanent ban → remove any prior pending unban
    await supabase.from("discord_pending_unbans").delete().eq("guild_id", guildId).eq("user_id", userId);
  }
  return true;
}

async function processPendingUnbans(token: string, supabase: any) {
  const { data: due } = await supabase
    .from("discord_pending_unbans")
    .select("*")
    .lte("unban_at", new Date().toISOString())
    .limit(50);
  let unbanned = 0;
  for (const row of (due || [])) {
    const res = await discordFetch(`/guilds/${row.guild_id}/bans/${row.user_id}`, token, {
      method: "DELETE",
      headers: { "X-Audit-Log-Reason": "Plugs Market Auto-Mod: fin du bannissement temporaire" },
    });
    if (res.ok || res.status === 404) {
      await supabase.from("discord_pending_unbans").delete().eq("id", row.id);
      unbanned++;
    }
  }
  return unbanned;
}

// Filtres gardés 60 s en mémoire : évite de relire 5 tables à chaque passage de scan.
let filtersCache: { at: number; value: any[] } | null = null;
async function loadFiltersCached(supabase: any): Promise<any[]> {
  if (filtersCache && Date.now() - filtersCache.at < 60_000) return filtersCache.value;
  const value = await Promise.all([
    supabase.from("discord_automod_word_filters").select("*").eq("enabled", true),
    supabase.from("discord_automod_link_filters").select("*").eq("enabled", true),
    supabase.from("discord_automod_invite_filters").select("*").eq("enabled", true),
    supabase.from("discord_automod_spam_filters").select("*").eq("enabled", true),
    supabase.from("discord_automod_mention_filters").select("*").eq("enabled", true),
  ]);
  if (value.every((r: any) => !r.error)) filtersCache = { at: Date.now(), value };
  return value;
}

async function runScan(supabase: any, token: string, seenMessageIds: Set<string>, channelCache: Map<string, any[]>, ensuredRules: Set<string>, inviteResolveCache: Map<string, string | null>, spamSanctioned: Set<string>) {
  const [wordsRes, linksRes, invitesRes, spamRes, mentionsRes] = await loadFiltersCached(supabase);

  type Job = { kind: "word" | "link" | "invite" | "mention"; filter: any; match: (content: string, message: any) => Promise<string | null> | string | null };
  const jobs: Job[] = [];
  for (const f of (wordsRes.data || [])) {
    const words = Array.isArray(f.words) ? f.words.filter(Boolean) : [];
    if (words.length === 0) continue;
    jobs.push({ kind: "word", filter: f, match: (c) => findMatchedWord(c, words) });
  }
  for (const f of (linksRes.data || [])) {
    const allowed = Array.isArray(f.allowed_links) ? f.allowed_links.filter(Boolean) : [];
    jobs.push({ kind: "link", filter: f, match: (c) => findDisallowedUrl(c, allowed) });
  }
  for (const f of (invitesRes.data || [])) {
    jobs.push({ kind: "invite", filter: f, match: (c) => findDisallowedInvite(c, f, token, inviteResolveCache) });
  }
  for (const f of (mentionsRes.data || [])) {
    const blockedRoles = new Set<string>((f.blocked_role_ids || []).map(String));
    const blockEveryone = f.block_everyone !== false;
    const blockHere = f.block_here !== false;
    jobs.push({
      kind: "mention",
      filter: f,
      match: (content, message) => {
        const c = String(content || "");
        if (blockEveryone && (message?.mention_everyone === true || /@everyone\b/.test(c))) return "@everyone";
        if (blockHere && /@here\b/.test(c)) return "@here";
        if (blockedRoles.size > 0) {
          const mentionedRoles: string[] = Array.isArray(message?.mention_roles) ? message.mention_roles.map(String) : [];
          for (const rid of mentionedRoles) if (blockedRoles.has(rid)) return `<@&${rid}>`;
        }
        return null;
      },
    });
  }

  const spamByGuild = new Map<string, any>();
  for (const f of (spamRes.data || [])) spamByGuild.set(String(f.guild_id), f);

  const byGuild = new Map<string, Job[]>();
  for (const j of jobs) {
    const gid = String(j.filter.guild_id);
    const arr = byGuild.get(gid) || [];
    arr.push(j);
    byGuild.set(gid, arr);
  }
  for (const gid of spamByGuild.keys()) if (!byGuild.has(gid)) byGuild.set(gid, []);

  const results: any[] = [];
  for (const [guildId, guildJobs] of byGuild.entries()) {
    let checked = 0, deleted = 0, logged = 0, errors = 0, spamHits = 0;
    const spamCfg = spamByGuild.get(guildId);

    for (const j of guildJobs) {
      const ruleKey = `${guildId}:${j.kind}:${j.filter.discord_rule_id || "no-rule"}:${j.filter.alert_channel_id || "no-alert"}`;
      if (!ensuredRules.has(ruleKey)) {
        await ensureDiscordAlertAction(token, j.filter);
        ensuredRules.add(ruleKey);
      }
    }

    let allChannels = channelCache.get(guildId);
    if (!allChannels) {
      const channelsRes = await discordFetch(`/guilds/${guildId}/channels`, token);
      if (!channelsRes.ok || !Array.isArray(channelsRes.body)) {
        results.push({ guild_id: guildId, error: `channels_${channelsRes.status}` });
        continue;
      }
      allChannels = channelsRes.body;
      channelCache.set(guildId, allChannels);
    }

    const channels = allChannels
      .filter((c: any) => [0, 5, 10, 11, 12, 15].includes(Number(c.type)))
      .slice(0, MAX_CHANNELS_PER_GUILD);

    const spamCollector = new Map<string, { ts: number; messageId: string; channel: any; message: any }[]>();
    const spamIgnoredChannels = new Set<string>((spamCfg?.ignored_channel_ids || []).map(String));
    const spamIgnoredRoles = new Set<string>((spamCfg?.ignored_role_ids || []).map(String));

    // Union of ignored roles across all rules so we know if we need to
    // resolve the member (channel-messages endpoint omits `member`).
    const allIgnoredRoles = new Set<string>(spamIgnoredRoles);
    for (const j of guildJobs) {
      for (const rid of (j.filter.ignored_role_ids || [])) allIgnoredRoles.add(String(rid));
    }
    const memberRolesCache = new Map<string, string[]>();
    const fetchMemberRoles = async (userId: string): Promise<string[]> => {
      if (!userId) return [];
      if (memberRolesCache.has(userId)) return memberRolesCache.get(userId)!;
      const res = await discordFetch(`/guilds/${guildId}/members/${userId}`, token);
      const roles = res.ok && Array.isArray(res.body?.roles) ? res.body.roles.map(String) : [];
      memberRolesCache.set(userId, roles);
      return roles;
    };

    for (const channel of channels) {
      const channelId = String(channel.id);
      const applicableJobs = guildJobs.filter((j) => !(j.filter.ignored_channel_ids || []).map(String).includes(channelId));
      const spamApplies = !!spamCfg && !spamIgnoredChannels.has(channelId);
      if (applicableJobs.length === 0 && !spamApplies) continue;

      const messagesRes = await discordFetch(`/channels/${channel.id}/messages?limit=${MAX_MESSAGES_PER_CHANNEL}`, token);
      if (!messagesRes.ok || !Array.isArray(messagesRes.body)) { errors++; continue; }

      for (const message of messagesRes.body) {
        checked++;
        const messageId = String(message?.id || "");
        if (!messageId || message?.author?.bot) continue;
        const msgTs = discordSnowflakeTime(messageId);
        if (msgTs < Date.now() - RECENT_WINDOW_MS) continue;
        const userId = String(message.author?.id || "");
        let memberRoles: string[] = Array.isArray(message.member?.roles) ? message.member.roles.map(String) : [];
        // REST `GET /channels/{id}/messages` doesn't include `member` for most
        // messages — fetch it explicitly when ignored roles are configured so
        // the bypass actually works.
        if (memberRoles.length === 0 && allIgnoredRoles.size > 0 && userId) {
          memberRoles = await fetchMemberRoles(userId);
        }

        if (spamApplies) {
          if (userId && !memberRoles.some((r) => spamIgnoredRoles.has(r))) {
            const arr = spamCollector.get(userId) || [];
            arr.push({ ts: msgTs, messageId, channel, message });
            spamCollector.set(userId, arr);
          }
        }

        let messageDeleted = false;
        for (const job of applicableJobs) {
          const seenKey = `${job.kind}:${messageId}`;
          if (seenMessageIds.has(seenKey)) continue;
          const ignoredRoles = new Set((job.filter.ignored_role_ids || []).map(String));
          if (ignoredRoles.size > 0 && memberRoles.some((roleId) => ignoredRoles.has(roleId))) continue;

          const matched = await job.match(String(message.content || ""), message);
          if (!matched) continue;
          seenMessageIds.add(seenKey);

          const actions: string[] = [];
          const del = await discordFetch(`/channels/${channel.id}/messages/${messageId}`, token, {
            method: "DELETE",
            headers: { "X-Audit-Log-Reason": encodeURIComponent(`Plugs Market Auto-Mod (${job.kind}): ${matched}`) },
          });
          if (del.ok) { deleted++; actions.push("Message supprimé"); messageDeleted = true; }
          else if (del.status === 404) { deleted++; actions.push("Message déjà supprimé ou bloqué par Discord"); messageDeleted = true; }
          else { actions.push(`Suppression échouée (${del.status})`); errors++; }

          // userId already resolved at the top of the message loop.
          if (userId) {
            try {
              if (job.filter.timeout_enabled && Number(job.filter.timeout_seconds) > 0) {
                const muted = await applyMute(token, guildId, userId, Number(job.filter.timeout_seconds), matched);
                actions.push(muted ? `Mute ${formatDuration(Number(job.filter.timeout_seconds))}` : "Mute échoué");
              }
              if (job.filter.ban_enabled) {
                const banned = await applyBan(token, supabase, guildId, userId, Number(job.filter.ban_seconds) || 0, matched);
                actions.push(banned ? `Ban ${formatDuration(Number(job.filter.ban_seconds) || 0)}` : "Ban échoué");
              } else if (job.filter.kick_enabled) {
                const kicked = await applyKick(token, guildId, userId, matched);
                actions.push(kicked ? "Kick effectué" : "Kick échoué");
              }
            } catch (e) {
              errors++;
              console.warn("[automod] sanction failed", { guild_id: guildId, user_id: userId, error: (e as Error).message });
            }
          }

          const logSent = await sendModerationLog(token, job.filter, channel, message, matched, actions.length ? actions : ["Détection effectuée"], job.kind);
          if (logSent) logged++;
          break;
        }
        if (messageDeleted && spamApplies) {
          const userId = String(message.author?.id || "");
          const arr = spamCollector.get(userId);
          if (arr) spamCollector.set(userId, arr.filter((x) => x.messageId !== messageId));
        }
      }
    }

    if (spamCfg) {
      const intervalMs = Math.max(1, Number(spamCfg.interval_seconds) || 5) * 1000;
      const limit = Math.max(2, Number(spamCfg.message_limit) || 5);
      const now = Date.now();
      for (const [userId, items] of spamCollector.entries()) {
        const recent = items.filter((x) => x.ts >= now - intervalMs).sort((a, b) => b.ts - a.ts);
        if (recent.length < limit) continue;
        const sanctionKey = `spam:${guildId}:${userId}:${recent[0].messageId}`;
        if (spamSanctioned.has(sanctionKey)) continue;
        spamSanctioned.add(sanctionKey);
        spamHits++;
        const matched = `${recent.length} msg / ${spamCfg.interval_seconds}s`;
        const actions: string[] = [];

        if (spamCfg.delete_messages !== false) {
          let delOk = 0;
          for (const it of recent) {
            const del = await discordFetch(`/channels/${it.channel.id}/messages/${it.messageId}`, token, {
              method: "DELETE",
              headers: { "X-Audit-Log-Reason": encodeURIComponent(`Plugs Market Auto-Mod (spam): ${matched}`) },
            });
            if (del.ok || del.status === 404) { deleted++; delOk++; } else errors++;
          }
          actions.push(`${delOk} messages supprimés`);
        }

        try {
          if (spamCfg.timeout_enabled && Number(spamCfg.timeout_seconds) > 0) {
            const muted = await applyMute(token, guildId, userId, Number(spamCfg.timeout_seconds), matched);
            actions.push(muted ? `Mute ${formatDuration(Number(spamCfg.timeout_seconds))}` : "Mute échoué");
          }
          if (spamCfg.ban_enabled) {
            const banned = await applyBan(token, supabase, guildId, userId, Number(spamCfg.ban_seconds) || 0, matched);
            actions.push(banned ? `Ban ${formatDuration(Number(spamCfg.ban_seconds) || 0)}` : "Ban échoué");
          } else if (spamCfg.kick_enabled) {
            const kicked = await applyKick(token, guildId, userId, matched);
            actions.push(kicked ? "Kick effectué" : "Kick échoué");
          }
        } catch (e) {
          errors++;
          console.warn("[automod] spam sanction failed", { guild_id: guildId, user_id: userId, error: (e as Error).message });
        }

        const lastMsg = recent[0];
        const logSent = await sendModerationLog(token, spamCfg, lastMsg.channel, lastMsg.message, matched, actions.length ? actions : ["Détection effectuée"], "spam" as any);
        if (logSent) logged++;
      }
    }

    results.push({ guild_id: guildId, channels: channels.length, jobs: guildJobs.length, checked, deleted, logged, errors, spam_hits: spamHits });
  }
  return results;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let body: any = {};
    try { body = req.method === "GET" ? {} : await req.json(); } catch { body = {}; }
    if (!(await isAutomationAuthorized(supabase, req, body))) {
      return unauthorizedResponse(corsHeaders);
    }
    // Une seule lecture des filtres : sert au test « rien à faire » ET au scan.
    const [filters, pendingUnbans] = await Promise.all([
      loadFiltersCached(supabase),
      supabase.from("discord_pending_unbans").select("id", { count: "exact", head: true })
        .lte("unban_at", new Date().toISOString())
        .then((r: any) => Number(r.count || 0)),
    ]);
    const activeFilters = filters.reduce((n: number, r: any) => n + ((r?.data as any[])?.length || 0), 0);
    if (activeFilters + pendingUnbans === 0) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_active_filters" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Anti-chevauchement : une seule surveillance à la fois (bail auto-expirant).
    const { data: claimed } = await supabase.rpc("automation_lease_claim", { p_name: "discord-automod-scan", p_seconds: 70 });
    if (claimed !== true) {
      return new Response(JSON.stringify({ ok: true, skipped: "already_running" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    try {

    const { data: cfg } = await supabase.from("discord_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
    if (!cfg?.bot_token_encrypted) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_bot" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const token = await decrypt(cfg.bot_token_encrypted);


    const singleRun = body.single_run === true;
    const loopSeconds = singleRun ? 0 : Math.max(0, Math.min(55, Number(body.loop_seconds ?? 55) || 0));
    const intervalMs = Math.max(3000, Math.min(10000, (Number(body.interval_seconds ?? 5) || 5) * 1000));
    const deadline = Date.now() + loopSeconds * 1000;
    const seenMessageIds = new Set<string>();
    const channelCache = new Map<string, any[]>();
    const ensuredRules = new Set<string>();
    const inviteResolveCache = new Map<string, string | null>();
    const spamSanctioned = new Set<string>();
    const runs: any[] = [];

    do {
      const results = await runScan(supabase, token, seenMessageIds, channelCache, ensuredRules, inviteResolveCache, spamSanctioned);
      runs.push({ at: new Date().toISOString(), results });
      if (!loopSeconds || Date.now() + intervalMs > deadline) break;
      await delay(intervalMs);
    } while (Date.now() < deadline);

    const unbanned = await processPendingUnbans(token, supabase);
    const totals = runs.flatMap((run) => run.results).reduce((acc, row) => {
      acc.processed += 1;
      acc.checked += Number(row.checked || 0);
      acc.deleted += Number(row.deleted || 0);
      acc.logged += Number(row.logged || 0);
      acc.errors += Number(row.errors || 0);
      return acc;
    }, { processed: 0, checked: 0, deleted: 0, logged: 0, errors: 0 });

    return new Response(JSON.stringify({ ok: true, mode: loopSeconds ? "near_realtime" : "single", runs: runs.length, totals, results: runs.at(-1)?.results || [], unbanned }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
    } finally {
      await supabase.rpc("automation_lease_release", { p_name: "discord-automod-scan" }).then(() => {}, () => {});
    }
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});