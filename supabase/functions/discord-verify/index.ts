import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { SITE_BASE_URL } from "../_shared/site-url.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const DISCORD_API = "https://discord.com/api/v10";
const FUNCTION_BASE = `${Deno.env.get("SUPABASE_URL")}/functions/v1/discord-verify`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function sha256Hex(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function getKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ct), iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decrypt(payload: string): Promise<string> {
  const key = await getKey();
  const bin = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  const iv = bin.slice(0, 12);
  const ct = bin.slice(12);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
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

async function loadConfig(supabase: ReturnType<typeof createClient>) {
  const { data } = await supabase
    .from("discord_config")
    .select("bot_token_encrypted, oauth_client_id, oauth_client_secret_encrypted, application_id")
    .eq("id", 1)
    .maybeSingle();
  if (!data) return null;
  const botToken = data.bot_token_encrypted ? await decrypt(data.bot_token_encrypted).catch(() => null) : null;
  const clientSecret = data.oauth_client_secret_encrypted ? await decrypt(data.oauth_client_secret_encrypted).catch(() => null) : null;
  return {
    botToken,
    clientId: data.oauth_client_id || data.application_id || null,
    clientSecret,
  };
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

async function tryAssignRole(botToken: string, guildId: string, userId: string, roleId: string) {
  return await discordBot(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, botToken, { method: "PUT" });
}

async function addMemberToGuild(botToken: string, guildId: string, userId: string, accessToken: string, roleIds: string[] = []) {
  return await discordBot(`/guilds/${guildId}/members/${userId}`, botToken, {
    method: "PUT",
    body: JSON.stringify({ access_token: accessToken, roles: roleIds }),
  });
}

// =====================================================================
// Background runner for pull-in jobs (survives client disconnect)
// =====================================================================

async function processOnePullItem(
  supabase: ReturnType<typeof createClient>,
  job: any,
  config: { botToken: string; clientId: string; clientSecret: string },
): Promise<{ done: boolean; paused: boolean }> {
  const { data: nextItem } = await supabase
    .from("discord_pull_job_items")
    .select("*")
    .eq("job_id", job.id)
    .eq("status", "pending")
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!nextItem) {
    await supabase.from("discord_pull_jobs").update({
      status: "done", finished_at: new Date().toISOString(),
    }).eq("id", job.id);
    return { done: true, paused: false };
  }

  const { data: vu } = await supabase
    .from("discord_verified_users")
    .select("*")
    .eq("id", nextItem.verified_user_id)
    .maybeSingle();

  let itemStatus: "success" | "already_in" | "failed" | "skipped" = "failed";
  let errorMessage: string | null = null;
  let paused = false;

  if (!vu) {
    itemStatus = "skipped";
    errorMessage = "Utilisateur vérifié introuvable";
  } else {
    let accessToken: string | null = null;
    if (vu.access_token_encrypted && vu.token_expires_at && new Date(vu.token_expires_at as string) > new Date(Date.now() + 60_000)) {
      accessToken = await decrypt(vu.access_token_encrypted as string).catch(() => null);
    }
    if (!accessToken && vu.refresh_token_encrypted) {
      const rt = await decrypt(vu.refresh_token_encrypted as string).catch(() => null);
      if (rt) {
        const form = new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "refresh_token",
          refresh_token: rt,
        });
        const r = await fetch("https://discord.com/api/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        });
        if (r.ok) {
          const t = await r.json();
          accessToken = t.access_token;
          await supabase.from("discord_verified_users").update({
            access_token_encrypted: await encrypt(t.access_token),
            refresh_token_encrypted: t.refresh_token ? await encrypt(t.refresh_token) : vu.refresh_token_encrypted,
            token_expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
          }).eq("id", vu.id);
        } else {
          const body = await r.text();
          errorMessage = `Refresh token invalide (${r.status}): ${body.slice(0, 120)}`;
        }
      }
    }

    if (!accessToken) {
      itemStatus = "failed";
      errorMessage = errorMessage || "Token OAuth indisponible (vérification expirée)";
    } else {
      const roleIds = job.role_id ? [job.role_id as string] : [];
      const addRes = await addMemberToGuild(config.botToken, job.guild_id as string, vu.discord_id as string, accessToken, roleIds);
      if (addRes.status === 201) {
        itemStatus = "success";
      } else if (addRes.status === 204) {
        itemStatus = "already_in";
        if (job.role_id) {
          const rr = await tryAssignRole(config.botToken, job.guild_id as string, vu.discord_id as string, job.role_id as string);
          if (!rr.ok && rr.status !== 204) errorMessage = `Rôle: ${rr.body?.message || rr.status}`;
        }
      } else {
        itemStatus = "failed";
        errorMessage = addRes.body?.message || `HTTP ${addRes.status}`;
        if (addRes.status === 429) {
          paused = true;
          await supabase.from("discord_pull_jobs").update({
            status: "paused",
            error: `Rate-limit Discord (429) — pause automatique. Augmentez le délai.`,
            last_progress_at: new Date().toISOString(),
          }).eq("id", job.id);
        }
      }
    }
  }

  await supabase.from("discord_pull_job_items").update({
    status: itemStatus,
    error_message: errorMessage,
    processed_at: new Date().toISOString(),
  }).eq("id", nextItem.id);

  const patch: Record<string, any> = {
    processed: (job.processed as number) + 1,
    last_progress_at: new Date().toISOString(),
  };
  if (itemStatus === "success") patch.success_count = (job.success_count as number) + 1;
  else if (itemStatus === "already_in") patch.already_in_count = (job.already_in_count as number) + 1;
  else if (itemStatus === "failed") patch.fail_count = (job.fail_count as number) + 1;
  else if (itemStatus === "skipped") patch.skipped_count = (job.skipped_count as number) + 1;

  if (patch.processed >= (job.total as number)) {
    patch.status = "done";
    patch.finished_at = new Date().toISOString();
  }
  await supabase.from("discord_pull_jobs").update(patch).eq("id", job.id);

  return {
    done: patch.processed >= (job.total as number),
    paused,
  };
}

