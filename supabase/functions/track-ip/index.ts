import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const COOKIE_NAME = "pm_vid";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 2; // 2 years
const MAX_UA_LENGTH = 1024;            // cap user-agent before encryption / storage
const MAX_BODY_BYTES = 16 * 1024;      // 16 KB request body cap

// Allowed origins for credentialed CORS. Anything else falls back to a
// non-credentialed wildcard response, so third-party sites can never coerce
// the browser into sending / receiving the httpOnly visitor cookie.
// Hôtes autorisés : dérivés du secret NAME_DOMAINE (aucun domaine en dur).
const ALLOWED_ORIGIN_HOSTS = new Set<string>(
  (() => {
    const raw = (Deno.env.get("NAME_DOMAINE") || "")
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, "");
    if (!raw) return [] as string[];
    const bare = raw.replace(/^www\./i, "");
    return [bare, `www.${bare}`];
  })(),
);
const ALLOWED_ORIGIN_SUFFIXES = [".lovable.app", ".lovable.dev"];

function isAllowedOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") {
      return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
    }
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
    if (ALLOWED_ORIGIN_HOSTS.has(u.hostname)) return true;
    return ALLOWED_ORIGIN_SUFFIXES.some((s) => u.hostname.endsWith(s));
  } catch {
    return false;
  }
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function buildCors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  if (origin && isAllowedOrigin(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Vary": "Origin",
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    };
  }
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  };
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq) === name) {
      return decodeURIComponent(part.slice(eq + 1));
    }
  }
  return null;
}

