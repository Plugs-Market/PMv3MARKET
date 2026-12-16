/**
 * Bloc AUTHENTIFICATION (server-only) — port fidèle des edge functions
 * `auth-login`, `auth-register`, `auth-recover`, `auth-logout` et
 * `auth-providers-status` vers TanStack Start.
 *
 * Sécurité conservée : bcrypt (variantes $2a/$2b/$2y), migration des anciens
 * hash SHA-256, rate-limiting, sessions glissantes 7 jours, vérification
 * Telegram signée (HMAC) et chiffrement AES de l'IP.
 */
import bcrypt from "bcryptjs";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { getBotTokens, verifyTelegramInitData, verifyInitData } from "@/lib/server/telegram-verify.server";
import { notifyAdmin, siteBaseUrl } from "@/lib/server/notify-admin.server";
import { WORDLIST } from "./wordlist";
import { fireWebhooks } from "@/lib/plugins/plugin-events.server";

const db = () => supabaseAdmin as any;

type Result = Record<string, any>;

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/* ---------------------------------------------------------------- helpers */

function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeUsername(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function buildPasswordCandidates(value: string): string[] {
  const normalizedUnicode = value.normalize("NFKC");
  const normalizedSpaces = normalizedUnicode.replace(/[\u00A0\u2007\u202F]/g, " ");
  const trimmed = normalizedSpaces.trim();
  return Array.from(new Set([value, normalizedUnicode, normalizedSpaces, trimmed].filter(Boolean)));
}

function verifyBcryptPassword(candidate: string, storedHash: string): boolean {
  try {
    if (bcrypt.compareSync(candidate, storedHash)) return true;
    if (storedHash.startsWith("$2y$")) return bcrypt.compareSync(candidate, `$2b$${storedHash.slice(4)}`);
    if (storedHash.startsWith("$2a$")) return bcrypt.compareSync(candidate, `$2b$${storedHash.slice(4)}`);
    if (storedHash.startsWith("$2b$")) return bcrypt.compareSync(candidate, `$2a$${storedHash.slice(4)}`);
    return false;
  } catch {
    return false;
  }
}

async function hashSHA256(value: string): Promise<string> {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Chiffrement AES-GCM "legacy Telegram" (iv+ciphertext concaténés, base64). */
async function encryptAesLegacy(text: string): Promise<string> {
  const raw = process.env["AES_ENCRYPTION_KEY"] || "";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0")),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv);
  combined.set(cipher, iv.length);
  let binary = "";
  for (const b of combined) binary += String.fromCharCode(b);
  return btoa(binary);
}

async function checkRateLimit(key: string, max: number, windowMinutes: number): Promise<boolean> {
  const windowStart = new Date(Date.now() - windowMinutes * 60 * 1000).toISOString();
  await db().from("rate_limits").delete().lt("window_start", windowStart);
  const { data, error } = await db()
    .from("rate_limits")
    .select("id, attempts")
    .eq("key", key)
    .gte("window_start", windowStart)
    .maybeSingle();
  if (error) return false;
  if (!data) {
    await db().from("rate_limits").insert({ key, attempts: 1, window_start: new Date().toISOString() });
    return false;
  }
  if (data.attempts >= max) return true;
  await db().from("rate_limits").update({ attempts: data.attempts + 1 }).eq("id", data.id);
  return false;
}

async function resetRateLimit(key: string) {
  await db().from("rate_limits").delete().eq("key", key);
}

async function sessionTokenHashes(token: string) {
  return [await hashSessionToken(token), await legacySessionTokenHash(token)];
}

async function resolveSession(token: string): Promise<{ user_id: string; expires_at: string } | null> {
  const { data } = await db()
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", await sessionTokenHashes(token))
    .maybeSingle();
  if (!data || new Date(data.expires_at) < new Date()) return null;
  return data;
}

async function issueSession(userId: string): Promise<string> {
  await db().from("session_tokens").delete().eq("user_id", userId).lt("expires_at", new Date().toISOString());
  const token = generateSessionToken();
  await db().from("session_tokens").insert({
    user_id: userId,
    token_hash: await hashSessionToken(token),
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  });
  return token;
}

function banMessage(banUntil: string | null, reason: string | null): string {
  return banUntil
    ? `Compte banni jusqu'au ${new Date(banUntil).toLocaleString("fr-FR")}${reason ? ` — ${reason}` : ""}`
    : `Compte banni définitivement${reason ? ` — ${reason}` : ""}`;
}

/** Renvoie null si l'utilisateur n'est pas banni (auto-unban si expiré). */
async function checkBan(user: any): Promise<string | null> {
  if (!user?.is_banned) return null;
  const banUntil = (user.ban_until as string | null) ?? null;
  if (banUntil && new Date(banUntil).getTime() <= Date.now()) {
    await db()
      .from("app_users")
      .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
      .eq("id", user.id);
    return null;
  }
  return banMessage(banUntil, (user.ban_reason as string | null) ?? null);
}

async function firePluginEvent(eventName: string, payload: Record<string, unknown>) {
  try {
    await fireWebhooks(eventName, payload);
  } catch {
    /* non bloquant */
  }
}

/* ------------------------------------------------------------- get_profile */

export async function getProfile(sessionToken: string): Promise<Result> {
  if (!sessionToken) return { success: false, error: "Token manquant" };
  const session = await resolveSession(sessionToken);
  if (!session) return { success: false, error: "Session invalide" };

  // Session glissante : prolongation à 7 jours dès qu'il reste moins de 6 jours.
  try {
    if (new Date(session.expires_at).getTime() - Date.now() < 6 * 24 * 60 * 60 * 1000) {
      await db()
        .from("session_tokens")
        .update({ expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString() })
        .in("token_hash", await sessionTokenHashes(sessionToken));
    }
  } catch {
    /* non bloquant */
  }

  const { data: freshUser } = await db()
    .from("app_users")
    .select("id, username, grade, balance_eur, points_balance, telegram_id, avatar_url, is_banned, ban_reason, ban_until")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!freshUser) return { success: false, error: "Utilisateur introuvable" };

  const banned = await checkBan(freshUser);
  if (banned) {
    await db().from("session_tokens").delete().eq("user_id", freshUser.id);
    return { success: false, error: banned, banned: true };
  }

  const { is_banned: _ib, ban_reason: _br, ban_until: _bu, ...userOut } = freshUser as any;
  return { success: true, user: userOut };
}

/* -------------------------------------------------------------- login flow */

export async function loginWithPassword(
  username: string,
  password: string,
  clientIp: string | null,
): Promise<Result> {
  if (!username || !password) return { success: false, error: "Pseudo et mot de passe requis" };
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) return { success: false, error: "Pseudo et mot de passe requis" };

  const rateLimitKey = `login:${normalizedUsername}`;
  if (await checkRateLimit(rateLimitKey, 5, 15)) {
    return { success: false, error: "Trop de tentatives. Réessayez dans 15 minutes." };
  }

  const { data: user, error } = await db()
    .from("app_users")
    .select("id, username, grade, password_hash, balance_eur, points_balance, avatar_url, is_banned, ban_reason, ban_until")
    .eq("username", normalizedUsername)
    .maybeSingle();
  if (error || !user) return { success: false, error: "Pseudo ou mot de passe incorrect" };

  const banned = await checkBan(user);
  if (banned) return { success: false, error: banned };

  const candidates = buildPasswordCandidates(password);
  let passwordValid = false;
  let matchedPassword: string | null = null;

  if (String(user.password_hash).startsWith("$2")) {
    for (const candidate of candidates) {
      if (verifyBcryptPassword(candidate, user.password_hash)) {
        passwordValid = true;
        matchedPassword = candidate;
        break;
      }
    }
  } else {
    for (const candidate of candidates) {
      if ((await hashSHA256(candidate)) === user.password_hash) {
        passwordValid = true;
        matchedPassword = candidate;
        break;
      }
    }
    if (passwordValid && matchedPassword) {
      await db()
        .from("app_users")
        .update({ password_hash: bcrypt.hashSync(matchedPassword, 10) })
        .eq("id", user.id);
    }
  }

  if (!passwordValid) return { success: false, error: "Pseudo ou mot de passe incorrect" };

  await resetRateLimit(rateLimitKey);
  const sessionToken = await issueSession(user.id);

  if (clientIp) {
    try {
      await db()
        .from("app_users")
        .update({ last_ip: await encryptAesLegacy(clientIp), last_ip_at: new Date().toISOString() })
        .eq("id", user.id);
    } catch (e) {
      console.error("encrypt ip error:", e);
    }
  }

  await firePluginEvent("user.login", { user_id: user.id, username: user.username });

  return {
    success: true,
    user: {
      id: user.id,
      username: user.username,
      grade: user.grade,
      balance_eur: user.balance_eur,
      points_balance: user.points_balance,
      avatar_url: user.avatar_url ?? null,
    },
    session_token: sessionToken,
  };
}

