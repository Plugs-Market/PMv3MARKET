/**
 * Aperçu d'un thème sans le publier : « ?apercu=<slug> » sur n'importe quelle adresse.
 * Mémorisé pour l'onglet (sessionStorage) ; « Quitter » revient au thème choisi par l'admin.
 */
import { isValidThemeSlug } from "./registry";

export const PREVIEW_PARAM = "apercu";
const KEY = "pmv2_theme_preview";

export const readThemePreview = (): string | null => {
  if (typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams(window.location.search).get(PREVIEW_PARAM);
    if (q && isValidThemeSlug(q)) { sessionStorage.setItem(KEY, q); return q; }
    const s = sessionStorage.getItem(KEY);
    return s && isValidThemeSlug(s) ? s : null;
  } catch { return null; }
};

export const clearThemePreview = () => {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
};

/** Anciennes adresses d'aperçu « -v2 » → adresse normale + aperçu Bulles. */
export const legacyPreviewTarget = (path: string, search = ""): string => {
  const p = new URLSearchParams(search);
  p.set(PREVIEW_PARAM, "bubbles");
  let to = "/";
  if (path === "/avis-v2") p.set("tab", "reviews");
  else if (path === "/profil-v2") p.set("tab", "contact");
  else if (path === "/boutique-v2") { if (!p.get("category")) p.set("category", "__all__"); }
  else if (path === "/panier-v2") to = "/cart";
  else if (path === "/infos-v2") to = "/infos";
  else if (path === "/gifts-v2") to = "/gifts";
  else if (path === "/loteries-v2") to = "/lotteries";
  else if (path === "/rocket-v2") to = "/rocket";
  else if (path.startsWith("/produit-v2/")) to = path.replace("/produit-v2/", "/product/");
  else if (path.startsWith("/blog-v2")) to = path.replace("/blog-v2", "/blog") || "/blog";
  return `${to}?${p.toString()}`;
};
