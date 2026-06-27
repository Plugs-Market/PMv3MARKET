/**
 * Thème "minimal" — Editorial Bold.
 *
 * Mode "skin-only" : aucune route propre. Toutes les routes publiques
 * sont fournies par le thème `neon` (fallback automatique dans
 * `resolveThemeRoutes`). Le thème ne fait que recolorer/restyler via
 * `theme.css` (tokens HSL + overrides ciblés), ce qui garantit :
 *  - couverture de TOUTES les pages publiques (home, produit, panier,
 *    blog, infos, gifts, chat, referrals, etc.)
 *  - aucune perte de fonctionnalité (bottom nav, sections menu/avis/
 *    infos/profil, filtres, panier, etc.)
 *  - le panel admin reste intact (forcé en thème neon via ForceNeonTheme)
 */
import type { BuiltinTheme } from "../registry";

export const minimalTheme: BuiltinTheme = {
  slug: "minimal",
  name: "Editorial Bold",
  version: "2.0.0",
  description:
    "Refonte éditoriale chaude — charbon ambré, typo serif Fraunces, accents corail/doré. Couvre toutes les pages publiques.",
  loadCss: () => import("./theme.css"),
  routes: [],
};
