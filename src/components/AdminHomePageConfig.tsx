import { useEffect, useState } from "react";
import { ArrowLeft, GripVertical, Save, Eye, EyeOff, LayoutGrid, Star, Sparkles, MessageSquareQuote, Flame, Newspaper } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useDragReorder } from "@/hooks/useDragReorder";

export interface HomePageBlock {
  id: string;
  enabled: boolean;
}

export const HOME_PAGE_BLOCK_DEFS: Record<string, { label: string; description: string; icon: any }> = {
  categories: { label: "Catégories", description: "Accès rapide aux catégories", icon: LayoutGrid },
  best_sellers: { label: "Best-sellers", description: "Produits épinglés", icon: Star },
  new_products: { label: "Nouveautés", description: "Derniers produits ajoutés", icon: Sparkles },
  reviews: { label: "Avis clients", description: "Carrousel d'avis", icon: MessageSquareQuote },
  promos: { label: "Promotions", description: "Produits en promo", icon: Flame },
  blog: { label: "Derniers articles", description: "Blog & actualités", icon: Newspaper },
};

export const DEFAULT_HOME_PAGE_BLOCKS: HomePageBlock[] = [
  { id: "categories", enabled: true },
  { id: "best_sellers", enabled: true },
  { id: "new_products", enabled: true },
  { id: "reviews", enabled: true },
  { id: "promos", enabled: true },
  { id: "blog", enabled: true },
];

export const normalizeHomePageBlocks = (raw: unknown): HomePageBlock[] => {
  const allowed = Object.keys(HOME_PAGE_BLOCK_DEFS);
  const arr = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: HomePageBlock[] = [];
  for (const b of arr) {
    if (b && typeof b.id === "string" && allowed.includes(b.id) && !seen.has(b.id)) {
      seen.add(b.id);
      out.push({ id: b.id, enabled: (b as any).enabled !== false });
    }
  }
  for (const id of allowed) {
    if (!seen.has(id)) out.push({ id, enabled: true });
  }
  return out;
};

interface Props {
  onBack: () => void;
}

const AdminHomePageConfig = ({ onBack }: Props) => {
  const [blocks, setBlocks] = useState<HomePageBlock[]>(DEFAULT_HOME_PAGE_BLOCKS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.functions.invoke("admin-website", {
          body: { action: "get_settings" },
        });
        if (data?.success && data.settings) {
          setBlocks(normalizeHomePageBlocks(data.settings.home_page_blocks));
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const drag = useDragReorder<HomePageBlock>(blocks, async (reordered) => {
    setBlocks(reordered);
  });

  const toggle = (id: string) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b)));
  };

  const save = async () => {
    const sessionToken = localStorage.getItem("plugs_market_token");
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-website", {
        body: { action: "update_settings", session_token: sessionToken, home_page_blocks: blocks },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur");
      // Update cache so HomePageLayout picks it up immediately
      try {
        const raw = localStorage.getItem("site_settings_cache");
        const cached = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          "site_settings_cache",
          JSON.stringify({ ...cached, home_page_blocks: blocks }),
        );
        window.dispatchEvent(new Event("site-settings-cache-updated"));
      } catch { /* ignore */ }
      toast.success("Configuration enregistrée");
    } catch (e: any) {
      toast.error(e?.message || "Erreur lors de l'enregistrement");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center gap-3 mb-2">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <LayoutGrid className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Configurer la Home Page</h2>
      </div>

      <p className="text-xs text-muted-foreground">
        Réorganisez les blocs par glisser-déposer et activez / désactivez chaque section.
      </p>

      {loading ? (
        <p className="text-muted-foreground text-sm">Chargement…</p>
      ) : (
        <div ref={drag.listRef} className="space-y-2" onTouchMove={drag.onTouchMove} onTouchEnd={drag.onTouchEnd}>
          {drag.orderedItems.map((block, index) => {
            const def = HOME_PAGE_BLOCK_DEFS[block.id];
            if (!def) return null;
            const Icon = def.icon;
            const isOver = drag.overIndex === index && drag.dragIndex !== index;
            return (
              <div
                key={block.id}
                data-drag-item
                draggable
                onDragStart={() => drag.onDragStart(index)}
                onDragOver={(e) => drag.onDragOver(e, index)}
                onDrop={() => drag.onDrop(index)}
                onDragEnd={drag.onDragEnd}
                onTouchStart={(e) => drag.onTouchStart(e, index)}
                className={`flex items-center gap-3 p-3 rounded-xl bg-card card-neon-border transition-all ${
                  drag.dragIndex === index ? "opacity-50" : ""
                } ${isOver ? "ring-2 ring-primary" : ""} ${!block.enabled ? "opacity-60" : ""}`}
              >
                <GripVertical size={18} className="text-muted-foreground shrink-0 cursor-grab touch-none" />
                <Icon size={18} className="text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">{def.label}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{def.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => toggle(block.id)}
                  aria-label={block.enabled ? "Masquer" : "Afficher"}
                  className={`p-2 rounded-lg border transition-colors ${
                    block.enabled
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground"
                  }`}
                >
                  {block.enabled ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Button className="w-full gap-2" onClick={save} disabled={saving || loading}>
        <Save size={16} /> {saving ? "Enregistrement..." : "Enregistrer la configuration"}
      </Button>
    </div>
  );
};

export default AdminHomePageConfig;
