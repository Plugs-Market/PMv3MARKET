/**
 * Shim de stockage pour le rendu serveur.
 *
 * Certaines dépendances (SDK, caches clients) touchent `localStorage` ou
 * `sessionStorage` dès leur évaluation. Sur le runtime serveur ces objets
 * n'existent pas et l'erreur `localStorage is not defined` fait tomber
 * l'intégralité du rendu en 500.
 *
 * On installe donc un stockage mémoire minimal AVANT le chargement du graphe
 * applicatif SSR. Il est volontairement non persistant : chaque requête repart
 * d'un état vide, aucune donnée ne fuit d'un visiteur à l'autre.
 */

class MemoryStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

let installed = false;

export function installSsrStorageShim(): void {
  if (installed) return;
  installed = true;

  // Dans un navigateur réel, on ne touche à rien.
  if (typeof globalThis === "undefined") return;
  const g = globalThis as typeof globalThis & {
    window?: unknown;
    localStorage?: Storage;
    sessionStorage?: Storage;
  };
  if (typeof g.window !== "undefined") return;

  if (typeof g.localStorage === "undefined") {
    Object.defineProperty(g, "localStorage", {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
  }
  if (typeof g.sessionStorage === "undefined") {
    Object.defineProperty(g, "sessionStorage", {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
  }
}
