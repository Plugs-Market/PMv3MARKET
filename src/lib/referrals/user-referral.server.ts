/**
 * Parrainage utilisateur (TanStack Start) — port fidèle de l'edge function `user-referral`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash, storagePublicUrl } from "@/lib/server/session.server";
import { decryptTelegramValue, verifyInitData, type VerifiedTgUser } from "@/lib/server/telegram-verify.server";

const tryDecrypt = (v: string | null) => decryptTelegramValue(v);

function fail(message: string): never {
  throw new Error(message);
}

async function ensureTgAvatars(
  rows: Array<{ chat_id: number; photo_url: string | null; photo_fetched_at: string | null }>,
): Promise<Map<number, string | null>> {
  const db = supabaseAdmin as any;
  const out = new Map<number, string | null>();
  const STALE_MS = 24 * 60 * 60 * 1000;
  const isLeaky = (u: string | null) => !!u && /api\.telegram\.org\/file\/bot/i.test(u);
  const toFetch: number[] = [];
  for (const r of rows) {
    const safe = isLeaky(r.photo_url) ? null : r.photo_url;
    out.set(Number(r.chat_id), safe);
    const stale = !r.photo_fetched_at || Date.now() - new Date(r.photo_fetched_at).getTime() > STALE_MS;
    if (stale || isLeaky(r.photo_url) || !r.photo_url) toFetch.push(Number(r.chat_id));
  }
  if (toFetch.length === 0) return out;

  const { data: cfg } = await db.from("telegram_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
  if (!cfg?.bot_token_encrypted) return out;
  const botToken = await tryDecrypt(cfg.bot_token_encrypted as string);
  if (!botToken) return out;

  await Promise.all(
    Array.from(new Set(toFetch)).slice(0, 25).map(async (chatId) => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const pRes = await fetch(`https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${chatId}&limit=1`, {
          signal: ctrl.signal,
        });
        const pData = await pRes.json();
        clearTimeout(t);
        let photoUrl: string | null = null;
        const sizes = pData?.result?.photos?.[0];
        if (Array.isArray(sizes) && sizes.length > 0) {
          const best = sizes[Math.min(1, sizes.length - 1)];
          const fileId = best?.file_id;
          if (fileId) {
            const fRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`);
            const fData = await fRes.json();
            const filePath = fData?.result?.file_path;
            if (filePath) {
              const imgRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
              if (imgRes.ok) {
                const bytes = new Uint8Array(await imgRes.arrayBuffer());
                const extRaw = (filePath.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
                const ext = ["png", "webp", "jpg", "jpeg"].includes(extRaw) ? extRaw : "jpg";
                const contentType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
                const objectPath = `tg-avatars/${chatId}.${ext}`;
                const up = await db.storage.from("chat-images").upload(objectPath, bytes, {
                  contentType,
                  upsert: true,
                  cacheControl: "31536000, immutable",
                });
                if (!up.error) photoUrl = `${storagePublicUrl(objectPath)}?v=${Date.now()}`;
              }
            }
          }
        }
        out.set(chatId, photoUrl);
        await db
          .from("telegram_interactions")
          .upsert({ chat_id: chatId, photo_url: photoUrl, photo_fetched_at: new Date().toISOString() }, { onConflict: "chat_id" });
      } catch {
        /* ignore */
      }
    }),
  );

  return out;
}

