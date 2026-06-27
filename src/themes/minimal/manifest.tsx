/**
 * Thème "minimal" — Apple-like, vraie alternative au thème néon.
 * Ne définit QUE les routes qu'il refond. Les autres routes (cart, blog, etc.)
 * font fallback vers le thème neon via `resolveThemeRoutes`.
 */
import MinimalHome from "./pages/MinimalHome";
import MinimalProduct from "./pages/MinimalProduct";
import type { BuiltinTheme } from "../registry";

export const minimalTheme: BuiltinTheme = {
  slug: "minimal",
  name: "Apple Minimal",
  version: "1.0.0",
  description:
    "Interface épurée inspirée Apple — fond clair, typographie serif, focus produit.",
  loadCss: () => import("./theme.css"),
  routes: [
    { path: "/", element: <MinimalHome /> },
    { path: "/index", element: <MinimalHome /> },
    { path: "/product/:id", element: <MinimalProduct /> },
  ],
};
