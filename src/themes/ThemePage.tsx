/**
 * ThemePage — résout l'élément de page du thème actif pour un chemin donné.
 * Remplace l'ancien <Routes>/<Route> : le routage est désormais assuré par
 * TanStack Router (fichiers sous src/routes/), et ce composant se contente de
 * choisir la variante de page du thème courant (avec fallback neon).
 */
import { useMemo } from "react";
import { useTheme } from "./ThemeProvider";
import { resolveThemeRoutes } from "./registry";
import NotFound from "@/pages/NotFound";

export const ThemePage = ({ path }: { path: string }) => {
  const { theme } = useTheme();
  const routes = useMemo(() => resolveThemeRoutes(theme), [theme]);
  const match = routes.find((r) => r.path === path);
  if (!match) return <NotFound />;
  return <>{match.element}</>;
};

export default ThemePage;
