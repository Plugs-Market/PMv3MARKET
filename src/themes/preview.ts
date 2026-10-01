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
