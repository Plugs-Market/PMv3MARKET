/**
 * Résolution des balises de page dynamiques utilisées dans les liens
 * du Page Builder (boutons, etc.).
 *
 * Format : {slug}
 *  - {home}   -> /
 *  - {cart}   -> /cart
 *  - {blog}   -> /blog
 *  - {infos}  -> /infos
 *  - {gifts}  -> /gifts
 *  - {mon-slug} -> /p/mon-slug  (page personnalisée du Page Builder)
 */
export const RESERVED_PAGE_TAGS: Record<string, string> = {
  home: "/",
  accueil: "/",
  cart: "/cart",
  panier: "/cart",
  blog: "/blog",
  infos: "/infos",
  gifts: "/gifts",
  referrals: "/referrals",
  chat: "/chat",
  games: "/games",
  jeux: "/games",
  rocket: "/rocket",
};

/** Remplace toutes les balises {slug} par leur URL réelle. */
export const resolvePageLink = (url: string): string => {
  if (!url) return url;
  return url.replace(/\{([a-z0-9_-]{1,60})\}/gi, (_m, raw: string) => {
    const slug = String(raw).toLowerCase();
    return RESERVED_PAGE_TAGS[slug] ?? `/p/${slug}`;
  });
};

/**
 * SECURITY: n'autorise que les URLs sûres (http(s), mailto, tel, chemins
 * relatifs internes). Bloque javascript:, data:, vbscript:, blob:, file:…
 * Retourne "" si l'URL est jugée dangereuse.
 */
export const safePageUrl = (url: string): string => {
  const s = String(url ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "");
  if (!s) return "";
  if (/^(https?:\/\/|mailto:|tel:)/i.test(s)) return s;
  // Chemin interne uniquement (pas de //evil.com)
  if (/^\/(?!\/)/.test(s) || /^\{[a-z0-9_-]{1,60}\}/i.test(s)) return s;
  return "";
};
