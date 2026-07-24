import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import bcrypt from "https://esm.sh/bcryptjs@2.4.3";
import { verifyInitDataWithSupabase, verifyTelegramInitData, getBotTokens } from "../_shared/telegram-verify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeUsername(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function buildPasswordCandidates(value: string): string[] {
  const normalizedUnicode = value.normalize("NFKC");
  const normalizedSpaces = normalizedUnicode.replace(/[\u00A0\u2007\u202F]/g, " ");
  const trimmed = normalizedSpaces.trim();

  return Array.from(new Set([value, normalizedUnicode, normalizedSpaces, trimmed].filter(Boolean)));
}

function verifyBcryptPassword(candidate: string, storedHash: string): boolean {
  try {
    if (bcrypt.compareSync(candidate, storedHash)) {
      return true;
    }

    // Prefix compatibility for hashes created in different runtimes.
    if (storedHash.startsWith("$2y$")) {
      return bcrypt.compareSync(candidate, `$2b$${storedHash.slice(4)}`);
    }

    if (storedHash.startsWith("$2a$")) {
      return bcrypt.compareSync(candidate, `$2b$${storedHash.slice(4)}`);
    }

    if (storedHash.startsWith("$2b$")) {
      return bcrypt.compareSync(candidate, `$2a$${storedHash.slice(4)}`);
    }

    return false;
  } catch {
    return false;
  }
}

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MINUTES = 15;

async function checkRateLimit(supabase: ReturnType<typeof createClient>, key: string): Promise<boolean> {
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MINUTES * 60 * 1000).toISOString();

  // Clean old entries
  await supabase.from("rate_limits").delete().lt("window_start", windowStart);

  const { data, error } = await supabase
    .from("rate_limits")
    .select("id, attempts")
    .eq("key", key)
    .gte("window_start", windowStart)
    .maybeSingle();

  if (error) {
    console.error("Rate limit check error:", error);
    return false; // allow on error
  }

  if (!data) {
    await supabase.from("rate_limits").insert({ key, attempts: 1, window_start: new Date().toISOString() });
    return false;
  }

  if (data.attempts >= RATE_LIMIT_MAX) {
    return true; // rate limited
  }

  await supabase.from("rate_limits").update({ attempts: data.attempts + 1 }).eq("id", data.id);
  return false;
}

async function resetRateLimit(supabase: ReturnType<typeof createClient>, key: string) {
  await supabase.from("rate_limits").delete().eq("key", key);
}

function getClientIp(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for") || "";
  const first = xff.split(",")[0]?.trim();
  return first || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || null;
}

