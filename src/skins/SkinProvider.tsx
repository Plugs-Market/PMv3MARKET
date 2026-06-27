import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_SKIN, isValidSkin, SKIN_STORAGE_KEY, SKINS, SkinId } from "./registry";
import "./minimal.css";

interface SkinContextValue {
  skin: SkinId;
  setSkin: (s: SkinId) => void;
  available: typeof SKINS;
}

const SkinContext = createContext<SkinContextValue | null>(null);

const readInitialSkin = (): SkinId => {
  try {
    const v = localStorage.getItem(SKIN_STORAGE_KEY);
    if (isValidSkin(v)) return v;
    // Fallback: check user record cached
    const userRaw = localStorage.getItem("plugs_market_user");
    if (userRaw) {
      const u = JSON.parse(userRaw);
      if (isValidSkin(u?.ui_skin)) return u.ui_skin;
    }
  } catch { /* ignore */ }
  return DEFAULT_SKIN;
};

const applySkinAttr = (skin: SkinId) => {
  document.documentElement.setAttribute("data-skin", skin);
};

export const SkinProvider = ({ children }: { children: ReactNode }) => {
  const [skin, setSkinState] = useState<SkinId>(() => readInitialSkin());

  // Apply on mount + on change
  useEffect(() => {
    applySkinAttr(skin);
  }, [skin]);

  const setSkin = useCallback((next: SkinId) => {
    if (!isValidSkin(next)) return;
    setSkinState(next);
    try { localStorage.setItem(SKIN_STORAGE_KEY, next); } catch { /* ignore */ }
    applySkinAttr(next);
    // Persist to DB if logged in (best-effort, silent)
    try {
      const token = localStorage.getItem("plugs_market_token");
      const userRaw = localStorage.getItem("plugs_market_user");
      if (token && userRaw) {
        const u = JSON.parse(userRaw);
        if (u?.id) {
          supabase
            .from("app_users")
            .update({ ui_skin: next })
            .eq("id", u.id)
            .then(() => {
              try {
                localStorage.setItem("plugs_market_user", JSON.stringify({ ...u, ui_skin: next }));
              } catch { /* ignore */ }
            });
        }
      }
    } catch { /* ignore */ }
  }, []);

  const value = useMemo<SkinContextValue>(() => ({ skin, setSkin, available: SKINS }), [skin, setSkin]);

  return <SkinContext.Provider value={value}>{children}</SkinContext.Provider>;
};

export const useSkin = () => {
  const ctx = useContext(SkinContext);
  if (!ctx) {
    // Safe fallback (e.g. SSR or before provider mounts)
    return {
      skin: DEFAULT_SKIN,
      setSkin: () => undefined,
      available: SKINS,
    } satisfies SkinContextValue;
  }
  return ctx;
};

/**
 * Force temporarily the "default" skin for a subtree (admin panel).
 * The admin UI is co-designed with the neon theme — protect it from user skin choice.
 */
export const ForceDefaultSkin = ({ children }: { children: ReactNode }) => {
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.getAttribute("data-skin");
    root.setAttribute("data-skin", "default");
    return () => {
      if (prev) root.setAttribute("data-skin", prev);
      else root.removeAttribute("data-skin");
    };
  }, []);
  return <>{children}</>;
};
