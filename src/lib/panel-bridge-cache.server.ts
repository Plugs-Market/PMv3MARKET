/**
 * Politique de cache universelle du pont d'intégration (kit 4.53.0).
 *
 * Objectif : appliquer le cache, l'invalidation et les métriques à TOUTES les
 * actions du pont depuis un seul endroit (le routeur), au lieu de traiter les
 * actions une par une. Une action inconnue reçoit une politique déduite de son
 * nom, donc les futures actions bénéficient automatiquement de l'optimisation.
 */

import { cached, hasCached, invalidateCache } from "@/lib/server-cache.server";

export type BridgeCacheMode = "hit" | "miss" | "bypass";

type Policy =
  | { kind: "read"; ttl: number; domain: string }
  | { kind: "write"; domain: string }
  | { kind: "bypass"; domain: string };

/** Suffixes considérés comme des lectures pures. */
const READ_SUFFIXES = new Set([
  "bootstrap",
  "list",
  "get",
  "items",
  "channels",
  "categories",
  "history",
  "search",
  "stats",
  "status",
  "messages",
  "participants",
  "details",
  "export",
]);

/** Durées de vie par domaine (ms) pour les lectures. */
const DOMAIN_TTL: Record<string, number> = {
  discord: 45_000,
  stats: 45_000,
  media: 30_000,
  blog: 30_000,
  shop: 20_000,
  reseller: 20_000,
  bitrefill: 30_000,
  telegram: 20_000,
  mcp: 30_000,
  apikeys: 30_000,
  database: 300_000, // 4.93.0 : inventaires volumineux, 5 min (no_cache force le recalcul)
  backup: 30_000,
  support: 8_000, // messagerie client : fraîcheur prioritaire
  data: 10_000,
};

const DEFAULT_READ_TTL = 20_000;

/** Actions jamais mises en cache (effet de bord ou fraîcheur obligatoire). */
const NEVER_CACHE = new Set<string>([
  "apikeys.test",
  "mcp.status.refresh",
  "discord.product_autopost_verify",
  "discord.users.presence.refresh",
  "discord.ticket.transcript.sync",
  "support.ticket.order_details",
  "bridge.cache.flush",
  // 4.92.3 : progression et historique de sauvegarde doivent rester temps réel.
  "backup.progress.get",
  "backup.history.list",
  "database.backup.history.list",
  "bridge.metrics",
  "kit.install.verify",
  "handshake",
  "batch",
]);

/** Actions de lecture malgré un nom qui ne finit pas par un suffixe connu. */
const FORCE_READ = new Set<string>([
  "discord.activity_config_get",
  "media.metadata.get",
  "media.albums.get_for_media",
  "telegram.broadcast.get",
  "blog.post.get",
]);

function lastSegment(action: string) {
  const parts = action.split(".");
  return parts[parts.length - 1] ?? "";
}