async function computeLeaderboard(sessionUserId: string | null, meChatId: number | null) {
  const db = supabaseAdmin as any;
  const { data: appRows } = await db
    .from("telegram_interactions")
    .select("referred_by_user_id")
    .not("referred_by_user_id", "is", null);
  const { data: tgRows } = await db
    .from("telegram_interactions")
    .select("referred_by_chat_id")
    .not("referred_by_chat_id", "is", null);
  const { data: linked } = await db.from("app_users").select("id, telegram_id").not("telegram_id", "is", null);

  const tgIdToUserId = new Map<number, string>();
  for (const u of ((linked ?? []) as any[])) {
    if (u.telegram_id !== null && u.telegram_id !== undefined) tgIdToUserId.set(Number(u.telegram_id), u.id);
  }

  const counts = new Map<string, number>();
  for (const r of ((appRows ?? []) as any[])) {
    const k = `u:${r.referred_by_user_id}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (const r of ((tgRows ?? []) as any[])) {
    const chatId = Number(r.referred_by_chat_id);
    const linkedUserId = tgIdToUserId.get(chatId);
    const k = linkedUserId ? `u:${linkedUserId}` : `t:${chatId}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const userIds = top.filter(([k]) => k.startsWith("u:")).map(([k]) => k.slice(2));
  const tgIds = top.filter(([k]) => k.startsWith("t:")).map(([k]) => Number(k.slice(2)));

  let appUsers: any[] = [];
  if (userIds.length) {
    const { data } = await db.from("app_users").select("id, username, avatar_url, telegram_id").in("id", userIds);
    appUsers = (data as any[]) ?? [];
  }
  const userMap = new Map(appUsers.map((u) => [u.id, u]));

  let tgRowsInfo: any[] = [];
  if (tgIds.length) {
    const { data } = await db
      .from("telegram_interactions")
      .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at")
      .in("chat_id", tgIds);
    tgRowsInfo = ((data ?? []) as any[]).map((r) => ({ ...r, chat_id: Number(r.chat_id) }));
  }
  const tgInfoMap = new Map(tgRowsInfo.map((r) => [Number(r.chat_id), r]));

  const linkedTgForAvatars = appUsers
    .filter((u) => !u.avatar_url && u.telegram_id !== null && u.telegram_id !== undefined)
    .map((u) => Number(u.telegram_id));
  const tgAvatarChatIds = [...new Set<number>([...tgIds, ...linkedTgForAvatars])];
  const avatars = await ensureTgAvatars(
    tgAvatarChatIds.map((chatId) => {
      const info = tgInfoMap.get(chatId);
      return { chat_id: chatId, photo_url: info?.photo_url ?? null, photo_fetched_at: info?.photo_fetched_at ?? null };
    }),
  );

  return Promise.all(
    top.map(async ([key, count]) => {
      if (key.startsWith("u:")) {
        const id = key.slice(2);
        const u = userMap.get(id);
        let avatar = u?.avatar_url ?? null;
        if (!avatar && u?.telegram_id !== null && u?.telegram_id !== undefined) {
          avatar = avatars.get(Number(u.telegram_id)) ?? null;
        }
        return {
          is_me: sessionUserId !== null && id === sessionUserId,
          username: u?.username ?? "Anonyme",
          avatar_url: avatar,
          count,
          source: "app" as const,
        };
      }
      const chatId = Number(key.slice(2));
      const info = tgInfoMap.get(chatId);
      const username = info ? await tryDecrypt(info.username) : null;
      const first = info ? await tryDecrypt(info.first_name) : null;
      const last = info ? await tryDecrypt(info.last_name) : null;
      const display = username ? `@${username}` : [first, last].filter(Boolean).join(" ") || `Telegram ${chatId}`;
      return {
        is_me: meChatId !== null && chatId === meChatId,
        username: display,
        avatar_url: avatars.get(chatId) ?? info?.photo_url ?? null,
        count,
        source: "telegram" as const,
      };
    }),
  );
}

export async function handleUserReferral(payload: Record<string, any>): Promise<any> {
  const db = supabaseAdmin as any;
  const action = String(payload?.action || "");
  const sessionToken = typeof payload?.session_token === "string" ? payload.session_token : "";
  const tgInitData = typeof payload?.tg_init_data === "string" ? payload.tg_init_data : "";

  let tgOnlyUser: VerifiedTgUser | null = null;
  if (!sessionToken && tgInitData) {
    tgOnlyUser = await verifyInitData(tgInitData);
    if (!tgOnlyUser) fail("Telegram non vérifié");
  }

  let session: { user_id: string; expires_at: string } | null = null;
  if (sessionToken) {
    const { data: s } = await db
      .from("session_tokens")
      .select("user_id, expires_at")
      .in("token_hash", [await hashSessionToken(sessionToken), await legacySessionTokenHash(sessionToken)])
      .maybeSingle();
    if (!s || new Date(s.expires_at) < new Date()) {
      if (!tgInitData) fail("Session invalide");
      tgOnlyUser = await verifyInitData(tgInitData);
      if (!tgOnlyUser) fail("Session invalide");
    } else {
      session = s as { user_id: string; expires_at: string };
    }
  } else if (!tgOnlyUser) {
    fail("Token manquant");
  }

  // ---- Mode Telegram seul ----
  if (!session && tgOnlyUser) {
    const chatId = Number(tgOnlyUser.id);
    const { data: existing } = await db.from("telegram_interactions").select("referral_code").eq("chat_id", chatId).maybeSingle();
    let code = (existing as any)?.referral_code as string | null;
    if (!code) {
      await db.from("telegram_interactions").upsert(
        {
          chat_id: chatId,
          username: tgOnlyUser.username ?? null,
          first_name: tgOnlyUser.first_name ?? null,
          last_name: tgOnlyUser.last_name ?? null,
        },
        { onConflict: "chat_id" },
      );
      const { data: r } = await db.from("telegram_interactions").select("referral_code").eq("chat_id", chatId).maybeSingle();
      code = (r as any)?.referral_code || null;
    }

    const { data: cfg } = await db.from("telegram_config").select("bot_username").eq("id", 1).maybeSingle();
    const botUsername = cfg?.bot_username || null;

    if (action === "get") {
      const referralLink = code && botUsername ? `https://t.me/${botUsername}?start=${code}` : null;
      const { count: tgCount } = await db
        .from("telegram_interactions")
        .select("chat_id", { count: "exact", head: true })
        .eq("referred_by_chat_id", chatId);
      const display = tgOnlyUser.username
        ? `@${tgOnlyUser.username}`
        : [tgOnlyUser.first_name, tgOnlyUser.last_name].filter(Boolean).join(" ") || `ID ${chatId}`;
      return {
        success: true,
        referral_code: code,
        bot_username: botUsername,
        referral_link: referralLink,
        referral_count: tgCount ?? 0,
        tg_referral_count: tgCount ?? 0,
        telegram_linked: false,
        telegram_only: true,
        tg_user: {
          id: chatId,
          display_name: display,
          username: tgOnlyUser.username || null,
          first_name: tgOnlyUser.first_name || null,
          last_name: tgOnlyUser.last_name || null,
          photo_url: tgOnlyUser.photo_url || null,
        },
      };
    }

    if (action === "leaderboard") {
      return { success: true, leaderboard: await computeLeaderboard(null, chatId) };
    }

    if (action === "my_referrals") {
      const { data: refs } = await db
        .from("telegram_interactions")
        .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at, tg_referred_at")
        .eq("referred_by_chat_id", chatId)
        .order("tg_referred_at", { ascending: false });
      const list = (refs ?? []) as any[];
      const avatars = await ensureTgAvatars(
        list.map((r) => ({ chat_id: Number(r.chat_id), photo_url: r.photo_url, photo_fetched_at: r.photo_fetched_at })),
      );
      const decrypted = await Promise.all(
        list.map(async (r) => ({
          chat_id: r.chat_id,
          username: await tryDecrypt(r.username),
          first_name: await tryDecrypt(r.first_name),
          last_name: await tryDecrypt(r.last_name),
          photo_url: avatars.get(Number(r.chat_id)) ?? r.photo_url,
          referred_at: r.tg_referred_at,
          source: "telegram",
        })),
      );
      return { success: true, referrals: decrypted };
    }

    fail("Action inconnue");
  }

  const sessionUserId = session!.user_id;

  if (action === "get") {
    const { data: user } = await db.from("app_users").select("referral_code, telegram_id").eq("id", sessionUserId).maybeSingle();
    if (!user) fail("Utilisateur introuvable");

    const { data: cfg } = await db.from("telegram_config").select("bot_username").eq("id", 1).maybeSingle();
    const botUsername = cfg?.bot_username || null;
    const referralCode = user.referral_code as string;
    const referralLink = botUsername ? `https://t.me/${botUsername}?start=${referralCode}` : null;

    const { count: referralCount } = await db
      .from("telegram_interactions")
      .select("chat_id", { count: "exact", head: true })
      .eq("referred_by_user_id", sessionUserId);

    let tgReferralCount = 0;
    let tgReferralCode: string | null = null;
    let tgReferralLink: string | null = null;
    const linkedTgId = (user as any).telegram_id ? Number((user as any).telegram_id) : null;
    if (linkedTgId) {
      const { data: tgRow } = await db.from("telegram_interactions").select("referral_code").eq("chat_id", linkedTgId).maybeSingle();
      tgReferralCode = (tgRow as any)?.referral_code || null;
      if (tgReferralCode && botUsername) tgReferralLink = `https://t.me/${botUsername}?start=${tgReferralCode}`;
      const { count: tgCount } = await db
        .from("telegram_interactions")
        .select("chat_id", { count: "exact", head: true })
        .eq("referred_by_chat_id", linkedTgId);
      tgReferralCount = tgCount ?? 0;
    }

    const totalCount = (referralCount ?? 0) + tgReferralCount;

    const { data: tiersRows } = await db
      .from("referral_tiers")
      .select("min_referrals, points_reward")
      .order("min_referrals", { ascending: true });
    let earnedPoints = 0;
    for (const t of ((tiersRows ?? []) as any[])) {
      if (totalCount >= (t.min_referrals ?? 0)) earnedPoints += t.points_reward ?? 0;
    }
    const { data: meRow } = await db
      .from("app_users")
      .select("points_balance, referral_points_claimed")
      .eq("id", sessionUserId)
      .maybeSingle();
    const pointsBalance = Number((meRow as any)?.points_balance ?? 0);
    const claimed = Number((meRow as any)?.referral_points_claimed ?? 0);

    return {
      success: true,
      referral_code: referralCode,
      bot_username: botUsername,
      referral_link: referralLink,
      referral_count: totalCount,
      app_referral_count: referralCount ?? 0,
      tg_referral_count: tgReferralCount,
      tg_referral_code: tgReferralCode,
      tg_referral_link: tgReferralLink,
      telegram_linked: !!linkedTgId,
      points_balance: pointsBalance,
      claimable_points: Math.max(0, earnedPoints - claimed),
    };
  }

  if (action === "claim_points") {
    const { count: refAppCount } = await db
      .from("telegram_interactions")
      .select("chat_id", { count: "exact", head: true })
      .eq("referred_by_user_id", sessionUserId);
    const { data: meU } = await db
      .from("app_users")
      .select("telegram_id, points_balance, referral_points_claimed")
      .eq("id", sessionUserId)
      .maybeSingle();
    const linkedTg = (meU as any)?.telegram_id ? Number((meU as any).telegram_id) : null;
    let tgCnt = 0;
    if (linkedTg) {
      const { count } = await db
        .from("telegram_interactions")
        .select("chat_id", { count: "exact", head: true })
        .eq("referred_by_chat_id", linkedTg);
      tgCnt = count ?? 0;
    }
    const total = (refAppCount ?? 0) + tgCnt;

    const { data: tiers } = await db.from("referral_tiers").select("min_referrals, points_reward");
    let earned = 0;
    for (const t of ((tiers ?? []) as any[])) {
      if (total >= (t.min_referrals ?? 0)) earned += t.points_reward ?? 0;
    }
    const already = Number((meU as any)?.referral_points_claimed ?? 0);
    const delta = Math.max(0, earned - already);
    if (delta === 0) fail("Aucun gain à récupérer");

    const newBalance = Number((meU as any)?.points_balance ?? 0) + delta;
    const { error: upErr } = await db
      .from("app_users")
      .update({ points_balance: newBalance, referral_points_claimed: earned })
      .eq("id", sessionUserId);
    if (upErr) fail(upErr.message);
    return { success: true, claimed_points: delta, points_balance: newBalance };
  }

  if (action === "leaderboard") {
    const { data: me } = await db.from("app_users").select("telegram_id").eq("id", sessionUserId).maybeSingle();
    const meChatId = (me as any)?.telegram_id ? Number((me as any).telegram_id) : null;
    return { success: true, leaderboard: await computeLeaderboard(sessionUserId, meChatId) };
  }

  if (action === "my_referrals") {
    const { data: refsApp } = await db
      .from("telegram_interactions")
      .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at, referred_at")
      .eq("referred_by_user_id", sessionUserId)
      .order("referred_at", { ascending: false });

    const { data: appUser } = await db.from("app_users").select("telegram_id").eq("id", sessionUserId).maybeSingle();
    const linkedTgId = (appUser as any)?.telegram_id ? Number((appUser as any).telegram_id) : null;

    let refsTg: any[] = [];
    if (linkedTgId) {
      const { data: r } = await db
        .from("telegram_interactions")
        .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at, tg_referred_at")
        .eq("referred_by_chat_id", linkedTgId)
        .order("tg_referred_at", { ascending: false });
      refsTg = ((r ?? []) as any[]).map((x: any) => ({
        chat_id: x.chat_id,
        username: x.username,
        first_name: x.first_name,
        last_name: x.last_name,
        photo_url: x.photo_url,
        photo_fetched_at: x.photo_fetched_at,
        referred_at: x.tg_referred_at,
        source: "telegram",
      }));
    }

    const byChat = new Map<number, any>();
    for (const r of ((refsApp ?? []) as any[])) byChat.set(Number(r.chat_id), { ...r, source: "app" });
    for (const r of refsTg) if (!byChat.has(Number(r.chat_id))) byChat.set(Number(r.chat_id), r);

    const list = Array.from(byChat.values()) as any[];
    list.sort((a, b) => (b.referred_at || "").localeCompare(a.referred_at || ""));

    const avatars = await ensureTgAvatars(
      list.map((r) => ({ chat_id: Number(r.chat_id), photo_url: r.photo_url, photo_fetched_at: r.photo_fetched_at })),
    );

    const decrypted = await Promise.all(
      list.map(async (r) => ({
        chat_id: r.chat_id,
        username: await tryDecrypt(r.username),
        first_name: await tryDecrypt(r.first_name),
        last_name: await tryDecrypt(r.last_name),
        photo_url: avatars.get(Number(r.chat_id)) ?? r.photo_url,
        referred_at: r.referred_at,
        source: r.source ?? "app",
      })),
    );

    return { success: true, referrals: decrypted };
  }

  fail("Action inconnue");
}
