/**
 * Suivi IP / empreinte visiteur + contrôle de bannissement (server-only).
 * Port fidèle de l'edge function `track-ip`, y compris le schéma de chiffrement
 * legacy (clé dérivée de AES_ENCRYPTION_KEY, IV concaténé en base64).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { verifyTelegramInitData } from "@/lib/server/telegram-verify.server";

export const VISITOR_COOKIE_NAME = "pm_vid";
export const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 2;
const MAX_UA_LENGTH = 1024;

const db = () => supabaseAdmin as any;

function getKeyMaterial(): string {
  const raw = process.env["AES_ENCRYPTION_KEY"];
  if (raw && raw.trim()) return raw.trim();
  const fallback = process.env["SUPABASE_SERVICE_ROLE_KEY"] || process.env["SUPABASE_URL"] || "plugs-market-fallback";
  return `fallback:${fallback}`;
}

let cachedKey: CryptoKey | null = null;
async function getKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const keyBytes = new TextEncoder().encode(getKeyMaterial().slice(0, 32).padEnd(32, "0"));
  cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return cachedKey;
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv);
  combined.set(cipher, iv.length);
  let binary = "";
  for (let i = 0; i < combined.length; i++) binary += String.fromCharCode(combined[i]);
  return btoa(binary);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function isUuidLike(value: string): boolean {
  return /^[a-f0-9-]{16,64}$/i.test(value);
}

async function getBotTokensLegacy(): Promise<string[]> {
  const { data: cfg } = await db()
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  const key = await getKey();
  const tokens: string[] = [];
  for (const raw of [cfg?.bot_token_encrypted, cfg?.backup_bot_token_encrypted]) {
    if (!raw) continue;
    try {
      const combined = Uint8Array.from(atob(raw as string), (c) => c.charCodeAt(0));
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12) }, key, combined.slice(12));
      tokens.push(new TextDecoder().decode(plain));
    } catch {
      /* ignore */
    }
  }
  return tokens;
}

export interface TrackIpInput {
  body: Record<string, any>;
  ip: string | null;
  userAgent: string;
  visitorUid: string;
}

export interface TrackIpResult {
  success: boolean;
  tracked?: boolean;
  trackedSite?: boolean;
  trackedTg?: boolean;
  banned?: boolean;
  ban?: { scope: string; reason: string | null; until: string | null } | null;
  visitor_uid: string;
}

