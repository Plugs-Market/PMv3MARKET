/**
 * ThemeProvider
 * -----------------------------------------------------------------------------
 * - Résout le thème actif : user override > admin default (site_settings) > 'bubbles'
 * - Applique l'attribut html[data-theme="<slug>"] (pour CSS scopé)
 * - Persistance localStorage + sync DB (app_users.ui_skin réutilisée)
 *
 * Hooks utilisés par ThemeRouter et le sélecteur user.
 * -----------------------------------------------------------------------------
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { BUILTIN_THEMES, DEFAULT_THEME_SLUG, isValidThemeSlug } from "./registry";
import { readThemePreview } from "./preview";
import { BASE_THEME_SLUG } from "./defaults";

const STORAGE_KEY = "pmv2_active_theme";

interface ThemeContextValue {
  theme: string;
  setTheme: (slug: string) => void;
  available: typeof BUILTIN_THEMES;
  adminDefault: string;
  preview?: string | null;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const readInitial = (): string => {
  // Sélecteur user retiré : on purge tout override local et on force le défaut.
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch { /* ignore */ }
  return DEFAULT_THEME_SLUG;
};

const apply = (slug: string) => {
  document.documentElement.setAttribute("data-theme", slug);
  // Compat avec l'ancien attribut data-skin si encore utilisé
  document.documentElement.setAttribute("data-skin", "default");
};

// Charge le CSS du thème une seule fois
const cssLoaded = new Set<string>();
const ensureCss = async (slug: string) => {
  if (cssLoaded.has(slug)) return;
  const t = BUILTIN_THEMES[slug];
  if (t?.loadCss) {
    try { await t.loadCss(); cssLoaded.add(slug); } catch { /* ignore */ }
  } else {
    cssLoaded.add(slug);
  }
};

export const ThemeProvider = ({ children, forcedTheme = null, initialTheme = null }: { children: ReactNode; forcedTheme?: string | null; initialTheme?: string | null }) => {
  const serverTheme = initialTheme && isValidThemeSlug(initialTheme) ? initialTheme : null;
  // Aperçu (?apercu=) lu après hydratation pour éviter un décalage serveur/navigateur.
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => { setPreview(readThemePreview()); }, []);
  const forced = preview || (forcedTheme && isValidThemeSlug(forcedTheme) ? forcedTheme : null);
  const [theme, setThemeState] = useState<string>(() => forced || serverTheme || readInitial());
  const [adminDefault, setAdminDefault] = useState<string>(forced || serverTheme || DEFAULT_THEME_SLUG);

  // Fetch admin default depuis site_settings
  useEffect(() => {
    if (forced) return;
    (async () => {
      try {
        const { data } = await supabase
          .from("site_settings")
          .select("default_theme_slug")
          .maybeSingle();
        const slug = (data as any)?.default_theme_slug;
        if (slug && isValidThemeSlug(slug)) {
          setAdminDefault(slug);
          // Si user n'a JAMAIS choisi, applique le défaut admin
          if (!localStorage.getItem(STORAGE_KEY) && !readThemePreview()) {
            setThemeState(slug);
          }
        }
      } catch { /* ignore */ }
    })();
  }, [forced]);

  // Applique + charge CSS à chaque changement
  useEffect(() => {
    apply(theme);
    ensureCss(theme);
  }, [theme]);

  // Thème imposé par le sous-domaine : il prime sur tout le reste.
  useEffect(() => {
    if (forced && forced !== theme) setThemeState(forced);
  }, [forced]); // eslint-disable-line react-hooks/exhaustive-deps

  // Garde-fou : si jamais le défaut admin change, on s'aligne (pas d'override user).
  useEffect(() => {
    if (forced) return;
    if (adminDefault && adminDefault !== theme) {
      setThemeState(adminDefault);
    }
  }, [adminDefault]); // eslint-disable-line react-hooks/exhaustive-deps


  const setTheme = useCallback((slug: string) => {
    if (!isValidThemeSlug(slug)) return;
    setThemeState(slug);
    try { localStorage.setItem(STORAGE_KEY, slug); } catch { /* ignore */ }
    apply(slug);
    ensureCss(slug);
    // Sync DB best-effort
    try {
      const token = localStorage.getItem("plugs_market_token");
      const userRaw = localStorage.getItem("plugs_market_user");
      if (token && userRaw) {
        const u = JSON.parse(userRaw);
        if (u?.id) {
          supabase.from("app_users").update({ ui_skin: slug }).eq("id", u.id).then(() => {
            try {
              localStorage.setItem("plugs_market_user", JSON.stringify({ ...u, ui_skin: slug }));
            } catch { /* ignore */ }
          });
        }
      }
    } catch { /* ignore */ }
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, available: BUILTIN_THEMES, adminDefault, preview }),
    [theme, setTheme, adminDefault, preview],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: DEFAULT_THEME_SLUG,
      setTheme: () => undefined,
      available: BUILTIN_THEMES,
      adminDefault: DEFAULT_THEME_SLUG,
    } as ThemeContextValue;
  }
  return ctx;
};

/** Force le thème "neon" dans un sous-arbre (panel admin) — protège l'UX admin. */
export const ForceNeonTheme = ({ children }: { children: ReactNode }) => {
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.getAttribute("data-theme");
    root.setAttribute("data-theme", BASE_THEME_SLUG);
    return () => {
      if (prev) root.setAttribute("data-theme", prev);
      else root.removeAttribute("data-theme");
    };
  }, []);
  return <>{children}</>;
};
