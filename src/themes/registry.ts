/**
 * Theme Registry
 * -----------------------------------------------------------------------------
 * Catalogue des thèmes builtins. Chaque thème expose :
 *  - meta : slug / nom / version
 *  - routes : tableau de <Route> à monter sous <Routes>
 *  - cssLoader (optionnel) : import dynamique de son CSS
 *
 * Les thèmes "remote" (téléchargés via admin) ne sont PAS dans ce registry —
 * ils sont chargés depuis la DB et appliqués uniquement comme overrides CSS +
 * tokens en héritant d'un builtin parent (`extends`).
 *
 * IMPORTANT : ne contient AUCUNE logique métier. Tous les hooks/contextes
 * (useCart, useAuth, useShopData…) sont importés à l'identique par chaque
 * thème depuis @/hooks et @/integrations.
 * -----------------------------------------------------------------------------
 */
import type { ReactNode } from "react";
import { neonTheme } from "./neon/manifest";
// Minimal theme uses lazy lookup to avoid circular type issues during scaffolding
import { minimalTheme } from "./minimal/manifest";
import { bubblesTheme } from "./bubbles/manifest";

export interface ThemeRouteDef {
  path: string;
  element: ReactNode;
}

export interface BuiltinTheme {
  slug: string;
  name: string;
  version: string;
  description: string;
  routes: ThemeRouteDef[];
  /** Charge le CSS du thème (lazy). Appelé une seule fois au mount. */
  loadCss?: () => Promise<unknown>;
}

export const BUILTIN_THEMES: Record<string, BuiltinTheme> = {
  neon: neonTheme,
  minimal: minimalTheme,
  bubbles: bubblesTheme,
};

export const DEFAULT_THEME_SLUG = "neon";

export const isValidThemeSlug = (s: unknown): s is keyof typeof BUILTIN_THEMES =>
  typeof s === "string" && s in BUILTIN_THEMES;

/** Résout les routes pour un thème donné, avec fallback sur neon page-par-page. */
export const resolveThemeRoutes = (slug: string): ThemeRouteDef[] => {
  const target = BUILTIN_THEMES[slug] ?? BUILTIN_THEMES[DEFAULT_THEME_SLUG];
  if (target.slug === DEFAULT_THEME_SLUG) return target.routes;
  // Merge : routes du thème actif + fallback neon pour les paths manquants
  const neon = BUILTIN_THEMES[DEFAULT_THEME_SLUG].routes;
  const presentPaths = new Set(target.routes.map((r) => r.path));
  const fallback = neon.filter((r) => !presentPaths.has(r.path));
  return [...target.routes, ...fallback];
};
