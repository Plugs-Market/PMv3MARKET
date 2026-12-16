/**
 * Portage TanStack Start de l'ancienne fonction `discord-verify` (actions POST).
 * Les endpoints OAuth publics (GET start/callback/login_start) sont servis par
 * la route `/api/public/discord-verify`, déclarée côté portail Discord.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";

import {
  isPullJobStale, normalizePullParams, presenceFromStatus, pullErrorLabel, remainingDelayMs, type Presence,
  parseRateLimit, nextPullWaitMs, PULL_MAX_CONSECUTIVE_429,
} from "./pull-params";

const DISCORD_API = "https://discord.com/api/v10";
const functionBase = () => `${siteBaseUrl()}/api/public/discord-verify`;

async function sha256Hex(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function getKey(): Promise<CryptoKey> {
  const raw = process.env["AES_ENCRYPTION_KEY"]!;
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

async function validateAdmin(supabase: any, token: string | null) {
  if (!token) return null;
  // Acteur interne du pont de pilotage : requête déjà authentifiée par HMAC.
  const { isBridgeActor, bridgeAdminId } = await import("@/lib/server/bridge-actor.server");
  if (isBridgeActor(token)) return { id: (await bridgeAdminId()) ?? "bridge", grade: "Admin" };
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
  return { ok: res.ok, status: res.status, body, rateLimit: parseRateLimit(res.headers, body) };
}

async function loadConfig(supabase: any) {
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
// Pull-in runner (kit 4.129.0) : tranches bornées, verrou par tâche,
// délai respecté entre tranches, destination et rôles fournis par le panel.
// =====================================================================

/** Présence d'un lot de membres : 4 appels en parallèle, 4 s max, pauses 429 respectées. */
async function checkPresenceBatch(guildId: string, botToken: string, discordIds: string[]): Promise<Map<string, Presence>> {
  const out = new Map<string, Presence>();
  const unique = [...new Set(discordIds.filter(Boolean))];
  let cursor = 0;
  const deadline = Date.now() + 12_000;
  const one = async (did: string): Promise<Presence> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() > deadline) return "unknown";
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4_000);
        const res = await fetch(`${DISCORD_API}/guilds/${guildId}/members/${did}`, {
          headers: { Authorization: `Bot ${botToken}` },
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        if (res.status === 429) {
          const body = await res.json().catch(() => ({} as Record<string, unknown>));
          const wait = Math.min(3_000, Math.max(250, Number((body as any)?.retry_after ?? 1) * 1000));
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
        await res.body?.cancel().catch(() => undefined);
        return presenceFromStatus(res.status);
      } catch {
        return "unknown";
      }
    }
    return "unknown";
  };
  const worker = async () => {
    while (cursor < unique.length) {
      const did = unique[cursor++]!;
      out.set(did, await one(did));
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, unique.length) }, worker));
  return out;
}

function jobRoleIds(job: any): string[] {
  return String(job.role_id || "").split(",").map((s) => s.trim()).filter(Boolean);
}

function isSiteBanned(vu: any): boolean {
  if (!vu?.is_banned) return false;
  return !vu.ban_until || new Date(vu.ban_until as string) > new Date();
}

