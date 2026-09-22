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

type Metric = { action: string; calls: number; totalMs: number; maxMs: number; hits: number };
const metrics = new Map<string, Metric>();

function record(action: string, ms: number, mode: BridgeCacheMode) {
  const m = metrics.get(action) ?? { action, calls: 0, totalMs: 0, maxMs: 0, hits: 0 };
  m.calls += 1;
  m.totalMs += ms;
  if (ms > m.maxMs) m.maxMs = ms;
  if (mode === "hit") m.hits += 1;
  metrics.set(action, m);
}

export function bridgeMetrics(limit = 20) {
  return [...metrics.values()]
    .map((m) => ({
      action: m.action,
      calls: m.calls,
      avg_ms: Math.round(m.totalMs / Math.max(1, m.calls)),
      max_ms: m.maxMs,
      cache_hit_rate: Math.round((m.hits / Math.max(1, m.calls)) * 100),
    }))
    .sort((a, b) => b.avg_ms - a.avg_ms)
    .slice(0, limit);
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
  const policy = resolveBridgePolicy(action);
  const started = Date.now();

  // Les clés de contrôle du transport ne doivent influencer ni le handler ni la clé de cache.
  const { if_none_match: _ifNoneMatch, no_cache: noCache, ...clean } = params as Record<string, unknown>;
  const callParams = clean;

  if (policy.kind === "read" && noCache !== true) {
    const key = `bridge:${policy.domain}:${action}:${hashString(stableStringify(callParams))}`;
    const wasCached = hasCached(key);
    const data = await cached(key, policy.ttl, () => handler(callParams));
    const ms = Date.now() - started;
    const mode: BridgeCacheMode = wasCached ? "hit" : "miss";
    record(action, ms, mode);
    return { data, cache: mode, ms, etag: etagOf(data) };
  }

  const data = await handler(callParams);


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
