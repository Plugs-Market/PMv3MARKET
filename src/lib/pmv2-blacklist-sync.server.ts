// Server-only. 4.96.0 — Synchro liste noire PMv2 TOOLS exécutée par la boutique.
export const BLACKLIST_REASON = "Liste noire PMv2 TOOLS";
const MAX_OPS = 200;

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

export async function blacklistState() {
  const s = await db();
  const { data: st } = await s.from("pmv2_blacklist_sync_state").select("*").eq("id", true).maybeSingle();
  const counts: Record<string, number> = { applied: 0, preexisting: 0, pending: 0, removed: 0, shop_managed: 0, shop_unbanned: 0 };
  for (const state of Object.keys(counts)) {
    const { count } = await s.from("pmv2_blacklist_sync_bans").select("id", { count: "exact", head: true }).eq("state", state);
    counts[state] = count ?? 0;
  }
  return {
    enabled: Boolean(st?.enabled),
    last_synced_at: st?.last_synced_at ?? null,
    next_run_at: st?.next_run_at ?? null,
    feed_version: st?.feed_version ?? null,
    last_error: st?.last_error ?? null,
    ...counts,
  };
}

function nextHourRun(host: string | null): string {
  let h = 0;
  for (const c of host ?? "") h = (h * 31 + c.charCodeAt(0)) | 0;
  const d = new Date();
  d.setUTCSeconds(0, 0);
  d.setUTCMinutes(Math.abs(h) % 60);
  if (d.getTime() <= Date.now()) d.setUTCHours(d.getUTCHours() + 1);
  return d.toISOString();
}

async function setBan(s: any, key: string, patch: Record<string, unknown>) {
  await s.from("pmv2_blacklist_sync_bans")
    .upsert({ telegram_id: key, updated_at: new Date().toISOString(), ...patch }, { onConflict: "telegram_id" });
}

async function addBan(s: any, key: string) {
  const chatId = Number(key);
  try {
    if (!Number.isFinite(chatId) || chatId === 0) throw new Error("invalid_chat_id");
    const { data: row, error } = await s.from("telegram_interactions")
      .select("id, is_banned").eq("chat_id", chatId).limit(1).maybeSingle();
    if (error) throw new Error(error.message);
    const now = new Date().toISOString();
    if (row?.is_banned) return setBan(s, key, { state: "preexisting", last_error: null });
    if (row) {
      const { error: e } = await s.from("telegram_interactions")
        .update({ is_banned: true, ban_reason: BLACKLIST_REASON, banned_at: now, ban_until: null }).eq("id", row.id);
      if (e) throw new Error(e.message);
    } else {
      const { error: e } = await s.from("telegram_interactions").insert({
        chat_id: chatId, is_banned: true, ban_reason: BLACKLIST_REASON, banned_at: now,
        first_seen_at: now, last_seen_at: now, message_count: 0,
      });
      if (e) throw new Error(e.message);
    }
    await setBan(s, key, { state: "applied", applied_at: now, removed_at: null, last_error: null });
  } catch (e) {
    await setBan(s, key, { state: "pending", last_error: e instanceof Error ? e.message.slice(0, 300) : "error" });
  }
}

async function removeBan(s: any, key: string) {
  const { data: row } = await s.from("telegram_interactions")
    .select("id, is_banned, ban_reason").eq("chat_id", Number(key)).limit(1).maybeSingle();
  if (!row || !row.is_banned) return setBan(s, key, { state: "shop_unbanned" });
  if (row.ban_reason !== BLACKLIST_REASON) return setBan(s, key, { state: "shop_managed" });
  const { error } = await s.from("telegram_interactions")
    .update({ is_banned: false, ban_reason: null, banned_at: null, ban_until: null }).eq("id", row.id);
  if (error) return setBan(s, key, { last_error: error.message.slice(0, 300) });
  await setBan(s, key, { state: "removed", removed_at: new Date().toISOString(), last_error: null });
}

