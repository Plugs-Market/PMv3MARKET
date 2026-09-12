// Server-only. Gestionnaire des tâches planifiées auto-réparantes.
//
// Objectif : après un remix, les jobs pg_cron ne pointent plus vers le projet
// d'origine. Ce module (re)programme toutes les tâches à partir de l'origine
// réelle de la boutique, sans aucune URL figée. Il est déclenché depuis le
// panel admin (sauvegarde, pont) grâce à une garde anti-appel superflu.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const ensureWindowMs = 60 * 60 * 1000; // max 1 reprogrammation / heure

/**
 * Résout l'origine publique réelle de la boutique : origine mémorisée par une
 * requête entrante (webhook/pont), puis secret `NAME_DOMAINE`.
 */
async function resolveSiteBaseUrl(): Promise<string | null> {
  try {
    const { getRequestOrigin } = await import("@/lib/server/site-origin.server");
    const origin = getRequestOrigin();
    if (origin) return origin;
  } catch {
    /* hors contexte requête */
  }
  const domain = process.env["NAME_DOMAINE"]?.trim();
  if (domain) return `https://${domain.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;
  return null;
}

function resolveFunctionsBaseUrl(): string {
  return process.env["SUPABASE_URL"]?.replace(/\/+$/, "") || "";
}

function resolveAnonKey(): string {
  return (
    process.env["SUPABASE_ANON_KEY"] ||
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    ""
  );
}

/**
 * Reprogramme les tâches planifiées. Ne fait rien si la dernière exécution est
 * récente (moins d'une heure) SAUF si le domaine détecté a changé ou que
 * `force` est vrai.
 */
export async function ensureCronJobs(opts?: { force?: boolean }): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  site_base_url?: string | null;
  scheduled?: unknown;
}> {
  const force = Boolean(opts?.force);
  try {
    const { data: cfg } = await (supabaseAdmin as any)
      .from("app_cron_config")
      .select("site_base_url, last_ensured_at")
      .eq("id", 1)
      .single();

    const site = await resolveSiteBaseUrl();
    const stored = cfg?.site_base_url ? String(cfg.site_base_url).replace(/\/+$/, "") : "";

    if (!force) {
      const last = cfg?.last_ensured_at ? new Date(cfg.last_ensured_at).getTime() : 0;
      const fresh = Date.now() - last < ensureWindowMs;
      const originChanged = Boolean(site && stored && site !== stored);
      if (fresh && !originChanged) {
        return { ok: true, skipped: true, reason: "fresh", site_base_url: stored };
      }
    }

    const siteUrl = (site ?? stored) || undefined;
    const functionsUrl = resolveFunctionsBaseUrl() || undefined;
    const anonKey = resolveAnonKey();

    const { data, error } = await (supabaseAdmin as any).rpc("ensure_app_cron_jobs", {
      _site_url: siteUrl ?? null,
      _functions_url: functionsUrl ?? null,
      _anon_key: anonKey ?? null,
    });

    if (error) return { ok: false, reason: error.message };
    if (!data || data.ok !== true) {
      return { ok: false, reason: data?.error || "La planification n'a créé aucune tâche", scheduled: data };
    }
    const scheduled = Array.isArray(data.scheduled) ? data.scheduled : [];
    if (scheduled.length === 0) {
      return { ok: false, reason: "Aucune tâche n'a été créée", site_base_url: siteUrl ?? stored, scheduled: data };
    }
    return { ok: true, site_base_url: siteUrl ?? stored, scheduled: data };
  } catch (e: any) {
    return { ok: false, reason: e?.message || String(e) };
  }
}

/** Liste l'état réel des jobs + la config de planification. */
export async function listCronJobs(): Promise<Record<string, unknown>> {
  try {
    const { data, error } = await (supabaseAdmin as any).rpc("app_cron_jobs_status");
    if (error) return { ok: false, error: error.message };
    return { ok: true, ...data };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}
