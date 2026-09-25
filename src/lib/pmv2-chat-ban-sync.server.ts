// Server-only. 4.97.0 — Synchro des bannissements boutique vers canaux/groupes Telegram.
const MAX_CALLS = 100;
const NO_RIGHT = "Le bot principal n'a pas la permission de bannir des membres dans ce canal.";

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

async function botToken(s: any): Promise<string | null> {
  const { data } = await s.from("telegram_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
  if (!data?.bot_token_encrypted) return null;
  const { decryptTelegramValue } = await import("@/lib/server/telegram-verify.server");
  return (await decryptTelegramValue(String(data.bot_token_encrypted))) || null;
}

class RateLimited extends Error {}

async function tg(token: string, method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await res.json().catch(() => ({}))) as any;
  if (res.status === 429 || j?.error_code === 429) {
    const wait = Math.min(30, Number(j?.parameters?.retry_after) || 5);
    await new Promise((r) => setTimeout(r, wait * 1000));
    throw new RateLimited("Limite Telegram atteinte, reprise au prochain passage.");
  }
  return j as { ok: boolean; result?: any; description?: string };
}

function nextRun(): string {
  const d = new Date(); d.setUTCSeconds(0, 0); d.setUTCHours(d.getUTCHours() + 1); return d.toISOString();
}

async function chatType(token: string, chatId: string): Promise<string | null> {
  const c = await tg(token, "getChat", { chat_id: chatId });
  return c.ok ? String(c.result?.type ?? "") || null : null;
}

async function checkRights(token: string, chatId: string, type?: string | null): Promise<boolean> {
  const me = await tg(token, "getMe", {});
  if (!me.ok) return false;
  const m = await tg(token, "getChatMember", { chat_id: chatId, user_id: me.result.id });
  if (!m.ok) return false;
  const r = m.result ?? {};
  if (r.status === "creator") return true;
  if (r.status !== "administrator") return false;
  if (r.can_restrict_members === true) return true;
  // 4.98.4 — canaux : can_restrict_members parfois absent de la réponse.
  if (type === "channel" && r.can_restrict_members === undefined && r.can_manage_chat === true
    && (r.can_post_messages !== undefined || r.can_edit_messages !== undefined)) return true;
  return false;
}

const NOT_MEMBER = /user not found|PARTICIPANT_ID_INVALID|USER_NOT_PARTICIPANT|member not found/i;

