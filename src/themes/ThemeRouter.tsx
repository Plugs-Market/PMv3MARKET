/**
 * ThemeRouter
 * Monte les <Route> du thème actif. Routes manquantes → fallback neon.
 */
import { Route, Routes, useLocation } from "@/lib/router-compat";
import { useMemo } from "react";
import { useTheme } from "./ThemeProvider";
import { resolveThemeRoutes } from "./registry";
import NotFound from "@/pages/NotFound";
import RouteTransitions from "@/components/RouteTransitions";
import OAuthConsent from "@/pages/OAuthConsent";
import OAuthLogin from "@/pages/OAuthLogin";

export const ThemeRouter = () => {
  const { theme } = useTheme();
  const routes = useMemo(() => resolveThemeRoutes(theme), [theme]);

  return (
    <RouteTransitions>
      {(loc) => (
        <Routes location={loc} key={theme}>
          {routes.map((r) => (
            <Route key={r.path} path={r.path} element={r.element} />
          ))}
          {/* Routes OAuth 2.1 — communes à tous les thèmes */}
          <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
          <Route path="/oauth/login" element={<OAuthLogin />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      )}
    </RouteTransitions>
  );
};

export default ThemeRouter;
