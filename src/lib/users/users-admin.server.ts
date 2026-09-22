/**
 * Gestion admin des utilisateurs, visiteurs, sessions et bannissements.
 * Portage fidèle de l'edge function `admin-users` vers TanStack Start
 * (mêmes actions, mêmes formes de réponse, même schéma de chiffrement legacy).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

const db = () => supabaseAdmin as any;

function getKeyMaterial(): string {
  const raw = process.env["AES_ENCRYPTION_KEY"];
  if (raw && raw.trim()) return raw.trim();
  const fallback = process.env["SUPABASE_SERVICE_ROLE_KEY"] || process.env["SUPABASE_URL"] || "app-fallback-secret";
  return `fallback:${fallback}`;
}

let cachedKey: CryptoKey | null = null;
async function getKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const keyBytes = new TextEncoder().encode(getKeyMaterial().slice(0, 32).padEnd(32, "0"));
  cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return cachedKey;
}

/** Déchiffre une valeur "IV+cipher" encodée en base64 (schéma historique). */
async function decryptAes(b64: string): Promise<string> {
  const key = await getKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12) }, key, combined.slice(12));
  return new TextDecoder().decode(plain);
}

async function safeDecrypt(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  try {
    return await decryptAes(value);
  } catch {
    return value;
  }
}

/** Relais interne vers le module Telegram admin pour la propagation des bans. */
async function callAdminTelegram(body: Record<string, unknown>) {
  const { handleAdminTelegram } = await import("@/lib/telegram-admin/telegram-admin.server");
  await handleAdminTelegram(body as any);
}

type Body = Record<string, any>;

async function fetchAllPages(build: () => any, pageSize = 1000): Promise<any[]> {
  const out: any[] = [];
  let from = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { data: page, error } = await build().range(from, from + pageSize - 1);
    if (error) throw error;
    if (!page || page.length === 0) break;
    out.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }
  return out;
}

/** Journalise un ajustement admin de solde ou de points (best effort). */
async function logAdjustment(
  supabase: any,
  userId: string,
  adminId: string | null,
  kind: "eur" | "points",
  delta: number,
  balanceAfter: number,
  reason: string | null = null,
) {
  if (!delta) return;
  try {
    await supabase.from("balance_adjustments").insert({
      user_id: userId,
      admin_id: adminId,
      kind,
      delta,
      balance_after: balanceAfter,
      reason,
    });
  } catch (e) {
    console.error("logAdjustment error:", e);
  }
}

export type MovementItem = {
  id: string;
  date: string;
  label: string;
  amount: number;
  status?: string | null;
  source: string;
};