function buildSetCookie(value: string): string {
  return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=None`;
}

function isUuidLike(v: string): boolean {
  return /^[a-f0-9-]{16,64}$/i.test(v);
}

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * REMIX-SAFE : sur un projet fraîchement remixé, le secret AES_ENCRYPTION_KEY
 * peut ne pas encore exister. Sans repli, encrypt() levait une exception et
 * TOUT l'enregistrement de session (dont les fingerprints) était perdu.
 * On dérive donc une clé de repli déterministe depuis la service role key.
 */
function getKeyMaterial(): string {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY");
  if (raw && raw.trim()) return raw.trim();
  const fallback = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_URL") || "plugs-market-fallback";
  return `fallback:${fallback}`;
}

async function getKey(): Promise<CryptoKey> {
  const raw = getKeyMaterial();
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}


async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const combined = new Uint8Array(iv.length + new Uint8Array(cipher).length);
  combined.set(iv);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decrypt(b64: string): Promise<string> {
  const key = await getKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

async function verifyTelegramInitData(initData: string, botTokens: string[]) {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const dataCheckString = Array.from(params.keys()).sort().map((k) => `${k}=${params.get(k)}`).join("\n");
    for (const botToken of botTokens) {
      const secretKey = await crypto.subtle.importKey("raw", new TextEncoder().encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const secret = await crypto.subtle.sign("HMAC", secretKey, new TextEncoder().encode(botToken));
      const hmacKey = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const sig = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(dataCheckString));
      const computed = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
      if (timingSafeEqualHex(computed, hash)) {
        const user = JSON.parse(params.get("user") || "null");
        return user?.id ? user : null;
      }
    }
  } catch (e) {
    console.error("verify Telegram initData error:", e);
  }
  return null;
}

async function getBotTokens(supabase: ReturnType<typeof createClient>): Promise<string[]> {
  const { data: cfg } = await supabase
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  const tokens: string[] = [];
  try { if (cfg?.bot_token_encrypted) tokens.push(await decrypt(cfg.bot_token_encrypted)); } catch {}
  try { if (cfg?.backup_bot_token_encrypted) tokens.push(await decrypt(cfg.backup_bot_token_encrypted)); } catch {}
  return tokens;
}

async function encryptOrNull(value: unknown): Promise<string | null> {
  return typeof value === "string" && value.trim() ? await encrypt(value.trim()) : null;
}

function getClientIp(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for") || "";
  const first = xff.split(",")[0]?.trim();
  return first || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || null;
}

Deno.serve(async (req) => {
  const corsHeaders = buildCors(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Read/issue persistent visitor cookie (httpOnly, Secure, SameSite=None)
  let visitorUid = readCookie(req, COOKIE_NAME);
  let setCookieValue: string | null = null;
  if (!visitorUid || !isUuidLike(visitorUid)) {
    visitorUid = crypto.randomUUID();
    setCookieValue = buildSetCookie(visitorUid);
  }

  const respHeaders: Record<string, string> = { ...corsHeaders, "Content-Type": "application/json" };
  if (setCookieValue) respHeaders["Set-Cookie"] = setCookieValue;

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const ip = getClientIp(req);
    if (!ip) {
      return new Response(
        JSON.stringify({ success: true, tracked: false, visitor_uid: visitorUid }),
        { status: 200, headers: respHeaders }
      );
    }

    const rawUserAgent = req.headers.get("user-agent") || "";
    // Cap UA to prevent DB bloat / DoS via oversized headers.
    const userAgent = rawUserAgent.length > MAX_UA_LENGTH
      ? rawUserAgent.slice(0, MAX_UA_LENGTH)
      : rawUserAgent;

    // Cap request body before parsing to avoid memory blow-ups from huge fp_* fields.
    let body: any = {};
    try {
      const raw = await req.text();
      if (raw.length <= MAX_BODY_BYTES) {
        body = JSON.parse(raw);
      }
    } catch { body = {}; }
    const sessionToken: string | undefined = typeof body?.session_token === "string" ? body.session_token : undefined;
    const initData = typeof body?.telegram_init_data === "string" ? body.telegram_init_data : "";

    // Hardware fingerprint signals (canvas / webgl / audio). Each is a hex SHA-256.
    const pickHash = (v: unknown): string | null => {
      if (typeof v !== "string") return null;
      const s = v.trim();
      if (s.length < 4 || s.length > 128) return null;
      return s;
    };
    const fpCanvas = pickHash(body?.fp_canvas);
    const fpWebgl = pickHash(body?.fp_webgl);
    const fpAudio = pickHash(body?.fp_audio);
    const fpEnv = pickHash(body?.fp_env);
    const fpCombined = pickHash(body?.fp_combined);
    const fpInstallId = typeof body?.fp_install_id === "string" && /^[a-f0-9-]{16,64}$/i.test(body.fp_install_id.trim())
      ? body.fp_install_id.trim()
      : null;

    let tgUser: any = null;

    // SECURITY: only trust the Telegram identity proven by a valid signed initData.
    if (initData) {
      tgUser = await verifyTelegramInitData(initData, await getBotTokens(supabase));
    }

    const tgChatId = Number(tgUser?.id);

    // Le chiffrement ne doit jamais bloquer l'enregistrement du fingerprint.
    const safeEncrypt = async (v: string | null): Promise<string | null> => {
      if (!v) return null;
      try { return await encrypt(v); } catch (e) { console.error("encrypt error:", e); return null; }
    };
    const encryptedIp = await safeEncrypt(ip);
    const encryptedUa = userAgent ? await safeEncrypt(userAgent) : null;

    const ipHash = await hashTokenSHA256(ip);
    const uaHash = userAgent ? await hashTokenSHA256(userAgent) : "";
    const now = new Date().toISOString();
    let trackedSite = false;
    let trackedTg = false;
    let banInfo: { scope: string; reason: string | null; until: string | null } | null = null;

    function isActiveBan(banUntil: string | null | undefined): boolean {
      if (!banUntil) return true;
      return new Date(banUntil).getTime() > Date.now();
    }

    async function recordSession(opts: { subjectKey: string; userId?: string | null; chatId?: number | null }) {
      try {
        const { data: existing } = await supabase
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
        // device_hash v2 : on inclut install_id (UUID persistant côté client en
        // localStorage + IndexedDB + cookie js) pour garantir l'unicité par
        // installation, même quand iOS Safari / Telegram WebView normalise
        // canvas/webgl/audio à des valeurs identiques entre iPhones différents.
        // Hiérarchie d'identité, du plus fort au plus faible :
        //   install_id (UUID navigateur) > device_hash (fp+UA) > fp_combined
        if (fpInstallId) {
          fpPatch.device_hash = await hashTokenSHA256(`iid:${fpInstallId}:${uaHash}`);
        } else if (fpCombined && uaHash) {
          fpPatch.device_hash = await hashTokenSHA256(`${fpCombined}:${uaHash}`);
        }


        if (existing?.id) {
          await supabase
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
          await supabase.from("user_session_history").insert({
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
      } catch (e) {
        console.error("record session history error:", e);
      }
    }

    // Site user via session token
    if (sessionToken) {
      const tokenHash = await hashSessionToken(sessionToken);
      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(sessionToken)])
        .maybeSingle();

      if (session && new Date(session.expires_at) > new Date()) {
        const patch: Record<string, unknown> = { last_ip: encryptedIp, last_ip_at: now };
        if (encryptedUa) patch.last_user_agent = encryptedUa;
        await supabase.from("app_users").update(patch).eq("id", session.user_id);
        await recordSession({ subjectKey: `user:${session.user_id}`, userId: session.user_id as string });
        trackedSite = true;

        const { data: appUser } = await supabase
          .from("app_users")
          .select("is_banned, ban_reason, ban_until")
          .eq("id", session.user_id)
          .maybeSingle();
        if (appUser?.is_banned && isActiveBan(appUser.ban_until)) {
          banInfo = { scope: "user", reason: appUser.ban_reason ?? null, until: appUser.ban_until ?? null };
        }
      }
    }

    // Telegram Mini App user via chat id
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

      const { error: tgError } = await supabase
        .from("telegram_interactions")
        .upsert(telegramPatch, { onConflict: "chat_id" });
      if (tgError) console.error("track telegram ip update error:", tgError);
      trackedTg = !tgError;

      const appPatch: Record<string, unknown> = { last_ip: encryptedIp, last_ip_at: now };
      if (encryptedUa) appPatch.last_user_agent = encryptedUa;
      const { data: linkedUser, error: appTgError } = await supabase
        .from("app_users")
        .update(appPatch)
        .eq("telegram_id", tgChatId)
        .select("id, is_banned, ban_reason, ban_until")
        .maybeSingle();
      if (appTgError) console.error("track linked app user ip error:", appTgError);

      await recordSession({ subjectKey: `tg:${tgChatId}`, chatId: tgChatId, userId: linkedUser?.id ?? null });
      if (linkedUser?.id) {
        await recordSession({ subjectKey: `user:${linkedUser.id}`, userId: linkedUser.id as string });
        if (!banInfo && linkedUser.is_banned && isActiveBan(linkedUser.ban_until)) {
          banInfo = { scope: "user", reason: linkedUser.ban_reason ?? null, until: linkedUser.ban_until ?? null };
        }
      }

      if (!banInfo) {
        const { data: tgRow } = await supabase
          .from("telegram_interactions")
          .select("is_banned, ban_reason, ban_until")
          .eq("chat_id", tgChatId)
          .maybeSingle();
        if (tgRow?.is_banned && isActiveBan(tgRow.ban_until)) {
          banInfo = { scope: "telegram", reason: tgRow.ban_reason ?? null, until: tgRow.ban_until ?? null };
        }
      }
    }

    // Anonymous visitor history — prefer device_hash (fp + UA) for stable identity
    // across cookie loss / Safari ITP / private mode, while keeping distinct buckets
    // when the same fingerprint is reused from another browser/app.
    const fingerprint = await hashTokenSHA256(`${ipHash}|${uaHash}`);
    const deterministicVisitorId = fingerprint.slice(0, 32);
    const anonDeviceHash = fpInstallId
      ? await hashTokenSHA256(`iid:${fpInstallId}:${uaHash}`)
      : (fpCombined && uaHash ? await hashTokenSHA256(`${fpCombined}:${uaHash}`) : null);
    const anonymousKey = fpInstallId
      ? `visitor:iid:${fpInstallId}`
      : anonDeviceHash
        ? `visitor:dev:${anonDeviceHash}`
        : fpCombined
          ? `visitor:fp:${fpCombined}`
          : (visitorUid ? `visitor:${visitorUid}` : `visitor:${deterministicVisitorId}`);

    if (!trackedSite && (!Number.isFinite(tgChatId) || tgChatId <= 0)) {
      await recordSession({ subjectKey: anonymousKey });
    }


    // Visitor ban check (IP+UA fingerprint, kept for backwards compatibility)
    if (!banInfo) {
      const { data: vban } = await supabase
        .from("banned_visitors")
        .select("reason, ban_until")
        .eq("visitor_id", deterministicVisitorId)
        .maybeSingle();
      if (vban && isActiveBan(vban.ban_until)) {
        banInfo = { scope: "visitor", reason: vban.reason ?? null, until: vban.ban_until ?? null };
      }
    }

    return new Response(
      JSON.stringify({ success: true, trackedSite, trackedTg, banned: !!banInfo, ban: banInfo, visitor_uid: visitorUid }),
      { status: 200, headers: respHeaders }
    );
  } catch (e) {
    console.error("track-ip error:", e);
    return new Response(
      JSON.stringify({ success: false, error: "internal" }),
      { status: 200, headers: respHeaders }
    );
  }
});