async function shopBanned(s: any): Promise<Set<string>> {
  const now = Date.now();
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await s.from("telegram_interactions")
      .select("chat_id, ban_until").eq("is_banned", true).range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      if (r.ban_until && new Date(r.ban_until).getTime() <= now) continue;
      if (r.chat_id != null && Number(r.chat_id) > 0) out.add(String(r.chat_id));
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function setBan(s: any, chatId: string, tid: string, patch: Record<string, unknown>) {
  await s.from("pmv2_chat_ban_sync_bans").upsert(
    { chat_id: chatId, telegram_id: tid, updated_at: new Date().toISOString(), ...patch },
    { onConflict: "chat_id,telegram_id" },
  );
}

async function syncChat(s: any, token: string, chatId: string) {
  let calls = 0;
  let lastError: string | null = null;
  let canRestrict: boolean | null = null;
  try {
    const type = await chatType(token, chatId); calls++;
    const isChannel = type === "channel";
    canRestrict = await checkRights(token, chatId, type); calls += 2;
    if (!canRestrict) { lastError = NO_RIGHT; return; }
    const banned = await shopBanned(s);
    const { data: rows } = await s.from("pmv2_chat_ban_sync_bans").select("telegram_id, state").eq("chat_id", chatId);
    const map = new Map<string, string>((rows ?? []).map((r: any) => [String(r.telegram_id), String(r.state)]));
    for (const tid of banned) {
      if (calls >= MAX_CALLS) break;
      const st = map.get(tid);
      if (st === "applied" || st === "preexisting") continue;
      if (!isChannel) {
        const m = await tg(token, "getChatMember", { chat_id: chatId, user_id: Number(tid) }); calls++;
        if (m.ok && m.result?.status === "kicked") { await setBan(s, chatId, tid, { state: "preexisting", last_error: null }); continue; }
      }
      const b = await tg(token, "banChatMember", { chat_id: chatId, user_id: Number(tid), revoke_messages: isChannel }); calls++;
      const desc = String(b.description ?? "");
      if (b.ok || NOT_MEMBER.test(desc)) await setBan(s, chatId, tid, { state: "applied", last_error: null });
      else await setBan(s, chatId, tid, { state: "failed", last_error: desc.slice(0, 300) || "error" });
    }
    for (const [tid, st] of map) {
      if (calls >= MAX_CALLS) break;
      if (st !== "applied" || banned.has(tid)) continue;
      const u = await tg(token, "unbanChatMember", { chat_id: chatId, user_id: Number(tid), only_if_banned: true }); calls++;
      if (u.ok) await setBan(s, chatId, tid, { state: "removed", last_error: null });
      else await setBan(s, chatId, tid, { last_error: String(u.description ?? "error").slice(0, 300) });
    }
  } catch (e) {
    lastError = e instanceof Error ? e.message.slice(0, 300) : "error";
  } finally {
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { last_synced_at: now, next_run_at: nextRun(), last_error: lastError, updated_at: now };
    if (canRestrict !== null) patch["can_restrict"] = canRestrict;
    await s.from("pmv2_chat_ban_sync").update(patch).eq("chat_id", chatId);
  }
}

export async function runChatBanSync(onlyChat?: string | null) {
  const s = await db();
  const token = await botToken(s);
  if (!token) return { ok: false, error: "no_bot_token" };
  let q = s.from("pmv2_chat_ban_sync").select("chat_id").eq("enabled", true);
  if (onlyChat) q = q.eq("chat_id", onlyChat);
  const { data } = await q;
  const done: string[] = [];
  for (const r of data ?? []) {
    const chatId = String(r.chat_id);
    const { data: claimed } = await s.rpc("pmv2_chat_ban_claim", { p_chat_id: chatId, p_lease: 120 });
    if (!claimed) continue;
    try { await syncChat(s, token, chatId); done.push(chatId); }
    finally { await s.rpc("pmv2_chat_ban_release", { p_chat_id: chatId }); }
  }
  return { ok: true, chats: done };
}

export async function chatBanState(chatId: string) {
  const s = await db();
  const { data: row } = await s.from("pmv2_chat_ban_sync").select("*").eq("chat_id", chatId).maybeSingle();
  let canRestrict: boolean | null = row?.can_restrict ?? null;
  let type: string | null = null;
  try {
    const token = await botToken(s);
    if (token) type = await chatType(token, chatId);
  } catch { /* best-effort */ }
  if (canRestrict === null || (canRestrict === false && type === "channel")) {
    try {
      const token = await botToken(s);
      if (token) {
        canRestrict = await checkRights(token, chatId, type);
        if (row) await s.from("pmv2_chat_ban_sync").update({ can_restrict: canRestrict }).eq("chat_id", chatId);
      }
    } catch { /* best-effort */ }
  }
  const count = async (state: string) => {
    const { count } = await s.from("pmv2_chat_ban_sync_bans").select("id", { count: "exact", head: true })
      .eq("chat_id", chatId).eq("state", state);
    return count ?? 0;
  };
  return {
    chat: {
      chat_id: chatId,
      chat_type: type,
      enabled: Boolean(row?.enabled),
      can_restrict: canRestrict,
      last_synced_at: row?.last_synced_at ?? null,
      next_run_at: row?.next_run_at ?? null,
      applied: await count("applied"),
      pending: await count("pending"),
      failed: await count("failed"),
      last_error: canRestrict === false ? NO_RIGHT : row?.last_error ?? null,
    },
  };
}

/** Déclenche la route en arrière-plan, sans attendre ; erreurs ignorées. */
export function wakeChatBanSync(host: string | null, chatId?: string | null) {
  const key = process.env["LICENSE_API_KEY"];
  if (!host || !key) { void runChatBanSync(chatId).catch(() => {}); return; }
  void fetch("https://" + host + "/api/public/pmv2-chat-ban-sync", {
    method: "POST", headers: { "x-api-key": key, "content-type": "application/json" },
    body: JSON.stringify(chatId ? { chat_id: chatId } : {}),
  }).catch(() => {});
}