async function runPullJobBackground(supabase: ReturnType<typeof createClient>, jobId: string) {
  const startedAt = Date.now();
  const maxRunMs = 110_000; // re-invoke before edge timeout
  try {
    const config = await loadConfig(supabase);
    if (!config?.botToken || !config?.clientId || !config?.clientSecret) {
      await supabase.from("discord_pull_jobs").update({
        status: "failed", error: "Configuration Discord incomplète",
        finished_at: new Date().toISOString(),
      }).eq("id", jobId);
      return;
    }

    while (Date.now() - startedAt < maxRunMs) {
      const { data: job } = await supabase.from("discord_pull_jobs").select("*").eq("id", jobId).maybeSingle();
      if (!job || job.status !== "running") return;

      const { done, paused } = await processOnePullItem(supabase, job, {
        botToken: config.botToken!, clientId: config.clientId!, clientSecret: config.clientSecret!,
      });
      if (done || paused) return;

      const delay = Math.max(2000, Number(job.delay_ms) || 4000);
      // Stop & re-invoke if next sleep would exceed deadline
      if (Date.now() - startedAt + delay >= maxRunMs) break;
      await new Promise((r) => setTimeout(r, delay));
    }

    // Re-invoke self to keep going past edge timeout
    const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/discord-verify`;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${key}`,
        "apikey": key,
        "X-Pull-Internal": key,
      },
      body: JSON.stringify({ action: "pull_continue_runner", job_id: jobId }),
    }).catch(() => {});
  } catch (e) {
    await supabase.from("discord_pull_jobs").update({
      status: "failed",
      error: `Runner error: ${(e as Error).message}`.slice(0, 500),
      finished_at: new Date().toISOString(),
    }).eq("id", jobId);
  }
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const url = new URL(req.url);
  const qsAction = url.searchParams.get("action");

  // --- PUBLIC GET endpoints (start & callback & login_start) ---
  if (req.method === "GET" && (qsAction === "start" || qsAction === "callback" || qsAction === "login_start")) {
    const config = await loadConfig(supabase);
    if (!config?.clientId || !config?.clientSecret || !config?.botToken) {
      const stateParam = url.searchParams.get("state") || "";
      const isLoginFlow = qsAction === "login_start" || (qsAction === "callback" && stateParam.startsWith("LOGIN:"));
      if (isLoginFlow) {
        return Response.redirect(`${SITE_BASE_URL}/#discord_login_error=${encodeURIComponent("Connexion Discord indisponible : configuration manquante.")}`, 302);
      }
      return htmlPage("Configuration manquante", "Le bot Discord ou l'OAuth2 n'est pas configuré.", false);
    }

    const redirectUri = `${FUNCTION_BASE}?action=callback`;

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
      return Response.redirect(oauthUrl.toString(), 302);
    }

    if (qsAction === "login_start") {
      // SECURITY: nonce aléatoire à usage unique stocké côté serveur pour
      // empêcher les attaques de Login CSRF / Session Fixation. Sans ce
      // nonce, un attaquant pourrait faire ouvrir à la victime une URL de
      // callback contenant SON propre `code` Discord et obtenir la connexion
      // de la victime sur SON compte applicatif.
      const nonceBytes = new Uint8Array(32);
      crypto.getRandomValues(nonceBytes);
      const nonce = Array.from(nonceBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
      await supabase.from("discord_login_states").delete().lt(
        "created_at",
        new Date(Date.now() - 15 * 60 * 1000).toISOString(),
      );
      const { error: insErr } = await supabase
        .from("discord_login_states")
        .insert({ state: nonce });
      if (insErr) {
        return Response.redirect(
          `${SITE_BASE_URL}/#discord_login_error=${encodeURIComponent("Initialisation de la connexion Discord impossible.")}`,
          302,
        );
      }
      const oauthUrl = new URL("https://discord.com/api/oauth2/authorize");
      oauthUrl.searchParams.set("client_id", config.clientId);
      oauthUrl.searchParams.set("redirect_uri", redirectUri);
      oauthUrl.searchParams.set("response_type", "code");
      oauthUrl.searchParams.set("scope", "identify");
      oauthUrl.searchParams.set("state", `LOGIN:${nonce}`);
      oauthUrl.searchParams.set("prompt", "none");
      return Response.redirect(oauthUrl.toString(), 302);
    }




    // callback
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) return htmlPage("Requête invalide", "Paramètres manquants.", false);

    // ============================================================
    // Branche LINK-ACCOUNT : state = "L:<intentId>"
    // ============================================================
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

      const formL = new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      });
      const tRes = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formL.toString(),
      });
      if (!tRes.ok) return htmlPage("Erreur OAuth", "Échange du code échoué.", false);
      const tok0 = await tRes.json();
      const accessTokenL = tok0.access_token as string;
      const refreshTokenL = tok0.refresh_token as string;
      const expiresInL = Number(tok0.expires_in || 0);

      const meResL = await fetch(`${DISCORD_API}/users/@me`, {
        headers: { Authorization: `Bearer ${accessTokenL}` },
      });
      if (!meResL.ok) return htmlPage("Erreur Discord", "Impossible de récupérer le profil.", false);
      const meL = await meResL.json();
      const avatarL = meL.avatar
        ? `https://cdn.discordapp.com/avatars/${meL.id}/${meL.avatar}.png`
        : `https://cdn.discordapp.com/embed/avatars/${(BigInt(meL.id) >> 22n) % 6n}.png`;

      // Vérif unicité : un Discord déjà lié à un autre utilisateur app
      const { data: existingDiscord } = await supabase
        .from("discord_verified_users")
        .select("id, app_user_id")
        .eq("discord_id", meL.id)
        .maybeSingle();
      if (existingDiscord && existingDiscord.app_user_id && existingDiscord.app_user_id !== intent.app_user_id) {
        return htmlPage("Compte Discord déjà lié", "Ce compte Discord est déjà associé à un autre utilisateur de la plateforme.", false);
      }

      // SECURITY: ne PAS lier ici. On stocke un payload « pending » sur l'intent
      // et on renvoie l'utilisateur vers l'app pour qu'il finalise depuis sa session.
      // Empêche un attaquant qui aurait intercepté l'URL OAuth de finaliser sans
      // posséder le session_token de la victime.
      const encPending = {
        access_token: await encrypt(accessTokenL),
        refresh_token: refreshTokenL ? await encrypt(refreshTokenL) : null,
        token_expires_at: expiresInL ? new Date(Date.now() + expiresInL * 1000).toISOString() : null,
        discord_username: meL.username,
        discord_global_name: meL.global_name || null,
        avatar: avatarL,
        email: meL.email || null,
      };
      await supabase.from("discord_link_intents").update({
        pending_discord_id: String(meL.id),
        pending_payload: encPending,
        pending_at: new Date().toISOString(),
      }).eq("id", intent.id);

      return Response.redirect(`${SITE_BASE_URL}/?finalize_discord_link=${intent.id}`, 302);
    }

    // ============================================================
    // Branche LOGIN-DISCORD : state = "LOGIN:<nonce>"
    // ============================================================
    if (state.startsWith("LOGIN:") || state === "LOGIN") {
      const loginErrorRedirect = (msg: string) =>
        Response.redirect(`${SITE_BASE_URL}/#discord_login_error=${encodeURIComponent(msg)}`, 302);

      // SECURITY: vérification du nonce anti-CSRF à usage unique. On exige
      // strictement le format "LOGIN:<hex>" — l'ancien `state="LOGIN"` brut
      // est désormais refusé (Login CSRF / Session Fixation).
      const nonce = state.startsWith("LOGIN:") ? state.slice(6) : "";
      if (!nonce || !/^[a-f0-9]{32,128}$/i.test(nonce)) {
        return loginErrorRedirect("Requête de connexion Discord invalide.");
      }
      const { data: stateRow, error: stateErr } = await supabase
        .from("discord_login_states")
        .delete()
        .eq("state", nonce)
        .select("created_at")
        .maybeSingle();
      if (stateErr || !stateRow) {
        return loginErrorRedirect("Lien de connexion Discord expiré ou déjà utilisé.");
      }
      if (new Date(stateRow.created_at as string).getTime() < Date.now() - 15 * 60 * 1000) {
        return loginErrorRedirect("Lien de connexion Discord expiré, réessayez.");
      }


      const formLi = new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      });
      const tResLi = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formLi.toString(),
      });
      if (!tResLi.ok) return loginErrorRedirect("Échange du code OAuth Discord échoué.");
      const tokLi = await tResLi.json();
      const accessTokenLi = tokLi.access_token as string;
      const meResLi = await fetch(`${DISCORD_API}/users/@me`, {
        headers: { Authorization: `Bearer ${accessTokenLi}` },
      });
      if (!meResLi.ok) return loginErrorRedirect("Impossible de récupérer le profil Discord.");
      const meLi = await meResLi.json();

      // SECURITY: l'identité utilisateur du site provient EXCLUSIVEMENT
      // du couple (discord_id confirmé par OAuth) → app_user_id stocké côté serveur.
      const { data: vu } = await supabase
        .from("discord_verified_users")
        .select("id, app_user_id, is_banned, ban_until, ban_reason")
        .eq("discord_id", meLi.id)
        .maybeSingle();

      if (!vu || !vu.app_user_id) {
        return loginErrorRedirect("Aucun compte de la plateforme n'est lié à ce profil Discord. Connectez-vous avec votre mot de passe puis liez votre compte Discord depuis vos paramètres.");
      }
      if (vu.is_banned && (!vu.ban_until || new Date(vu.ban_until as string) > new Date())) {
        return loginErrorRedirect(`Ce compte Discord est banni${vu.ban_reason ? ` : ${vu.ban_reason}` : ""}.`);
      }

      const { data: appUser } = await supabase
        .from("app_users")
        .select("id, is_banned, ban_until, ban_reason")
        .eq("id", vu.app_user_id)
        .maybeSingle();
      if (!appUser) return loginErrorRedirect("Le compte lié n'existe plus.");
      if (appUser.is_banned && (!appUser.ban_until || new Date(appUser.ban_until as string) > new Date())) {
        return loginErrorRedirect(`Ce compte est banni${appUser.ban_reason ? ` : ${appUser.ban_reason}` : ""}.`);
      }

      // Création d'un session_token côté serveur (jamais transmis par le client).
      const rand = new Uint8Array(32);
      crypto.getRandomValues(rand);
      const sessionToken = Array.from(rand).map((b) => b.toString(16).padStart(2, "0")).join("");
      const tokenHash = await sha256Hex(sessionToken);
      await supabase.from("session_tokens").insert({
        user_id: appUser.id,
        token_hash: tokenHash,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });

      // Track last verification
      await supabase.from("discord_verified_users").update({
        last_verified_at: new Date().toISOString(),
      }).eq("id", vu.id);

      // Le token est transmis via le fragment (#) afin de ne PAS être loggé
      // dans les referrers / proxies / serveurs intermédiaires.
      return Response.redirect(`${SITE_BASE_URL}/#discord_login=${sessionToken}`, 302);
    }








    const { data: link } = await supabase
      .from("discord_verification_links")
      .select("*")
      .eq("token", state)
      .maybeSingle();
    if (!link || !link.is_active) return htmlPage("Lien invalide", "Lien expiré ou désactivé.", false);

    // Exchange code → tokens
    const form = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    });
    const tokRes = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (!tokRes.ok) {
      const t = await tokRes.text();
      return htmlPage("Erreur OAuth", "Échange du code échoué : " + t, false);
    }
    const tok = await tokRes.json();
    const accessToken = tok.access_token as string;
    const refreshToken = tok.refresh_token as string;
    const expiresIn = Number(tok.expires_in || 0);

    // Get user info
    const meRes = await fetch(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!meRes.ok) return htmlPage("Erreur Discord", "Impossible de récupérer le profil.", false);
    const me = await meRes.json();

    const avatar = me.avatar
      ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png`
      : `https://cdn.discordapp.com/embed/avatars/${(BigInt(me.id) >> 22n) % 6n}.png`;

    // Infos client (IP / appareil)
    const rawIp = req.headers.get("cf-connecting-ip")
      || req.headers.get("x-real-ip")
      || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      || null;
    const rawUa = req.headers.get("user-agent") || null;
    const userAgent = rawUa && rawUa.length > 1024 ? rawUa.slice(0, 1024) : rawUa;
    const rawAcceptLang = req.headers.get("accept-language") || null;
    const acceptLanguage = rawAcceptLang && rawAcceptLang.length > 256 ? rawAcceptLang.slice(0, 256) : rawAcceptLang;
    const country = req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country") || null;
    const nowIsoClient = new Date().toISOString();

    // Upsert verified user
    const enc = {
      access_token_encrypted: await encrypt(accessToken),
      refresh_token_encrypted: refreshToken ? await encrypt(refreshToken) : null,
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

    // Join guild + assign role
    const roleIds = link.role_id ? [link.role_id as string] : [];
    const addRes = await addMemberToGuild(config.botToken, link.guild_id as string, me.id, accessToken, roleIds);
    let success = addRes.ok || addRes.status === 204 || addRes.status === 201;
    let errorMessage: string | null = null;

    if (addRes.status === 204) {
      // Already in guild → just assign role
      if (link.role_id) {
        const rr = await tryAssignRole(config.botToken, link.guild_id as string, me.id, link.role_id as string);
        if (!rr.ok && rr.status !== 204) { success = false; errorMessage = `Role: ${rr.body?.message || rr.status}`; }
        else success = true;
      } else success = true;
    } else if (!addRes.ok) {
      success = false;
      errorMessage = addRes.body?.message || `HTTP ${addRes.status}`;
    } else if (link.role_id) {
      // 201 = added, role already in payload, but ensure
      const rr = await tryAssignRole(config.botToken, link.guild_id as string, me.id, link.role_id as string);
      if (!rr.ok && rr.status !== 204) errorMessage = `Role partiel: ${rr.body?.message || rr.status}`;
    }

    const ipEncrypted = rawIp ? await encrypt(rawIp) : null;
    await supabase.from("discord_verification_uses").insert({
      verified_user_id: verifiedId,
      link_id: link.id,
      guild_id: link.guild_id,
      guild_name: link.guild_name,
      role_id: link.role_id,
      role_name: link.role_name,
      success,
      error_message: errorMessage,
      ip_encrypted: ipEncrypted,
      user_agent: userAgent,
      accept_language: acceptLanguage,
      country,
    });


    // Send log embed if a log channel is configured
    const ecLog = (link.embed_config as any) || {};
    const logChannelId = ecLog.log_channel_id;
    if (logChannelId) {
      const nowIso = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
      const logEmbed: any = {
        title: success ? "✅ Nouvelle vérification membre" : "❌ Échec de vérification",
        color: success ? 0x57F287 : 0xED4245,
        fields: [
          { name: "👤 Utilisateur Discord", value: `<@${me.id}> (${me.username})`, inline: false },
          { name: "🆔 Discord ID", value: `\`${me.id}\``, inline: false },
          { name: "📅 Date", value: nowIso, inline: false },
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
      await supabase.from("discord_verification_links").update({
        uses_count: (link.uses_count as number) + 1,
        last_used_at: new Date().toISOString(),
      }).eq("id", link.id);
      const guildUrl = `https://discord.com/channels/${link.guild_id}`;
      return Response.redirect(guildUrl, 302);
    }
    return htmlPage("Échec partiel", `Profil enregistré mais erreur Discord : ${errorMessage || "inconnue"}`, false);
  }

  // --- ADMIN POST actions ---
  try {
    const payload = await req.json().catch(() => ({}));
    const { action, session_token } = payload;

    // Internal self re-invocation for background pull-in runner
    const internalKey = req.headers.get("X-Pull-Internal");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (action === "pull_continue_runner" && internalKey && serviceKey && internalKey === serviceKey) {
      const jobId = String(payload.job_id || "");
      if (!jobId) return json({ error: "job_id requis" }, 400);
      // @ts-ignore — Deno Edge Runtime
      (globalThis as any).EdgeRuntime?.waitUntil(runPullJobBackground(supabase, jobId));
      return json({ continued: true });
    }

    // ===== USER-FACING (authenticated user, not admin) =====
    if (action === "link_account_start" || action === "get_link_status" || action === "unlink_account" || action === "link_account_finalize") {
      const sToken = typeof session_token === "string" ? session_token : "";
      if (!sToken) return json({ error: "Session requise" }, 401);
      const tokenHash = await sha256Hex(sToken);

      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(sToken)])
        .maybeSingle();
      if (!session || new Date(session.expires_at as string) < new Date()) {
        return json({ error: "Session invalide" }, 401);
      }
      const appUserId = session.user_id as string;

      if (action === "get_link_status") {
        const { data: linked } = await supabase
          .from("discord_verified_users")
          .select("id, discord_id, discord_username, discord_global_name, avatar, last_verified_at")
          .eq("app_user_id", appUserId)
          .maybeSingle();
        const { count } = await supabase
          .from("discord_verification_links")
          .select("id", { count: "exact", head: true })
          .eq("is_login_verifier", true)
          .eq("is_active", true);
        return json({ linked: linked || null, has_verifier: (count || 0) > 0 });
      }

      if (action === "unlink_account") {
        await supabase
          .from("discord_verified_users")
          .update({ app_user_id: null })
          .eq("app_user_id", appUserId);
        return json({ success: true });
      }

      if (action === "link_account_finalize") {
        const intentId = typeof payload?.intent_id === "string" ? payload.intent_id : "";
        if (!intentId) return json({ error: "intent_id requis" }, 400);
        const { data: intent } = await supabase
          .from("discord_link_intents")
          .select("*")
          .eq("id", intentId)
          .maybeSingle();
        if (!intent) return json({ error: "Intent introuvable" }, 404);
        if (intent.consumed_at) return json({ error: "Déjà consommé" }, 400);
        if (new Date(intent.expires_at as string) < new Date()) return json({ error: "Expiré" }, 400);
        // SECURITY: la finalisation doit venir de la même session que celle qui a démarré le lien.
        if (intent.app_user_id !== appUserId) return json({ error: "Session différente de l'initiateur" }, 403);
        if (intent.session_token_hash && intent.session_token_hash !== tokenHash) {
          return json({ error: "Session différente de l'initiateur" }, 403);
        }
        if (!intent.pending_discord_id || !intent.pending_payload) {
          return json({ error: "OAuth Discord non complété" }, 400);
        }
        const p = intent.pending_payload as any;
        // Re-check unicité au moment de la finalisation
        const { data: existingDiscord } = await supabase
          .from("discord_verified_users")
          .select("id, app_user_id")
          .eq("discord_id", intent.pending_discord_id)
          .maybeSingle();
        if (existingDiscord && existingDiscord.app_user_id && existingDiscord.app_user_id !== appUserId) {
          return json({ error: "Ce compte Discord est déjà associé à un autre utilisateur" }, 409);
        }
        const nowIso = new Date().toISOString();
        const enc = {
          access_token_encrypted: p.access_token,
          refresh_token_encrypted: p.refresh_token,
          token_expires_at: p.token_expires_at,
        };
        if (existingDiscord) {
          await supabase.from("discord_verified_users").update({
            discord_username: p.discord_username,
            discord_global_name: p.discord_global_name,
            avatar: p.avatar,
            email: p.email,
            ...enc,
            scopes: "identify guilds.join",
            last_verified_at: nowIso,
            app_user_id: appUserId,
          }).eq("id", existingDiscord.id);
        } else {
          await supabase.from("discord_verified_users").insert({
            discord_id: intent.pending_discord_id,
            discord_username: p.discord_username,
            discord_global_name: p.discord_global_name,
            avatar: p.avatar,
            email: p.email,
            ...enc,
            scopes: "identify guilds.join",
            app_user_id: appUserId,
          });
        }
        // Si l'intent était associé à un vérificateur/lien, on essaye d'ajouter le rôle/serveur
        if (intent.link_id) {
          try {
            const cfgF = await loadConfig(supabase);
            if (cfgF?.botToken) {
              const { data: vLink } = await supabase
                .from("discord_verification_links")
                .select("*")
                .eq("id", intent.link_id)
                .maybeSingle();
              if (vLink && vLink.is_active) {
                const accessPlain = await decrypt(p.access_token).catch(() => null);
                const roleIds = vLink.role_id ? [vLink.role_id as string] : [];
                if (accessPlain) {
                  await addMemberToGuild(cfgF.botToken, vLink.guild_id as string, intent.pending_discord_id as string, accessPlain, roleIds).catch(() => {});
                  if (vLink.role_id) await tryAssignRole(cfgF.botToken, vLink.guild_id as string, intent.pending_discord_id as string, vLink.role_id as string).catch(() => {});
                }
              }
            }
          } catch {}
        }
        await supabase.from("discord_link_intents").update({ consumed_at: nowIso, pending_payload: null }).eq("id", intent.id);
        return json({ success: true });
      }

      // link_account_start
      const cfg = await loadConfig(supabase);
      if (!cfg?.clientId || !cfg?.clientSecret) {
        return json({ error: "OAuth Discord non configuré" }, 400);
      }

      // Choisir un lien marqué « vérificateur de connexion » (le 1er actif)
      const { data: verifierLink } = await supabase
        .from("discord_verification_links")
        .select("id")
        .eq("is_login_verifier", true)
        .eq("is_active", true)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      // Créer l'intent (15 min) — borné à la session courante (anti-vol d'URL OAuth)
      const { data: intent, error: intErr } = await supabase
        .from("discord_link_intents")
        .insert({ app_user_id: appUserId, link_id: verifierLink?.id || null, session_token_hash: tokenHash })
        .select("id")
        .single();
      if (intErr || !intent) return json({ error: intErr?.message || "Erreur création intent" }, 500);

      const redirectUri = `${FUNCTION_BASE}?action=callback`;
      const oauthUrl = new URL("https://discord.com/api/oauth2/authorize");
      oauthUrl.searchParams.set("client_id", cfg.clientId);
      oauthUrl.searchParams.set("redirect_uri", redirectUri);
      oauthUrl.searchParams.set("response_type", "code");
      oauthUrl.searchParams.set("scope", "identify guilds.join");
      oauthUrl.searchParams.set("state", `L:${intent.id}`);
      oauthUrl.searchParams.set("prompt", "consent");
      return json({ url: oauthUrl.toString() });
    }


    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Non autorisé", requires_auth: true }, 200);




    if (action === "list_links") {
      const { data } = await supabase
        .from("discord_verification_links")
        .select("*")
        .order("created_at", { ascending: false });
      const links = data || [];
      const ids = links.map((l: any) => l.id);
      const stats: Record<string, { success: number; fail: number; users: Set<string> }> = {};
      if (ids.length) {
        const { data: uses } = await supabase
          .from("discord_verification_uses")
          .select("link_id, success, verified_user_id")
          .in("link_id", ids);
        for (const u of uses || []) {
          const k = u.link_id as string;
          if (!stats[k]) stats[k] = { success: 0, fail: 0, users: new Set() };
          if (u.success) stats[k].success += 1; else stats[k].fail += 1;
          if (u.verified_user_id) stats[k].users.add(u.verified_user_id as string);
        }
      }
      const enriched = links.map((l: any) => ({
        ...l,
        success_count: stats[l.id]?.success || 0,
        fail_count: stats[l.id]?.fail || 0,
        unique_users_count: stats[l.id]?.users.size || 0,
      }));
      return json({ links: enriched, redirect_uri: `${FUNCTION_BASE}?action=callback`, site_base_url: SITE_BASE_URL });
    }

    if (action === "create_link") {
      const { guild_id, guild_name, role_id, role_name, label, max_uses, expires_at, is_login_verifier } = payload;
      if (!guild_id) return json({ error: "guild_id requis" }, 400);
      if (is_login_verifier) {
        const { data: existing } = await supabase
          .from("discord_verification_links")
          .select("id, label")
          .eq("is_login_verifier", true)
          .eq("is_active", true)
          .limit(1)
          .maybeSingle();
        if (existing) return json({ error: `Un vérificateur de connexion est déjà actif : « ${existing.label || existing.id} ». Désactivez-le avant d'en activer un autre.` }, 400);
      }
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const { data, error } = await supabase.from("discord_verification_links").insert({
        token,
        label: label || null,
        guild_id,
        guild_name: guild_name || null,
        role_id: role_id || null,
        role_name: role_name || null,
        max_uses: max_uses ?? null,
        expires_at: expires_at || null,
        created_by: admin.id,
        is_login_verifier: !!is_login_verifier,
      }).select("*").single();
      if (error) return json({ error: error.message }, 400);
      return json({ link: data });
    }

    if (action === "update_link") {
      const { id, is_active, label, max_uses, expires_at, role_id, role_name, guild_id, guild_name, is_login_verifier } = payload;
      if (!id) return json({ error: "id requis" }, 400);
      if (is_login_verifier === true) {
        const { data: existing } = await supabase
          .from("discord_verification_links")
          .select("id, label")
          .eq("is_login_verifier", true)
          .eq("is_active", true)
          .neq("id", id)
          .limit(1)
          .maybeSingle();
        if (existing) return json({ error: `Un vérificateur de connexion est déjà actif : « ${existing.label || existing.id} ». Désactivez-le avant d'en activer un autre.` }, 400);
      }
      const patch: Record<string, unknown> = {};
      if (is_active !== undefined) patch.is_active = is_active;
      if (label !== undefined) patch.label = label;
      if (max_uses !== undefined) patch.max_uses = max_uses;
      if (expires_at !== undefined) patch.expires_at = expires_at;
      if (role_id !== undefined) patch.role_id = role_id;
      if (role_name !== undefined) patch.role_name = role_name;
      if (guild_id !== undefined) patch.guild_id = guild_id;
      if (guild_name !== undefined) patch.guild_name = guild_name;
      if (is_login_verifier !== undefined) patch.is_login_verifier = !!is_login_verifier;
      const { error } = await supabase.from("discord_verification_links").update(patch).eq("id", id);
      if (error) return json({ error: error.message }, 400);
      return json({ success: true });
    }


    if (action === "delete_link") {
      const { id } = payload;
      if (!id) return json({ error: "id requis" }, 400);
      await supabase.from("discord_verification_links").delete().eq("id", id);
      return json({ success: true });
    }

    if (action === "list_verified") {
      const skipEnrich = payload?.skip_enrich === true;
      const { data: users } = await supabase
        .from("discord_verified_users")
        .select("id, discord_id, discord_username, discord_global_name, avatar, email, first_verified_at, last_verified_at, token_expires_at, refresh_token_encrypted, last_ip, last_ip_at, last_user_agent, last_accept_language, last_country, app_user_id, is_banned, ban_reason, ban_until, banned_at")
        .order("last_verified_at", { ascending: false });
      if (!users || users.length === 0) return json({ users: [] });
      const ids = users.map((u) => u.id);
      const uses: Record<string, number> = {};
      const userGuilds: Record<string, Map<string, string | null>> = {};
      const { data: u } = await supabase
        .from("discord_verification_uses")
        .select("verified_user_id, guild_id, guild_name, success")
        .in("verified_user_id", ids)
        .eq("success", true);
      for (const row of u || []) {
        const vid = row.verified_user_id as string;
        uses[vid] = (uses[vid] || 0) + 1;
        if (!userGuilds[vid]) userGuilds[vid] = new Map();
        if (row.guild_id) userGuilds[vid].set(row.guild_id as string, (row.guild_name as string | null) ?? null);
      }

      // Enrichissement via Discord Bot API (banner, accent_color, public_flags, premium_type)
      // - skip_enrich=true => retour immédiat (utilisé pour le 1er paint côté admin)
      // - sinon: parallèle avec timeout court ; cache mémoire long pour éviter les appels répétés
      const config = skipEnrich ? null : await loadConfig(supabase);
      type Enrich = { avatar?: string | null; banner?: string | null; accent_color?: number | null; public_flags?: number | null; premium_type?: number | null; global_name?: string | null; username?: string | null; bot?: boolean | null; system?: boolean | null };
      const enrichMap = new Map<string, Enrich>();
      if (config?.botToken) {
        const cache: Map<string, { at: number; data: Enrich }> = (globalThis as any).__dcUserCache || ((globalThis as any).__dcUserCache = new Map());
        const TTL = 30 * 60 * 1000; // 30 min
        // 1) Sert immédiatement depuis le cache
        const toFetch: string[] = [];
        for (const vu of users) {
          const did = vu.discord_id as string;
          const c = cache.get(did);
          if (c && Date.now() - c.at < TTL) enrichMap.set(did, c.data);
          else toFetch.push(did);
        }
        // 2) Fetch parallèle uniquement pour les manquants, timeout 1.5s global
        if (toFetch.length) {
          await Promise.race([
            Promise.all(toFetch.map(async (did) => {
              try {
                const r = await discordBot(`/users/${did}`, config.botToken!);
                if (r?.ok && r.body) {
                  const b = r.body;
                  const data: Enrich = {
                    avatar: b.avatar ?? null,
                    banner: b.banner ?? null,
                    accent_color: typeof b.accent_color === "number" ? b.accent_color : null,
                    public_flags: typeof b.public_flags === "number" ? b.public_flags : null,
                    premium_type: typeof b.premium_type === "number" ? b.premium_type : null,
                    global_name: b.global_name ?? null,
                    username: b.username ?? null,
                    bot: !!b.bot,
                    system: !!b.system,
                  };
                  cache.set(did, { at: Date.now(), data });
                  enrichMap.set(did, data);
                }
              } catch { /* ignore */ }
            })),
            new Promise<void>((resolve) => setTimeout(resolve, 1500)),
          ]);
        }
      }

      // Fetch latest fingerprint per linked app_user_id from session history
      const linkedAppIds = Array.from(new Set(users.map((u) => u.app_user_id as string | null).filter(Boolean))) as string[];
      const fpByApp = new Map<string, { fp: string | null; uid: string | null; dev: string | null }>();
      if (linkedAppIds.length) {
        const { data: fpRows } = await supabase
          .from("user_session_history")
          .select("user_id, visitor_uid, fp_combined_hash, device_hash, last_seen_at")
          .in("user_id", linkedAppIds)
          .not("fp_combined_hash", "is", null)
          .order("last_seen_at", { ascending: false });
        for (const r of fpRows || []) {
          const uid = (r as any).user_id as string;
          if (!uid || fpByApp.has(uid)) continue;
          fpByApp.set(uid, { fp: (r as any).fp_combined_hash ?? null, uid: (r as any).visitor_uid ?? null, dev: (r as any).device_hash ?? null });
        }
      }


      const enriched = users.map((u) => {
        const guildsMap = userGuilds[u.id as string] || new Map();
        const verified_guilds = Array.from(guildsMap.entries()).map(([gid, gname]) => ({
          guild_id: gid,
          guild_name: gname,
          present: null,
        }));
        const e = enrichMap.get(u.discord_id as string) || {};
        const fpRec = u.app_user_id ? fpByApp.get(u.app_user_id as string) : null;
        return {
          ...u,
          refresh_token_encrypted: undefined,
          has_refresh: !!u.refresh_token_encrypted,
          joins_count: uses[u.id as string] || 0,
          verified_guilds,
          avatar: e.avatar ?? u.avatar,
          discord_username: e.username ?? u.discord_username,
          discord_global_name: e.global_name ?? u.discord_global_name,
          banner: e.banner ?? null,
          accent_color: e.accent_color ?? null,
          public_flags: e.public_flags ?? null,
          premium_type: e.premium_type ?? null,
          bot: e.bot ?? null,
          system: e.system ?? null,
          fp_combined_hash: fpRec?.fp ?? null,
          visitor_uid: fpRec?.uid ?? null,
          device_hash: fpRec?.dev ?? null,

        };
      });
      return json({ users: enriched, enriched: !skipEnrich });
    }


    if (action === "check_verified_presence") {
      const pairs = Array.isArray(payload.pairs) ? payload.pairs.slice(0, 200) : [];
      if (!pairs.length) return json({ presence: [] });
      const config = await loadConfig(supabase);
      if (!config?.botToken) return json({ presence: pairs.map((p: any) => ({ ...p, present: false })) });
      const presenceCache = new Map<string, Promise<boolean>>();
      const checkPresence = (guildId: string, discordId: string): Promise<boolean> => {
        const key = `${guildId}:${discordId}`;
        const cached = presenceCache.get(key);
        if (cached) return cached;
        const p = (async () => {
          try {
            const r = await Promise.race([
              discordBot(`/guilds/${guildId}/members/${discordId}`, config.botToken!),
              new Promise<any>((_, rej) => setTimeout(() => rej(new Error("timeout")), 1500)),
            ]);
            return !!r.ok;
          } catch { return false; }
        })();
        presenceCache.set(key, p);
        return p;
      };
      const presence = await Promise.all(pairs.map(async (p: any) => ({
        user_id: String(p.user_id || ""),
        guild_id: String(p.guild_id || ""),
        present: p.guild_id && p.discord_id ? await checkPresence(String(p.guild_id), String(p.discord_id)) : false,
      })));
      return json({ presence });
    }


    if (action === "list_user_uses") {
      const { verified_user_id } = payload;
      if (!verified_user_id) return json({ error: "verified_user_id requis" }, 400);
      const { data } = await supabase
        .from("discord_verification_uses")
        .select("*")
        .eq("verified_user_id", verified_user_id)
        .order("joined_at", { ascending: false });
      return json({ uses: data || [] });
    }

    if (action === "delete_verified") {
      const { id } = payload;
      if (!id) return json({ error: "id requis" }, 400);
      await supabase.from("discord_verified_users").delete().eq("id", id);
      return json({ success: true });
    }

    // === Multi-ban : Discord ↔ site ↔ Telegram ===
    if (action === "ban_discord_user" || action === "unban_discord_user") {
      const isBan = action === "ban_discord_user";
      const { id, reason, duration_hours } = payload;
      if (!id) return json({ error: "id requis" }, 400);

      const { data: vu } = await supabase
        .from("discord_verified_users")
        .select("id, discord_id, app_user_id, discord_username, discord_global_name")
        .eq("id", id)
        .maybeSingle();
      if (!vu) return json({ error: "Utilisateur introuvable" }, 404);

      const banUntil = isBan && duration_hours
        ? new Date(Date.now() + Number(duration_hours) * 3600000).toISOString()
        : null;
      const banReason = isBan && typeof reason === "string" && reason.trim() ? reason.trim() : null;

      // 1) Met à jour le statut local Discord
      const patch = isBan
        ? { is_banned: true, ban_reason: banReason, ban_until: banUntil, banned_at: new Date().toISOString() }
        : { is_banned: false, ban_reason: null, ban_until: null, banned_at: null };
      await supabase.from("discord_verified_users").update(patch).eq("id", id);

      // 2) Propage à TOUS les serveurs où le bot est présent
      const config = await loadConfig(supabase);
      const guildsResult: { guild_id: string; guild_name: string | null; ok: boolean; error?: string }[] = [];
      if (config?.botToken) {
        const gRes = await discordBot(`/users/@me/guilds`, config.botToken);
        const botGuilds: { id: string; name?: string }[] = Array.isArray(gRes.body) ? gRes.body : [];
        const reasonHeader = (banReason || (isBan ? "Banni depuis le panel admin" : "Débanni depuis le panel admin")).slice(0, 480);
        for (const g of botGuilds) {
          try {
            const r = isBan
              ? await discordBot(`/guilds/${g.id}/bans/${vu.discord_id}`, config.botToken, {
                  method: "PUT",
                  headers: { "X-Audit-Log-Reason": encodeURIComponent(reasonHeader) },
                  body: JSON.stringify({ delete_message_seconds: 0 }),
                })
              : await discordBot(`/guilds/${g.id}/bans/${vu.discord_id}`, config.botToken, {
                  method: "DELETE",
                  headers: { "X-Audit-Log-Reason": encodeURIComponent(reasonHeader) },
                });
            guildsResult.push({
              guild_id: g.id,
              guild_name: g.name || null,
              ok: r.ok || r.status === 204 || (!isBan && r.status === 404),
              error: r.ok || r.status === 204 ? undefined : (r.body?.message || `HTTP ${r.status}`),
            });
          } catch (e) {
            guildsResult.push({ guild_id: g.id, guild_name: g.name || null, ok: false, error: String(e) });
          }
        }
      }

      // 3) Propage au compte website + Telegram lié
      const propagation = { app_user: false, telegram: false };
      if (vu.app_user_id) {
        const { data: appUser } = await supabase
          .from("app_users")
          .select("id, grade, telegram_id")
          .eq("id", vu.app_user_id)
          .maybeSingle();
        if (appUser && appUser.grade !== "Admin") {
          if (isBan) {
            await supabase
              .from("app_users")
              .update({
                is_banned: true,
                banned_at: new Date().toISOString(),
                ban_until: banUntil,
                ban_reason: banReason
                  ? `${banReason} (lié Discord ${vu.discord_username || vu.discord_id})`
                  : `Banni via Discord ${vu.discord_username || vu.discord_id}`,
              })
              .eq("id", appUser.id);
            await supabase.from("session_tokens").delete().eq("user_id", appUser.id);
          } else {
            await supabase
              .from("app_users")
              .update({ is_banned: false, banned_at: null, ban_until: null, ban_reason: null })
              .eq("id", appUser.id);
          }
          propagation.app_user = true;

          // Propagation Telegram via admin-telegram (réutilise purge + notif)
          if (appUser.telegram_id) {
            try {
              const authHeader = req.headers.get("authorization") || "";
              const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/admin-telegram`;
              await fetch(url, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Authorization": authHeader,
                  "apikey": Deno.env.get("SUPABASE_ANON_KEY") || "",
                },
                body: JSON.stringify({
                  action: isBan ? "ban_telegram_user" : "unban_telegram_user",
                  chat_id: appUser.telegram_id,
                  session_token,
                  reason: banReason
                    ? `${banReason} (lié Discord ${vu.discord_username || vu.discord_id})`
                    : `Banni via Discord ${vu.discord_username || vu.discord_id}`,
                  duration_hours: isBan ? (duration_hours ?? null) : undefined,
                }),
              });
              propagation.telegram = true;
            } catch (e) {
              console.error("ban_discord_user → telegram propagation error:", e);
            }
          }
        }
      }

      return json({ success: true, guilds: guildsResult, propagation });
    }



    if (action === "rejoin") {
      const { verified_user_id, guild_id, guild_name, role_id, role_name } = payload;
      if (!verified_user_id || !guild_id) return json({ error: "Paramètres manquants" }, 400);
      const config = await loadConfig(supabase);
      if (!config?.botToken || !config?.clientId || !config?.clientSecret) return json({ error: "Configuration Discord incomplète" }, 400);
      const { data: vu } = await supabase
        .from("discord_verified_users")
        .select("*")
        .eq("id", verified_user_id)
        .maybeSingle();
      if (!vu) return json({ error: "Utilisateur introuvable" }, 404);

      // Refresh access token if expired
      let accessToken: string | null = null;
      if (vu.access_token_encrypted && vu.token_expires_at && new Date(vu.token_expires_at as string) > new Date(Date.now() + 60_000)) {
        accessToken = await decrypt(vu.access_token_encrypted as string).catch(() => null);
      }
      if (!accessToken && vu.refresh_token_encrypted) {
        const rt = await decrypt(vu.refresh_token_encrypted as string).catch(() => null);
        if (rt) {
          const form = new URLSearchParams({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            grant_type: "refresh_token",
            refresh_token: rt,
          });
          const r = await fetch("https://discord.com/api/oauth2/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: form.toString(),
          });
          if (r.ok) {
            const t = await r.json();
            accessToken = t.access_token;
            await supabase.from("discord_verified_users").update({
              access_token_encrypted: await encrypt(t.access_token),
              refresh_token_encrypted: t.refresh_token ? await encrypt(t.refresh_token) : vu.refresh_token_encrypted,
              token_expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
            }).eq("id", verified_user_id);
          }
        }
      }
      if (!accessToken) return json({ error: "Token OAuth expiré, l'utilisateur doit refaire la vérification" }, 400);

      const roleIds = role_id ? [role_id] : [];
      const addRes = await addMemberToGuild(config.botToken, guild_id, vu.discord_id as string, accessToken, roleIds);
      let success = addRes.ok;
      let errorMessage: string | null = null;
      if (addRes.status === 204 && role_id) {
        const rr = await tryAssignRole(config.botToken, guild_id, vu.discord_id as string, role_id);
        if (!rr.ok && rr.status !== 204) { success = false; errorMessage = rr.body?.message || `HTTP ${rr.status}`; } else success = true;
      } else if (addRes.status === 204) {
        success = true;
      } else if (!addRes.ok) {
        errorMessage = addRes.body?.message || `HTTP ${addRes.status}`;
      } else if (role_id) {
        await tryAssignRole(config.botToken, guild_id, vu.discord_id as string, role_id);
      }

      await supabase.from("discord_verification_uses").insert({
        verified_user_id,
        link_id: null,
        guild_id,
        guild_name: guild_name || null,
        role_id: role_id || null,
        role_name: role_name || null,
        success,
        error_message: errorMessage,
      });
      if (!success) return json({ error: errorMessage || "Échec d'ajout" }, 400);
      return json({ success: true });
    }

    if (action === "save_oauth") {
      const { client_id, client_secret } = payload;
      if (!client_id) return json({ error: "Client ID requis" }, 400);
      const patch: Record<string, unknown> = { oauth_client_id: String(client_id).trim(), updated_at: new Date().toISOString() };
      if (client_secret && !String(client_secret).includes("•")) {
        patch.oauth_client_secret_encrypted = await encrypt(String(client_secret).trim());
      }
      await supabase.from("discord_config").upsert({ id: 1, ...patch });
      return json({ success: true });
    }

    if (action === "get_oauth") {
      const { data } = await supabase
        .from("discord_config")
        .select("oauth_client_id, oauth_client_secret_encrypted")
        .eq("id", 1)
        .maybeSingle();
      return json({
        client_id: data?.oauth_client_id || "",
        client_secret_masked: data?.oauth_client_secret_encrypted ? "••••••••••••••••" : "",
        redirect_uri: `${FUNCTION_BASE}?action=callback`,
      });
    }

    if (action === "list_channels") {
      const { guild_id } = payload;
      if (!guild_id) return json({ error: "guild_id requis" }, 400);
      const config = await loadConfig(supabase);
      if (!config?.botToken) return json({ error: "Bot non configuré" }, 400);
      const r = await discordBot(`/guilds/${guild_id}/channels`, config.botToken);
      if (!r.ok) return json({ error: r.body?.message || `HTTP ${r.status}` }, 400);
      const channels = (r.body as any[])
        .filter((c) => c.type === 0 || c.type === 5)
        .map((c) => ({ id: c.id, name: c.name, parent_id: c.parent_id, position: c.position }))
        .sort((a, b) => a.position - b.position);
      return json({ channels });
    }

    if (action === "save_embed") {
      const { id, embed_config } = payload;
      if (!id) return json({ error: "id requis" }, 400);
      const { error } = await supabase.from("discord_verification_links")
        .update({ embed_config: embed_config || {} }).eq("id", id);
      if (error) return json({ error: error.message }, 400);
      return json({ success: true });
    }

    if (action === "post_embed") {
      const { id, channel_id, content } = payload;
      if (!id || !channel_id) return json({ error: "Paramètres manquants" }, 400);
      const config = await loadConfig(supabase);
      if (!config?.botToken) return json({ error: "Bot non configuré" }, 400);
      const { data: link } = await supabase
        .from("discord_verification_links")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (!link) return json({ error: "Lien introuvable" }, 404);
      const ec = (link.embed_config as any) || {};
      const publicUrl = `${SITE_BASE_URL}/discord-verify/${link.token}`;
      const colorHex: string = ec.color || "#5865F2";
      const colorInt = parseInt(colorHex.replace("#", ""), 16) || 0x5865F2;
      const embed: any = {
        title: ec.title || "✅ Vérification Membre",
        description: ec.description || `Cliquez sur le bouton ci-dessous pour lier votre compte Discord à **${link.guild_name || "ce serveur"}**${link.role_name ? ` et obtenir le rôle **${link.role_name}**` : ""}.`,
        color: colorInt,
      };
      if (ec.thumbnail_url) embed.thumbnail = { url: ec.thumbnail_url };
      if (ec.image_url) embed.image = { url: ec.image_url };
      if (ec.footer_text) embed.footer = { text: ec.footer_text };
      if (ec.author_name) embed.author = { name: ec.author_name, icon_url: ec.author_icon_url || undefined };
      if (Array.isArray(ec.fields)) embed.fields = ec.fields.filter((f: any) => f?.name && f?.value);

      const components = [{
        type: 1,
        components: [{
          type: 2,
          style: 5,
          label: ec.button_label || "Se vérifier",
          url: publicUrl,
          emoji: ec.button_emoji ? { name: ec.button_emoji } : undefined,
        }],
      }];

      const res = await discordBot(`/channels/${channel_id}/messages`, config.botToken, {
        method: "POST",
        body: JSON.stringify({ content: content || undefined, embeds: [embed], components }),
      });
      if (!res.ok) return json({ error: res.body?.message || `HTTP ${res.status}` }, 400);
      return json({ success: true, message_id: (res.body as any)?.id });
    }

    if (action === "upload_image") {
      const { data_url, filename } = payload;
      if (!data_url || typeof data_url !== "string" || !data_url.startsWith("data:")) {
        return json({ error: "data_url invalide" }, 400);
      }
      const match = data_url.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) return json({ error: "Format data URL invalide" }, 400);
      const mime = match[1];
      const b64 = match[2];
      if (!/^image\/(png|jpe?g|gif|webp)$/i.test(mime)) {
        return json({ error: "Type d'image non supporté" }, 400);
      }
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      if (bin.byteLength > 8 * 1024 * 1024) return json({ error: "Image > 8 Mo" }, 400);
      const ext = mime.split("/")[1].replace("jpeg", "jpg");
      const safe = (filename || "img").replace(/[^a-z0-9._-]+/gi, "_").slice(0, 40);
      const path = `discord-embeds/${admin.id}/${Date.now()}_${safe}.${ext}`;
      const { error: upErr } = await supabase.storage.from("site-banners").upload(path, bin, {
        contentType: mime, upsert: false,
      });
      if (upErr) return json({ error: upErr.message }, 400);
      const { data: pub } = supabase.storage.from("site-banners").getPublicUrl(path);
      return json({ url: pub.publicUrl });
    }

    // =====================================================================
    // PULL-IN : ré-injection en masse d'utilisateurs vérifiés vers un guild
    // =====================================================================

    if (action === "pull_preview") {
      const { guild_id } = payload;
      if (!guild_id) return json({ error: "guild_id requis" }, 400);
      const config = await loadConfig(supabase);
      if (!config?.botToken) return json({ error: "Bot non configuré" }, 400);

      const { data: users } = await supabase
        .from("discord_verified_users")
        .select("id, discord_id, discord_username, discord_global_name, avatar, token_expires_at, refresh_token_encrypted")
        .order("last_verified_at", { ascending: false });
      const list = users || [];

      const presenceCache = new Map<string, Promise<boolean>>();
      const checkPresence = (did: string): Promise<boolean> => {
        const c = presenceCache.get(did);
        if (c) return c;
        const p = (async () => {
          try {
            const r = await Promise.race([
              discordBot(`/guilds/${guild_id}/members/${did}`, config.botToken!),
              new Promise<any>((_, rej) => setTimeout(() => rej(new Error("timeout")), 1500)),
            ]);
            return !!r.ok;
          } catch { return false; }
        })();
        presenceCache.set(did, p);
        return p;
      };
      const enriched = await Promise.all(list.map(async (u: any) => ({
        id: u.id,
        discord_id: u.discord_id,
        discord_username: u.discord_username,
        discord_global_name: u.discord_global_name,
        avatar: u.avatar,
        has_refresh: !!u.refresh_token_encrypted,
        present: await checkPresence(u.discord_id),
      })));
      return json({
        users: enriched,
        total: enriched.length,
        present: enriched.filter((u) => u.present).length,
        absent: enriched.filter((u) => !u.present).length,
      });
    }

    if (action === "pull_create_job") {
      const { guild_id, guild_name, role_id, role_name, mode, selected_user_ids, delay_ms } = payload;
      if (!guild_id) return json({ error: "guild_id requis" }, 400);
      const finalMode = ["all", "missing", "selection"].includes(mode) ? mode : "missing";
      const delayMs = Math.max(2000, Math.min(60000, Number(delay_ms) || 4000));

      const config = await loadConfig(supabase);
      if (!config?.botToken) return json({ error: "Bot non configuré" }, 400);

      let query = supabase
        .from("discord_verified_users")
        .select("id, discord_id, discord_username, discord_global_name, avatar, refresh_token_encrypted");
      if (finalMode === "selection") {
        const ids = Array.isArray(selected_user_ids) ? selected_user_ids : [];
        if (!ids.length) return json({ error: "Aucun utilisateur sélectionné" }, 400);
        query = query.in("id", ids);
      }
      const { data: users } = await query;
      let list = (users || []).filter((u: any) => !!u.discord_id);
      if (!list.length) return json({ error: "Aucun utilisateur vérifié trouvé" }, 400);

      if (finalMode === "missing") {
        const presenceCache = new Map<string, Promise<boolean>>();
        const isPresent = (did: string) => {
          const c = presenceCache.get(did);
          if (c) return c;
          const p = (async () => {
            try {
              const r = await Promise.race([
                discordBot(`/guilds/${guild_id}/members/${did}`, config.botToken!),
                new Promise<any>((_, rej) => setTimeout(() => rej(new Error("timeout")), 1500)),
              ]);
              return !!r.ok;
            } catch { return false; }
          })();
          presenceCache.set(did, p);
          return p;
        };
        const flags = await Promise.all(list.map((u: any) => isPresent(u.discord_id)));
        list = list.filter((_, i) => !flags[i]);
      }
      if (!list.length) return json({ error: "Aucun utilisateur à ré-injecter (tous déjà présents)" }, 400);

      const { data: job, error: jobErr } = await supabase.from("discord_pull_jobs").insert({
        guild_id, guild_name: guild_name || null,
        role_id: role_id || null, role_name: role_name || null,
        mode: finalMode, status: "running", delay_ms: delayMs,
        total: list.length, created_by: admin.id,
        started_at: new Date().toISOString(),
        last_progress_at: new Date().toISOString(),
      }).select("*").single();
      if (jobErr || !job) return json({ error: jobErr?.message || "Erreur création job" }, 400);

      const items = list.map((u: any, idx: number) => ({
        job_id: job.id,
        verified_user_id: u.id,
        discord_id: u.discord_id,
        discord_username: u.discord_username,
        discord_global_name: u.discord_global_name,
        avatar: u.avatar,
        position: idx,
      }));
      for (let i = 0; i < items.length; i += 500) {
        await supabase.from("discord_pull_job_items").insert(items.slice(i, i + 500));
      }
      // Démarre le runner serveur en tâche de fond
      // @ts-ignore — Deno Edge Runtime
      (globalThis as any).EdgeRuntime?.waitUntil(runPullJobBackground(supabase, job.id));
      return json({ job });
    }


    if (action === "pull_run_next") {
      const { job_id } = payload;
      if (!job_id) return json({ error: "job_id requis" }, 400);
      const { data: job } = await supabase.from("discord_pull_jobs").select("*").eq("id", job_id).maybeSingle();
      if (!job) return json({ error: "Job introuvable" }, 404);
      if (job.status !== "running") return json({ job, item: null, done: true });

      const config = await loadConfig(supabase);
      if (!config?.botToken || !config?.clientId || !config?.clientSecret) {
        await supabase.from("discord_pull_jobs").update({
          status: "failed", error: "Configuration Discord incomplète",
          finished_at: new Date().toISOString(),
        }).eq("id", job_id);
        return json({ error: "Configuration Discord incomplète" }, 400);
      }

      const { data: nextItem } = await supabase
        .from("discord_pull_job_items")
        .select("*")
        .eq("job_id", job_id)
        .eq("status", "pending")
        .order("position", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!nextItem) {
        await supabase.from("discord_pull_jobs").update({
          status: "done", finished_at: new Date().toISOString(),
        }).eq("id", job_id);
        const { data: refreshed } = await supabase.from("discord_pull_jobs").select("*").eq("id", job_id).maybeSingle();
        return json({ job: refreshed, item: null, done: true });
      }

      const { data: vu } = await supabase
        .from("discord_verified_users")
        .select("*")
        .eq("id", nextItem.verified_user_id)
        .maybeSingle();

      let itemStatus: "success" | "already_in" | "failed" | "skipped" = "failed";
      let errorMessage: string | null = null;

      if (!vu) {
        itemStatus = "skipped";
        errorMessage = "Utilisateur vérifié introuvable";
      } else {
        let accessToken: string | null = null;
        if (vu.access_token_encrypted && vu.token_expires_at && new Date(vu.token_expires_at as string) > new Date(Date.now() + 60_000)) {
          accessToken = await decrypt(vu.access_token_encrypted as string).catch(() => null);
        }
        if (!accessToken && vu.refresh_token_encrypted) {
          const rt = await decrypt(vu.refresh_token_encrypted as string).catch(() => null);
          if (rt) {
            const form = new URLSearchParams({
              client_id: config.clientId,
              client_secret: config.clientSecret,
              grant_type: "refresh_token",
              refresh_token: rt,
            });
            const r = await fetch("https://discord.com/api/oauth2/token", {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: form.toString(),
            });
            if (r.ok) {
              const t = await r.json();
              accessToken = t.access_token;
              await supabase.from("discord_verified_users").update({
                access_token_encrypted: await encrypt(t.access_token),
                refresh_token_encrypted: t.refresh_token ? await encrypt(t.refresh_token) : vu.refresh_token_encrypted,
                token_expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
              }).eq("id", vu.id);
            } else {
              const body = await r.text();
              errorMessage = `Refresh token invalide (${r.status}): ${body.slice(0, 120)}`;
            }
          }
        }

        if (!accessToken) {
          itemStatus = "failed";
          errorMessage = errorMessage || "Token OAuth indisponible (vérification expirée)";
        } else {
          const roleIds = job.role_id ? [job.role_id as string] : [];
          const addRes = await addMemberToGuild(config.botToken, job.guild_id as string, vu.discord_id as string, accessToken, roleIds);
          if (addRes.status === 201) {
            itemStatus = "success";
          } else if (addRes.status === 204) {
            itemStatus = "already_in";
            if (job.role_id) {
              const rr = await tryAssignRole(config.botToken, job.guild_id as string, vu.discord_id as string, job.role_id as string);
              if (!rr.ok && rr.status !== 204) errorMessage = `Rôle: ${rr.body?.message || rr.status}`;
            }
          } else {
            itemStatus = "failed";
            errorMessage = addRes.body?.message || `HTTP ${addRes.status}`;
            if (addRes.status === 429) {
              await supabase.from("discord_pull_jobs").update({
                status: "paused",
                error: `Rate-limit Discord (429) — pause automatique. Augmentez le délai.`,
                last_progress_at: new Date().toISOString(),
              }).eq("id", job_id);
            }
          }
        }
      }

      await supabase.from("discord_pull_job_items").update({
        status: itemStatus,
        error_message: errorMessage,
        processed_at: new Date().toISOString(),
      }).eq("id", nextItem.id);

      const patch: Record<string, any> = {
        processed: (job.processed as number) + 1,
        last_progress_at: new Date().toISOString(),
      };
      if (itemStatus === "success") patch.success_count = (job.success_count as number) + 1;
      else if (itemStatus === "already_in") patch.already_in_count = (job.already_in_count as number) + 1;
      else if (itemStatus === "failed") patch.fail_count = (job.fail_count as number) + 1;
      else if (itemStatus === "skipped") patch.skipped_count = (job.skipped_count as number) + 1;

      if (patch.processed >= (job.total as number)) {
        patch.status = "done";
        patch.finished_at = new Date().toISOString();
      }
      await supabase.from("discord_pull_jobs").update(patch).eq("id", job_id);

      const { data: refreshed } = await supabase.from("discord_pull_jobs").select("*").eq("id", job_id).maybeSingle();
      return json({
        job: refreshed,
        item: { ...nextItem, status: itemStatus, error_message: errorMessage },
        done: refreshed?.status !== "running",
      });
    }

    if (action === "pull_get_job") {
      const { job_id, limit } = payload;
      if (!job_id) return json({ error: "job_id requis" }, 400);
      const { data: job } = await supabase.from("discord_pull_jobs").select("*").eq("id", job_id).maybeSingle();
      if (!job) return json({ error: "Job introuvable" }, 404);
      const pageLimit = Math.min(Math.max(Number(limit) || 500, 10), 2000);
      const { data: items } = await supabase
        .from("discord_pull_job_items")
        .select("id, discord_id, discord_username, discord_global_name, avatar, status, error_message, processed_at, position")
        .eq("job_id", job_id)
        .order("position", { ascending: true })
        .limit(pageLimit);
      return json({ job, items: items || [] });
    }

    if (action === "pull_list_jobs") {
      const { guild_id } = payload;
      if (!guild_id) return json({ error: "guild_id requis" }, 400);
      const { data: jobs } = await supabase
        .from("discord_pull_jobs")
        .select("*")
        .eq("guild_id", guild_id)
        .order("created_at", { ascending: false })
        .limit(50);
      return json({ jobs: jobs || [] });
    }

    if (action === "pull_cancel_job") {
      const { job_id } = payload;
      if (!job_id) return json({ error: "job_id requis" }, 400);
      await supabase.from("discord_pull_jobs").update({
        status: "cancelled",
        finished_at: new Date().toISOString(),
      }).eq("id", job_id);
      await supabase.from("discord_pull_job_items").update({
        status: "skipped",
        error_message: "Job annulé",
        processed_at: new Date().toISOString(),
      }).eq("job_id", job_id).eq("status", "pending");
      return json({ success: true });
    }

    if (action === "pull_resume_job") {
      const { job_id } = payload;
      if (!job_id) return json({ error: "job_id requis" }, 400);
      await supabase.from("discord_pull_jobs").update({
        status: "running",
        error: null,
        last_progress_at: new Date().toISOString(),
      }).eq("id", job_id);
      // @ts-ignore — Deno Edge Runtime
      (globalThis as any).EdgeRuntime?.waitUntil(runPullJobBackground(supabase, job_id));
      return json({ success: true });
    }

    if (action === "pull_start_runner") {
      const { job_id } = payload;
      if (!job_id) return json({ error: "job_id requis" }, 400);
      const { data: job } = await supabase.from("discord_pull_jobs").select("status, last_progress_at").eq("id", job_id).maybeSingle();
      if (!job) return json({ error: "Job introuvable" }, 404);
      if (job.status !== "running") return json({ already_done: true });
      // Si un runner est déjà actif (battement < 15s), no-op
      const last = job.last_progress_at ? new Date(job.last_progress_at as string).getTime() : 0;
      if (Date.now() - last < 15000) return json({ already_running: true });
      // @ts-ignore — Deno Edge Runtime
      (globalThis as any).EdgeRuntime?.waitUntil(runPullJobBackground(supabase, job_id));
      return json({ started: true });
    }


    if (action === "pull_delete_job") {
      const { job_id } = payload;
      if (!job_id) return json({ error: "job_id requis" }, 400);
      await supabase.from("discord_pull_jobs").delete().eq("id", job_id);
      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
