import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { verifyInitDataWithSupabase } from "../_shared/telegram-verify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function getAesKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function tryDecrypt(value: string | null): Promise<string | null> {
  if (!value) return value;
  try {
    const key = await getAesKey();
    const combined = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
    const iv = combined.slice(0, 12);
    const data = combined.slice(12);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    return new TextDecoder().decode(plain);
  } catch {
    return value;
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function ensureTgAvatars(
  supabase: ReturnType<typeof createClient>,
  rows: Array<{ chat_id: number; photo_url: string | null; photo_fetched_at: string | null }>,
): Promise<Map<number, string | null>> {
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

  const { data: cfg } = await supabase
    .from("telegram_config")
    .select("bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  if (!cfg?.bot_token_encrypted) return out;
  let botToken: string;
  try {
    botToken = (await tryDecrypt(cfg.bot_token_encrypted as string)) as string;
  } catch {
    return out;
  }
  if (!botToken) return out;

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  await Promise.all(
    Array.from(new Set(toFetch)).slice(0, 25).map(async (chatId) => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const pRes = await fetch(
          `https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${chatId}&limit=1`,
          { signal: ctrl.signal },
        );
        const pData = await pRes.json();
        clearTimeout(t);
        let photoUrl: string | null = null;
        const sizes = pData?.result?.photos?.[0];
        if (Array.isArray(sizes) && sizes.length > 0) {
          const best = sizes[Math.min(1, sizes.length - 1)];
          const fileId = best?.file_id;
          if (fileId) {
            const fRes = await fetch(
              `https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`,
            );
            const fData = await fRes.json();
            const filePath = fData?.result?.file_path;
            if (filePath) {
              const imgRes = await fetch(
                `https://api.telegram.org/file/bot${botToken}/${filePath}`,
              );
              if (imgRes.ok) {
                const bytes = new Uint8Array(await imgRes.arrayBuffer());
                const extRaw = (filePath.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
                const ext = ["png", "webp", "jpg", "jpeg"].includes(extRaw) ? extRaw : "jpg";
                const contentType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
                const objectPath = `tg-avatars/${chatId}.${ext}`;
                const up = await supabase.storage.from("chat-images").upload(objectPath, bytes, {
                  contentType,
                  upsert: true,
                  cacheControl: "86400",
                });
                if (!up.error) {
                  photoUrl = `${supabaseUrl}/storage/v1/object/public/chat-images/${objectPath}?v=${Date.now()}`;
                }
              }
            }
          }
        }
        out.set(chatId, photoUrl);
        await supabase.from("telegram_interactions").upsert(
          { chat_id: chatId, photo_url: photoUrl, photo_fetched_at: new Date().toISOString() },
          { onConflict: "chat_id" },
        );
      } catch { /* ignore */ }
    }),
  );

  return out;
}

async function computeLeaderboard(
  supabase: ReturnType<typeof createClient>,
  sessionUserId: string | null,
  meChatId: number | null,
) {
  // 1) App-user referrals
  const { data: appRows } = await supabase
    .from("telegram_interactions")
    .select("referred_by_user_id")
    .not("referred_by_user_id", "is", null);

  // 2) Telegram-to-telegram referrals
  const { data: tgRows } = await supabase
    .from("telegram_interactions")
    .select("referred_by_chat_id")
    .not("referred_by_chat_id", "is", null);

  // Map app users <-> linked telegram_id, so we can merge tg-only counts under the app user
  const { data: linked } = await supabase
    .from("app_users")
    .select("id, telegram_id")
    .not("telegram_id", "is", null);
  const tgIdToUserId = new Map<number, string>();
  for (const u of (linked ?? []) as Array<{ id: string; telegram_id: number | string | null }>) {
    if (u.telegram_id !== null && u.telegram_id !== undefined) {
      tgIdToUserId.set(Number(u.telegram_id), u.id);
    }
  }

  // counts keyed by either app user_id (prefixed "u:") or tg chat_id (prefixed "t:")
  const counts = new Map<string, number>();
  for (const r of (appRows ?? []) as Array<{ referred_by_user_id: string }>) {
    const k = `u:${r.referred_by_user_id}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (const r of (tgRows ?? []) as Array<{ referred_by_chat_id: number }>) {
    const chatId = Number(r.referred_by_chat_id);
    const linkedUserId = tgIdToUserId.get(chatId);
    const k = linkedUserId ? `u:${linkedUserId}` : `t:${chatId}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);

  const userIds = top.filter(([k]) => k.startsWith("u:")).map(([k]) => k.slice(2));
  const tgIds = top.filter(([k]) => k.startsWith("t:")).map(([k]) => Number(k.slice(2)));

  let appUsers: Array<{ id: string; username: string; avatar_url: string | null; telegram_id: number | string | null }> = [];
  if (userIds.length) {
    const { data } = await supabase
      .from("app_users")
      .select("id, username, avatar_url, telegram_id")
      .in("id", userIds);
    appUsers = (data as typeof appUsers) ?? [];
  }
  const userMap = new Map(appUsers.map((u) => [u.id, u]));

  let tgRowsInfo: Array<{ chat_id: number; username: string | null; first_name: string | null; last_name: string | null; photo_url: string | null; photo_fetched_at: string | null }> = [];
  if (tgIds.length) {
    const { data } = await supabase
      .from("telegram_interactions")
      .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at")
      .in("chat_id", tgIds);
    tgRowsInfo = ((data ?? []) as any[]).map((r) => ({ ...r, chat_id: Number(r.chat_id) }));
  }
  const tgInfoMap = new Map(tgRowsInfo.map((r) => [Number(r.chat_id), r]));

  // Refresh avatars for both standalone TG entries and linked app users without avatar_url
  const linkedTgForAvatars = appUsers
    .filter((u) => !u.avatar_url && u.telegram_id !== null && u.telegram_id !== undefined)
    .map((u) => Number(u.telegram_id));
  const tgAvatarChatIds = [...new Set<number>([...tgIds, ...linkedTgForAvatars])];
  const avatars = await ensureTgAvatars(
    supabase,
    tgAvatarChatIds.map((chatId) => {
      const info = tgInfoMap.get(chatId);
      return { chat_id: chatId, photo_url: info?.photo_url ?? null, photo_fetched_at: info?.photo_fetched_at ?? null };
    }),
  );

  const leaderboard = await Promise.all(top.map(async ([key, count]) => {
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
    // tg-only
    const chatId = Number(key.slice(2));
    const info = tgInfoMap.get(chatId);
    const username = info ? (await tryDecrypt(info.username)) : null;
    const first = info ? (await tryDecrypt(info.first_name)) : null;
    const last = info ? (await tryDecrypt(info.last_name)) : null;
    const display = username
      ? `@${username}`
      : [first, last].filter(Boolean).join(" ") || `Telegram ${chatId}`;
    return {
      is_me: meChatId !== null && chatId === meChatId,
      username: display,
      avatar_url: avatars.get(chatId) ?? info?.photo_url ?? null,
      count,
      source: "telegram" as const,
    };
  }));

  return leaderboard;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const payload = await req.json().catch(() => ({}));
    const action = payload?.action;
    const sessionToken = typeof payload?.session_token === "string" ? payload.session_token : "";
    const tgInitData = typeof payload?.tg_init_data === "string" ? payload.tg_init_data : "";

    // -------- Telegram-only mode (non-registered user opens the mini app) ----------
    // Available when no valid session is provided but a signed Telegram initData is.
    let tgOnlyUser: { id: number; username?: string; first_name?: string; last_name?: string; photo_url?: string } | null = null;
    if (!sessionToken && tgInitData) {
      tgOnlyUser = await verifyInitDataWithSupabase(supabase, tgInitData);
      if (!tgOnlyUser) return json({ success: false, error: "Telegram non vérifié" }, 401);
    }

    let session: { user_id: string; expires_at: string } | null = null;
    if (sessionToken) {
      const tokenHash = await hashTokenSHA256(sessionToken);
      const { data: s } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(sessionToken)])
        .maybeSingle();
      if (!s || new Date(s.expires_at) < new Date()) {
        if (!tgInitData) return json({ success: false, error: "Session invalide" }, 401);
        // Fallback to Telegram-only mode if initData provided
        tgOnlyUser = await verifyInitDataWithSupabase(supabase, tgInitData);
        if (!tgOnlyUser) return json({ success: false, error: "Session invalide" }, 401);
      } else {
        session = s as { user_id: string; expires_at: string };
      }
    } else if (!tgOnlyUser) {
      return json({ success: false, error: "Token manquant" }, 400);
    }

    // -------- Telegram-only branches ----------
    if (!session && tgOnlyUser) {
      const chatId = Number(tgOnlyUser.id);
      // Ensure interaction row exists (and a referral_code is auto-generated)
      const { data: existing } = await supabase
        .from("telegram_interactions")
        .select("referral_code")
        .eq("chat_id", chatId)
        .maybeSingle();
      let code = (existing as any)?.referral_code as string | null;
      if (!code) {
        await supabase.from("telegram_interactions").upsert(
          {
            chat_id: chatId,
            username: tgOnlyUser.username ?? null,
            first_name: tgOnlyUser.first_name ?? null,
            last_name: tgOnlyUser.last_name ?? null,
          },
          { onConflict: "chat_id" },
        );
        const { data: r } = await supabase
          .from("telegram_interactions")
          .select("referral_code")
          .eq("chat_id", chatId)
          .maybeSingle();
        code = (r as any)?.referral_code || null;
      }

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_username")
        .eq("id", 1)
        .maybeSingle();
      const botUsername = cfg?.bot_username || null;

      if (action === "get") {
        const referralLink = code && botUsername ? `https://t.me/${botUsername}?start=${code}` : null;
        const { count: tgCount } = await supabase
          .from("telegram_interactions")
          .select("chat_id", { count: "exact", head: true })
          .eq("referred_by_chat_id", chatId);

        const display = tgOnlyUser.username
          ? `@${tgOnlyUser.username}`
          : [tgOnlyUser.first_name, tgOnlyUser.last_name].filter(Boolean).join(" ") || `ID ${chatId}`;

        return json({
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
        });
      }

      if (action === "leaderboard") {
        const leaderboard = await computeLeaderboard(supabase, null, chatId);
        return json({ success: true, leaderboard });
      }


      if (action === "my_referrals") {
        const { data: refs } = await supabase
          .from("telegram_interactions")
          .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at, tg_referred_at")
          .eq("referred_by_chat_id", chatId)
          .order("tg_referred_at", { ascending: false });
        const list = (refs ?? []) as any[];
        const avatars = await ensureTgAvatars(
          supabase,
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
        return json({ success: true, referrals: decrypted });
      }

      return json({ success: false, error: "Action inconnue" }, 400);
    }


    // From here on, an app session is guaranteed.
    const sessionUserId = session!.user_id;
    if (action === "get") {
      const { data: user } = await supabase
        .from("app_users")
        .select("referral_code, telegram_id")
        .eq("id", sessionUserId)
        .maybeSingle();

      if (!user) return json({ success: false, error: "Utilisateur introuvable" }, 404);

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_username")
        .eq("id", 1)
        .maybeSingle();

      const botUsername = cfg?.bot_username || null;
      const referralCode = user.referral_code as string;
      const referralLink = botUsername
        ? `https://t.me/${botUsername}?start=${referralCode}`
        : null;

      const { count: referralCount } = await supabase
        .from("telegram_interactions")
        .select("chat_id", { count: "exact", head: true })
        .eq("referred_by_user_id", sessionUserId);

      // If the user has linked a Telegram profile, also count refs made from
      // that profile via the Telegram welcome "referral" button.
      let tgReferralCount = 0;
      let tgReferralCode: string | null = null;
      let tgReferralLink: string | null = null;
      const linkedTgId = (user as any).telegram_id ? Number((user as any).telegram_id) : null;
      if (linkedTgId) {
        const { data: tgRow } = await supabase
          .from("telegram_interactions")
          .select("referral_code")
          .eq("chat_id", linkedTgId)
          .maybeSingle();
        tgReferralCode = (tgRow as any)?.referral_code || null;
        if (tgReferralCode && botUsername) {
          tgReferralLink = `https://t.me/${botUsername}?start=${tgReferralCode}`;
        }
        const { count: tgCount } = await supabase
          .from("telegram_interactions")
          .select("chat_id", { count: "exact", head: true })
          .eq("referred_by_chat_id", linkedTgId);
        tgReferralCount = tgCount ?? 0;
      }

      const totalCount = (referralCount ?? 0) + tgReferralCount;

      // Compute claimable points from referral_tiers
      const { data: tiersRows } = await supabase
        .from("referral_tiers")
        .select("min_referrals, points_reward")
        .order("min_referrals", { ascending: true });
      let earnedPoints = 0;
      for (const t of (tiersRows ?? []) as Array<{ min_referrals: number; points_reward: number }>) {
        if (totalCount >= (t.min_referrals ?? 0)) earnedPoints += t.points_reward ?? 0;
      }
      const { data: meRow } = await supabase
        .from("app_users")
        .select("points_balance, referral_points_claimed")
        .eq("id", sessionUserId)
        .maybeSingle();
      const pointsBalance = Number((meRow as any)?.points_balance ?? 0);
      const claimed = Number((meRow as any)?.referral_points_claimed ?? 0);
      const claimablePoints = Math.max(0, earnedPoints - claimed);

      return json({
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
        claimable_points: claimablePoints,
      });
    }

    if (action === "claim_points") {
      // Atomic-ish claim: re-read, compute, write only the delta.
      // Count referrals (app + linked telegram).
      const { data: refAppRows } = await supabase
        .from("telegram_interactions")
        .select("chat_id")
        .eq("referred_by_user_id", sessionUserId);
      const { data: meU } = await supabase
        .from("app_users")
        .select("telegram_id, points_balance, referral_points_claimed")
        .eq("id", sessionUserId)
        .maybeSingle();
      const linkedTg = (meU as any)?.telegram_id ? Number((meU as any).telegram_id) : null;
      let tgRows: any[] = [];
      if (linkedTg) {
        const { data: tgData } = await supabase
          .from("telegram_interactions")
          .select("chat_id")
          .eq("referred_by_chat_id", linkedTg);
        tgRows = (tgData ?? []) as any[];
      }
      // Distinct referred chats: one interaction attributed via both fields counts once.
      const total = new Set([...((refAppRows ?? []) as any[]), ...tgRows].map((r: any) => String(r.chat_id))).size;

      const { data: tiers } = await supabase
        .from("referral_tiers")
        .select("min_referrals, points_reward");
      let earned = 0;
      for (const t of (tiers ?? []) as Array<{ min_referrals: number; points_reward: number }>) {
        if (total >= (t.min_referrals ?? 0)) earned += t.points_reward ?? 0;
      }
      const already = Number((meU as any)?.referral_points_claimed ?? 0);
      const delta = Math.max(0, earned - already);
      if (delta === 0) {
        return json({ success: false, error: "Aucun gain à récupérer" }, 400);
      }
      const newBalance = Number((meU as any)?.points_balance ?? 0) + delta;
      const { error: upErr } = await supabase
        .from("app_users")
        .update({
          points_balance: newBalance,
          referral_points_claimed: earned,
        })
        .eq("id", sessionUserId);
      if (upErr) return json({ success: false, error: upErr.message }, 500);
      return json({
        success: true,
        claimed_points: delta,
        points_balance: newBalance,
      });
    }

    if (action === "leaderboard") {
      const { data: me } = await supabase
        .from("app_users")
        .select("telegram_id")
        .eq("id", sessionUserId)
        .maybeSingle();
      const meChatId = (me as any)?.telegram_id ? Number((me as any).telegram_id) : null;
      const leaderboard = await computeLeaderboard(supabase, sessionUserId, meChatId);
      return json({ success: true, leaderboard });
    }


    if (action === "my_referrals") {
      // App-user referrals (chat_ids referred via app referral_code)
      const { data: refsApp } = await supabase
        .from("telegram_interactions")
        .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at, referred_at")
        .eq("referred_by_user_id", sessionUserId)
        .order("referred_at", { ascending: false });

      // If user linked a telegram profile, also fetch telegram-to-telegram referrals
      const { data: appUser } = await supabase
        .from("app_users")
        .select("telegram_id")
        .eq("id", sessionUserId)
        .maybeSingle();
      const linkedTgId = (appUser as any)?.telegram_id ? Number((appUser as any).telegram_id) : null;

      let refsTg: any[] = [];
      if (linkedTgId) {
        const { data: r } = await supabase
          .from("telegram_interactions")
          .select("chat_id, username, first_name, last_name, photo_url, photo_fetched_at, tg_referred_at")
          .eq("referred_by_chat_id", linkedTgId)
          .order("tg_referred_at", { ascending: false });
        refsTg = (r ?? []).map((x: any) => ({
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

      // Merge & deduplicate by chat_id (app source wins for the referred_at date)
      const byChat = new Map<number, any>();
      for (const r of (refsApp ?? []) as any[]) {
        byChat.set(Number(r.chat_id), { ...r, source: "app" });
      }
      for (const r of refsTg) {
        if (!byChat.has(Number(r.chat_id))) byChat.set(Number(r.chat_id), r);
      }
      const list = Array.from(byChat.values()) as Array<{
        chat_id: number;
        username: string | null;
        first_name: string | null;
        last_name: string | null;
        photo_url: string | null;
        photo_fetched_at: string | null;
        referred_at: string | null;
        source?: string;
      }>;
      list.sort((a, b) => (b.referred_at || "").localeCompare(a.referred_at || ""));

      const avatars = await ensureTgAvatars(
        supabase,
        list.map((r) => ({
          chat_id: Number(r.chat_id),
          photo_url: r.photo_url,
          photo_fetched_at: r.photo_fetched_at,
        })),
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

      return json({ success: true, referrals: decrypted });
    }


    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e) {
    console.error("user-referral error:", e);
    return json({ success: false, error: (e as Error).message }, 500);
  }
});