async function processOnePullItem(
  supabase: any,
  job: any,
  config: { botToken: string; clientId: string; clientSecret: string },
): Promise<{ done: boolean; paused: boolean; item: any | null; limited?: boolean; rateLimit?: any }> {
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
      status: "done", finished_at: new Date().toISOString(), last_progress_at: new Date().toISOString(),
    }).eq("id", job.id);
    return { done: true, paused: false, item: null };
  }

  const { data: vu } = await supabase
    .from("discord_verified_users")
    .select("*")
    .eq("id", nextItem.verified_user_id)
    .maybeSingle();

  let itemStatus: "success" | "already_in" | "failed" | "skipped" = "failed";
  let errorMessage: string | null = null;
  let paused = false;
  let addRes0: ReturnType<typeof parseRateLimit> | null = null;

  if (!vu) {
    itemStatus = "skipped";
    errorMessage = "Utilisateur vérifié introuvable";
  } else if (isSiteBanned(vu)) {
    itemStatus = "skipped";
    errorMessage = "Banni de la boutique";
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
          errorMessage = r.status === 400 || r.status === 401
            ? "Autorisation Discord du membre expirée — il doit refaire la vérification"
            : `Renouvellement refusé par Discord (${r.status}): ${body.slice(0, 120)}`;
        }
      }
    }

    if (!accessToken) {
      itemStatus = "failed";
      errorMessage = errorMessage || "Autorisation Discord du membre expirée — il doit refaire la vérification";
    } else {
      const roleIds = jobRoleIds(job);
      const addRes = await addMemberToGuild(config.botToken, job.guild_id as string, vu.discord_id as string, accessToken, roleIds);
      addRes0 = addRes.rateLimit;
      if (addRes.status === 201) {
        itemStatus = "success";
      } else if (addRes.status === 204) {
        itemStatus = "already_in";
        for (const roleId of roleIds) {
          const rr = await tryAssignRole(config.botToken, job.guild_id as string, vu.discord_id as string, roleId);
          if (!rr.ok && rr.status !== 204) errorMessage = `Rôle : ${rr.body?.message || rr.status}`;
        }
      } else if (addRes.status === 429) {
        // Le membre reste en attente : il sera retenté après le délai demandé par Discord.
        return { done: false, paused: false, rateLimit: addRes.rateLimit, limited: true, item: null };
      } else {
        itemStatus = "failed";
        errorMessage = pullErrorLabel(addRes.status, addRes.body?.message);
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
  await supabase.from("discord_pull_jobs").update(patch).eq("id", job.id).eq("status", "running");

  return {
    done: patch.processed >= (job.total as number),
    paused,
    limited: false,
    rateLimit: addRes0,
    item: { ...nextItem, status: itemStatus, error_message: errorMessage },
  };
}

const PULL_SLICE_MS = 20_000;
const pullLeaseName = (jobId: string) => `discord_pull:${jobId}`;

/** Une tranche de travail (≤ 20 s) ; renvoie les membres traités pendant la tranche. */
async function runPullSlice(supabase: any, jobId: string): Promise<{ items: any[] }> {
  const startedAt = Date.now();
  const items: any[] = [];
  try {
    const config = await loadConfig(supabase);
    if (!config?.botToken || !config?.clientId || !config?.clientSecret) {
      await supabase.from("discord_pull_jobs").update({
        status: "failed", error: "Configuration Discord incomplète (bot ou OAuth)",
        finished_at: new Date().toISOString(),
      }).eq("id", jobId);
      return { items };
    }

    let nextWait = 0;
    let consecutive429 = 0;
    while (Date.now() - startedAt < PULL_SLICE_MS) {
      const { data: job } = await supabase.from("discord_pull_jobs").select("*").eq("id", jobId).maybeSingle();
      if (!job || job.status !== "running") break;

      // Délai manuel (0 = automatique), conservé d'une tranche à l'autre.
      const delay = Math.max(0, Number(job.delay_ms) || 0);
      let wait = nextWait;
      if (items.length === 0 && consecutive429 === 0 && delay > 0) {
        const { data: last } = await supabase
          .from("discord_pull_job_items")
          .select("processed_at")
          .eq("job_id", jobId)
          .not("processed_at", "is", null)
          .order("processed_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        wait = Math.max(wait, remainingDelayMs(last?.processed_at ?? null, delay));
      }
      if (wait > 0) {
        const budget = PULL_SLICE_MS - (Date.now() - startedAt);
        if (wait >= budget) {
          await supabase.from("discord_pull_jobs").update({ last_progress_at: new Date().toISOString() }).eq("id", jobId).eq("status", "running");
          await new Promise((r) => setTimeout(r, Math.max(0, budget - 500)));
          break;
        }
        await new Promise((r) => setTimeout(r, wait));
      }

      const res: any = await processOnePullItem(supabase, job, {
        botToken: config.botToken!, clientId: config.clientId!, clientSecret: config.clientSecret!,
      });
      if (res.limited) {
        consecutive429++;
        if (res.rateLimit?.global || consecutive429 >= PULL_MAX_CONSECUTIVE_429) {
          await supabase.from("discord_pull_jobs").update({
            status: "paused",
            error: res.rateLimit?.global
              ? "Discord a imposé une pause globale au bot. Patientez quelques minutes puis appuyez sur Reprendre."
              : "Discord refuse plusieurs ajouts d'affilée. Patientez quelques minutes puis appuyez sur Reprendre.",
            last_progress_at: new Date().toISOString(),
          }).eq("id", jobId);
          break;
        }
        nextWait = nextPullWaitMs(res.rateLimit, delay) || 1000;
        continue;
      }
      consecutive429 = 0;
      nextWait = nextPullWaitMs(res.rateLimit, delay);
      if (res.item) items.push(res.item);
      if (res.done || res.paused) break;
    }
  } catch (e) {
    await supabase.from("discord_pull_jobs").update({
      status: "paused",
      error: `Interrompu : ${(e as Error).message}`.slice(0, 500),
      last_progress_at: new Date().toISOString(),
    }).eq("id", jobId);
  }
  return { items };
}

/** Réserve la tâche (un seul traitement à la fois), exécute une tranche puis libère. */
async function runPullJobLocked(supabase: any, jobId: string): Promise<{ claimed: boolean; items: any[] }> {
  const { data: claimed } = await supabase.rpc("automation_lease_claim", { p_name: pullLeaseName(jobId), p_seconds: 40 });
  if (claimed !== true) return { claimed: false, items: [] };
  try {
    const { items } = await runPullSlice(supabase, jobId);
    return { claimed: true, items };
  } finally {
    await supabase.rpc("automation_lease_release", { p_name: pullLeaseName(jobId) });
  }
}

/** Marque « en pause » une tâche figée (aucune activité depuis 2 min). */
async function pauseIfStale(supabase: any, job: any): Promise<any> {
  if (!job || !isPullJobStale(job)) return job;
  const patch = {
    status: "paused",
    error: "Interrompue (panneau fermé ou coupure) — appuyez sur Reprendre.",
  };
  await supabase.from("discord_pull_jobs").update(patch).eq("id", job.id).eq("status", "running");
  return { ...job, ...patch };
}

/** Relance interne du runner de pull-in (appelée par la route publique protégée). */
export async function continuePullJob(jobId: string) {
  await runPullJobLocked(supabaseAdmin as any, jobId);
}


export async function handleDiscordVerify(payload: any) {
  const supabase = supabaseAdmin as any;
  const { action, session_token } = payload ?? {};
  const json = (b: any, _s = 200) => b;
  // --- ADMIN POST actions ---
  try {

    // Internal self re-invocation for background pull-in runner
    const internalKey = null as string | null;
    const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (action === "pull_continue_runner" && internalKey && serviceKey && internalKey === serviceKey) {
      const jobId = String(payload.job_id || "");
      if (!jobId) return json({ error: "job_id requis" }, 400);
            await runPullJobLocked(supabase, jobId);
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
        // Audit F20 : seule la page revenue de Discord détient la clé de finalisation.
        const finalizeKey = typeof payload?.finalize_key === "string" ? payload.finalize_key : "";
        if (!p.finalize_key_hash || !/^[a-f0-9]{64}$/i.test(finalizeKey)) {
          return json({ error: "Liaison à refaire depuis cet appareil" }, 403);
        }
        {
          const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(finalizeKey)));
          const h = Array.from(d).map((b) => b.toString(16).padStart(2, "0")).join("");
          if (h !== p.finalize_key_hash) return json({ error: "Liaison à refaire depuis cet appareil" }, 403);
        }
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

      const redirectUri = `${functionBase()}?action=callback`;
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
      return json({ links: enriched, redirect_uri: `${functionBase()}?action=callback`, site_base_url: siteBaseUrl() });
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
      const ids = users.map((u: any) => u.id);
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
      const linkedAppIds = Array.from(new Set(users.map((u: any) => u.app_user_id as string | null).filter(Boolean))) as string[];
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


      const enriched = users.map((u: any) => {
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

          // Propagation Telegram via le module migré (réutilise purge + notif)
          if (appUser.telegram_id) {
            try {
              const { handleAdminTelegram } = await import("@/lib/telegram-admin/telegram-admin.server");
              await handleAdminTelegram({
                action: isBan ? "ban_telegram_user" : "unban_telegram_user",
                chat_id: appUser.telegram_id,
                session_token,
                reason: banReason
                  ? `${banReason} (lié Discord ${vu.discord_username || vu.discord_id})`
                  : `Banni via Discord ${vu.discord_username || vu.discord_id}`,
                duration_hours: isBan ? (duration_hours ?? null) : undefined,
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
        redirect_uri: `${functionBase()}?action=callback`,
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
      const { data: prev } = await supabase.from("discord_verification_links")
        .select("embed_config").eq("id", id).maybeSingle();
      const prevLast = ((prev?.embed_config as any) || {}).last_post;
      const next = { ...(embed_config || {}) };
      if (!next.last_post && prevLast) next.last_post = prevLast;
      const { error } = await supabase.from("discord_verification_links")
        .update({ embed_config: next }).eq("id", id);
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
      const publicUrl = `${siteBaseUrl()}/discord-verify/${link.token}`;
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
      const messageId = (res.body as any)?.id || null;
      // Mémorise la dernière publication pour pré-remplir le formulaire du panneau.
      const lastPost = {
        guild_id: payload.guild_id || link.guild_id || null,
        channel_id,
        content: content || "",
        message_id: messageId,
        posted_at: new Date().toISOString(),
      };
      await supabase.from("discord_verification_links")
        .update({ embed_config: { ...ec, last_post: lastPost } }).eq("id", id);
      return json({ success: true, message_id: messageId, last_post: lastPost });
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
        contentType: mime, upsert: false, cacheControl: "31536000, immutable",
      });
      if (upErr) return json({ error: upErr.message }, 400);
      const { data: pub } = supabase.storage.from("site-banners").getPublicUrl(path);
      return json({ url: pub.publicUrl });
    }

    // =====================================================================
    // PULL-IN : ré-injection en masse d'utilisateurs vérifiés vers un guild
    // =====================================================================

    if (action === "pull_preview") {
      const params = normalizePullParams(payload as Record<string, unknown>);
      if (!params.guildId) return json({ error: "guild_id requis" }, 400);
      const config = await loadConfig(supabase);
      if (!config?.botToken) return json({ error: "Bot non configuré" }, 400);

      const { data: users } = await supabase
        .from("discord_verified_users")
        .select("id, discord_id, discord_username, discord_global_name, avatar, token_expires_at, refresh_token_encrypted, is_banned, ban_until")
        .order("last_verified_at", { ascending: false });
      const list = (users || []).filter((u: any) => !!u.discord_id);
      const presence = await checkPresenceBatch(params.guildId, config.botToken, list.map((u: any) => u.discord_id));
      const enriched = list.map((u: any) => {
        const p = presence.get(u.discord_id) ?? "unknown";
        return {
          id: u.id,
          discord_id: u.discord_id,
          discord_username: u.discord_username,
          discord_global_name: u.discord_global_name,
          avatar: u.avatar,
          has_refresh: !!u.refresh_token_encrypted,
          banned: isSiteBanned(u),
          presence: p,
          present: p === "present",
        };
      });
      return json({
        users: enriched,
        total: enriched.length,
        present: enriched.filter((u: any) => u.presence === "present").length,
        absent: enriched.filter((u: any) => u.presence === "absent").length,
        unknown: enriched.filter((u: any) => u.presence === "unknown").length,
      });
    }

    if (action === "pull_create_job") {
      const params = normalizePullParams(payload as Record<string, unknown>);
      if (!params.guildId) return json({ error: "guild_id requis" }, 400);

      const config = await loadConfig(supabase);
      if (!config?.botToken) return json({ error: "Bot non configuré" }, 400);
      if (!config.clientId || !config.clientSecret) return json({ error: "OAuth Discord non configuré (identifiant ou secret client manquant)" }, 400);

      let query = supabase
        .from("discord_verified_users")
        .select("id, discord_id, discord_username, discord_global_name, avatar, refresh_token_encrypted, is_banned, ban_until");
      if (params.mode === "selection") {
        if (!params.selectedIds.length) return json({ error: "Aucun utilisateur sélectionné" }, 400);
        query = query.in("id", params.selectedIds);
      }
      const { data: users } = await query;
      let list = (users || []).filter((u: any) => !!u.discord_id && !isSiteBanned(u));
      if (!list.length) return json({ error: "Aucun utilisateur vérifié trouvé" }, 400);

      if (params.mode === "missing") {
        const presence = await checkPresenceBatch(params.guildId, config.botToken, list.map((u: any) => u.discord_id));
        // Seuls les membres confirmés présents sont retirés ; les « inconnus » restent (Discord répondra « déjà présent »).
        list = list.filter((u: any) => presence.get(u.discord_id) !== "present");
      }
      if (!list.length) return json({ error: "Aucun utilisateur à ré-injecter (tous déjà présents)" }, 400);

      let guildName = params.guildName;
      if (!guildName) {
        const g = await discordBot(`/guilds/${params.guildId}`, config.botToken).catch(() => null);
        guildName = g?.ok ? (g.body?.name ?? null) : null;
      }

      const now = new Date().toISOString();
      const { data: job, error: jobErr } = await supabase.from("discord_pull_jobs").insert({
        guild_id: params.guildId, guild_name: guildName,
        role_id: params.roleIds.length ? params.roleIds.join(",") : null, role_name: params.roleName,
        mode: params.mode, status: "running", delay_ms: params.delayMs,
        total: list.length, created_by: admin.id,
        started_at: now,
        last_progress_at: now,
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
      // Réponse immédiate : le panel enchaîne ensuite les tranches via pull_start_runner.
      return json({ job, job_id: job.id });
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
      const { data: raw } = await supabase.from("discord_pull_jobs").select("*").eq("id", job_id).maybeSingle();
      if (!raw) return json({ error: "Job introuvable" }, 404);
      const job = await pauseIfStale(supabase, raw);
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
      const checked = await Promise.all((jobs || []).map((j: any) => pauseIfStale(supabase, j)));
      return json({ jobs: checked });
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
      const patch: Record<string, unknown> = {
        status: "running",
        error: null,
        finished_at: null,
        last_progress_at: new Date().toISOString(),
      };
      if (payload.delay_ms !== undefined || payload.delay_seconds !== undefined) {
        patch["delay_ms"] = normalizePullParams(payload as Record<string, unknown>).delayMs;
      }
      const { data: job } = await supabase.from("discord_pull_jobs").update(patch)
        .eq("id", job_id).in("status", ["paused", "failed", "running"]).select("*").maybeSingle();
      if (!job) return json({ error: "Tâche introuvable ou déjà terminée" }, 404);
      // Réponse immédiate : le panel relance le suivi (pull_start_runner).
      return json({ success: true, job, job_id });
    }

    if (action === "pull_start_runner") {
      const { job_id } = payload;
      if (!job_id) return json({ error: "job_id requis" }, 400);
      const { data: job } = await supabase.from("discord_pull_jobs").select("status").eq("id", job_id).maybeSingle();
      if (!job) return json({ error: "Job introuvable" }, 404);
      if (job.status !== "running") return json({ already_done: true });
      const { claimed, items } = await runPullJobLocked(supabase, job_id);
      if (!claimed) return json({ already_running: true });
      const { data: refreshed } = await supabase.from("discord_pull_jobs").select("*").eq("id", job_id).maybeSingle();
      return json({ started: true, job: refreshed, items });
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

}
