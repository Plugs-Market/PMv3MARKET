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
};

/** Remplace toutes les balises {slug} par leur URL réelle. */
export const resolvePageLink = (url: string): string => {
  if (!url) return url;
  return url.replace(/\{([a-z0-9_-]{1,60})\}/gi, (_m, raw: string) => {
    const slug = String(raw).toLowerCase();
    return RESERVED_PAGE_TAGS[slug] ?? `/p/${slug}`;
  });
};