async function getAesKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptAes(text: string): Promise<string> {
  const key = await getAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const combined = new Uint8Array(iv.length + new Uint8Array(cipher).length);
  combined.set(iv);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const contentType = req.headers.get("content-type") || "";

    // --- upload_avatar: multipart form upload ---
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const sessionToken = formData.get("session_token") as string;
      const file = formData.get("avatar") as File;

      if (!sessionToken || !file) {
        return new Response(
          JSON.stringify({ success: false, error: "Données manquantes" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const tokenHash = await hashTokenSHA256(sessionToken);
      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(sessionToken)])
        .maybeSingle();

      if (!session || new Date(session.expires_at) < new Date()) {
        return new Response(
          JSON.stringify({ success: false, error: "Session invalide" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const allowed = ["image/jpeg", "image/png", "image/webp"];
      if (!allowed.includes(file.type)) {
        return new Response(
          JSON.stringify({ success: false, error: "Format non supporté (JPG, PNG, WebP)" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (file.size > 2 * 1024 * 1024) {
        return new Response(
          JSON.stringify({ success: false, error: "Image trop volumineuse (max 2 Mo)" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const ext = file.type.split("/")[1] === "jpeg" ? "jpg" : file.type.split("/")[1];
      const path = `${session.user_id}/avatar.${ext}`;

      // Delete old avatars
      const { data: existing } = await supabase.storage.from("avatars").list(session.user_id);
      if (existing?.length) {
        await supabase.storage.from("avatars").remove(existing.map((f: { name: string }) => `${session.user_id}/${f.name}`));
      }

      const arrayBuffer = await file.arrayBuffer();
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, arrayBuffer, { contentType: file.type, upsert: true });

      if (uploadError) {
        return new Response(
          JSON.stringify({ success: false, error: "Erreur d'upload" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: urlData } = supabase.storage.from("avatars").getPublicUrl(path);
      const avatarUrl = urlData.publicUrl + "?t=" + Date.now();

      await supabase.from("app_users").update({ avatar_url: avatarUrl }).eq("id", session.user_id);

      return new Response(
        JSON.stringify({ success: true, avatar_url: avatarUrl }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const payload = await req.json();
    const action = payload?.action;

    // --- get_profile: refresh user data from session token ---
    if (action === "get_profile") {
      const sessionToken = typeof payload?.session_token === "string" ? payload.session_token : "";
      if (!sessionToken) {
        return new Response(
          JSON.stringify({ success: false, error: "Token manquant" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const tokenHash = await hashTokenSHA256(sessionToken);
      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(sessionToken)])
        .maybeSingle();

      if (!session || new Date(session.expires_at) < new Date()) {
        return new Response(
          JSON.stringify({ success: false, error: "Session invalide" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Session glissante : on repousse l'expiration à 7 jours à chaque activité.
      try {
        const remaining = new Date(session.expires_at).getTime() - Date.now();
        if (remaining < 6 * 24 * 60 * 60 * 1000) {
          await supabase
            .from("session_tokens")
            .update({ expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() })
            .in("token_hash", [tokenHash, await legacySessionTokenHash(sessionToken)]);
        }
      } catch { /* non bloquant */ }

      const { data: freshUser } = await supabase

        .from("app_users")
        .select("id, username, grade, balance_eur, points_balance, telegram_id, avatar_url, is_banned, ban_reason, ban_until")
        .eq("id", session.user_id)
        .maybeSingle();

      if (!freshUser) {
        return new Response(
          JSON.stringify({ success: false, error: "Utilisateur introuvable" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Si l'utilisateur est banni : auto-unban si expiré, sinon détruit la session et renvoie un message
      if ((freshUser as any).is_banned) {
        const banUntil = (freshUser as any).ban_until as string | null;
        if (banUntil && new Date(banUntil).getTime() <= Date.now()) {
          await supabase
            .from("app_users")
            .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
            .eq("id", freshUser.id);
        } else {
          await supabase.from("session_tokens").delete().eq("user_id", freshUser.id);
          const reason = (freshUser as any).ban_reason as string | null;
          const msg = banUntil
            ? `Compte banni jusqu'au ${new Date(banUntil).toLocaleString("fr-FR")}${reason ? ` — ${reason}` : ""}`
            : `Compte banni définitivement${reason ? ` — ${reason}` : ""}`;
          return new Response(
            JSON.stringify({ success: false, error: msg, banned: true }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      const { is_banned: _ib, ban_reason: _br, ban_until: _bu, ...userOut } = freshUser as any;
      return new Response(
        JSON.stringify({ success: true, user: userOut }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- login_telegram: passwordless login via signed Telegram WebApp initData ---
    if (action === "login_telegram") {
      const initData = typeof payload?.tg_init_data === "string" ? payload.tg_init_data : "";
      if (!initData) {
        return new Response(
          JSON.stringify({ success: false, error: "Vérification Telegram requise (ouvrez l'app depuis Telegram)" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      // SECURITY: tighter replay window (5 min) for passwordless login than the
      // default 24h used for non-credential actions. The verified user comes
      // EXCLUSIVELY from the HMAC-signed Telegram payload — never from any
      // client field.
      const tokens = await getBotTokens(supabase);
      const verified = tokens.length > 0
        ? await verifyTelegramInitData(initData, tokens, 300)
        : null;
      if (!verified) {
        return new Response(
          JSON.stringify({ success: false, error: "Signature Telegram invalide ou expirée" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const tgId = Number(verified.id);
      if (!Number.isFinite(tgId) || tgId <= 0 || !Number.isInteger(tgId)) {
        return new Response(
          JSON.stringify({ success: false, error: "Identifiant Telegram invalide" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Rate limit per Telegram id to prevent brute attempts
      const rlKey = `tglogin:${tgId}`;
      if (await checkRateLimit(supabase, rlKey)) {
        return new Response(
          JSON.stringify({ success: false, error: "Trop de tentatives. Réessayez dans 15 minutes." }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: tgUser } = await supabase
        .from("app_users")
        .select("id, username, grade, balance_eur, points_balance, avatar_url, telegram_id, is_banned, ban_reason, ban_until")
        .eq("telegram_id", tgId)
        .maybeSingle();

      if (!tgUser) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun compte n'est lié à ce profil Telegram" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // SECURITY: strict equality assertion (defense-in-depth against any
      // ORM/coercion bug). The stored telegram_id MUST exactly match the id
      // signed by Telegram. Refuse otherwise.
      const storedTgId = Number((tgUser as any).telegram_id);
      if (!Number.isFinite(storedTgId) || storedTgId !== tgId) {
        return new Response(
          JSON.stringify({ success: false, error: "Profil Telegram non associé à ce compte" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if ((tgUser as any).is_banned) {
        const banUntil = (tgUser as any).ban_until as string | null;
        if (banUntil && new Date(banUntil).getTime() <= Date.now()) {
          await supabase
            .from("app_users")
            .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
            .eq("id", tgUser.id);
        } else {
          const reason = (tgUser as any).ban_reason as string | null;
          const msg = banUntil
            ? `Compte banni jusqu'au ${new Date(banUntil).toLocaleString("fr-FR")}${reason ? ` — ${reason}` : ""}`
            : `Compte banni définitivement${reason ? ` — ${reason}` : ""}`;
          return new Response(
            JSON.stringify({ success: false, error: msg, banned: true }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      await resetRateLimit(supabase, rlKey);

      await supabase
        .from("session_tokens")
        .delete()
        .eq("user_id", tgUser.id)
        .lt("expires_at", new Date().toISOString());

      const sessionToken = generateSessionToken();
      const tokenHash = await hashTokenSHA256(sessionToken);
      await supabase.from("session_tokens").insert({
        user_id: tgUser.id,
        token_hash: tokenHash,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });

      return new Response(
        JSON.stringify({
          success: true,
          user: {
            id: tgUser.id,
            username: tgUser.username,
            grade: tgUser.grade,
            balance_eur: tgUser.balance_eur,
            points_balance: tgUser.points_balance,
            avatar_url: (tgUser as any).avatar_url ?? null,
            telegram_id: storedTgId,
          },
          session_token: sessionToken,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- link_telegram: associate a Telegram user id with current account ---
    if (action === "link_telegram" || action === "unlink_telegram") {
      const sessionToken = typeof payload?.session_token === "string" ? payload.session_token : "";
      if (!sessionToken) {
        return new Response(
          JSON.stringify({ success: false, error: "Token manquant" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const tokenHash = await hashTokenSHA256(sessionToken);
      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(sessionToken)])
        .maybeSingle();
      if (!session || new Date(session.expires_at) < new Date()) {
        return new Response(
          JSON.stringify({ success: false, error: "Session invalide" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (action === "unlink_telegram") {
        await supabase.from("app_users").update({ telegram_id: null }).eq("id", session.user_id);
        return new Response(
          JSON.stringify({ success: true }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // SECURITY: do not trust any telegram_id sent by the client. The user
      // must prove they own that Telegram account by providing a valid signed
      // Telegram WebApp initData. We then use the id from the signed payload.
      const initData = typeof payload?.tg_init_data === "string" ? payload.tg_init_data : "";
      const verified = initData ? await verifyInitDataWithSupabase(supabase, initData) : null;
      if (!verified) {
        return new Response(
          JSON.stringify({ success: false, error: "Vérification Telegram requise (ouvrez l'app depuis Telegram)" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const tgId = Number(verified.id);
      if (!Number.isFinite(tgId) || tgId <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Identifiant Telegram invalide" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Ensure not already linked to another account
      const { data: existing } = await supabase
        .from("app_users")
        .select("id")
        .eq("telegram_id", tgId)
        .maybeSingle();
      if (existing && existing.id !== session.user_id) {
        return new Response(
          JSON.stringify({ success: false, error: "Ce compte Telegram est déjà lié à un autre utilisateur" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: upErr } = await supabase
        .from("app_users")
        .update({ telegram_id: tgId })
        .eq("id", session.user_id);
      if (upErr) {
        return new Response(
          JSON.stringify({ success: false, error: "Erreur lors de la liaison" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- save_preference: save user preferred menu ---
    if (action === "save_preference") {
      const sessionToken = typeof payload?.session_token === "string" ? payload.session_token : "";
      if (!sessionToken) {
        return new Response(
          JSON.stringify({ success: false, error: "Token manquant" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      // Validate session but don't need to do anything DB-side for now
      // (preferred_menu_id is stored client-side only)
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- Standard login flow ---
    const username = typeof payload?.username === "string" ? payload.username : "";
    const password = typeof payload?.password === "string" ? payload.password : "";

    if (!username || !password) {
      return new Response(
        JSON.stringify({ error: "Pseudo et mot de passe requis" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const normalizedUsername = normalizeUsername(username);
    if (!normalizedUsername) {
      return new Response(
        JSON.stringify({ error: "Pseudo et mot de passe requis" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const passwordCandidates = buildPasswordCandidates(password);


    const rateLimitKey = `login:${normalizedUsername}`;
    const isLimited = await checkRateLimit(supabase, rateLimitKey);
    if (isLimited) {
      return new Response(
        JSON.stringify({ error: "Trop de tentatives. Réessayez dans 15 minutes." }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: user, error } = await supabase
      .from("app_users")
      .select("id, username, grade, password_hash, balance_eur, points_balance, avatar_url, is_banned, ban_reason, ban_until")
      .eq("username", normalizedUsername)
      .maybeSingle();

    if (error || !user) {
      return new Response(
        JSON.stringify({ success: false, error: "Pseudo ou mot de passe incorrect" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Vérification ban: si ban expiré, lever automatiquement
    if ((user as any).is_banned) {
      const banUntil = (user as any).ban_until as string | null;
      if (banUntil && new Date(banUntil).getTime() <= Date.now()) {
        await supabase
          .from("app_users")
          .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
          .eq("id", user.id);
      } else {
        const reason = (user as any).ban_reason as string | null;
        const msg = banUntil
          ? `Compte banni jusqu'au ${new Date(banUntil).toLocaleString("fr-FR")}${reason ? ` — ${reason}` : ""}`
          : `Compte banni définitivement${reason ? ` — ${reason}` : ""}`;
        return new Response(
          JSON.stringify({ success: false, error: msg }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // Support bcrypt variants and legacy SHA-256 hashes.
    let passwordValid = false;
    let matchedPassword: string | null = null;

    if (user.password_hash.startsWith("$2")) {
      for (const candidate of passwordCandidates) {
        if (verifyBcryptPassword(candidate, user.password_hash)) {
          passwordValid = true;
          matchedPassword = candidate;
          break;
        }
      }
    } else {
      // Legacy SHA-256 — verify then migrate to bcrypt
      for (const candidate of passwordCandidates) {
        const encoder = new TextEncoder();
        const data = encoder.encode(candidate);
        const hashBuffer = await crypto.subtle.digest("SHA-256", data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const sha256Hash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

        if (sha256Hash === user.password_hash) {
          passwordValid = true;
          matchedPassword = candidate;
          break;
        }
      }

      if (passwordValid && matchedPassword) {
        const bcryptHash = bcrypt.hashSync(matchedPassword, 10);
        await supabase.from("app_users").update({ password_hash: bcryptHash }).eq("id", user.id);
      }
    }

    if (!passwordValid) {
      return new Response(
        JSON.stringify({ success: false, error: "Pseudo ou mot de passe incorrect" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Reset rate limit on success
    await resetRateLimit(supabase, rateLimitKey);

    // Clean up expired sessions for this user
    await supabase
      .from("session_tokens")
      .delete()
      .eq("user_id", user.id)
      .lt("expires_at", new Date().toISOString());

    // Generate and persist session token
    const sessionToken = generateSessionToken();
    const tokenHash = await hashTokenSHA256(sessionToken);

    await supabase.from("session_tokens").insert({
      user_id: user.id,
      token_hash: tokenHash,
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });

    // Track client IP (IPv4/IPv6) — encrypted at rest (AES-GCM)
    const clientIp = getClientIp(req);
    if (clientIp) {
      try {
        const encryptedIp = await encryptAes(clientIp);
        await supabase
          .from("app_users")
          .update({ last_ip: encryptedIp, last_ip_at: new Date().toISOString() })
          .eq("id", user.id);
      } catch (e) {
        console.error("encrypt ip error:", e);
      }
    }


    // Fire webhook (non-blocking)
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      fetch(`${supabaseUrl}/functions/v1/plugin-api`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${serviceKey}` },
        body: JSON.stringify({ action: "fire_event", event_name: "user.login", payload: { user_id: user.id, username: user.username } }),
      }).catch(() => {});
    } catch {}

    return new Response(
      JSON.stringify({
        success: true,
        user: { id: user.id, username: user.username, grade: user.grade, balance_eur: user.balance_eur, points_balance: user.points_balance, avatar_url: (user as any).avatar_url ?? null },
        session_token: sessionToken,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Login error:", error);
    return new Response(
      JSON.stringify({ error: "Erreur serveur" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
