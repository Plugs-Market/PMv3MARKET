// Flux OAuth Discord public (redirections navigateur) porté depuis l'ancienne
// fonction Cloud `discord-verify`.
//
// Actions GET publiques : `start` (vérification via lien), `login_start`
// (connexion au site via Discord) et `callback` (retour OAuth Discord).
//
// L'URL de redirection OAuth est dérivée de la requête entrante, ce qui permet
// à l'ancienne adresse et à la nouvelle de fonctionner en parallèle tant que
// les deux sont déclarées côté portail développeur Discord.

import { createClient } from "@supabase/supabase-js";
import { decryptAES } from "@/lib/crypto/aes.server";
import { hashSessionToken } from "@/lib/server/session.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";

const DISCORD_API = "https://discord.com/api/v10";

function db() {
  return createClient<any>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    { auth: { persistSession: false } },
  );
}

function redirect(to: string, setCookie?: string) {
  const headers = new Headers({ Location: to });
  if (setCookie) headers.append("Set-Cookie", setCookie);
  return new Response(null, { status: 302, headers });
}

// Audit F15 : la connexion Discord est liée au navigateur qui l'a démarrée (cookie HttpOnly
// posé par login_start, exigé au retour). Un lien de retour envoyé par un tiers ne connecte plus
// la victime au compte de ce tiers.
const LOGIN_COOKIE = "pm_dlogin";
function loginCookie(value: string, maxAge: number) {
  return `${LOGIN_COOKIE}=${value}; Path=/api/public/discord-verify; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function readCookie(req: Request, name: string): string {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}
async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(d).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function htmlPage(title: string, body: string, ok = true) {
  const color = ok ? "#10b981" : "#ef4444";
  return new Response(
    `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;font-family:system-ui,-apple-system,sans-serif;background:#0a0a0f;color:#e2e8f0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;">
<div style="max-width:480px;width:100%;background:rgba(20,20,30,.8);border:1px solid ${color};border-radius:16px;padding:32px;text-align:center;box-shadow:0 0 40px ${color}40;">
<div style="font-size:48px;margin-bottom:16px;">${ok ? "✓" : "✗"}</div>
<h1 style="margin:0 0 12px;font-size:22px;color:${color};">${title}</h1>
<div style="color:#94a3b8;font-size:14px;line-height:1.5;">${body}</div>
</div></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function discordBot(path: string, botToken: string, init?: RequestInit) {
  const res = await fetch(`${DISCORD_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bot ${botToken}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: res.ok, status: res.status, body };
}


/**
 * Chiffrement historique du module Discord (clé brute tronquée à 32 octets,
 * payload base64 = iv || ciphertext). Identique à `discord-verify.server.ts`
 * afin que les valeurs écrites par le panel admin restent lisibles ici.
 */
async function discordKey(): Promise<CryptoKey> {
  const raw = process.env["AES_ENCRYPTION_KEY"]!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptDiscord(text: string): Promise<string> {
  const key = await discordKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ct), iv.length);
  let binary = "";
  for (let i = 0; i < combined.length; i++) binary += String.fromCharCode(combined[i]!);
  return btoa(binary);
}

async function decryptDiscord(payload: string): Promise<string | null> {
  // Format "iv:ct" → ancien helper AES partagé.
  if (payload.includes(":")) {
    const out = await decryptAES(payload).catch(() => null);
    return out && out !== payload ? out : null;
  }
  try {
    const key = await discordKey();
    const bin = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bin.slice(0, 12) },
      key,
      bin.slice(12),
    );
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

async function loadConfig(supabase: any) {
  const { data } = await supabase
    .from("discord_config")
    .select("bot_token_encrypted, oauth_client_id, oauth_client_secret_encrypted, application_id")
    .eq("id", 1)
    .maybeSingle();
  if (!data) return null;
  const botToken = data.bot_token_encrypted
    ? await decryptDiscord(data.bot_token_encrypted)
    : null;
  const clientSecret = data.oauth_client_secret_encrypted
    ? await decryptDiscord(data.oauth_client_secret_encrypted)
    : null;
  return { botToken, clientId: data.oauth_client_id || data.application_id || null, clientSecret };
}

async function tryAssignRole(botToken: string, guildId: string, userId: string, roleId: string) {
  return discordBot(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, botToken, { method: "PUT" });
}

async function addMemberToGuild(
  botToken: string,
  guildId: string,
  userId: string,
  accessToken: string,
  roleIds: string[] = [],
) {
  return discordBot(`/guilds/${guildId}/members/${userId}`, botToken, {
    method: "PUT",
    body: JSON.stringify({ access_token: accessToken, roles: roleIds }),
  });
}

function randomHex(bytes: number) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function defaultAvatar(id: string) {
  return `https://cdn.discordapp.com/embed/avatars/${(BigInt(id) >> 22n) % 6n}.png`;
}

export async function handleDiscordVerifyOAuth(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const qsAction = url.searchParams.get("action");
  if (!qsAction || !["start", "callback", "login_start"].includes(qsAction)) {
    return htmlPage("Requête invalide", "Action inconnue.", false);
  }

  const supabase = db();
  const SITE = siteBaseUrl();
  // La redirection OAuth doit correspondre exactement à celle enregistrée chez Discord.
  const redirectUri = `${url.origin}${url.pathname}?action=callback`;

  const config = await loadConfig(supabase);
  if (!config?.clientId || !config?.clientSecret || !config?.botToken) {
    const stateParam = url.searchParams.get("state") || "";
    const isLoginFlow = qsAction === "login_start" || (qsAction === "callback" && stateParam.startsWith("LOGIN:"));
    if (isLoginFlow) {
      return redirect(`${SITE}/#discord_login_error=${encodeURIComponent("Connexion Discord indisponible : configuration manquante.")}`);
    }
    return htmlPage("Configuration manquante", "Le bot Discord ou l'OAuth2 n'est pas configuré.", false);
  }

  // ---------- start : vérification via lien ----------
  if (qsAction === "start") {
    const linkToken = url.searchParams.get("token") || "";
    const { data: link } = await supabase
      .from("discord_verification_links")
      .select("*")
      .eq("token", linkToken)
      .maybeSingle();
    if (!link || !link.is_active) return htmlPage("Lien invalide", "Ce lien de vérification n'existe pas ou est désactivé.", false);
    if (link.expires_at && new Date(link.expires_at) < new Date()) return htmlPage("Lien expiré", "Ce lien a expiré.", false);
    if (link.max_uses != null && link.uses_count >= link.max_uses) return htmlPage("Lien épuisé", "Ce lien a atteint son nombre maximum d'utilisations.", false);

    const oauthUrl = new URL("https://discord.com/api/oauth2/authorize");
    oauthUrl.searchParams.set("client_id", config.clientId);
    oauthUrl.searchParams.set("redirect_uri", redirectUri);
    oauthUrl.searchParams.set("response_type", "code");
    oauthUrl.searchParams.set("scope", "identify guilds.join");
    oauthUrl.searchParams.set("state", linkToken);
    oauthUrl.searchParams.set("prompt", "consent");
    return redirect(oauthUrl.toString());
  }

  // ---------- login_start : connexion au site via Discord ----------
  if (qsAction === "login_start") {
    // SECURITY: nonce aléatoire à usage unique (anti Login CSRF / Session Fixation).
    const nonce = randomHex(32);
    await supabase
      .from("discord_login_states")
      .delete()
      .lt("created_at", new Date(Date.now() - 15 * 60 * 1000).toISOString());
    const { error: insErr } = await supabase.from("discord_login_states").insert({ state: nonce });
    if (insErr) {
      return redirect(`${SITE}/#discord_login_error=${encodeURIComponent("Initialisation de la connexion Discord impossible.")}`);
    }
    const oauthUrl = new URL("https://discord.com/api/oauth2/authorize");
    oauthUrl.searchParams.set("client_id", config.clientId);
    oauthUrl.searchParams.set("redirect_uri", redirectUri);
    oauthUrl.searchParams.set("response_type", "code");
    oauthUrl.searchParams.set("scope", "identify");
    oauthUrl.searchParams.set("state", `LOGIN:${nonce}`);
    oauthUrl.searchParams.set("prompt", "none");
    return redirect(oauthUrl.toString(), loginCookie(nonce, 15 * 60));
  }

  // ---------- callback ----------
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return htmlPage("Requête invalide", "Paramètres manquants.", false);

  const exchange = async () => {
    const form = new URLSearchParams({
      client_id: config.clientId!,
      client_secret: config.clientSecret!,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    });
    const res = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    return res;
  };

  const fetchMe = async (accessToken: string) =>
    fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${accessToken}` } });

  // ===== Branche liaison de compte : state = "L:<intentId>" =====
  if (state.startsWith("L:")) {
    const intentId = state.slice(2);
    const { data: intent } = await supabase
      .from("discord_link_intents")
      .select("*")
      .eq("id", intentId)
      .maybeSingle();
    if (!intent) return htmlPage("Lien expiré", "La demande de liaison est introuvable.", false);
    if (intent.consumed_at) return htmlPage("Déjà utilisé", "Cette demande de liaison a déjà été consommée.", false);
    if (new Date(intent.expires_at as string) < new Date()) return htmlPage("Lien expiré", "La demande de liaison a expiré (15 min).", false);

    const tRes = await exchange();
    if (!tRes.ok) return htmlPage("Erreur OAuth", "Échange du code échoué.", false);
    const tok = await tRes.json();
    const accessToken = tok.access_token as string;
    const refreshToken = tok.refresh_token as string;
    const expiresIn = Number(tok.expires_in || 0);

    const meRes = await fetchMe(accessToken);
    if (!meRes.ok) return htmlPage("Erreur Discord", "Impossible de récupérer le profil.", false);
    const me = await meRes.json();
    const avatar = me.avatar
      ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png`
      : defaultAvatar(me.id);

    const { data: existingDiscord } = await supabase
      .from("discord_verified_users")
      .select("id, app_user_id")
      .eq("discord_id", me.id)
      .maybeSingle();
    if (existingDiscord?.app_user_id && existingDiscord.app_user_id !== intent.app_user_id) {
      return htmlPage("Compte Discord déjà lié", "Ce compte Discord est déjà associé à un autre utilisateur de la plateforme.", false);
    }

    // SECURITY: la liaison n'est pas effectuée ici — elle est finalisée depuis
    // la session applicative de l'utilisateur.
    // Audit F20 : clé de finalisation remise UNIQUEMENT au navigateur qui a fait l'OAuth
    // (fragment #dlk) ; l'initiateur de la demande ne peut pas finaliser sans elle.
    const finalizeKey = randomHex(32);
    await supabase.from("discord_link_intents").update({
      pending_discord_id: String(me.id),
      pending_payload: {
        access_token: await encryptDiscord(accessToken),
        refresh_token: refreshToken ? await encryptDiscord(refreshToken) : null,
        token_expires_at: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
        discord_username: me.username,
        discord_global_name: me.global_name || null,
        avatar,
        email: me.email || null,
        finalize_key_hash: await sha256Hex(finalizeKey),
      },
      pending_at: new Date().toISOString(),
    }).eq("id", intent.id);

    return redirect(`${SITE}/?finalize_discord_link=${intent.id}#dlk=${finalizeKey}`);
  }

  // ===== Branche connexion : state = "LOGIN:<nonce>" =====
  if (state.startsWith("LOGIN:") || state === "LOGIN") {
    const clearCookie = loginCookie("", 0);
    const loginError = (msg: string) => redirect(`${SITE}/#discord_login_error=${encodeURIComponent(msg)}`, clearCookie);

    const nonce = state.startsWith("LOGIN:") ? state.slice(6) : "";
    if (!nonce || !/^[a-f0-9]{32,128}$/i.test(nonce)) {
      return loginError("Requête de connexion Discord invalide.");
    }
    // Audit F15 : ce navigateur doit être celui qui a démarré la connexion.
    if (readCookie(req, LOGIN_COOKIE) !== nonce) {
      return loginError("Connexion Discord démarrée depuis un autre navigateur. Réessayez depuis cette page.");
    }
    const { data: stateRow, error: stateErr } = await supabase
      .from("discord_login_states")
      .delete()
      .eq("state", nonce)
      .select("created_at")
      .maybeSingle();
    if (stateErr || !stateRow) return loginError("Lien de connexion Discord expiré ou déjà utilisé.");
    if (new Date(stateRow.created_at as string).getTime() < Date.now() - 15 * 60 * 1000) {
      return loginError("Lien de connexion Discord expiré, réessayez.");
    }

    const tRes = await exchange();
    if (!tRes.ok) return loginError("Échange du code OAuth Discord échoué.");
    const tok = await tRes.json();
    const meRes = await fetchMe(tok.access_token as string);
    if (!meRes.ok) return loginError("Impossible de récupérer le profil Discord.");
    const me = await meRes.json();

    const { data: vu } = await supabase
      .from("discord_verified_users")
      .select("id, app_user_id, is_banned, ban_until, ban_reason")
      .eq("discord_id", me.id)
      .maybeSingle();
    if (!vu || !vu.app_user_id) {
      return loginError("Aucun compte de la plateforme n'est lié à ce profil Discord. Connectez-vous avec votre mot de passe puis liez votre compte Discord depuis vos paramètres.");
    }
    if (vu.is_banned && (!vu.ban_until || new Date(vu.ban_until as string) > new Date())) {
      return loginError(`Ce compte Discord est banni${vu.ban_reason ? ` : ${vu.ban_reason}` : ""}.`);
    }

    const { data: appUser } = await supabase
      .from("app_users")
      .select("id, is_banned, ban_until, ban_reason")
      .eq("id", vu.app_user_id)
      .maybeSingle();
    if (!appUser) return loginError("Le compte lié n'existe plus.");
    if (appUser.is_banned && (!appUser.ban_until || new Date(appUser.ban_until as string) > new Date())) {
      return loginError(`Ce compte est banni${appUser.ban_reason ? ` : ${appUser.ban_reason}` : ""}.`);
    }

    const sessionToken = randomHex(32);
    await supabase.from("session_tokens").insert({
      user_id: appUser.id,
      token_hash: await hashSessionToken(sessionToken),
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });
    await supabase
      .from("discord_verified_users")
      .update({ last_verified_at: new Date().toISOString() })
      .eq("id", vu.id);

    // Le token passe par le fragment (#) pour ne pas être journalisé.
    return redirect(`${SITE}/#discord_login=${sessionToken}`, clearCookie);
  }

  // ===== Branche vérification classique : state = token de lien =====
  const { data: link } = await supabase
    .from("discord_verification_links")
    .select("*")
    .eq("token", state)
    .maybeSingle();
  if (!link || !link.is_active) return htmlPage("Lien invalide", "Lien expiré ou désactivé.", false);
  // Audit F6 : mêmes contrôles qu'à `start` (on peut revenir ici sans passer par `start`),
  // puis réservation atomique d'une utilisation (rendue si l'ajout au serveur échoue).
  if (link.expires_at && new Date(link.expires_at) < new Date()) return htmlPage("Lien expiré", "Ce lien a expiré.", false);
  if (link.max_uses != null && link.uses_count >= link.max_uses) return htmlPage("Lien épuisé", "Ce lien a atteint son nombre maximum d'utilisations.", false);

  const tokRes = await exchange();
  if (!tokRes.ok) {
    return htmlPage("Erreur OAuth", "Échange du code échoué.", false);
  }
  const tok = await tokRes.json();
  const accessToken = tok.access_token as string;
  const refreshToken = tok.refresh_token as string;
  const expiresIn = Number(tok.expires_in || 0);

  const meRes = await fetchMe(accessToken);
  if (!meRes.ok) return htmlPage("Erreur Discord", "Impossible de récupérer le profil.", false);
  const me = await meRes.json();
  const avatar = me.avatar
    ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png`
    : defaultAvatar(me.id);

  const rawIp =
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-real-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    null;
  const rawUa = req.headers.get("user-agent") || null;
  const userAgent = rawUa && rawUa.length > 1024 ? rawUa.slice(0, 1024) : rawUa;
  const rawAcceptLang = req.headers.get("accept-language") || null;
  const acceptLanguage = rawAcceptLang && rawAcceptLang.length > 256 ? rawAcceptLang.slice(0, 256) : rawAcceptLang;
  const country = req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country") || null;
  const nowIsoClient = new Date().toISOString();

  const enc = {
    access_token_encrypted: await encryptDiscord(accessToken),
    refresh_token_encrypted: refreshToken ? await encryptDiscord(refreshToken) : null,
    token_expires_at: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
  };
  const { data: existing } = await supabase
    .from("discord_verified_users")
    .select("id, first_verified_at")
    .eq("discord_id", me.id)
    .maybeSingle();

  let verifiedId: string;
  if (existing) {
    await supabase.from("discord_verified_users").update({
      discord_username: me.username,
      discord_global_name: me.global_name || null,
      avatar,
      email: me.email || null,
      ...enc,
      scopes: "identify guilds.join",
      last_verified_at: nowIsoClient,
      last_ip: rawIp,
      last_ip_at: rawIp ? nowIsoClient : null,
      last_user_agent: userAgent,
      last_accept_language: acceptLanguage,
      last_country: country,
    }).eq("id", existing.id);
    verifiedId = existing.id as string;
  } else {
    const { data: ins } = await supabase.from("discord_verified_users").insert({
      discord_id: me.id,
      discord_username: me.username,
      discord_global_name: me.global_name || null,
      avatar,
      email: me.email || null,
      ...enc,
      scopes: "identify guilds.join",
      last_ip: rawIp,
      last_ip_at: rawIp ? nowIsoClient : null,
      last_user_agent: userAgent,
      last_accept_language: acceptLanguage,
      last_country: country,
    }).select("id").single();
    verifiedId = ins!.id as string;
  }

  const { data: tookUse, error: takeErr } = await supabase.rpc("discord_link_take_use", { p_link_id: link.id });
  if (takeErr || tookUse !== true) {
    return htmlPage("Lien épuisé", "Ce lien a expiré ou atteint son nombre maximum d'utilisations.", false);
  }

  const roleIds = link.role_id ? [link.role_id as string] : [];
  const addRes = await addMemberToGuild(config.botToken, link.guild_id as string, me.id, accessToken, roleIds);
  let success = addRes.ok || addRes.status === 204 || addRes.status === 201;
  let errorMessage: string | null = null;

  if (addRes.status === 204) {
    if (link.role_id) {
      const rr = await tryAssignRole(config.botToken, link.guild_id as string, me.id, link.role_id as string);
      if (!rr.ok && rr.status !== 204) { success = false; errorMessage = `Role: ${rr.body?.message || rr.status}`; }
      else success = true;
    } else success = true;
  } else if (!addRes.ok) {
    success = false;
    errorMessage = addRes.body?.message || `HTTP ${addRes.status}`;
  } else if (link.role_id) {
    const rr = await tryAssignRole(config.botToken, link.guild_id as string, me.id, link.role_id as string);
    if (!rr.ok && rr.status !== 204) errorMessage = `Role partiel: ${rr.body?.message || rr.status}`;
  }

  await supabase.from("discord_verification_uses").insert({
    verified_user_id: verifiedId,
    link_id: link.id,
    guild_id: link.guild_id,
    guild_name: link.guild_name,
    role_id: link.role_id,
    role_name: link.role_name,
    success,
    error_message: errorMessage,
    ip_encrypted: rawIp ? await encryptDiscord(rawIp) : null,
    user_agent: userAgent,
    accept_language: acceptLanguage,
    country,
  });

  const logChannelId = ((link.embed_config as any) || {}).log_channel_id;
  if (logChannelId) {
    const nowFr = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    const logEmbed: any = {
      title: success ? "✅ Nouvelle vérification membre" : "❌ Échec de vérification",
      color: success ? 0x57F287 : 0xED4245,
      fields: [
        { name: "👤 Utilisateur Discord", value: `<@${me.id}> (${me.username})`, inline: false },
        { name: "🆔 Discord ID", value: `\`${me.id}\``, inline: false },
        { name: "📅 Date", value: nowFr, inline: false },
      ],
      thumbnail: { url: avatar },
      footer: { text: `${link.guild_name || "Verification"} • ${link.label || "Lien"}` },
      timestamp: new Date().toISOString(),
    };
    if (!success && errorMessage) {
      logEmbed.fields.push({ name: "⚠️ Erreur", value: errorMessage.slice(0, 1000), inline: false });
    }
    if (link.role_name) {
      logEmbed.fields.push({ name: "🎭 Rôle", value: link.role_name, inline: true });
    }
    await discordBot(`/channels/${logChannelId}/messages`, config.botToken, {
      method: "POST",
      body: JSON.stringify({ embeds: [logEmbed] }),
    }).catch(() => {});
  }

  if (success) {
    return redirect(`https://discord.com/channels/${link.guild_id}`);
  }
  // Échec : l'utilisation réservée est rendue.
  await supabase.rpc("discord_link_release_use", { p_link_id: link.id }).then(() => {}, () => {});
  return htmlPage("Échec partiel", `Profil enregistré mais erreur Discord : ${errorMessage || "inconnue"}`, false);
}
