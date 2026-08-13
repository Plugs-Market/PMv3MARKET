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

type Entry = { expires: number; value: Promise<unknown>; stale?: unknown; settled?: boolean };

const store = new Map<string, Entry>();
const MAX_ENTRIES = 600;

function prune(now: number) {
  for (const [key, entry] of store) {
    // On garde un court moment les entrées expirées : elles servent de secours
    // si le rechargement échoue (« stale-if-error »).
    if (entry.expires + 60_000 <= now) store.delete(key);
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

/** Vrai si une valeur fraîche (non expirée) est déjà en cache pour cette clé. */
export function hasCached(key: string): boolean {
  const hit = store.get(key);
  return Boolean(hit && hit.expires > Date.now());
}

export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expires > now) return hit.value as Promise<T>;

  prune(now);
  const previous = store.get(key);
  const entry: Entry = { expires: now + ttlMs, value: null as unknown as Promise<unknown> };
  entry.value = loader()
    .then((v) => {
      entry.stale = v;
      entry.settled = true;
      return v;
    })
    .catch((error) => {
      // Une erreur ne doit jamais être mise en cache…
      store.delete(key);
      // …mais une valeur récente encore disponible évite de casser l'écran.
      if (previous?.settled) return previous.stale as T;
      throw error;
    }) as Promise<unknown>;
  store.set(key, entry);
  return entry.value as Promise<T>;
}

/** Invalide une clé exacte ou toutes les clés commençant par `prefix`. */
export function invalidateCache(prefix: string) {
  for (const key of store.keys()) {
    if (key === prefix || key.startsWith(`${prefix}:`)) store.delete(key);
  }
}