export function resolveBridgePolicy(action: string): Policy {
  const domain = action.split(".")[0] ?? "bridge";
  if (NEVER_CACHE.has(action)) return { kind: "bypass", domain };

  const suffix = lastSegment(action);
  if (suffix === "refresh") return { kind: "bypass", domain };

  const isRead = FORCE_READ.has(action) || READ_SUFFIXES.has(suffix) || /^(list|get)_/.test(suffix);
  if (!isRead) return { kind: "write", domain };

  return { kind: "read", ttl: DOMAIN_TTL[domain] ?? DEFAULT_READ_TTL, domain };
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

function hashString(input: string): string {
  // FNV-1a 32 bits : suffisant pour une clé de cache locale, très rapide.
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/** Empreinte courte d'une réponse, utilisée comme ETag applicatif. */
export function etagOf(data: unknown): string {
  const body = stableStringify(data);
  return `${body.length.toString(36)}-${hashString(body)}`;
}

/* ----------------------------- Métriques ------------------------------- */

type Metric = {
  action: string;
  calls: number;
  totalMs: number;
  maxMs: number;
  hits: number;
  errors: number;
  lastAt: number;
};
const metrics = new Map<string, Metric>();

function record(action: string, ms: number, mode: BridgeCacheMode, failed = false) {
  const m =
    metrics.get(action) ?? { action, calls: 0, totalMs: 0, maxMs: 0, hits: 0, errors: 0, lastAt: 0 };
  m.calls += 1;
  m.totalMs += ms;
  if (ms > m.maxMs) m.maxMs = ms;
  if (mode === "hit") m.hits += 1;
  if (failed) m.errors += 1;
  m.lastAt = Date.now();
  metrics.set(action, m);
}

function metricRows() {
  return [...metrics.values()].map((m) => ({
    action: m.action,
    calls: m.calls,
    avg_ms: Math.round(m.totalMs / Math.max(1, m.calls)),
    max_ms: m.maxMs,
    // 4.93.0 : taux exprimés de 0 à 1.
    error_rate: Number((m.errors / Math.max(1, m.calls)).toFixed(4)),
    cache_hit_rate: Number((m.hits / Math.max(1, m.calls)).toFixed(4)),
    last_at: m.lastAt ? new Date(m.lastAt).toISOString() : null,
  }));
}

/** Liste des actions les plus lentes (vide si aucun journal). */
export function bridgeMetrics(limit = 20) {
  return metricRows()
    .sort((a, b) => b.avg_ms - a.avg_ms)
    .slice(0, Math.max(1, limit));
}

/** Synthèse globale du journal interne du pont. */
export function bridgeMetricsSummary() {
  const rows = metricRows();
  const calls = rows.reduce((s, r) => s + r.calls, 0);
  if (calls === 0) {
    return { actions: 0, calls: 0, avg_ms: 0, max_ms: 0, error_rate: 0, cache_hit_rate: 0 };
  }
  const weighted = (pick: (r: (typeof rows)[number]) => number) =>
    Number((rows.reduce((s, r) => s + pick(r) * r.calls, 0) / calls).toFixed(4));
  return {
    actions: rows.length,
    calls,
    avg_ms: Math.round(rows.reduce((s, r) => s + r.avg_ms * r.calls, 0) / calls),
    max_ms: rows.reduce((s, r) => Math.max(s, r.max_ms), 0),
    error_rate: weighted((r) => r.error_rate),
    cache_hit_rate: weighted((r) => r.cache_hit_rate),
  };
}

/* --------------------------- Exécution ---------------------------------- */

export type BridgeRunResult = { data: unknown; cache: BridgeCacheMode; ms: number; etag: string };

/**
 * Exécute une action du pont en appliquant sa politique :
 * lecture → cache court + déduplication ; écriture → invalidation du domaine.
 */
export async function runBridgeAction(
  action: string,
  handler: (params: Record<string, unknown>) => Promise<unknown>,
  params: Record<string, unknown>,
): Promise<BridgeRunResult> {
  // Wallet replies may contain recovery material or incomplete chain reads.
  // Never fingerprint their contents or retain them in the shared bridge cache.
  if (action.startsWith("wallet.")) {
    const data = await handler(params);
    if (action.endsWith(".withdraw")) invalidateCache("bridge:wallet");
    return { data, cache: "bypass", ms: 0, etag: "" };
  }
  const policy = resolveBridgePolicy(action);
  const started = Date.now();

  // Les clés de contrôle du transport ne doivent influencer ni le handler ni la clé de cache.
  const { if_none_match: _ifNoneMatch, no_cache: noCache, ...clean } = params as Record<string, unknown>;
  const callParams = clean;

  // 4.94.8 : page d'accueil / Page Builder toujours relus en base (le cache est
  // par serveur ; une écriture ne purge que le serveur qui l'a traitée).
  const ins = (callParams["instruction"] ?? null) as { resource?: unknown } | null;
  const freshResource =
    action.startsWith("data.") &&
    ["site_home", "custom_pages", "nav_menus"].includes(String(ins?.resource ?? ""));

  if (policy.kind === "read" && noCache !== true && !freshResource) {
    const key = `bridge:${policy.domain}:${action}:${hashString(stableStringify(callParams))}`;
    const wasCached = hasCached(key);
    try {
      const data = await cached(key, policy.ttl, () => handler(callParams));
      const ms = Date.now() - started;
      const mode: BridgeCacheMode = wasCached ? "hit" : "miss";
      record(action, ms, mode);
      return { data, cache: mode, ms, etag: etagOf(data) };
    } catch (e) {
      record(action, Date.now() - started, wasCached ? "hit" : "miss", true);
      throw e;
    }
  }

  let data: unknown;
  try {
    data = await handler(callParams);
  } catch (e) {
    record(action, Date.now() - started, "bypass", true);
    throw e;
  }

  if (policy.kind === "write" || policy.kind === "bypass") {
    // Toute action non purement lectrice périme les lectures de son domaine.
    invalidateCache(`bridge:${policy.domain}`);
    invalidateCache(policy.domain);
  }

  const ms = Date.now() - started;
  record(action, ms, "bypass");
  return { data, cache: "bypass", ms, etag: etagOf(data) };
}

/** Purge du cache du pont (préfixe optionnel : domaine ou clé exacte). */
export function flushBridgeCache(prefix?: string) {
  if (prefix) {
    invalidateCache(`bridge:${prefix}`);
    invalidateCache(prefix);
    return prefix;
  }
  invalidateCache("bridge");
  for (const domain of Object.keys(DOMAIN_TTL)) invalidateCache(domain);
  return "all";
}
