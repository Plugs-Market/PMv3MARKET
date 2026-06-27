import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useTheme } from "@/themes/ThemeProvider";
import { supabase } from "@/integrations/supabase/client";

interface DbTheme {
  slug: string;
  name: string;
  description: string | null;
  version: string;
  kind: string;
  preview_url: string | null;
}

const ThemeSelector = () => {
  const { theme, setTheme, adminDefault } = useTheme();
  const [list, setList] = useState<DbTheme[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase
          .from("themes")
          .select("slug,name,description,version,kind,preview_url")
          .eq("enabled", true)
          .order("kind", { ascending: true })
          .order("name", { ascending: true });
        setList((data as DbTheme[]) ?? []);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return <div className="text-sm text-muted-foreground">Chargement des thèmes…</div>;
  }
  if (list.length === 0) {
    return <div className="text-sm text-muted-foreground">Aucun thème disponible.</div>;
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {list.map((t) => {
        const active = t.slug === theme;
        const isDefault = t.slug === adminDefault;
        return (
          <button
            key={t.slug}
            type="button"
            onClick={() => setTheme(t.slug)}
            className={[
              "relative text-left p-4 rounded-2xl border-2 transition-all",
              active
                ? "border-primary bg-primary/5 shadow-md"
                : "border-border bg-card hover:border-primary/40",
            ].join(" ")}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-foreground flex items-center gap-2">
                  {t.name}
                  {isDefault && (
                    <span className="text-[10px] uppercase tracking-wider bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
                      Défaut
                    </span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground mt-1 line-clamp-2">
                  {t.description}
                </div>
                <div className="text-[10px] text-muted-foreground/70 mt-2">
                  v{t.version} · {t.kind === "builtin" ? "Intégré" : "Installé"}
                </div>
              </div>
              {active && (
                <div className="h-6 w-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                  <Check size={14} />
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default ThemeSelector;
