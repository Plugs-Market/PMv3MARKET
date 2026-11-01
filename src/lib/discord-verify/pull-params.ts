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

export const PULL_MIN_DELAY_MS = 2_000;
export const PULL_MAX_DELAY_MS = 60_000;
export const PULL_DEFAULT_DELAY_MS = 4_000;

/** Délai en ms : accepte `delay_ms` ou `delay_seconds`, borné de 2 à 60 s. */
export function pullDelayMs(payload: Record<string, unknown>): number {
  const ms = Number(payload["delay_ms"]);
  const sec = Number(payload["delay_seconds"]);
  const raw = Number.isFinite(ms) && ms > 0 ? ms : Number.isFinite(sec) && sec > 0 ? sec * 1000 : PULL_DEFAULT_DELAY_MS;
  return Math.max(PULL_MIN_DELAY_MS, Math.min(PULL_MAX_DELAY_MS, Math.round(raw)));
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
