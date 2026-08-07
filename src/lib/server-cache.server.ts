/**
 * Cache serveur court (mémoire de l'isolat worker).
 *
 * Objectif : les lectures publiques identiques (blog, avis, réglages…) sont
 * demandées par tous les visiteurs. Sans cache, chaque rendu SSR déclenche une
 * requête base de données. Ici, la première réponse est mémorisée pendant
 * `ttlMs` et servie ensuite sans aucun appel réseau.
 *
 * Les requêtes concurrentes partagent la même promesse (dédoublonnage), donc
 * 50 visiteurs simultanés ne provoquent qu'une seule lecture.
 */

type Entry = { expires: number; value: Promise<unknown> };

const store = new Map<string, Entry>();
const MAX_ENTRIES = 200;

function prune(now: number) {
  for (const [key, entry] of store) {
    if (entry.expires <= now) store.delete(key);
  }
  if (store.size > MAX_ENTRIES) {
    const excess = store.size - MAX_ENTRIES;
    let i = 0;
    for (const key of store.keys()) {
      if (i++ >= excess) break;
      store.delete(key);
    }
  }
}

export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expires > now) return hit.value as Promise<T>;

  prune(now);
  const value = loader().catch((error) => {
    // Une erreur ne doit jamais être mise en cache.
    store.delete(key);
    throw error;
  });
  store.set(key, { expires: now + ttlMs, value });
  return value;
}

/** Invalide une clé exacte ou toutes les clés commençant par `prefix`. */
export function invalidateCache(prefix: string) {
  for (const key of store.keys()) {
    if (key === prefix || key.startsWith(`${prefix}:`)) store.delete(key);
  }
}
