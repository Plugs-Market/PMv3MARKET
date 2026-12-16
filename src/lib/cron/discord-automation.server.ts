/**
 * Tâches planifiées Discord + purge des médias du tchat, exécutées sur le VPS.
 *
 * Portage des anciennes fonctions Supabase `discord-announcements-tick`,
 * `discord-automod-scan`, `discord-members-tick`, `discord-stats-tick` et
 * `purge-old-chat-media`. Elles sont appelées par pg_cron via
 * /api/public/cron/<tâche> (secret `x-cron-secret`), comme les autres tâches.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const DISCORD_API = "https://discord.com/api/v10";
const db = () => supabaseAdmin as any;

/* ------------------------------------------------------------ communs */

async function loadBotToken(): Promise<string | null> {
  const { data: cfg } = await db()
    .from("discord_config")
    .select("bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  if (!cfg?.bot_token_encrypted) return null;
  try {
    const { decryptTelegramToken } = await import("@/lib/server/telegram-token-crypto.server");
    const token = await decryptTelegramToken(String(cfg.bot_token_encrypted));
    return token || null;
  } catch {
    throw new Error("decrypt_failed");
  }
}

async function discordFetch(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`${DISCORD_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json",
      ...((init?.headers as Record<string, string>) || {}),
    },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: res.ok, status: res.status, body, headers: res.headers };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------- annonces programmées */

export async function runDiscordAnnouncementsTick() {
  const supabase = db();
  const { data: due } = await supabase
    .from("discord_announcements")
    .select("*")
    .eq("schedule_enabled", true)
    .eq("schedule_paused", false)
    .lte("schedule_next_run_at", new Date().toISOString())
    .limit(20);
  if (!due || due.length === 0) return { ok: true, skipped: "nothing_due" };

  const token = await loadBotToken();
  if (!token) return { ok: true, skipped: "no_bot" };

  const results: any[] = [];
  for (const ann of due) {
    if (!ann.channel_id) continue;
    const payload: any = {};
    if (ann.content) payload.content = ann.content;
    if (Array.isArray(ann.embeds) && ann.embeds.length) payload.embeds = ann.embeds;
    if (Array.isArray(ann.components) && ann.components.length) payload.components = ann.components;
    if (!payload.content && !payload.embeds && !payload.components) continue;

    // Le message précédent posté dans le même salon est remplacé.
    if (ann.last_message_id && ann.last_channel_id === ann.channel_id) {
      await discordFetch(`/channels/${ann.last_channel_id}/messages/${ann.last_message_id}`, token, {
        method: "DELETE",
      }).catch(() => null);
    }

    const res = await discordFetch(`/channels/${ann.channel_id}/messages`, token, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const interval = ann.schedule_interval_minutes || 60;
    const errorText = typeof res.body === "string" ? res.body : JSON.stringify(res.body);

    if (res.status === 429) {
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
        last_error: errorText,
        schedule_next_run_at: new Date(Date.now() + interval * 60_000).toISOString(),
      }).eq("id", ann.id);
      await supabase.from("discord_announcement_runs").insert({
        announcement_id: ann.id, guild_id: ann.guild_id, channel_id: ann.channel_id,
        status: "failed", error: errorText,
      });
      results.push({ id: ann.id, status: "failed" });
      continue;
    }

    await supabase.from("discord_announcements").update({
      last_sent_at: new Date().toISOString(),
      last_message_id: res.body?.id || null,
      last_channel_id: ann.channel_id,
      last_error: null,
      schedule_next_run_at: new Date(Date.now() + interval * 60_000).toISOString(),
    }).eq("id", ann.id);
    await supabase.from("discord_announcement_runs").insert({
      announcement_id: ann.id, guild_id: ann.guild_id, channel_id: ann.channel_id,
      message_id: res.body?.id || null, status: "sent",
    });
    results.push({ id: ann.id, status: "sent" });
  }
  return { ok: true, processed: results.length, results };
}

/* ---------------------------------------------- salons de statistiques */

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

export async function runDiscordStatsTick() {
  const supabase = db();
  const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: rows } = await supabase
    .from("discord_stats_channels")
    .select("*")
    .eq("enabled", true)
    .or(`last_updated_at.is.null,last_updated_at.lt.${cutoff}`);
  if (!rows || rows.length === 0) return { ok: true, skipped: "nothing_due" };

  const token = await loadBotToken();
  if (!token) return { ok: true, skipped: "no_bot" };

  let updated = 0; let skipped = 0; let errors = 0;
  const cache = new Map<string, any>();
  for (const r of rows) {
    try {
      const value = await fetchGuildStatValue(token, r.guild_id, r.stat_type, cache);
      const rendered = String(r.name_template || "{count}").replaceAll("{count}", String(value)).slice(0, 100);
      if (rendered === r.last_rendered_name) {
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
        await supabase.from("discord_stats_channels").update({
          last_error: JSON.stringify(upd.body).slice(0, 500),
        }).eq("id", r.id);
        errors++;
        continue;
      }
      await supabase.from("discord_stats_channels").update({
        last_value: value, last_rendered_name: rendered, last_updated_at: new Date().toISOString(), last_error: null,
      }).eq("id", r.id);
      updated++;
    } catch (e: any) {
      errors++;
      await supabase.from("discord_stats_channels").update({
        last_error: String(e?.message || e).slice(0, 500),
      }).eq("id", r.id);
    }
  }
  return { ok: true, updated, skipped, errors_count: errors };
}

/* ------------------------------------------- arrivées / départs membres */

type MemberLite = { id: string; username: string | null; global_name: string | null };

async function fetchAllMembers(guildId: string, token: string): Promise<MemberLite[]> {
  const out: MemberLite[] = [];
  let after = "0";
  // Garde-fou : 100 pages de 1000 = 100 000 membres.
  for (let i = 0; i < 100; i++) {
    const r = await discordFetch(`/guilds/${guildId}/members?limit=1000&after=${after}`, token);
    if (r.status === 429) {
      const retry = Number(r.headers.get("retry-after") || "1");
      await delay(Math.min(retry * 1000, 5000));
      continue;
    }
    if (!r.ok) throw new Error(`members fetch ${r.status}: ${JSON.stringify(r.body)}`);
    const arr = r.body;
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

/** Scan complet garanti au moins toutes les 15 min ; sinon sonde légère (1 appel). */
const FULL_SCAN_MAX_AGE_MS = 15 * 60 * 1000;

async function probeMemberCount(guildId: string, token: string): Promise<number | null> {
  try {
    const r = await discordFetch(`/guilds/${guildId}?with_counts=true`, token);
    if (!r.ok) return null;
    const approx = Number(r.body?.approximate_member_count);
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

export function substituteTemplate(template: string, vars: Record<string, string>): string {
  return (template || "").replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

// Audit F19 : remplacement dans chaque texte de l'embed (plus dans le JSON entier, qu'un nom
// contenant des guillemets cassait ou modifiait).
function substituteDeep(v: any, vars: Record<string, string>): any {
  if (typeof v === "string") return substituteTemplate(v, vars);
  if (Array.isArray(v)) return v.map((x) => substituteDeep(x, vars));
  if (v && typeof v === "object") {
    const out: Record<string, any> = {};
    for (const [k, x] of Object.entries(v)) out[k] = substituteDeep(x, vars);
    return out;
  }
  return v;
}

function substituteEmbeds(embeds: any[], vars: Record<string, string>): any[] {
  return (embeds || []).map((e) => substituteDeep(e, vars));
}

async function postMemberEvent(
  token: string, guildId: string, memberId: string, kind: "join" | "leave",
  channelId: string, payload: any,
) {
  const r = await discordFetch(`/channels/${channelId}/messages`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  await db().from("discord_member_event_runs").insert({
    guild_id: guildId, member_id: memberId, event_type: kind,
    channel_id: channelId, message_id: r.ok ? (r.body?.id || null) : null,
    status: r.ok ? "sent" : "failed",
    error: r.ok ? null : (typeof r.body === "string" ? r.body : JSON.stringify(r.body)),
  });
}

export async function runDiscordMembersTick() {
  const supabase = db();
  const { data: configs } = await supabase
    .from("discord_member_events_config")
    .select("*")
    .eq("enabled", true);
  if (!configs || configs.length === 0) return { ok: true, skipped: "no_config" };

  const token = await loadBotToken();
  if (!token) return { ok: true, skipped: "no_bot" };

  const results: any[] = [];
  for (const conf of configs) {
    const guildId = conf.guild_id;
    try {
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

      const prevMeta = new Map<string, { username: string | null; global_name: string | null }>();
      const prevIds = new Set<string>();
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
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
      }

      // Première passe : amorçage sans envoi de message.
      if (!conf.primed) {
        const rows = currentMembers.map((m) => ({ guild_id: guildId, member_id: m.id, username: m.username, global_name: m.global_name }));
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
            mention: `<@${id}>`, id,
            server: conf.guild_name || guildId,
            count: String(totalMembers),
          };
          const payload: any = { allowed_mentions: { users: [id] } };
          if (conf.join_content) payload.content = substituteTemplate(conf.join_content, vars);
          if ((conf.join_embeds || []).length) payload.embeds = substituteEmbeds(conf.join_embeds, vars);
          if ((conf.join_components || []).length) payload.components = conf.join_components;
          await postMemberEvent(token, guildId, id, "join", conf.join_channel_id, payload);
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
          const payload: any = { allowed_mentions: { parse: [] } };
          if (conf.leave_content) payload.content = substituteTemplate(conf.leave_content, vars);
          if ((conf.leave_embeds || []).length) payload.embeds = substituteEmbeds(conf.leave_embeds, vars);
          if ((conf.leave_components || []).length) payload.components = conf.leave_components;
          await postMemberEvent(token, guildId, id, "leave", conf.leave_channel_id, payload);
        }
      }

      if (joined.length) {
        const rows = joined.map((id) => {
          const m = memberMeta.get(id);
          return { guild_id: guildId, member_id: id, username: m?.username ?? null, global_name: m?.global_name ?? null };
        });
        for (let i = 0; i < rows.length; i += 1000) {
          await supabase.from("discord_member_snapshot").upsert(rows.slice(i, i + 1000), { onConflict: "guild_id,member_id" });
        }
      }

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

      for (let i = 0; i < left.length; i += 200) {
        await supabase.from("discord_member_snapshot")
          .delete()
          .eq("guild_id", guildId)
          .in("member_id", left.slice(i, i + 200));
      }

      await supabase.from("discord_member_events_config").update({
        last_polled_at: new Date().toISOString(),
        last_error: null,
        guild_name: conf.guild_name,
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
  return { ok: true, processed: results.length, results };
}

/* -------------------------------------------------------- auto-modération */

const MAX_CHANNELS_PER_GUILD = 80;
const MAX_MESSAGES_PER_CHANNEL = 25;
const RECENT_WINDOW_MS = 10 * 60 * 1000;

function discordSnowflakeTime(id: string): number {
  try { return Number((BigInt(id) >> 22n) + 1420070400000n); } catch { return 0; }
}

function normalizeForMatch(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("fr-FR");
}

// Audit F13 : plus d'expression régulière « .* » construite à partir des mots (une suite de jokers
// bloquait le serveur sur un message piégé). Un mot avec * se cherche morceau par morceau (indexOf,
// temps linéaire) ; un mot sans * garde la recherche « mot entier ».
const MAX_MATCH_CONTENT = 4000;

function wordBoundaryRegExp(word: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, "iu");
}

/** Position [début, fin) du mot (avec jokers *) dans le texte déjà normalisé, ou null. */
export function wildcardSpan(text: string, pattern: string): [number, number] | null {
  const normalized = normalizeForMatch(pattern.trim());
  if (!normalized) return null;
  if (!normalized.includes("*")) {
    const m = wordBoundaryRegExp(normalized).exec(text);
    if (!m) return null;
    const start = m.index + m[1]!.length;
    return [start, start + normalized.length];
  }
  const pieces = normalized.split("*").filter(Boolean);
  if (pieces.length === 0) return null;
  let from = 0;
  let start = -1;
  for (const p of pieces) {
    const i = text.indexOf(p, from);
    if (i < 0) return null;
    if (start < 0) start = i;
    from = i + p.length;
  }
  return [start, from];
}

export function findMatchedWord(content: string, words: string[]): string | null {
  const normalized = normalizeForMatch(String(content || "").slice(0, MAX_MATCH_CONTENT));
  for (const word of words) {
    if (wildcardSpan(normalized, word)) return word;
  }
  return null;
}

function censorContent(content: string, matched: string): string {
  // Même normalisation que la détection (NFKC + minuscules) : un mot détecté est toujours masqué.
  const original = String(content || "").slice(0, MAX_MATCH_CONTENT);
  const normalized = normalizeForMatch(original);
  const span = wildcardSpan(normalized, matched);
  if (!span) return original;
  const [a, b] = span;
  // Longueurs identiques : on masque le texte d'origine ; sinon le texte normalisé.
  const base = normalized.length === original.length ? original : normalized;
  return base.slice(0, a) + "•".repeat(Math.max(3, b - a)) + base.slice(b);
}

const URL_RX = /(https?:\/\/[^\s<>"']+|discord\.gg\/[^\s<>"']+|[a-z0-9-]+\.[a-z]{2,}(?:\/[^\s<>"']*)?)/gi;

function extractUrls(content: string): string[] {
  const out: string[] = [];
  for (const m of String(content || "").matchAll(URL_RX)) {
    const u = m[0];
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}

function isUrlAllowed(url: string, allowed: string[]): boolean {
  const lower = url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
  for (const entry of allowed) {
    const e = entry.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
    if (e && lower.startsWith(e)) return true;
  }
  return false;
}

export function findDisallowedUrl(content: string, allowed: string[]): string | null {
  for (const u of extractUrls(content)) {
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
  for (const m of String(content || "").matchAll(INVITE_RX)) {
    const code = m[1];
    if (!code || seen.has(code.toLowerCase())) continue;
    seen.add(code.toLowerCase());
    out.push({ code, raw: m[0] });
  }
  return out;
}

async function findDisallowedInvite(
  content: string, filter: any, token: string, inviteResolveCache: Map<string, string | null>,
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

type ModKind = "word" | "link" | "invite" | "spam" | "mention";

async function sendModerationLog(token: string, filter: any, channel: any, message: any, matched: string, actions: string[], kind: ModKind = "word") {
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
  if (!res.ok) console.warn("[automod] moderation log send failed", { guild_id: filter.guild_id, status: res.status });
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
  const patched = await discordFetch(`/guilds/${guildId}/auto-moderation/rules/${ruleId}`, token, {
    method: "PATCH",
    body: JSON.stringify({
      actions: [...actions.filter((a: any) => Number(a?.type) !== 2), { type: 2, metadata: { channel_id: alertChannelId } }],
    }),
  });
  if (!patched.ok) console.warn("[automod] alert action sync failed", { guild_id: guildId, rule_id: ruleId, status: patched.status });
  return patched.ok;
}

async function applyMute(token: string, guildId: string, userId: string, seconds: number, matched: string) {
  const until = new Date(Date.now() + seconds * 1000).toISOString();
  const res = await discordFetch(`/guilds/${guildId}/members/${userId}`, token, {
    method: "PATCH",
    body: JSON.stringify({ communication_disabled_until: until }),
    headers: { "X-Audit-Log-Reason": encodeURIComponent(`Auto-Mod (mute): ${matched}`) },
  });
  return res.ok;
}

async function applyKick(token: string, guildId: string, userId: string, matched: string) {
  const res = await discordFetch(`/guilds/${guildId}/members/${userId}`, token, {
    method: "DELETE",
    headers: { "X-Audit-Log-Reason": encodeURIComponent(`Auto-Mod (kick): ${matched}`) },
  });
  return res.ok;
}

async function applyBan(token: string, guildId: string, userId: string, seconds: number, matched: string) {
  const res = await discordFetch(`/guilds/${guildId}/bans/${userId}`, token, {
    method: "PUT",
    body: JSON.stringify({ delete_message_seconds: 0 }),
    headers: { "X-Audit-Log-Reason": encodeURIComponent(`Auto-Mod (ban): ${matched}`) },
  });
  if (!res.ok) return false;
  if (seconds > 0) {
    await db().from("discord_pending_unbans").upsert(
      { guild_id: guildId, user_id: userId, unban_at: new Date(Date.now() + seconds * 1000).toISOString(), reason: matched },
      { onConflict: "guild_id,user_id" },
    );
  } else {
    await db().from("discord_pending_unbans").delete().eq("guild_id", guildId).eq("user_id", userId);
  }
  return true;
}

async function processPendingUnbans(token: string) {
  const { data: due } = await db()
    .from("discord_pending_unbans")
    .select("*")
    .lte("unban_at", new Date().toISOString())
    .limit(50);
  let unbanned = 0;
  for (const row of due || []) {
    const res = await discordFetch(`/guilds/${row.guild_id}/bans/${row.user_id}`, token, {
      method: "DELETE",
      headers: { "X-Audit-Log-Reason": encodeURIComponent("Auto-Mod : fin du bannissement temporaire") },
    });
    if (res.ok || res.status === 404) {
      await db().from("discord_pending_unbans").delete().eq("id", row.id);
      unbanned++;
    }
  }
  return unbanned;
}

// Filtres gardés 60 s en mémoire : évite de relire 5 tables à chaque passage.
let filtersCache: { at: number; value: any[] } | null = null;

async function loadFiltersCached(): Promise<any[]> {
  if (filtersCache && Date.now() - filtersCache.at < 60_000) return filtersCache.value;
  const supabase = db();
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

type ScanState = {
  seenMessageIds: Set<string>;
  channelCache: Map<string, any[]>;
  ensuredRules: Set<string>;
  inviteResolveCache: Map<string, string | null>;
  spamSanctioned: Set<string>;
};

type Job = {
  kind: "word" | "link" | "invite" | "mention";
  filter: any;
  match: (content: string, message: any) => Promise<string | null> | string | null;
};

async function sanction(token: string, guildId: string, userId: string, cfg: any, matched: string, actions: string[]) {
  if (cfg.timeout_enabled && Number(cfg.timeout_seconds) > 0) {
    const muted = await applyMute(token, guildId, userId, Number(cfg.timeout_seconds), matched);
    actions.push(muted ? `Mute ${formatDuration(Number(cfg.timeout_seconds))}` : "Mute échoué");
  }
  if (cfg.ban_enabled) {
    const banned = await applyBan(token, guildId, userId, Number(cfg.ban_seconds) || 0, matched);
    actions.push(banned ? `Ban ${formatDuration(Number(cfg.ban_seconds) || 0)}` : "Ban échoué");
  } else if (cfg.kick_enabled) {
    const kicked = await applyKick(token, guildId, userId, matched);
    actions.push(kicked ? "Kick effectué" : "Kick échoué");
  }
}

async function runScan(token: string, state: ScanState) {
  const [wordsRes, linksRes, invitesRes, spamRes, mentionsRes] = await loadFiltersCached();
  const jobs: Job[] = [];
  for (const f of wordsRes.data || []) {
    const words = Array.isArray(f.words) ? f.words.filter(Boolean) : [];
    if (words.length) jobs.push({ kind: "word", filter: f, match: (c) => findMatchedWord(c, words) });
  }
  for (const f of linksRes.data || []) {
    const allowed = Array.isArray(f.allowed_links) ? f.allowed_links.filter(Boolean) : [];
    jobs.push({ kind: "link", filter: f, match: (c) => findDisallowedUrl(c, allowed) });
  }
  for (const f of invitesRes.data || []) {
    jobs.push({ kind: "invite", filter: f, match: (c) => findDisallowedInvite(c, f, token, state.inviteResolveCache) });
  }
  for (const f of mentionsRes.data || []) {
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
        for (const rid of (Array.isArray(message?.mention_roles) ? message.mention_roles.map(String) : [])) {
          if (blockedRoles.has(rid)) return `<@&${rid}>`;
        }
        return null;
      },
    });
  }

  const spamByGuild = new Map<string, any>();
  for (const f of spamRes.data || []) spamByGuild.set(String(f.guild_id), f);
  const byGuild = new Map<string, Job[]>();
  for (const j of jobs) {
    const gid = String(j.filter.guild_id);
    byGuild.set(gid, [...(byGuild.get(gid) || []), j]);
  }
  for (const gid of spamByGuild.keys()) if (!byGuild.has(gid)) byGuild.set(gid, []);

  const results: any[] = [];
  for (const [guildId, guildJobs] of byGuild.entries()) {
    let checked = 0, deleted = 0, logged = 0, errors = 0, spamHits = 0;
    const spamCfg = spamByGuild.get(guildId);

    for (const j of guildJobs) {
      const ruleKey = `${guildId}:${j.kind}:${j.filter.discord_rule_id || "no-rule"}:${j.filter.alert_channel_id || "no-alert"}`;
      if (!state.ensuredRules.has(ruleKey)) {
        await ensureDiscordAlertAction(token, j.filter);
        state.ensuredRules.add(ruleKey);
      }
    }

    let allChannels = state.channelCache.get(guildId);
    if (!allChannels) {
      const channelsRes = await discordFetch(`/guilds/${guildId}/channels`, token);
      if (!channelsRes.ok || !Array.isArray(channelsRes.body)) {
        results.push({ guild_id: guildId, error: `channels_${channelsRes.status}` });
        continue;
      }
      allChannels = channelsRes.body as any[];
      state.channelCache.set(guildId, allChannels);
    }
    const channels = allChannels
      .filter((c: any) => [0, 5, 10, 11, 12, 15].includes(Number(c.type)))
      .slice(0, MAX_CHANNELS_PER_GUILD);

    const spamCollector = new Map<string, { ts: number; messageId: string; channel: any; message: any }[]>();
    const spamIgnoredChannels = new Set<string>((spamCfg?.ignored_channel_ids || []).map(String));
    const spamIgnoredRoles = new Set<string>((spamCfg?.ignored_role_ids || []).map(String));
    const allIgnoredRoles = new Set<string>(spamIgnoredRoles);
    for (const j of guildJobs) for (const rid of j.filter.ignored_role_ids || []) allIgnoredRoles.add(String(rid));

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
        // L'API des messages n'inclut presque jamais `member` : on le lit si des rôles sont exemptés.
        if (memberRoles.length === 0 && allIgnoredRoles.size > 0 && userId) {
          memberRoles = await fetchMemberRoles(userId);
        }

        if (spamApplies && userId && !memberRoles.some((r) => spamIgnoredRoles.has(r))) {
          const arr = spamCollector.get(userId) || [];
          arr.push({ ts: msgTs, messageId, channel, message });
          spamCollector.set(userId, arr);
        }

        let messageDeleted = false;
        for (const job of applicableJobs) {
          const seenKey = `${job.kind}:${messageId}`;
          if (state.seenMessageIds.has(seenKey)) continue;
          const ignoredRoles = new Set((job.filter.ignored_role_ids || []).map(String));
          if (ignoredRoles.size > 0 && memberRoles.some((roleId) => ignoredRoles.has(roleId))) continue;
          const matched = await job.match(String(message.content || ""), message);
          if (!matched) continue;
          state.seenMessageIds.add(seenKey);

          const actions: string[] = [];
          const del = await discordFetch(`/channels/${channel.id}/messages/${messageId}`, token, {
            method: "DELETE",
            headers: { "X-Audit-Log-Reason": encodeURIComponent(`Auto-Mod (${job.kind}): ${matched}`) },
          });
          if (del.ok) { deleted++; actions.push("Message supprimé"); messageDeleted = true; }
          else if (del.status === 404) { deleted++; actions.push("Message déjà supprimé ou bloqué par Discord"); messageDeleted = true; }
          else { actions.push(`Suppression échouée (${del.status})`); errors++; }

          if (userId) {
            try {
              await sanction(token, guildId, userId, job.filter, matched, actions);
            } catch (e) {
              errors++;
              console.warn("[automod] sanction failed", { guild_id: guildId, error: (e as Error).message });
            }
          }
          if (await sendModerationLog(token, job.filter, channel, message, matched, actions.length ? actions : ["Détection effectuée"], job.kind)) logged++;
          break;
        }

        if (messageDeleted && spamApplies) {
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
        const sanctionKey = `spam:${guildId}:${userId}:${recent[0]!.messageId}`;
        if (state.spamSanctioned.has(sanctionKey)) continue;
        state.spamSanctioned.add(sanctionKey);
        spamHits++;
        const matched = `${recent.length} msg / ${spamCfg.interval_seconds}s`;
        const actions: string[] = [];
        if (spamCfg.delete_messages !== false) {
          let delOk = 0;
          for (const it of recent) {
            const del = await discordFetch(`/channels/${it.channel.id}/messages/${it.messageId}`, token, {
              method: "DELETE",
              headers: { "X-Audit-Log-Reason": encodeURIComponent(`Auto-Mod (spam): ${matched}`) },
            });
            if (del.ok || del.status === 404) { deleted++; delOk++; } else errors++;
          }
          actions.push(`${delOk} messages supprimés`);
        }
        try {
          await sanction(token, guildId, userId, spamCfg, matched, actions);
        } catch (e) {
          errors++;
          console.warn("[automod] spam sanction failed", { guild_id: guildId, error: (e as Error).message });
        }
        const lastMsg = recent[0]!;
        if (await sendModerationLog(token, spamCfg, lastMsg.channel, lastMsg.message, matched, actions.length ? actions : ["Détection effectuée"], "spam")) logged++;
      }
    }

    results.push({ guild_id: guildId, channels: channels.length, jobs: guildJobs.length, checked, deleted, logged, errors, spam_hits: spamHits });
  }
  return results;
}

/**
 * Surveillance quasi temps réel : la tâche est lancée chaque minute et scanne
 * en boucle pendant `loopSeconds` (un passage toutes les 5 s).
 */
export async function runDiscordAutomodScan(loopSeconds = 40) {
  const supabase = db();
  const [filters, pendingUnbans] = await Promise.all([
    loadFiltersCached(),
    supabase.from("discord_pending_unbans").select("id", { count: "exact", head: true })
      .lte("unban_at", new Date().toISOString())
      .then((r: any) => Number(r.count || 0)),
  ]);
  const activeFilters = filters.reduce((n: number, r: any) => n + ((r?.data as any[])?.length || 0), 0);
  if (activeFilters + pendingUnbans === 0) return { ok: true, skipped: "no_active_filters" };

  // Anti-chevauchement : une seule surveillance à la fois (bail auto-expirant).
  const { data: claimed } = await supabase.rpc("automation_lease_claim", { p_name: "discord-automod-scan", p_seconds: 70 });
  if (claimed !== true) return { ok: true, skipped: "already_running" };

  try {
    const token = await loadBotToken();
    if (!token) return { ok: true, skipped: "no_bot" };

    const intervalMs = 5000;
    const deadline = Date.now() + Math.max(0, Math.min(55, loopSeconds)) * 1000;
    const state: ScanState = {
      seenMessageIds: new Set(),
      channelCache: new Map(),
      ensuredRules: new Set(),
      inviteResolveCache: new Map(),
      spamSanctioned: new Set(),
    };
    const runs: any[] = [];
    do {
      runs.push({ at: new Date().toISOString(), results: await runScan(token, state) });
      if (!loopSeconds || Date.now() + intervalMs > deadline) break;
      await delay(intervalMs);
    } while (Date.now() < deadline);

    const unbanned = await processPendingUnbans(token);
    const totals = runs.flatMap((run) => run.results).reduce((acc, row) => {
      acc.processed += 1;
      acc.checked += Number(row.checked || 0);
      acc.deleted += Number(row.deleted || 0);
      acc.logged += Number(row.logged || 0);
      acc.errors += Number(row.errors || 0);
      return acc;
    }, { processed: 0, checked: 0, deleted: 0, logged: 0, errors: 0 });
    return { ok: true, runs: runs.length, totals, unbanned };
  } finally {
    await supabase.rpc("automation_lease_release", { p_name: "discord-automod-scan" }).then(() => {}, () => {});
  }
}

/* ------------------------------------------------ purge médias du tchat */

const CHAT_MEDIA_RETENTION_DAYS = 90;
const PURGE_BATCH = 200;

export function chatImagePath(publicUrl: string): string | null {
  const marker = "/chat-images/";
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(publicUrl.slice(idx + marker.length).split("?")[0]!);
}

/** Déchiffre une URL de média : format "iv:ct" ou ancien format compact base64(iv || ct). */
async function decryptMediaUrl(encrypted: string): Promise<string | null> {
  if (!encrypted) return null;
  try {
    const { decryptAES, getAESKey } = await import("@/lib/crypto/aes.server");
    if (encrypted.includes(":")) {
      const plain = await decryptAES(encrypted);
      return plain && plain !== encrypted ? plain : null;
    }
    const raw = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
    const dec = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: raw.slice(0, 12) },
      await getAESKey(),
      raw.slice(12),
    );
    return new TextDecoder().decode(dec);
  } catch {
    return null;
  }
}

/** Supprime les images et messages vocaux du tchat de plus de 90 jours (fichiers + messages). */
export async function purgeOldChatMedia(retentionDays = CHAT_MEDIA_RETENTION_DAYS) {
  const supabase = db();
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  let deletedRows = 0;
  let deletedFiles = 0;
  for (let guard = 0; guard < 500; guard++) {
    const { data, error } = await supabase
      .from("group_messages")
      .select("id, encrypted_content, message_type")
      .in("message_type", ["image", "voice"])
      .lt("created_at", cutoff)
      .limit(PURGE_BATCH);
    if (error) throw error;
    if (!data || data.length === 0) break;

    const paths: string[] = [];
    const ids: string[] = [];
    for (const row of data) {
      ids.push(row.id);
      const url = await decryptMediaUrl(String(row.encrypted_content || ""));
      const path = url ? chatImagePath(url) : null;
      if (path) paths.push(path);
    }
    if (paths.length > 0) {
      const { data: removed } = await supabase.storage.from("chat-images").remove(paths);
      deletedFiles += removed?.length || 0;
    }
    const { error: delError } = await supabase.from("group_messages").delete().in("id", ids);
    if (delError) throw delError;
    deletedRows += ids.length;
    if (data.length < PURGE_BATCH) break;
  }
  return { ok: true, cutoff, deleted_rows: deletedRows, deleted_files: deletedFiles };
}
