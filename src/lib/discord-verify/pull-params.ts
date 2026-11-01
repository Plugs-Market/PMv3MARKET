/**
 * Normalisation des réglages Pull In reçus du panneau PMV2 KEY (kit 4.129.0).
 * Module pur (sans accès serveur) pour être testé directement.
 */

export type PullMode = "all" | "missing" | "selection";
export type Presence = "present" | "absent" | "unknown";

export interface PullParams {
  /** Serveur où les membres sont ajoutés. */
  guildId: string;
  guildName: string | null;
  mode: PullMode;
  delayMs: number;
  roleIds: string[];
  roleName: string | null;
  selectedIds: string[];
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

export const PULL_MIN_DELAY_MS = 250;
export const PULL_MAX_DELAY_MS = 60_000;
/** 0 = vitesse automatique : on suit le quota renvoyé par Discord. */
export const PULL_DEFAULT_DELAY_MS = 0;
/** Refus « trop rapide » d'affilée avant mise en pause. */
export const PULL_MAX_CONSECUTIVE_429 = 5;

/** Délai en ms : `speed: "auto"` ou délai 0 = automatique ; sinon borné de 0,25 à 60 s. */
export function pullDelayMs(payload: Record<string, unknown>): number {
  if (str(payload["speed"]).toLowerCase() === "auto") return 0;
  const ms = Number(payload["delay_ms"]);
  const sec = Number(payload["delay_seconds"]);
  const raw = payload["delay_ms"] !== undefined && Number.isFinite(ms) ? ms
    : payload["delay_seconds"] !== undefined && Number.isFinite(sec) ? sec * 1000
    : PULL_DEFAULT_DELAY_MS;
  if (raw <= 0) return 0;
  return Math.max(PULL_MIN_DELAY_MS, Math.min(PULL_MAX_DELAY_MS, Math.round(raw)));
}

export interface DiscordRateLimit {
  remaining: number | null;
  resetAfterMs: number | null;
  retryAfterMs: number | null;
  global: boolean;
}

/** Lit les en-têtes de quota Discord (et le corps d'un 429). */
export function parseRateLimit(headers: { get(name: string): string | null }, body?: any): DiscordRateLimit {
  const num = (v: string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));
  const remaining = num(headers.get("x-ratelimit-remaining"));
  const reset = num(headers.get("x-ratelimit-reset-after"));
  const retryHeader = num(headers.get("retry-after"));
  const retryBody = body && typeof body === "object" ? Number(body.retry_after) : NaN;
  const retry = Number.isFinite(retryBody) ? retryBody : retryHeader;
  return {
    remaining: Number.isFinite(remaining as number) ? (remaining as number) : null,
    resetAfterMs: Number.isFinite(reset as number) ? Math.ceil((reset as number) * 1000) : null,
    retryAfterMs: retry !== null && Number.isFinite(retry) ? Math.ceil(retry * 1000) : null,
    global: headers.get("x-ratelimit-global") === "true" || !!(body && typeof body === "object" && body.global === true),
  };
}

/** Attente avant l'ajout suivant : quota épuisé → attendre la remise à zéro indiquée par Discord. */
export function nextPullWaitMs(rl: DiscordRateLimit | null | undefined, delayMs: number): number {
  let wait = Math.max(0, delayMs);
  if (rl?.retryAfterMs != null) wait = Math.max(wait, rl.retryAfterMs + 100);
  if (rl && rl.remaining === 0 && rl.resetAfterMs != null) wait = Math.max(wait, rl.resetAfterMs + 100);
  return wait;
}

/** Mode : `mode` ou `target` ; `absent` équivaut à `missing`. */
export function pullMode(payload: Record<string, unknown>): PullMode {
  const raw = (str(payload["mode"]) || str(payload["target"])).toLowerCase();
  if (raw === "all") return "all";
  if (raw === "selection") return "selection";
  return "missing";
}

export function normalizePullParams(payload: Record<string, unknown>): PullParams {
  const guildId = str(payload["target_guild_id"]) || str(payload["guild_id"]);
  const roleIds = new Set<string>();
  const single = str(payload["role_id"]);
  if (single && single !== "none") roleIds.add(single);
  if (Array.isArray(payload["role_ids"])) {
    for (const r of payload["role_ids"]) {
      const id = str(r);
      if (id && id !== "none") roleIds.add(id);
    }
  }
  const selected = Array.isArray(payload["selected_user_ids"])
    ? (payload["selected_user_ids"] as unknown[]).map(str).filter(Boolean)
    : [];
  return {
    guildId,
    guildName: str(payload["target_guild_name"]) || str(payload["guild_name"]) || null,
    mode: pullMode(payload),
    delayMs: pullDelayMs(payload),
    roleIds: [...roleIds],
    roleName: str(payload["role_name"]) || null,
    selectedIds: selected,
  };
}

/**
 * Présence d'un membre d'après la réponse Discord à GET /guilds/{id}/members/{user}.
 * Seul un 404 confirme l'absence ; tout le reste (429, 5xx, délai) reste inconnu.
 */
export function presenceFromStatus(status: number | null): Presence {
  if (status !== null && status >= 200 && status < 300) return "present";
  if (status === 404) return "absent";
  return "unknown";
}

/** Attente restante avant le prochain ajout, d'après le dernier ajout traité. */
export function remainingDelayMs(lastProcessedAt: string | null | undefined, delayMs: number, now = Date.now()): number {
  if (!lastProcessedAt) return 0;
  const last = new Date(lastProcessedAt).getTime();
  if (!Number.isFinite(last)) return 0;
  return Math.max(0, last + delayMs - now);
}

/** Traduction lisible des refus Discord les plus fréquents. */
export function pullErrorLabel(status: number, message: string | undefined): string {
  const m = (message || "").toLowerCase();
  if (m.includes("banned")) return "Banni de ce serveur Discord";
  if (status === 403) return `Accès refusé par Discord : ${message || "permissions du bot insuffisantes"}`;
  if (m.includes("maximum number of guilds")) return "Le membre a atteint la limite de serveurs Discord";
  if (status === 401 || m.includes("invalid oauth2 access token")) return "Autorisation Discord du membre expirée — il doit refaire la vérification";
  return message || `HTTP ${status}`;
}

/** Une tâche « en cours » sans activité depuis 2 min est considérée interrompue. */
export const PULL_STALE_MS = 120_000;
export function isPullJobStale(job: { status?: unknown; last_progress_at?: unknown; started_at?: unknown }, now = Date.now()): boolean {
  if (job.status !== "running") return false;
  const ref = (job.last_progress_at || job.started_at) as string | null | undefined;
  if (!ref) return false;
  const t = new Date(ref).getTime();
  return Number.isFinite(t) && now - t > PULL_STALE_MS;
}