/* ---------------------------------------------------------- login telegram */

/** Mot de passe aléatoire fort (lisible, sans caractères ambigus). */
function generateRandomPassword(length = 16): string {
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((n) => alphabet[n % alphabet.length]).join("");
}

/** Base de pseudo dérivée du profil Telegram (username, sinon prénom + nom). */
function telegramUsernameBase(profile: { username?: string; first_name?: string; last_name?: string }): string {
  const raw =
    (profile.username || "").trim() ||
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim();
  let base = normalizeUsername(raw)
    .replace(/[^a-z0-9._ -]/g, "")
    .replace(/\s+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  if (base.length < 3) base = `tg_${base}`.slice(0, 30);
  if (base.length < 3) base = "membre";
  return base.slice(0, 26);
}

/** Trouve un pseudo libre à partir d'une base (suffixe numérique si nécessaire). */
async function findFreeUsername(base: string): Promise<string | null> {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}${attempt + 1}`.slice(0, 30);
    const { data, error } = await db().from("app_users").select("id").eq("username", candidate).maybeSingle();
    if (error) return null;
    if (!data) return candidate;
  }
  return null;
}

/** Inscription automatique d'un profil Telegram non encore relié à un compte. */
async function autoRegisterTelegramUser(
  profile: { id: number; username?: string; first_name?: string; last_name?: string },
): Promise<Result> {
  const username = await findFreeUsername(telegramUsernameBase(profile));
  if (!username) return { success: false, error: "Impossible de générer un pseudo disponible" };

  const password = generateRandomPassword();
  const passwordHash = bcrypt.hashSync(password, 10);

  let seedPhrase = "";
  let seedHash = "";
  for (let attempt = 0; attempt < 10 && !seedPhrase; attempt += 1) {
    const candidate = generateSeedPhrase();
    const candidateHash = await hashSHA256(candidate);
    const { data: existing, error } = await db()
      .from("app_users")
      .select("id")
      .eq("seed_hash", candidateHash)
      .maybeSingle();
    if (error) return { success: false, error: "Erreur lors de la création du compte" };
    if (!existing) {
      seedPhrase = candidate;
      seedHash = candidateHash;
    }
  }
  if (!seedPhrase) return { success: false, error: "Erreur lors de la création du compte" };

  const { data: created, error: insertError } = await db()
    .from("app_users")
    .insert({
      username,
      password_hash: passwordHash,
      seed_hash: seedHash,
      telegram_id: profile.id,
      grades: ["membre"],
    })
    .select("id, username, grade, balance_eur, points_balance, avatar_url, telegram_id")
    .single();
  if (insertError || !created) return { success: false, error: "Erreur lors de la création du compte" };

  // Récompense d'inscription (identique au parcours classique).
  try {
    const { data: cfg } = await db()
      .from("points_rewards_config")
      .select("points, enabled")
      .eq("rule_key", "signup")
      .maybeSingle();
    if (cfg?.enabled && cfg.points > 0) {
      await db().from("points_rewards_pending").insert({ user_id: created.id, rule_key: "signup", points: cfg.points });
    }
  } catch (e) {
    console.error("signup reward insert error:", e);
  }

  void notifyAdmin(
    "user_registered",
    { username },
    { text: "👥 Voir les utilisateurs", url: `${siteBaseUrl()}/?admin=users` },
  );
  await firePluginEvent("user.registered", { username });

  return { success: true, user: created, credentials: { username, password, seed_phrase: seedPhrase } };
}

export async function checkTelegramLinked(initData: string): Promise<Result> {
  if (!initData) return { linked: false, verified: false };
  const tokens = await getBotTokens();
  const verified = tokens.length > 0 ? await verifyTelegramInitData(initData, tokens, 300) : null;
  if (!verified) return { linked: false, verified: false };

  const tgId = Number(verified.id);
  if (!Number.isFinite(tgId) || tgId <= 0 || !Number.isInteger(tgId)) {
    return { linked: false, verified: false };
  }

  const { data } = await db().from("app_users").select("id").eq("telegram_id", tgId).maybeSingle();
  // `telegram_id` n'est renvoyé qu'APRÈS vérification HMAC de l'initData : il
  // permet au client de détecter un décalage entre le compte connecté et le
  // compte Telegram réellement utilisé pour ouvrir la Mini App.
  return { linked: !!data, verified: true, telegram_id: tgId, user_id: data?.id ?? null };
}

export async function loginTelegram(initData: string): Promise<Result> {
  if (!initData) {
    return { success: false, error: "Vérification Telegram requise (ouvrez l'app depuis Telegram)" };
  }
  // Fenêtre anti-rejeu resserrée (5 min) pour une connexion sans mot de passe.
  const tokens = await getBotTokens();
  const verified = tokens.length > 0 ? await verifyTelegramInitData(initData, tokens, 300) : null;
  if (!verified) return { success: false, error: "Signature Telegram invalide ou expirée" };

  const tgId = Number(verified.id);
  if (!Number.isFinite(tgId) || tgId <= 0 || !Number.isInteger(tgId)) {
    return { success: false, error: "Identifiant Telegram invalide" };
  }

  const rlKey = `tglogin:${tgId}`;
  if (await checkRateLimit(rlKey, 5, 15)) {
    return { success: false, error: "Trop de tentatives. Réessayez dans 15 minutes." };
  }

  const { data: tgUser } = await db()
    .from("app_users")
    .select("id, username, grade, balance_eur, points_balance, avatar_url, telegram_id, is_banned, ban_reason, ban_until")
    .eq("telegram_id", tgId)
    .maybeSingle();

  // Aucun compte lié : inscription automatique puis connexion immédiate.
  if (!tgUser) {
    const created = await autoRegisterTelegramUser({
      id: tgId,
      username: verified.username,
      first_name: verified.first_name,
      last_name: verified.last_name,
    });
    if (!created.success) return created;

    await resetRateLimit(rlKey);
    const newSession = await issueSession(created.user.id);
    return {
      success: true,
      created: true,
      credentials: created.credentials,
      user: {
        id: created.user.id,
        username: created.user.username,
        grade: created.user.grade ?? "membre",
        balance_eur: created.user.balance_eur ?? 0,
        points_balance: created.user.points_balance ?? 0,
        avatar_url: created.user.avatar_url ?? null,
        telegram_id: tgId,
      },
      session_token: newSession,
    };
  }


  const storedTgId = Number(tgUser.telegram_id);
  if (!Number.isFinite(storedTgId) || storedTgId !== tgId) {
    return { success: false, error: "Profil Telegram non associé à ce compte" };
  }

  const banned = await checkBan(tgUser);
  if (banned) return { success: false, error: banned, banned: true };

  await resetRateLimit(rlKey);
  const sessionToken = await issueSession(tgUser.id);

  return {
    success: true,
    user: {
      id: tgUser.id,
      username: tgUser.username,
      grade: tgUser.grade,
      balance_eur: tgUser.balance_eur,
      points_balance: tgUser.points_balance,
      avatar_url: tgUser.avatar_url ?? null,
      telegram_id: storedTgId,
    },
    session_token: sessionToken,
  };
}

/* ------------------------------------------------------- link / unlink TG */

export async function linkTelegram(sessionToken: string, initData: string): Promise<Result> {
  if (!sessionToken) return { success: false, error: "Token manquant" };
  const session = await resolveSession(sessionToken);
  if (!session) return { success: false, error: "Session invalide" };

  const verified = initData ? await verifyInitData(initData) : null;
  if (!verified) {
    return { success: false, error: "Vérification Telegram requise (ouvrez l'app depuis Telegram)" };
  }
  const tgId = Number(verified.id);
  if (!Number.isFinite(tgId) || tgId <= 0) return { success: false, error: "Identifiant Telegram invalide" };

  const { data: existing } = await db().from("app_users").select("id").eq("telegram_id", tgId).maybeSingle();
  if (existing && existing.id !== session.user_id) {
    return { success: false, error: "Ce compte Telegram est déjà lié à un autre utilisateur" };
  }

  const { error } = await db().from("app_users").update({ telegram_id: tgId }).eq("id", session.user_id);
  if (error) return { success: false, error: "Erreur lors de la liaison" };
  return { success: true };
}

export async function unlinkTelegram(sessionToken: string): Promise<Result> {
  if (!sessionToken) return { success: false, error: "Token manquant" };
  const session = await resolveSession(sessionToken);
  if (!session) return { success: false, error: "Session invalide" };
  await db().from("app_users").update({ telegram_id: null }).eq("id", session.user_id);
  return { success: true };
}

/* -------------------------------------------------------------- préférence */

export async function savePreference(sessionToken: string): Promise<Result> {
  if (!sessionToken) return { success: false, error: "Token manquant" };
  return { success: true };
}

/* ------------------------------------------------------------------ avatar */

export async function uploadAvatar(
  sessionToken: string,
  file: { type: string; size: number; bytes: ArrayBuffer },
): Promise<Result> {
  if (!sessionToken || !file) return { success: false, error: "Données manquantes" };
  const session = await resolveSession(sessionToken);
  if (!session) return { success: false, error: "Session invalide" };

  const allowed = ["image/jpeg", "image/png", "image/webp"];
  if (!allowed.includes(file.type)) return { success: false, error: "Format non supporté (JPG, PNG, WebP)" };
  if (file.size > 2 * 1024 * 1024) return { success: false, error: "Image trop volumineuse (max 2 Mo)" };

  const subtype = file.type.split("/")[1];
  const ext = subtype === "jpeg" ? "jpg" : subtype;
  const path = `${session.user_id}/avatar_${Date.now()}.${ext}`;

  const { data: existing } = await db().storage.from("avatars").list(session.user_id);
  if (existing?.length) {
    await db()
      .storage.from("avatars")
      .remove(existing.map((f: { name: string }) => `${session.user_id}/${f.name}`));
  }

  const { error: uploadError } = await db()
    .storage.from("avatars")
    .upload(path, file.bytes, { contentType: file.type, upsert: true, cacheControl: "31536000, immutable" });
  if (uploadError) return { success: false, error: "Erreur d'upload" };

  const { data: urlData } = db().storage.from("avatars").getPublicUrl(path);
  const avatarUrl = `${urlData.publicUrl}?t=${Date.now()}`;
  await db().from("app_users").update({ avatar_url: avatarUrl }).eq("id", session.user_id);
  return { success: true, avatar_url: avatarUrl };
}

/* ------------------------------------------------------------------ logout */

export async function logout(sessionToken: string): Promise<Result> {
  if (!sessionToken) return { success: true };
  try {
    await db().from("session_tokens").delete().in("token_hash", await sessionTokenHashes(sessionToken));
  } catch (e) {
    console.error("Logout error:", e);
  }
  return { success: true };
}

/* ---------------------------------------------------------------- register */

function generateSeedPhrase(): string {
  const indices = new Uint32Array(16);
  crypto.getRandomValues(indices);
  return Array.from(indices).map((n) => WORDLIST[n % WORDLIST.length]).join(" ");
}

function normalizeSeedPhrase(seedPhrase: string): string {
  return seedPhrase.trim().toLowerCase().split(/\s+/).join(" ");
}

export async function generateSeed(): Promise<Result> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const seedPhrase = generateSeedPhrase();
    const seedHash = await hashSHA256(seedPhrase);
    const { data: existing, error } = await db().from("app_users").select("id").eq("seed_hash", seedHash).maybeSingle();
    if (error) return { success: false, error: "Erreur lors de la génération" };
    if (!existing) {
      return { success: true, seed_phrase: seedPhrase, message: "Phrase de récupération générée" };
    }
  }
  return { success: false, error: "Erreur lors de la génération" };
}

export async function register(input: {
  username: string;
  password: string;
  seedPhrase: string;
  /** Ignoré (audit F3) : gardé pour la compatibilité des appels. */
  telegramId?: number | null;
  clientIp?: string | null;
}): Promise<Result> {
  const { username, password, seedPhrase } = input;
  if (!username || !password || !seedPhrase) {
    return { success: false, error: "Pseudo, mot de passe et phrase de récupération requis" };
  }

  const rateLimitKey = `register:${input.clientIp || "unknown"}`;
  if (await checkRateLimit(rateLimitKey, 3, 30)) {
    return { success: false, error: "Trop de tentatives d'inscription. Réessayez dans 30 minutes." };
  }

  const normalizedUsername = username.toLowerCase().trim();
  if (normalizedUsername.length < 3 || normalizedUsername.length > 30) {
    return { success: false, error: "Le pseudo doit contenir entre 3 et 30 caractères" };
  }
  if (password.length < 8) {
    return { success: false, error: "Le mot de passe doit contenir au moins 8 caractères" };
  }

  const normalizedSeed = normalizeSeedPhrase(seedPhrase);
  if (normalizedSeed.split(" ").length !== 16) {
    return { success: false, error: "La phrase de récupération doit contenir exactement 16 mots" };
  }

  const { data: existingUsername, error: usernameError } = await db()
    .from("app_users")
    .select("id")
    .eq("username", normalizedUsername)
    .maybeSingle();
  if (usernameError) return { success: false, error: "Erreur lors de la vérification du pseudo" };
  if (existingUsername) return { success: false, error: "Ce pseudo est déjà pris" };

  const passwordHash = bcrypt.hashSync(password, 10);
  const seedHash = await hashSHA256(normalizedSeed);

  const { data: existingSeed, error: seedError } = await db()
    .from("app_users")
    .select("id")
    .eq("seed_hash", seedHash)
    .maybeSingle();
  if (seedError) return { success: false, error: "Erreur lors de la vérification de la phrase" };
  if (existingSeed) return { success: false, error: "Cette phrase de récupération est déjà utilisée" };

  const insertPayload: Record<string, unknown> = {
    username: normalizedUsername,
    password_hash: passwordHash,
    seed_hash: seedHash,
  };
  // SÉCURITÉ (audit F3) : jamais d'identifiant Telegram fourni par le client à l'inscription.
  // Le compte Telegram se relie ensuite par linkTelegram / loginTelegram (initData signé).
  if (input.clientIp) {
    try {
      insertPayload.last_ip = await encryptAesLegacy(input.clientIp);
      insertPayload.last_ip_at = new Date().toISOString();
    } catch (e) {
      console.error("encrypt ip error:", e);
    }
  }

  const { data: insertedUser, error: insertError } = await db()
    .from("app_users")
    .insert(insertPayload)
    .select("id")
    .single();
  if (insertError) return { success: false, error: "Erreur lors de la création du compte" };

  try {
    const { data: cfg } = await db()
      .from("points_rewards_config")
      .select("points, enabled")
      .eq("rule_key", "signup")
      .maybeSingle();
    if (cfg?.enabled && cfg.points > 0 && insertedUser?.id) {
      await db().from("points_rewards_pending").insert({
        user_id: insertedUser.id,
        rule_key: "signup",
        points: cfg.points,
      });
    }
  } catch (e) {
    console.error("signup reward insert error:", e);
  }

  void notifyAdmin(
    "user_registered",
    { username: normalizedUsername },
    { text: "👥 Voir les utilisateurs", url: `${siteBaseUrl()}/?admin=users` },
  );

  await firePluginEvent("user.registered", { username: normalizedUsername });

  return { success: true, message: "Compte créé avec succès" };
}

/* ----------------------------------------------------------------- recover */

export async function recover(input: {
  seedPhrase: string;
  newPassword: string;
  newUsername?: string;
  tgInitData?: string;
}): Promise<Result> {
  const { seedPhrase, newPassword } = input;
  if (!seedPhrase || !newPassword) {
    return { success: false, error: "Phrase de récupération et nouveau mot de passe requis" };
  }
  if (newPassword.length < 8) {
    return { success: false, error: "Le mot de passe doit contenir au moins 8 caractères" };
  }

  const normalizedUsername = (input.newUsername || "").toLowerCase().trim();
  if (normalizedUsername && (normalizedUsername.length < 3 || normalizedUsername.length > 30)) {
    return { success: false, error: "Le pseudo doit contenir entre 3 et 30 caractères" };
  }

  const rateLimitKey = `recover:${await hashSHA256(seedPhrase.substring(0, 20))}`;
  if (await checkRateLimit(rateLimitKey, 5, 15)) {
    return { success: false, error: "Trop de tentatives. Réessayez dans 15 minutes." };
  }

  const seedHash = await hashSHA256(normalizeSeedPhrase(seedPhrase));
  const { data: user, error: userError } = await db()
    .from("app_users")
    .select("id, username")
    .eq("seed_hash", seedHash)
    .maybeSingle();
  if (userError) return { success: false, error: "Erreur lors de la vérification de la phrase" };
  if (!user) return { success: false, error: "Phrase de récupération invalide" };

  if (normalizedUsername && normalizedUsername !== user.username) {
    const { data: clash, error: clashError } = await db()
      .from("app_users")
      .select("id")
      .eq("username", normalizedUsername)
      .maybeSingle();
    if (clashError) return { success: false, error: "Erreur lors de la vérification du pseudo" };
    if (clash) return { success: false, error: "Ce pseudo est déjà pris" };
  }

  const updatePayload: Record<string, unknown> = { password_hash: bcrypt.hashSync(newPassword, 10) };
  if (normalizedUsername) updatePayload.username = normalizedUsername;

  if (input.tgInitData) {
    const verified = await verifyInitData(input.tgInitData);
    if (!verified) return { success: false, error: "Vérification Telegram invalide" };
    const tgId = Number(verified.id);
    if (Number.isFinite(tgId) && tgId > 0) {
      const { data: clash } = await db().from("app_users").select("id").eq("telegram_id", tgId).maybeSingle();
      if (clash && clash.id !== user.id) {
        return { success: false, error: "Ce compte Telegram est déjà lié à un autre utilisateur" };
      }
      updatePayload.telegram_id = tgId;
    }
  }

  const { data: updatedUser, error: updateError } = await db()
    .from("app_users")
    .update(updatePayload)
    .eq("id", user.id)
    .select("id, username")
    .single();
  if (updateError) return { success: false, error: "Erreur lors de la mise à jour" };

  await db().from("session_tokens").delete().eq("user_id", user.id);

  return {
    success: true,
    user: { id: updatedUser.id, username: updatedUser.username },
    message: "Compte mis à jour avec succès",
  };
}

/* -------------------------------------------------------- providers status */

export async function providersStatus(): Promise<Result> {
  let telegram_enabled = false;
  let discord_login_enabled = false;

  try {
    const { data: tg } = await db()
      .from("telegram_config")
      .select("is_connected, bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();
    telegram_enabled = !!(tg && tg.is_connected && tg.bot_token_encrypted);
  } catch {
    /* table absente sur remix legacy */
  }

  try {
    const { count } = await db()
      .from("discord_verification_links")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true)
      .eq("is_login_verifier", true);
    discord_login_enabled = (count || 0) > 0;
  } catch {
    /* table absente sur remix legacy */
  }

  return { telegram_enabled, discord_login_enabled };
}
