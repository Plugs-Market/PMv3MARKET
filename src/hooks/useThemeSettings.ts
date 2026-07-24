import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

const CACHE_KEY = "theme_settings_cache";

export const THEME_VAR_MAP: Record<string, string> = {
  background: "--background",
  foreground: "--foreground",
  primary_color: "--primary",
  primary_foreground: "--primary-foreground",
  secondary: "--secondary",
  accent: "--accent",
  muted: "--muted",
  muted_foreground: "--muted-foreground",
  border: "--border",
  glow_violet: "--glow-violet",
  glow_blue: "--glow-blue",
  gradient_from: "--gradient-from",
  gradient_to: "--gradient-to",
  card: "--card",
  card_foreground: "--card-foreground",
  popover: "--popover",
  popover_foreground: "--popover-foreground",
  destructive: "--destructive",
  destructive_foreground: "--destructive-foreground",
};


export const applyTheme = (t: Record<string, string>) => {
  const s = document.documentElement.style;
  Object.entries(THEME_VAR_MAP).forEach(([k, cssVar]) => {
    if (t[k]) s.setProperty(cssVar, t[k]);
  });
  if (t.primary_color) s.setProperty("--ring", t.primary_color);
};

export const useThemeSettings = () => {
  useEffect(() => {
    supabase
      .from("theme_palettes" as any)
      .select("*")
      .eq("is_default", true)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          applyTheme(data as any);
          try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch {}
          return;
        }
        // Fallback ancienne table
        supabase
          .from("theme_settings" as any)
          .select("*")
          .eq("id", 1)
          .maybeSingle()
          .then(({ data: legacy }) => {
            if (!legacy) return;
            applyTheme(legacy as any);
            try { localStorage.setItem(CACHE_KEY, JSON.stringify(legacy)); } catch {}
          });
      });
  }, []);
};