export async function runBlacklistSync(): Promise<Record<string, unknown>> {
  const s = await db();
  const { data: st } = await s.from("pmv2_blacklist_sync_state").select("*").eq("id", true).maybeSingle();
  if (!st?.enabled) return { skipped: "disabled" };
  const { data: claimed } = await s.rpc("pmv2_blacklist_claim", { p_lease: 120 });
  if (!claimed) return { skipped: "locked" };
  let ops = 0;
  let lastError: string | null = null;
  let feedVersion: string | null = st.feed_version ?? null;
  try {
    const { licensePanelUrl } = await import("@/lib/license.server");
    const key = process.env["LICENSE_API_KEY"] ?? "";
    const headers: Record<string, string> = { authorization: "Bearer " + key };
    if (feedVersion) headers["if-none-match"] = feedVersion;
    const res = await fetch(licensePanelUrl() + "/api/public/pmv2-bot/blacklist/feed", {
      headers, signal: AbortSignal.timeout(20_000),
    });
    const { data: tracked } = await s.from("pmv2_blacklist_sync_bans").select("telegram_id, state");
    const map = new Map<string, string>((tracked ?? []).map((r: any) => [String(r.telegram_id), String(r.state)]));
    if (res.status === 304) {
      for (const [id, state] of map) {
        if (ops >= MAX_OPS) break;
        if (state === "pending") { await addBan(s, id); ops++; }
      }
    } else if (res.ok) {
      const feed = (await res.json()) as { version?: string; accounts?: { telegram_id: string | number }[] };
      const inFeed = new Set((feed.accounts ?? []).map((a) => String(a.telegram_id).trim()).filter(Boolean));
      for (const id of inFeed) {
        if (ops >= MAX_OPS) break;
        const state = map.get(id);
        if (!state || state === "pending" || state === "removed") { await addBan(s, id); ops++; }
      }
      for (const [id, state] of map) {
        if (inFeed.has(id)) continue;
        if (state === "applied") { if (ops >= MAX_OPS) break; await removeBan(s, id); ops++; }
        else if (state !== "shop_unbanned" && state !== "shop_managed")
          await s.from("pmv2_blacklist_sync_bans").delete().eq("telegram_id", id);
      }
      if (ops < MAX_OPS) feedVersion = feed.version ?? res.headers.get("etag") ?? feedVersion;
    } else {
      lastError = "Flux liste noire indisponible (HTTP " + res.status + ")";
    }
  } catch (e) {
    lastError = e instanceof Error ? e.message.slice(0, 300) : "network_error";
  } finally {
    await s.from("pmv2_blacklist_sync_state").update({
      last_synced_at: new Date().toISOString(),
      next_run_at: nextHourRun(st.site_host ?? null),
      feed_version: feedVersion,
      last_error: lastError,
      updated_at: new Date().toISOString(),
    }).eq("id", true);
    await s.rpc("pmv2_blacklist_release");
  }
  return { ok: !lastError, ops, error: lastError };
}

/** Déclenche la route en arrière-plan, sans attendre. */
export function wakeBlacklistSync(host: string | null) {
  const key = process.env["LICENSE_API_KEY"];
  if (!host || !key) {
    void runBlacklistSync().catch(() => {});
    return;
  }
  void fetch("https://" + host + "/api/public/pmv2-blacklist-sync", {
    method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: "{}",
  }).catch(() => {});
}

/** Déban/ban manuel côté boutique : jamais rebanni ni levé par la synchro. */
export async function trackManualBan(chatId: unknown, banned: boolean, reason: string | null) {
  try {
    const key = String(chatId ?? "").trim();
    if (!/^-?\d{4,20}$/.test(key) || reason === BLACKLIST_REASON) return;
    const s = await db();
    const { data: row } = await s.from("pmv2_blacklist_sync_bans").select("state").eq("telegram_id", key).maybeSingle();
    if (!row) return;
    if (!banned && (row.state === "applied" || row.state === "preexisting"))
      await setBan(s, key, { state: "shop_unbanned" });
    else if (banned && row.state !== "shop_managed") await setBan(s, key, { state: "shop_managed" });
  } catch { /* best-effort */ }
}
