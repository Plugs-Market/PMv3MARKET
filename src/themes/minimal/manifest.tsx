/**
 * Thème "minimal" — Editorial Bold.
 *
 * - Pages bespoke (UI complètement repensée) : Home + Product
 * - Toutes les autres routes publiques utilisent les pages neon en
 *   fallback, mais le `theme.css` re-skinne agressivement (tokens HSL,
 *   typo, halos, surfaces) pour conserver la cohérence éditoriale.
 * - Le panel admin reste verrouillé sur neon via `ForceNeonTheme`.
 */
import { lazy } from "react";
import type { BuiltinTheme } from "../registry";

const MinimalHome = lazy(() => import("./pages/MinimalHome"));
const MinimalProduct = lazy(() => import("./pages/MinimalProduct"));

export const minimalTheme: BuiltinTheme = {
  slug: "minimal",
  name: "Editorial Bold",
  version: "2.1.0",
  description:
    "Refonte éditoriale chaude — charbon ambré, typo serif Fraunces, accents corail/doré.",
  loadCss: () => import("./theme.css"),
  routes: [
    { path: "/", element: <MinimalHome /> },
    { path: "/index", element: <MinimalHome /> },
    { path: "/product/:id", element: <MinimalProduct /> },
  ],
};