/** Agrège les mouvements portefeuille (€) et points d'un utilisateur. */
async function buildUserMovements(supabase: any, userId: string) {
  const L = 200;
  const cryptoSources: { table: string; label: string }[] = [
    { table: "invoices", label: "Rechargement BTC" },
    { table: "eth_invoices", label: "Rechargement ETH" },
    { table: "ltc_invoices", label: "Rechargement LTC" },
    { table: "ton_invoices", label: "Rechargement TON" },
  ];

  const [cryptoRes, couponsRes, cashbackRes, ordersRes, earnRes, spendRes, cfgRes, betsRes, adjRes] = await Promise.all([
    Promise.all(
      cryptoSources.map(async (s) => {
        const { data } = await supabase
          .from(s.table)
          .select("id, amount_eur, status, created_at, confirmed_at, txid")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(L);
        return ((data || []) as any[]).map((r) => ({
          id: `${s.table}-${r.id}`,
          date: r.confirmed_at || r.created_at,
          label: s.label,
          amount: r.status === "confirmed" || r.status === "confirme" ? Number(r.amount_eur) || 0 : 0,
          status: r.status,
          source: s.table,
        }));
      }),
    ),
    supabase
      .from("recharge_coupons")
      .select("id, code, amount_eur, coupon_type, redeemed_at")
      .eq("redeemed_by", userId)
      .not("redeemed_at", "is", null)
      .order("redeemed_at", { ascending: false })
      .limit(L),
    supabase
      .from("referral_cashback_credits")
      .select("id, amount_eur, created_at")
      .eq("referrer_user_id", userId)
      .order("created_at", { ascending: false })
      .limit(L),
    supabase
      .from("orders")
      .select("id, total, status, payment_method, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(L),
    supabase
      .from("points_rewards_pending")
      .select("id, rule_key, points, created_at, claimed_at")
      .eq("user_id", userId)
      .not("claimed_at", "is", null)
      .order("claimed_at", { ascending: false })
      .limit(L),
    supabase
      .from("gift_redemptions")
      .select("id, product_name, variant_label, points_spent, status, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(L),
    supabase.from("points_rewards_config").select("rule_key, label"),
    supabase
      .from("rocket_bets")
      .select("id, amount_eur, payout_eur, cashout_multiplier, created_at, cashed_out_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(L),
    supabase
      .from("balance_adjustments")
      .select("id, kind, delta, balance_after, reason, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(L),
  ]);

  const wallet: MovementItem[] = [...cryptoRes.flat()];

  for (const r of (couponsRes as any).data || []) {
    wallet.push({
      id: `coupon-${r.id}`,
      date: r.redeemed_at,
      label: r.coupon_type === "welcome" ? `Coupon de bienvenue ${r.code}` : `Coupon de rechargement ${r.code}`,
      amount: Number(r.amount_eur) || 0,
      source: "recharge_coupons",
    });
  }

  for (const r of (cashbackRes as any).data || []) {
    wallet.push({
      id: `cashback-${r.id}`,
      date: r.created_at,
      label: "Cashback parrainage",
      amount: Number(r.amount_eur) || 0,
      source: "referral_cashback_credits",
    });
  }

  for (const r of (ordersRes as any).data || []) {
    const spent = r.status === "annulee" ? 0 : -(Number(r.total) || 0);
    wallet.push({
      id: `order-${r.id}`,
      date: r.created_at,
      label: `Commande${r.payment_method ? ` (${r.payment_method})` : ""}`,
      amount: spent,
      status: r.status,
      source: "orders",
    });
  }

  const points: MovementItem[] = [];
  const labels = new Map(((cfgRes as any).data || []).map((c: any) => [c.rule_key, c.label]));

  for (const r of (earnRes as any).data || []) {
    points.push({
      id: `earn-${r.id}`,
      date: r.claimed_at || r.created_at,
      label: (labels.get(r.rule_key) as string) || r.rule_key,
      amount: Number(r.points) || 0,
      source: "points_rewards_pending",
    });
  }

  for (const r of (spendRes as any).data || []) {
    points.push({
      id: `gift-${r.id}`,
      date: r.created_at,
      label: `Échange : ${(await safeDecrypt(r.product_name)) || "Cadeau"}${r.variant_label ? ` — ${r.variant_label}` : ""}`,
      amount: -(Number(r.points_spent) || 0),
      status: r.status,
      source: "gift_redemptions",
    });
  }

  for (const r of (betsRes as any).data || []) {
    points.push({
      id: `rocket-bet-${r.id}`,
      date: r.created_at,
      label: "Rocket — mise",
      amount: -(Number(r.amount_eur) || 0),
      source: "rocket_bets",
    });
    const payout = Number(r.payout_eur) || 0;
    if (payout > 0) {
      points.push({
        id: `rocket-win-${r.id}`,
        date: r.cashed_out_at || r.created_at,
        label: `Rocket — gain${r.cashout_multiplier ? ` ×${Number(r.cashout_multiplier).toFixed(2)}` : ""}`,
        amount: payout,
        source: "rocket_bets",
      });
    }
  }

  for (const r of (adjRes as any).data || []) {
    const item: MovementItem = {
      id: `adj-${r.id}`,
      date: r.created_at,
      label: r.reason || "Ajustement administrateur",
      amount: Number(r.delta) || 0,
      source: "balance_adjustments",
    };
    if (r.kind === "points") points.push(item);
    else wallet.push(item);
  }

  const sortDesc = (a: MovementItem, b: MovementItem) => new Date(b.date).getTime() - new Date(a.date).getTime();
  const { data: u } = await supabase.from("app_users").select("balance_eur, points_balance").eq("id", userId).maybeSingle();

  return {
    success: true,
    wallet: wallet.sort(sortDesc),
    points: points.sort(sortDesc),
    balance_eur: Number(u?.balance_eur ?? 0),
    points_balance: Number(u?.points_balance ?? 0),
  };
}



/** Accès direct aux mouvements (utilisé par le pont d'intégration PMv2 KEY). */
export async function handleAdminUsersMovements(userId: string) {
  return buildUserMovements(db(), userId);
}

export async function handleAdminUsers(body: Body) {
  const {
    action,
    target_user_id,
    target_chat_id,
    target_subject_key,
    new_grade,
    new_grades,
    new_balance,
    new_points,
    session_token,
    target_visitor_id,
    ban_reason,
    ban_until,
    visitor_uid: lookup_visitor_uid,
    fp_combined_hash: lookup_fp_combined_hash,
    device_hash: lookup_device_hash,
  } = body;

  const admin = await requireAdmin(session_token);
  const supabase = db();

  if (action === "get_stats") {
    const { count: totalUsers } = await supabase.from("app_users").select("*", { count: "exact", head: true });
    const { count: admins } = await supabase.from("app_users").select("*", { count: "exact", head: true }).eq("grade", "Admin");
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const { count: recentSignups } = await supabase.from("app_users").select("*", { count: "exact", head: true }).gte("created_at", sevenDaysAgo);
    const { count: telegramLinked } = await supabase.from("app_users").select("*", { count: "exact", head: true }).not("telegram_id", "is", null);
    return {
      success: true,
      stats: {
        totalUsers: totalUsers || 0,
        admins: admins || 0,
        members: (totalUsers || 0) - (admins || 0),
        recentSignups: recentSignups || 0,
        telegramLinked: telegramLinked || 0,
      },
    };
  }

  if (action === "list_users") {
    const { count: totalCount } = await supabase.from("app_users").select("*", { count: "exact", head: true });
    const users = await fetchAllPages(() =>
      supabase
        .from("app_users")
        .select(
          "id, username, grade, grades, telegram_id, created_at, balance_eur, points_balance, last_ip, last_ip_at, last_user_agent, is_banned, ban_reason, ban_until, banned_at",
        )
        .order("last_ip_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }),
    );

    const decryptedUsers = await Promise.all(
      users.map(async (u: any) => ({
        ...u,
        last_ip: u.last_ip ? await safeDecrypt(u.last_ip) : u.last_ip,
        last_user_agent: u.last_user_agent ? await safeDecrypt(u.last_user_agent) : u.last_user_agent,
      })),
    );

    const userIds = decryptedUsers.map((u: any) => u.id).filter(Boolean);
    if (userIds.length) {
      const { data: fpRows } = await supabase
        .from("user_session_history")
        .select("user_id, visitor_uid, fp_combined_hash, device_hash, last_seen_at")
        .in("user_id", userIds)
        .not("fp_combined_hash", "is", null)
        .order("last_seen_at", { ascending: false });
      const fpMap = new Map<string, { fp: string | null; uid: string | null; dev: string | null }>();
      for (const r of fpRows || []) {
        const uid = r.user_id as string;
        if (!uid || fpMap.has(uid)) continue;
        fpMap.set(uid, { fp: r.fp_combined_hash ?? null, uid: r.visitor_uid ?? null, dev: r.device_hash ?? null });
      }
      for (const u of decryptedUsers as any[]) {
        const m = fpMap.get(u.id);
        u.fp_combined_hash = m?.fp ?? null;
        u.visitor_uid = m?.uid ?? null;
        u.device_hash = m?.dev ?? null;
      }
    }

    return { success: true, users: decryptedUsers, totalCount: totalCount || 0 };
  }

  if (action === "list_banned_users") {
    const { count: totalCount } = await supabase
      .from("app_users")
      .select("*", { count: "exact", head: true })
      .eq("is_banned", true);
    const users = await fetchAllPages(() =>
      supabase
        .from("app_users")
        .select(
          "id, username, grade, grades, telegram_id, created_at, balance_eur, last_ip, last_ip_at, last_user_agent, banned_at, ban_until, ban_reason",
        )
        .eq("is_banned", true)
        .order("banned_at", { ascending: false }),
    );
    const decryptedUsers = await Promise.all(
      users.map(async (u: any) => ({
        ...u,
        last_ip: u.last_ip ? await safeDecrypt(u.last_ip) : u.last_ip,
        last_user_agent: u.last_user_agent ? await safeDecrypt(u.last_user_agent) : u.last_user_agent,
      })),
    );
    return { success: true, users: decryptedUsers, totalCount: totalCount || 0 };
  }

  if (action === "list_sessions") {
    if (!target_user_id && !target_chat_id && !target_subject_key) {
      return { error: "Paramètres manquants" };
    }
    let query = supabase
      .from("user_session_history")
      .select(
        "id, ip_encrypted, user_agent_encrypted, first_seen_at, last_seen_at, seen_count, user_id, telegram_chat_id, visitor_uid, fp_canvas_hash, fp_webgl_hash, fp_audio_hash, fp_combined_hash, device_hash",
      )
      .order("last_seen_at", { ascending: false })
      .limit(500);
    if (target_subject_key) query = query.eq("subject_key", String(target_subject_key));
    else if (target_user_id) query = query.eq("user_id", target_user_id);
    else if (target_chat_id) query = query.eq("telegram_chat_id", Number(target_chat_id));
    const { data: rows, error } = await query;
    if (error) throw error;

    const uniqUids = Array.from(new Set((rows || []).map((r: any) => r.visitor_uid).filter(Boolean))) as string[];
    const uniqFps = Array.from(new Set((rows || []).map((r: any) => r.fp_combined_hash).filter(Boolean))) as string[];
    const uniqDevs = Array.from(new Set((rows || []).map((r: any) => r.device_hash).filter(Boolean))) as string[];
    const uidShared = new Map<string, number>();
    const fpShared = new Map<string, number>();
    const devShared = new Map<string, number>();
    const computeShared = async (col: string, values: string[], target: Map<string, number>) => {
      if (values.length === 0) return;
      const { data: agg } = await supabase
        .from("user_session_history")
        .select(`${col}, subject_key, user_id, telegram_chat_id`)
        .in(col, values);
      const groups = new Map<string, Set<string>>();
      for (const r of agg || []) {
        const key = String((r as any)[col]);
        const subj = r.user_id ? `u:${r.user_id}` : r.telegram_chat_id ? `t:${r.telegram_chat_id}` : `s:${r.subject_key}`;
        if (!groups.has(key)) groups.set(key, new Set());
        groups.get(key)!.add(subj);
      }
      for (const [k, set] of groups) target.set(k, set.size);
    };
    await Promise.all([
      computeShared("visitor_uid", uniqUids, uidShared),
      computeShared("fp_combined_hash", uniqFps, fpShared),
      computeShared("device_hash", uniqDevs, devShared),
    ]);

    const sessions = await Promise.all(
      (rows || []).map(async (r: any) => ({
        id: r.id,
        ip: await safeDecrypt(r.ip_encrypted),
        user_agent: await safeDecrypt(r.user_agent_encrypted),
        first_seen_at: r.first_seen_at,
        last_seen_at: r.last_seen_at,
        seen_count: r.seen_count,
        visitor_uid: r.visitor_uid ?? null,
        fp_canvas_hash: r.fp_canvas_hash ?? null,
        fp_webgl_hash: r.fp_webgl_hash ?? null,
        fp_audio_hash: r.fp_audio_hash ?? null,
        fp_combined_hash: r.fp_combined_hash ?? null,
        device_hash: r.device_hash ?? null,
        shared_uid_count: r.visitor_uid ? uidShared.get(r.visitor_uid) || 1 : 0,
        shared_fp_count: r.fp_combined_hash ? fpShared.get(r.fp_combined_hash) || 1 : 0,
        shared_device_count: r.device_hash ? devShared.get(r.device_hash) || 1 : 0,
      })),
    );

    return { success: true, sessions };
  }

  if (action === "lookup_device") {
    const v_uid = typeof lookup_visitor_uid === "string" && lookup_visitor_uid.length > 0 ? lookup_visitor_uid : null;
    const v_fp = typeof lookup_fp_combined_hash === "string" && lookup_fp_combined_hash.length > 0 ? lookup_fp_combined_hash : null;
    const v_dev = typeof lookup_device_hash === "string" && lookup_device_hash.length > 0 ? lookup_device_hash : null;
    if (!v_uid && !v_fp && !v_dev) return { error: "Paramètres manquants" };

    const col = v_dev ? "device_hash" : v_uid ? "visitor_uid" : "fp_combined_hash";
    const val = (v_dev || v_uid || v_fp)!;
    const { data: fpRows, error } = await supabase
      .from("user_session_history")
      .select(
        "subject_key, user_id, telegram_chat_id, last_seen_at, seen_count, ip_encrypted, user_agent_encrypted, visitor_uid, fp_combined_hash, device_hash",
      )
      .eq(col, val)
      .order("last_seen_at", { ascending: false })
      .limit(1000);
    if (error) throw error;

    const userIdsSet = new Set<string>();
    const chatIdsSet = new Set<number>();
    const subjectKeysSet = new Set<string>();
    for (const r of fpRows || []) {
      if (r.user_id) userIdsSet.add(r.user_id);
      if (r.telegram_chat_id) chatIdsSet.add(Number(r.telegram_chat_id));
      if (!r.user_id && !r.telegram_chat_id && r.subject_key) subjectKeysSet.add(String(r.subject_key));
    }

    const SELECT_COLS =
      "subject_key, user_id, telegram_chat_id, last_seen_at, seen_count, ip_encrypted, user_agent_encrypted, visitor_uid, fp_combined_hash";
    const extraRows: any[] = [];
    if (userIdsSet.size) {
      extraRows.push(
        ...(await fetchAllPages(() =>
          supabase
            .from("user_session_history")
            .select(SELECT_COLS)
            .in("user_id", Array.from(userIdsSet))
            .order("last_seen_at", { ascending: false }),
        )),
      );
    }
    if (chatIdsSet.size) {
      extraRows.push(
        ...(await fetchAllPages(() =>
          supabase
            .from("user_session_history")
            .select(SELECT_COLS)
            .in("telegram_chat_id", Array.from(chatIdsSet))
            .order("last_seen_at", { ascending: false }),
        )),
      );
    }
    if (subjectKeysSet.size) {
      extraRows.push(
        ...(await fetchAllPages(() =>
          supabase
            .from("user_session_history")
            .select(SELECT_COLS)
            .in("subject_key", Array.from(subjectKeysSet))
            .order("last_seen_at", { ascending: false }),
        )),
      );
    }

    const seenRowKey = new Set<string>();
    const rows: any[] = [];
    for (const r of [...(fpRows || []), ...extraRows]) {
      const k = `${r.subject_key}|${r.ip_encrypted || ""}|${r.user_agent_encrypted || ""}`;
      if (seenRowKey.has(k)) continue;
      seenRowKey.add(k);
      rows.push(r);
    }

    type SubjectAgg = {
      kind: "user" | "telegram" | "visitor" | "discord";
      user_id: string | null;
      telegram_chat_id: number | null;
      discord_id?: string | null;
      subject_key: string;
      last_seen_at: string;
      sessions: number;
      views: number;
      last_ip: string | null;
      last_ua: string | null;
    };
    const map = new Map<string, SubjectAgg>();
    const touchAgg = (
      key: string,
      patch: Omit<SubjectAgg, "sessions" | "views" | "last_ip" | "last_ua" | "last_seen_at">,
      r: any,
    ) => {
      const ex = map.get(key);
      if (!ex) {
        map.set(key, {
          ...patch,
          last_seen_at: r.last_seen_at,
          sessions: 1,
          views: r.seen_count || 1,
          last_ip: r.ip_encrypted,
          last_ua: r.user_agent_encrypted,
        });
        return;
      }
      ex.sessions += 1;
      ex.views += r.seen_count || 1;
      if (new Date(r.last_seen_at) > new Date(ex.last_seen_at)) {
        ex.last_seen_at = r.last_seen_at;
        ex.last_ip = r.ip_encrypted;
        ex.last_ua = r.user_agent_encrypted;
      }
    };
    for (const r of rows) {
      const subjectKey = String(r.subject_key || "");
      if (r.user_id) {
        touchAgg(`u:${r.user_id}`, { kind: "user", user_id: r.user_id, telegram_chat_id: null, subject_key: subjectKey }, r);
      }
      if (r.telegram_chat_id) {
        touchAgg(
          `t:${r.telegram_chat_id}`,
          { kind: "telegram", user_id: r.user_id ?? null, telegram_chat_id: Number(r.telegram_chat_id), subject_key: subjectKey },
          r,
        );
      }
      if (!r.user_id && !r.telegram_chat_id) {
        touchAgg(`s:${subjectKey}`, { kind: "visitor", user_id: null, telegram_chat_id: null, subject_key: subjectKey }, r);
      }
    }

    const linkedUserAggs = Array.from(map.values()).filter((a) => a.kind === "user" && a.user_id);
    const discordLabels = new Map<string, { id: string; label: string; app_user_id: string }>();
    if (linkedUserAggs.length) {
      const { data: dcs } = await supabase
        .from("discord_verified_users")
        .select("discord_id, discord_username, discord_global_name, app_user_id")
        .in("app_user_id", linkedUserAggs.map((a) => a.user_id!));
      for (const d of dcs || []) {
        const appUid = d.app_user_id as string | null;
        const did = d.discord_id as string | null;
        if (!appUid || !did) continue;
        const base = map.get(`u:${appUid}`);
        if (!base) continue;
        const label = (d.discord_global_name || d.discord_username || `Discord ${did}`) as string;
        discordLabels.set(did, { id: did, label, app_user_id: appUid });
        map.set(`d:${did}`, { ...base, kind: "discord", discord_id: did, subject_key: `discord:${did}` });
      }
    }

    const aggs = Array.from(map.values());

    type IpAgg = { ip: string; sessions: number; views: number; last_seen_at: string };
    type UaAgg = { ua: string; label: string; sessions: number; views: number; last_seen_at: string };
    const ipMap = new Map<string, IpAgg>();
    const uaMap = new Map<string, UaAgg>();
    const decCache = new Map<string, string>();
    const decOnce = async (enc: string | null) => {
      if (!enc) return null;
      if (decCache.has(enc)) return decCache.get(enc)!;
      const plain = (await safeDecrypt(enc)) ?? enc;
      decCache.set(enc, plain);
      return plain;
    };
    for (const r of rows) {
      const ip = await decOnce(r.ip_encrypted);
      const ua = await decOnce(r.user_agent_encrypted);
      const seen = r.seen_count || 1;
      const ts = r.last_seen_at;
      if (ip) {
        const ex = ipMap.get(ip);
        if (!ex) ipMap.set(ip, { ip, sessions: 1, views: seen, last_seen_at: ts });
        else {
          ex.sessions += 1;
          ex.views += seen;
          if (new Date(ts) > new Date(ex.last_seen_at)) ex.last_seen_at = ts;
        }
      }
      if (ua) {
        const ex = uaMap.get(ua);
        if (!ex) uaMap.set(ua, { ua, label: ua, sessions: 1, views: seen, last_seen_at: ts });
        else {
          ex.sessions += 1;
          ex.views += seen;
          if (new Date(ts) > new Date(ex.last_seen_at)) ex.last_seen_at = ts;
        }
      }
    }
    const ips = Array.from(ipMap.values()).sort(
      (a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime(),
    );
    const devices = Array.from(uaMap.values()).sort(
      (a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime(),
    );

    const userIds = aggs.filter((a) => a.user_id).map((a) => a.user_id!);
    const chatIds = aggs.filter((a) => a.telegram_chat_id).map((a) => Number(a.telegram_chat_id));
    const userLabels = new Map<string, string>();
    const tgLabels = new Map<number, string>();
    if (userIds.length) {
      const { data: us } = await supabase.from("app_users").select("id, username").in("id", userIds);
      (us || []).forEach((u: any) => userLabels.set(u.id, u.username || ""));
    }
    if (chatIds.length) {
      const { data: tgs } = await supabase.from("telegram_interactions").select("chat_id, username, first_name").in("chat_id", chatIds);
      for (const t of tgs || []) {
        let label = "";
        if (t.first_name) label = (await safeDecrypt(t.first_name)) || "";
        if (!label && t.username) label = (await safeDecrypt(t.username)) || "";
        tgLabels.set(Number(t.chat_id), label);
      }
    }

    const subjects = await Promise.all(
      aggs.map(async (a) => {
        const ip = await decOnce(a.last_ip);
        const ua = await decOnce(a.last_ua);
        let label = "";
        if (a.kind === "user" && a.user_id) label = userLabels.get(a.user_id) || "(compte sans pseudo)";
        else if (a.kind === "telegram" && a.telegram_chat_id) label = tgLabels.get(a.telegram_chat_id) || `Chat ${a.telegram_chat_id}`;
        else if (a.kind === "discord" && a.discord_id) label = discordLabels.get(a.discord_id)?.label || `Discord ${a.discord_id}`;
        else label = `Visiteur ${a.subject_key.replace(/^visitor:(fp:)?/, "").slice(0, 8)}`;
        return {
          kind: a.kind,
          user_id: a.user_id,
          telegram_chat_id: a.telegram_chat_id,
          discord_id: a.discord_id ?? null,
          subject_key: a.subject_key,
          display_label: label,
          last_seen_at: a.last_seen_at,
          sessions: a.sessions,
          views: a.views,
          last_ip: ip,
          last_user_agent: ua,
        };
      }),
    );
    subjects.sort((x, y) => new Date(y.last_seen_at).getTime() - new Date(x.last_seen_at).getTime());

    return { success: true, subjects, ips, devices, lookup: { kind: v_dev ? "device" : v_uid ? "uid" : "fp", value: val } };
  }

  if (action === "list_visitors") {
    const rows = await fetchAllPages(() =>
      supabase
        .from("user_session_history")
        .select("id, subject_key, ip_encrypted, user_agent_encrypted, first_seen_at, last_seen_at, seen_count, user_id, telegram_chat_id")
        .order("last_seen_at", { ascending: false }),
    );

    const map = new Map<string, any>();
    for (const r of rows) {
      const existing = map.get(r.subject_key);
      if (!existing) {
        const sk = String(r.subject_key);
        const kind = sk.startsWith("user:") ? "user" : sk.startsWith("tg:") ? "telegram" : "anonymous";
        map.set(r.subject_key, {
          subject_key: r.subject_key,
          kind,
          visitor_id: sk.replace(/^(visitor:|user:|tg:)/, ""),
          user_id: r.user_id ?? null,
          telegram_chat_id: r.telegram_chat_id ?? null,
          last_seen_at: r.last_seen_at,
          first_seen_at: r.first_seen_at,
          total_sessions: 1,
          total_views: r.seen_count || 1,
          last_ip_encrypted: r.ip_encrypted,
          last_user_agent_encrypted: r.user_agent_encrypted,
        });
      } else {
        existing.total_sessions += 1;
        existing.total_views += r.seen_count || 1;
        if (new Date(r.first_seen_at) < new Date(existing.first_seen_at)) existing.first_seen_at = r.first_seen_at;
        if (!existing.user_id && r.user_id) existing.user_id = r.user_id;
        if (!existing.telegram_chat_id && r.telegram_chat_id) existing.telegram_chat_id = r.telegram_chat_id;
      }
    }

    const entries = Array.from(map.values());
    const userIds = Array.from(new Set(entries.filter((e) => e.kind === "user" && e.user_id).map((e) => e.user_id)));
    const chatIds = Array.from(
      new Set(entries.filter((e) => e.kind === "telegram" && e.telegram_chat_id).map((e) => Number(e.telegram_chat_id))),
    );
    const userLabels = new Map<string, string>();
    const tgLabels = new Map<number, string>();
    if (userIds.length > 0) {
      const { data: us } = await supabase.from("app_users").select("id, username").in("id", userIds);
      (us || []).forEach((u: any) => userLabels.set(u.id, u.username || ""));
    }
    if (chatIds.length > 0) {
      const { data: tgs } = await supabase.from("telegram_interactions").select("chat_id, username, first_name").in("chat_id", chatIds);
      for (const t of tgs || []) {
        let label = "";
        if (t.username) label = (await safeDecrypt(t.username)) || "";
        if (!label && t.first_name) label = (await safeDecrypt(t.first_name)) || "";
        tgLabels.set(Number(t.chat_id), label);
      }
    }

    const visitors = await Promise.all(
      entries.map(async (v) => ({
        subject_key: v.subject_key,
        kind: v.kind,
        visitor_id: v.visitor_id,
        user_id: v.user_id,
        telegram_chat_id: v.telegram_chat_id,
        display_label:
          v.kind === "user" ? userLabels.get(v.user_id) || "" : v.kind === "telegram" ? tgLabels.get(Number(v.telegram_chat_id)) || "" : "",
        last_seen_at: v.last_seen_at,
        first_seen_at: v.first_seen_at,
        total_sessions: v.total_sessions,
        total_views: v.total_views,
        last_ip: await safeDecrypt(v.last_ip_encrypted),
        last_user_agent: await safeDecrypt(v.last_user_agent_encrypted),
      })),
    );
    visitors.sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime());

    return { success: true, visitors, totalCount: visitors.length };
  }

  if (action === "list_banned_visitors") {
    const { data: bans, error } = await supabase
      .from("banned_visitors")
      .select("visitor_id, reason, ban_until, banned_at, last_ip_encrypted, last_user_agent_encrypted")
      .order("banned_at", { ascending: false });
    if (error) throw error;

    const visitorIds = (bans || []).map((b: any) => `visitor:${b.visitor_id}`);
    const sessionsMap = new Map<string, { first_seen_at: string; last_seen_at: string; total_views: number }>();
    if (visitorIds.length > 0) {
      const { data: sessions } = await supabase
        .from("user_session_history")
        .select("subject_key, first_seen_at, last_seen_at, seen_count")
        .in("subject_key", visitorIds);
      for (const s of sessions || []) {
        const ex = sessionsMap.get(s.subject_key);
        if (!ex) {
          sessionsMap.set(s.subject_key, { first_seen_at: s.first_seen_at, last_seen_at: s.last_seen_at, total_views: s.seen_count || 1 });
        } else {
          ex.total_views += s.seen_count || 1;
          if (new Date(s.first_seen_at) < new Date(ex.first_seen_at)) ex.first_seen_at = s.first_seen_at;
          if (new Date(s.last_seen_at) > new Date(ex.last_seen_at)) ex.last_seen_at = s.last_seen_at;
        }
      }
    }

    const visitors = await Promise.all(
      (bans || []).map(async (b: any) => {
        const sess = sessionsMap.get(`visitor:${b.visitor_id}`);
        return {
          subject_key: `visitor:${b.visitor_id}`,
          visitor_id: b.visitor_id,
          ban_reason: b.reason,
          ban_until: b.ban_until,
          banned_at: b.banned_at,
          last_ip: await safeDecrypt(b.last_ip_encrypted),
          last_user_agent: await safeDecrypt(b.last_user_agent_encrypted),
          first_seen_at: sess?.first_seen_at ?? b.banned_at,
          last_seen_at: sess?.last_seen_at ?? b.banned_at,
          total_views: sess?.total_views ?? 0,
        };
      }),
    );

    return { success: true, visitors, totalCount: visitors.length };
  }

  if (action === "ban_visitor") {
    if (!target_visitor_id || typeof target_visitor_id !== "string") return { error: "visitor_id manquant" };
    const { data: last } = await supabase
      .from("user_session_history")
      .select("ip_encrypted, user_agent_encrypted")
      .eq("subject_key", `visitor:${target_visitor_id}`)
      .order("last_seen_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { error } = await supabase.from("banned_visitors").upsert(
      {
        visitor_id: target_visitor_id,
        reason: typeof ban_reason === "string" ? ban_reason : null,
        ban_until: ban_until || null,
        banned_at: new Date().toISOString(),
        banned_by: admin.id,
        last_ip_encrypted: last?.ip_encrypted ?? null,
        last_user_agent_encrypted: last?.user_agent_encrypted ?? null,
      },
      { onConflict: "visitor_id" },
    );
    if (error) throw error;

    const propagation = { users_banned: 0, telegrams_banned: 0 };
    try {
      const { data: visitorHashes } = await supabase
        .from("user_session_history")
        .select("ip_hash")
        .eq("subject_key", `visitor:${target_visitor_id}`);
      const ipHashes = Array.from(new Set((visitorHashes || []).map((r: any) => r.ip_hash).filter(Boolean)));

      if (ipHashes.length > 0) {
        const { data: linked } = await supabase.from("user_session_history").select("user_id, telegram_chat_id").in("ip_hash", ipHashes);
        const userIds = Array.from(new Set((linked || []).map((r: any) => r.user_id).filter(Boolean)));
        const chatIds = Array.from(new Set((linked || []).map((r: any) => r.telegram_chat_id).filter(Boolean)));

        const reason =
          typeof ban_reason === "string" && ban_reason.trim()
            ? `${ban_reason.trim()} (lié visiteur ${target_visitor_id.slice(0, 8)})`
            : `Banni via session visiteur ${target_visitor_id.slice(0, 8)}`;

        if (userIds.length > 0) {
          const { data: targets } = await supabase.from("app_users").select("id, grade").in("id", userIds);
          const safeIds = (targets || []).filter((u: any) => u.grade !== "Admin").map((u: any) => u.id);
          if (safeIds.length > 0) {
            await supabase
              .from("app_users")
              .update({ is_banned: true, banned_at: new Date().toISOString(), ban_until: ban_until || null, ban_reason: reason })
              .in("id", safeIds);
            await supabase.from("session_tokens").delete().in("user_id", safeIds);
            propagation.users_banned = safeIds.length;
            try {
              const { reportAppUserBan } = await import("@/lib/pmv2-ban-report.server");
              for (const uid of safeIds) {
                await reportAppUserBan(uid, { banned: true, reason, ban_until: (ban_until as string | null) || null });
              }
            } catch {}

          }
        }

        for (const chatId of chatIds) {
          try {
            await callAdminTelegram({
              action: "ban_telegram_user",
              chat_id: chatId,
              reason,
              duration_hours: ban_until ? Math.max(1, Math.ceil((new Date(ban_until).getTime() - Date.now()) / 3600000)) : null,
              session_token,
            });
            propagation.telegrams_banned += 1;
          } catch (e) {
            console.error("ban_visitor → telegram propagation error:", e);
          }
        }
      }
    } catch (e) {
      console.error("ban_visitor propagation error:", e);
    }

    return { success: true, propagation };
  }

  if (action === "unban_visitor") {
    if (!target_visitor_id || typeof target_visitor_id !== "string") return { error: "visitor_id manquant" };
    const { error } = await supabase.from("banned_visitors").delete().eq("visitor_id", target_visitor_id);
    if (error) throw error;

    const propagation = { users_unbanned: 0, telegrams_unbanned: 0 };
    try {
      const { data: visitorHashes } = await supabase
        .from("user_session_history")
        .select("ip_hash")
        .eq("subject_key", `visitor:${target_visitor_id}`);
      const ipHashes = Array.from(new Set((visitorHashes || []).map((r: any) => r.ip_hash).filter(Boolean)));

      if (ipHashes.length > 0) {
        const { data: linked } = await supabase.from("user_session_history").select("user_id, telegram_chat_id").in("ip_hash", ipHashes);
        const userIds = Array.from(new Set((linked || []).map((r: any) => r.user_id).filter(Boolean)));
        const chatIds = Array.from(new Set((linked || []).map((r: any) => r.telegram_chat_id).filter(Boolean)));

        if (userIds.length > 0) {
          const { data: upd } = await supabase
            .from("app_users")
            .update({ is_banned: false, banned_at: null, ban_until: null, ban_reason: null })
            .in("id", userIds)
            .select("id");
          propagation.users_unbanned = (upd || []).length;
        }

        for (const chatId of chatIds) {
          try {
            await callAdminTelegram({ action: "unban_telegram_user", chat_id: chatId, session_token });
            propagation.telegrams_unbanned += 1;
          } catch (e) {
            console.error("unban_visitor → telegram propagation error:", e);
          }
        }
      }
    } catch (e) {
      console.error("unban_visitor propagation error:", e);
    }

    return { success: true, propagation };
  }

  if (action === "update_grades") {
    if (!target_user_id || !Array.isArray(new_grades)) return { error: "Paramètres manquants" };
    const cleaned = Array.from(
      new Set((new_grades as unknown[]).filter((g): g is string => typeof g === "string" && g.trim().length > 0).map((g) => g.trim())),
    );
    const finalGrades = cleaned.length > 0 ? cleaned : ["membre"];

    if (!finalGrades.includes("Admin")) {
      const { data: targetUser } = await supabase.from("app_users").select("grade").eq("id", target_user_id).maybeSingle();
      if (targetUser?.grade === "Admin") {
        const { count: adminCount } = await supabase.from("app_users").select("*", { count: "exact", head: true }).eq("grade", "Admin");
        if ((adminCount ?? 0) <= 1) return { error: "Impossible de retirer le dernier administrateur" };
      }
    }

    const { error } = await supabase.from("app_users").update({ grades: finalGrades }).eq("id", target_user_id);
    if (error) throw error;
    return { success: true };
  }

  if (action === "update_grade") {
    if (!target_user_id || !new_grade) return { error: "Paramètres manquants" };
    const { error } = await supabase.from("app_users").update({ grades: [new_grade] }).eq("id", target_user_id);
    if (error) throw error;
    return { success: true };
  }

  if (action === "update_balance") {
    if (!target_user_id || new_balance === undefined || new_balance === null) return { error: "Paramètres manquants" };
    const value = Math.max(0, Number(new_balance) || 0);
    const { data: before } = await supabase.from("app_users").select("balance_eur").eq("id", target_user_id).maybeSingle();
    const { error } = await supabase.from("app_users").update({ balance_eur: value }).eq("id", target_user_id);
    if (error) throw error;
    await logAdjustment(supabase, target_user_id, admin?.id ?? null, "eur", value - Number(before?.balance_eur ?? 0), value);
    return { success: true, balance_eur: value };
  }

  if (action === "update_points") {
    if (!target_user_id || new_points === undefined || new_points === null) return { error: "Paramètres manquants" };
    const value = Math.max(0, Math.floor(Number(new_points) || 0));
    const { data: before } = await supabase.from("app_users").select("points_balance").eq("id", target_user_id).maybeSingle();
    const { error } = await supabase.from("app_users").update({ points_balance: value }).eq("id", target_user_id);
    if (error) throw error;
    await logAdjustment(supabase, target_user_id, admin?.id ?? null, "points", value - Number(before?.points_balance ?? 0), value);
    return { success: true, points_balance: value };
  }

  if (action === "user_movements") {
    if (!target_user_id) return { error: "Paramètres manquants" };
    return await buildUserMovements(supabase, target_user_id);
  }


  if (action === "delete_user") {
    if (!target_user_id) return { error: "Paramètres manquants" };
    const { error } = await supabase.from("app_users").delete().eq("id", target_user_id);
    if (error) throw error;
    return { success: true };
  }

  if (action === "ban_user") {
    if (!target_user_id) return { error: "Paramètres manquants" };
    if (target_user_id === admin.id) return { error: "Impossible de se bannir soi-même" };
    const { data: targetUser } = await supabase.from("app_users").select("grade").eq("id", target_user_id).maybeSingle();
    if (targetUser?.grade === "Admin") return { error: "Impossible de bannir un administrateur" };

    const { error } = await supabase
      .from("app_users")
      .update({
        is_banned: true,
        banned_at: new Date().toISOString(),
        ban_until: ban_until || null,
        ban_reason: typeof ban_reason === "string" && ban_reason.trim() ? ban_reason.trim() : null,
      })
      .eq("id", target_user_id);
    if (error) throw error;

    await supabase.from("session_tokens").delete().eq("user_id", target_user_id);
    try {
      const { reportAppUserBan } = await import("@/lib/pmv2-ban-report.server");
      await reportAppUserBan(target_user_id, {
        banned: true,
        reason: typeof ban_reason === "string" && ban_reason.trim() ? ban_reason.trim() : null,
        ban_until: (ban_until as string | null) || null,
      });
    } catch {}
    return { success: true };
  }

  if (action === "unban_user") {
    if (!target_user_id) return { error: "Paramètres manquants" };
    const { error } = await supabase
      .from("app_users")
      .update({ is_banned: false, banned_at: null, ban_until: null, ban_reason: null })
      .eq("id", target_user_id);
    if (error) throw error;
    try {
      const { reportAppUserBan } = await import("@/lib/pmv2-ban-report.server");
      await reportAppUserBan(target_user_id, { banned: false });
    } catch {}
    return { success: true };

  }

  return { error: "Action inconnue" };
}
