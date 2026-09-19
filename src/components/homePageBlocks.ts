/** Structure des blocs et annonces de la page d'accueil (site public). */

export interface HomePageBlock {
  id: string;
  enabled: boolean;
  limit: number;
  /** Vide = toutes les catégories. */
  categoryIds: string[];
  /** Vide = automatique. Prioritaire sur categoryIds. */
  productIds: string[];
}

export const HOME_PAGE_BLOCK_DEFS: Record<string, { label: string; description: string; defaultLimit: number; itemLabel: string }> = {
  categories: { label: "Catégories", description: "Accès rapide aux catégories", defaultLimit: 8, itemLabel: "catégories" },
  best_sellers: { label: "Best-sellers", description: "Produits épinglés", defaultLimit: 12, itemLabel: "produits" },
  new_products: { label: "Nouveautés", description: "Derniers produits ajoutés", defaultLimit: 12, itemLabel: "produits" },
  reviews: { label: "Avis clients", description: "Carrousel d'avis", defaultLimit: 12, itemLabel: "avis" },
  promos: { label: "Promotions", description: "Produits en promo", defaultLimit: 10, itemLabel: "produits" },
  blog: { label: "Derniers articles", description: "Blog & actualités", defaultLimit: 10, itemLabel: "articles" },
};

export const DEFAULT_HOME_PAGE_BLOCKS: HomePageBlock[] = Object.entries(HOME_PAGE_BLOCK_DEFS).map(
  ([id, def]) => ({ id, enabled: true, limit: def.defaultLimit, categoryIds: [], productIds: [] }),
);

export const normalizeHomePageBlocks = (raw: unknown): HomePageBlock[] => {
  const allowed = Object.keys(HOME_PAGE_BLOCK_DEFS);
  const arr = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: HomePageBlock[] = [];
  const clampLimit = (n: unknown, fallback: number) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.max(1, Math.min(50, Math.floor(v)));
  };
  for (const b of arr) {
    if (b && typeof b.id === "string" && allowed.includes(b.id) && !seen.has(b.id)) {
      seen.add(b.id);
      const def = HOME_PAGE_BLOCK_DEFS[b.id];
      out.push({
        id: b.id,
        enabled: (b as any).enabled !== false,
        limit: clampLimit((b as any).limit, def.defaultLimit),
        categoryIds: Array.isArray((b as any).categoryIds)
          ? (b as any).categoryIds.map((v: unknown) => String(v)).filter(Boolean)
          : [],
        productIds: Array.isArray((b as any).productIds)
          ? (b as any).productIds.map((v: unknown) => String(v)).filter(Boolean)
          : [],
      });
    }
  }
  for (const id of allowed) {
    if (!seen.has(id)) out.push({ id, enabled: true, limit: HOME_PAGE_BLOCK_DEFS[id].defaultLimit, categoryIds: [], productIds: [] });
  }
  return out;
};

export interface HomeAnnouncement {
  id: string;
  text: string;
  enabled: boolean;
}

export const normalizeHomeAnnouncements = (raw: unknown): HomeAnnouncement[] => {
  if (!Array.isArray(raw)) return [];
  const out: HomeAnnouncement[] = [];
  for (const a of raw.slice(0, 30)) {
    if (!a || typeof a.text !== "string") continue;
    const text = a.text.trim();
    if (!text) continue;
    out.push({
      id: typeof a.id === "string" && a.id ? a.id : (crypto.randomUUID?.() ?? String(Math.random())),
      text: text.slice(0, 500),
      enabled: a.enabled !== false,
    });
  }
  return out;
};

export const DEFAULT_ANNOUNCEMENT_BG = "#0f172a";
export const DEFAULT_ANNOUNCEMENT_TEXT = "#e2e8f0";