export async function trackIp({ body, ip, userAgent: rawUa, visitorUid }: TrackIpInput): Promise<TrackIpResult> {
  if (!ip) return { success: true, tracked: false, visitor_uid: visitorUid };

  const userAgent = rawUa.length > MAX_UA_LENGTH ? rawUa.slice(0, MAX_UA_LENGTH) : rawUa;
  const sessionToken = typeof body?.session_token === "string" ? body.session_token : undefined;
  const initData = typeof body?.telegram_init_data === "string" ? body.telegram_init_data : "";

  const pickHash = (v: unknown): string | null => {
    if (typeof v !== "string") return null;
    const s = v.trim();
    if (s.length < 4 || s.length > 128) return null;
    return s;
  };
  const fpCanvas = pickHash(body?.fp_canvas);
  const fpWebgl = pickHash(body?.fp_webgl);
  const fpAudio = pickHash(body?.fp_audio);
  const fpCombined = pickHash(body?.fp_combined);
  const fpInstallId =
    typeof body?.fp_install_id === "string" && /^[a-f0-9-]{16,64}$/i.test(body.fp_install_id.trim())
      ? body.fp_install_id.trim()
      : null;

  let tgUser: any = null;
  if (initData) {
    const tokens = await getBotTokensLegacy();
    if (tokens.length) tgUser = await verifyTelegramInitData(initData, tokens);
  }
  const tgChatId = Number(tgUser?.id);

  const safeEncrypt = async (v: string | null): Promise<string | null> => {
    if (!v) return null;
    try {
      return await encrypt(v);
    } catch {
      return null;
    }
  };
  const encryptOrNull = async (value: unknown) =>
    typeof value === "string" && value.trim() ? await safeEncrypt(value.trim()) : null;

  const encryptedIp = await safeEncrypt(ip);
  const encryptedUa = userAgent ? await safeEncrypt(userAgent) : null;
  const ipHash = await sha256Hex(ip);
  const uaHash = userAgent ? await sha256Hex(userAgent) : "";
  const now = new Date().toISOString();

  let trackedSite = false;
  let trackedTg = false;
  let banInfo: { scope: string; reason: string | null; until: string | null } | null = null;

  const isActiveBan = (banUntil: string | null | undefined): boolean =>
    !banUntil || new Date(banUntil).getTime() > Date.now();

  async function recordSession(opts: { subjectKey: string; userId?: string | null; chatId?: number | null }) {
    try {
      const { data: existing } = await db()
        .from("user_session_history")
        .select("id, seen_count")
        .eq("subject_key", opts.subjectKey)
        .eq("ip_hash", ipHash)
        .eq("ua_hash", uaHash)
        .maybeSingle();

      const fpPatch: Record<string, unknown> = {};
      if (visitorUid) fpPatch.visitor_uid = visitorUid;
      if (fpCanvas) fpPatch.fp_canvas_hash = fpCanvas;
      if (fpWebgl) fpPatch.fp_webgl_hash = fpWebgl;
      if (fpAudio) fpPatch.fp_audio_hash = fpAudio;
      if (fpCombined) fpPatch.fp_combined_hash = fpCombined;
      if (fpInstallId) fpPatch.device_hash = await sha256Hex(`iid:${fpInstallId}:${uaHash}`);
      else if (fpCombined && uaHash) fpPatch.device_hash = await sha256Hex(`${fpCombined}:${uaHash}`);

      if (existing?.id) {
        await db()
          .from("user_session_history")
          .update({
            last_seen_at: now,
            seen_count: (existing.seen_count || 1) + 1,
            ip_encrypted: encryptedIp,
            user_agent_encrypted: encryptedUa,
            ...fpPatch,
          })
          .eq("id", existing.id);
      } else {
        await db().from("user_session_history").insert({
          subject_key: opts.subjectKey,
          user_id: opts.userId ?? null,
          telegram_chat_id: opts.chatId ?? null,
          ip_hash: ipHash,
          ua_hash: uaHash,
          ip_encrypted: encryptedIp,
          user_agent_encrypted: encryptedUa,
          first_seen_at: now,
          last_seen_at: now,
          seen_count: 1,
          ...fpPatch,
        });
      }
    } catch {
      /* ignore */
    }
  }

  if (sessionToken) {
    const { data: session } = await db()
      .from("session_tokens")
      .select("user_id, expires_at")
      .in("token_hash", [await hashSessionToken(sessionToken), await legacySessionTokenHash(sessionToken)])
      .maybeSingle();

    if (session && new Date(session.expires_at) > new Date()) {
      const patch: Record<string, unknown> = { last_ip: encryptedIp, last_ip_at: now };
      if (encryptedUa) patch.last_user_agent = encryptedUa;
      await db().from("app_users").update(patch).eq("id", session.user_id);
      await recordSession({ subjectKey: `user:${session.user_id}`, userId: session.user_id as string });
      trackedSite = true;

      const { data: appUser } = await db()
        .from("app_users")
        .select("is_banned, ban_reason, ban_until")
        .eq("id", session.user_id)
        .maybeSingle();
      if (appUser?.is_banned && isActiveBan(appUser.ban_until)) {
        banInfo = { scope: "user", reason: appUser.ban_reason ?? null, until: appUser.ban_until ?? null };
      }
    }
  }

  if (Number.isFinite(tgChatId) && tgChatId > 0) {
    const telegramPatch: Record<string, unknown> = {
      chat_id: tgChatId,
      last_ip: encryptedIp,
      last_ip_at: now,
      last_seen_at: now,
      used_main_bot: true,
      bot_source: "main",
    };
    if (encryptedUa) telegramPatch.last_user_agent = encryptedUa;
    if (tgUser) {
      const username = await encryptOrNull(tgUser.username);
      const firstName = await encryptOrNull(tgUser.first_name);
      const lastName = await encryptOrNull(tgUser.last_name);
      const languageCode = await encryptOrNull(tgUser.language_code);
      if (username) telegramPatch.username = username;
      if (firstName) telegramPatch.first_name = firstName;
      if (lastName) telegramPatch.last_name = lastName;
      if (languageCode) telegramPatch.language_code = languageCode;
    }

    const { error: tgError } = await db().from("telegram_interactions").upsert(telegramPatch, { onConflict: "chat_id" });
    trackedTg = !tgError;

    const appPatch: Record<string, unknown> = { last_ip: encryptedIp, last_ip_at: now };
    if (encryptedUa) appPatch.last_user_agent = encryptedUa;
    const { data: linkedUser } = await db()
      .from("app_users")
      .update(appPatch)
      .eq("telegram_id", tgChatId)
      .select("id, is_banned, ban_reason, ban_until")
      .maybeSingle();

    await recordSession({ subjectKey: `tg:${tgChatId}`, chatId: tgChatId, userId: linkedUser?.id ?? null });
    if (linkedUser?.id) {
      await recordSession({ subjectKey: `user:${linkedUser.id}`, userId: linkedUser.id as string });
      if (!banInfo && linkedUser.is_banned && isActiveBan(linkedUser.ban_until)) {
        banInfo = { scope: "user", reason: linkedUser.ban_reason ?? null, until: linkedUser.ban_until ?? null };
      }
    }

    if (!banInfo) {
      const { data: tgRow } = await db()
        .from("telegram_interactions")
        .select("is_banned, ban_reason, ban_until")
        .eq("chat_id", tgChatId)
        .maybeSingle();
      if (tgRow?.is_banned && isActiveBan(tgRow.ban_until)) {
        banInfo = { scope: "telegram", reason: tgRow.ban_reason ?? null, until: tgRow.ban_until ?? null };
      }
    }
  }

  const fingerprint = await sha256Hex(`${ipHash}|${uaHash}`);
  const deterministicVisitorId = fingerprint.slice(0, 32);
  const anonDeviceHash = fpInstallId
    ? await sha256Hex(`iid:${fpInstallId}:${uaHash}`)
    : fpCombined && uaHash
      ? await sha256Hex(`${fpCombined}:${uaHash}`)
      : null;
  const anonymousKey = fpInstallId
    ? `visitor:iid:${fpInstallId}`
    : anonDeviceHash
      ? `visitor:dev:${anonDeviceHash}`
      : fpCombined
        ? `visitor:fp:${fpCombined}`
        : visitorUid
          ? `visitor:${visitorUid}`
          : `visitor:${deterministicVisitorId}`;

  if (!trackedSite && (!Number.isFinite(tgChatId) || tgChatId <= 0)) {
    await recordSession({ subjectKey: anonymousKey });
  }

  if (!banInfo) {
    const { data: vban } = await db()
      .from("banned_visitors")
      .select("reason, ban_until")
      .eq("visitor_id", deterministicVisitorId)
      .maybeSingle();
    if (vban && isActiveBan(vban.ban_until)) {
      banInfo = { scope: "visitor", reason: vban.reason ?? null, until: vban.ban_until ?? null };
    }
  }

  return { success: true, trackedSite, trackedTg, banned: !!banInfo, ban: banInfo, visitor_uid: visitorUid };
}
