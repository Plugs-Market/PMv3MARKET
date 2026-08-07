import { useEffect, useState } from "react";
import { adminWebsiteInvoke } from "@/lib/website/website-admin-client";
import { ArrowLeft, GripVertical, Save, Eye, EyeOff, LayoutGrid, Star, Sparkles, MessageSquareQuote, Flame, Newspaper, Pencil, Megaphone, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useDragReorder } from "@/hooks/useDragReorder";
import { CategorySelector, ProductSelector } from "@/components/BlockContentSelectors";

export interface HomePageBlock {
  id: string;
  enabled: boolean;
  limit: number;
  /** Vide = toutes les catégories. */
  categoryIds: string[];
  /** Vide = automatique. Prioritaire sur categoryIds. */
  productIds: string[];
}

export const HOME_PAGE_BLOCK_DEFS: Record<string, { label: string; description: string; icon: any; defaultLimit: number; itemLabel: string }> = {
  categories: { label: "Catégories", description: "Accès rapide aux catégories", icon: LayoutGrid, defaultLimit: 8, itemLabel: "catégories" },
  best_sellers: { label: "Best-sellers", description: "Produits épinglés", icon: Star, defaultLimit: 12, itemLabel: "produits" },
  new_products: { label: "Nouveautés", description: "Derniers produits ajoutés", icon: Sparkles, defaultLimit: 12, itemLabel: "produits" },
  reviews: { label: "Avis clients", description: "Carrousel d'avis", icon: MessageSquareQuote, defaultLimit: 12, itemLabel: "avis" },
  promos: { label: "Promotions", description: "Produits en promo", icon: Flame, defaultLimit: 10, itemLabel: "produits" },
  blog: { label: "Derniers articles", description: "Blog & actualités", icon: Newspaper, defaultLimit: 10, itemLabel: "articles" },
};

export const DEFAULT_HOME_PAGE_BLOCKS: HomePageBlock[] = Object.entries(HOME_PAGE_BLOCK_DEFS).map(
  ([id, def]) => ({ id, enabled: true, limit: def.defaultLimit, categoryIds: [], productIds: [] }),
);

export const normalizeHomePageBlocks = (raw: unknown): HomePageBlock[] => {
  const allowed = Object.keys(HOME_PAGE_BLOCK_DEFS);
  const arr = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: HomePageBlock[] = [];
  const clampLimit = (n: unknown, fallback: number) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.max(1, Math.min(50, Math.floor(v)));
  };
  for (const b of arr) {
    if (b && typeof b.id === "string" && allowed.includes(b.id) && !seen.has(b.id)) {
      seen.add(b.id);
      const def = HOME_PAGE_BLOCK_DEFS[b.id];
      out.push({
        id: b.id,
        enabled: (b as any).enabled !== false,
        limit: clampLimit((b as any).limit, def.defaultLimit),
        categoryIds: Array.isArray((b as any).categoryIds)
          ? (b as any).categoryIds.map((v: unknown) => String(v)).filter(Boolean)
          : [],
        productIds: Array.isArray((b as any).productIds)
          ? (b as any).productIds.map((v: unknown) => String(v)).filter(Boolean)
          : [],
      });
    }
  }
  for (const id of allowed) {
    if (!seen.has(id)) out.push({ id, enabled: true, limit: HOME_PAGE_BLOCK_DEFS[id].defaultLimit, categoryIds: [], productIds: [] });
  }
  return out;
};

export interface HomeAnnouncement {
  id: string;
  text: string;
  enabled: boolean;
}

export const normalizeHomeAnnouncements = (raw: unknown): HomeAnnouncement[] => {
  if (!Array.isArray(raw)) return [];
  const out: HomeAnnouncement[] = [];
  for (const a of raw.slice(0, 30)) {
    if (!a || typeof a.text !== "string") continue;
    const text = a.text.trim();
    if (!text) continue;
    out.push({
      id: typeof a.id === "string" && a.id ? a.id : (crypto.randomUUID?.() ?? String(Math.random())),
      text: text.slice(0, 500),
      enabled: a.enabled !== false,
    });
  }
  return out;
};

interface Props {
  onBack: () => void;
}

export const DEFAULT_ANNOUNCEMENT_BG = "#0f172a";
export const DEFAULT_ANNOUNCEMENT_TEXT = "#e2e8f0";

export const ANNOUNCEMENT_BG_PRESETS = [
  "#0f172a", "#1e293b", "#020617", "#111827",
  "#7c3aed", "#2563eb", "#0ea5e9", "#059669",
  "#dc2626", "#ea580c", "#f59e0b", "#f5f5f4",
];
export const ANNOUNCEMENT_TEXT_PRESETS = [
  "#ffffff", "#e2e8f0", "#f8fafc", "#facc15",
  "#22d3ee", "#a78bfa", "#f472b6", "#4ade80",
  "#0f172a", "#1e293b", "#111827", "#000000",
];

const AdminHomePageConfig = ({ onBack }: Props) => {
  const [blocks, setBlocks] = useState<HomePageBlock[]>(DEFAULT_HOME_PAGE_BLOCKS);
  const [announcements, setAnnouncements] = useState<HomeAnnouncement[]>([]);
  const [bgColor, setBgColor] = useState<string>(DEFAULT_ANNOUNCEMENT_BG);
  const [textColor, setTextColor] = useState<string>(DEFAULT_ANNOUNCEMENT_TEXT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await adminWebsiteInvoke({
          body: { action: "get_settings" },
        });
        if (data?.success && data.settings) {
          setBlocks(normalizeHomePageBlocks(data.settings.home_page_blocks));
          setAnnouncements(normalizeHomeAnnouncements(data.settings.home_announcements));
          if (data.settings.announcement_bg_color) setBgColor(data.settings.announcement_bg_color);
          if (data.settings.announcement_text_color) setTextColor(data.settings.announcement_text_color);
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

  const patchBlock = (id: string, patch: Partial<HomePageBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const setLimit = (id: string, value: number) => {
    const clamped = Math.max(1, Math.min(50, Math.floor(value)));
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, limit: clamped } : b)));
  };

  const addAnnouncement = () => {
    setAnnouncements((prev) => [
      ...prev,
      { id: crypto.randomUUID?.() ?? String(Math.random()), text: "", enabled: true },
    ]);
  };
  const updateAnnouncementText = (id: string, text: string) => {
    setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, text: text.slice(0, 500) } : a)));
  };
  const toggleAnnouncement = (id: string) => {
    setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)));
  };
  const removeAnnouncement = (id: string) => {
    setAnnouncements((prev) => prev.filter((a) => a.id !== id));
  };

  const save = async () => {
    const sessionToken = localStorage.getItem("plugs_market_token");
    setSaving(true);
    try {
      const cleanedAnn = announcements
        .map((a) => ({ ...a, text: a.text.trim() }))
        .filter((a) => a.text.length > 0);
      const { data, error } = await adminWebsiteInvoke({
        body: {
          action: "update_settings",
          session_token: sessionToken,
          home_page_blocks: blocks,
          home_announcements: cleanedAnn,
          announcement_bg_color: bgColor,
          announcement_text_color: textColor,
        },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur");
      try {
        const raw = localStorage.getItem("site_settings_cache");
        const cached = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          "site_settings_cache",
          JSON.stringify({
            ...cached,
            home_page_blocks: blocks,
            home_announcements: cleanedAnn,
            announcement_bg_color: bgColor,
            announcement_text_color: textColor,
          }),
        );
        window.dispatchEvent(new Event("site-settings-cache-updated"));
      window.dispatchEvent(new Event("site-settings-saved"));
      } catch { /* ignore */ }
      setAnnouncements(cleanedAnn);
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
        Réorganisez par glisser-déposer, activez / désactivez, et éditez le nombre d'éléments affichés pour chaque bloc.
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
            const isOpen = editingId === block.id;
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
                className={`rounded-xl bg-card card-neon-border transition-all ${
                  drag.dragIndex === index ? "opacity-50" : ""
                } ${isOver ? "ring-2 ring-primary" : ""} ${!block.enabled ? "opacity-60" : ""}`}
              >
                <div className="flex items-center gap-2 p-3">
                  <GripVertical size={18} className="text-muted-foreground shrink-0 cursor-grab touch-none" />
                  <Icon size={18} className="text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground">{def.label}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {def.description} · {block.limit} {def.itemLabel}
                    </p>
                  </div>

                  <button
                    type="button"
                    aria-label="Modifier le bloc"
                    aria-expanded={isOpen}
                    onClick={() => setEditingId(isOpen ? null : block.id)}
                    className={`p-2 rounded-lg border transition-colors ${
                      isOpen
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:text-primary hover:border-primary"
                    }`}
                  >
                    <Pencil size={16} />
                  </button>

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

                {isOpen && (
                  <div className="border-t border-border/40 p-3 space-y-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Nombre à afficher</Label>
                      <p className="text-[11px] text-muted-foreground">Entre 1 et 50 {def.itemLabel}.</p>
                    </div>
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={block.limit}
                      onChange={(e) => setLimit(block.id, Number(e.target.value) || 1)}
                    />
                    <div className="flex gap-2">
                      {[6, 12, 18, 24].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setLimit(block.id, n)}
                          className={`flex-1 text-xs py-1 rounded-md border transition-colors ${
                            block.limit === n
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    {block.id === "categories" && (
                      <CategorySelector
                        selected={block.categoryIds}
                        onChange={(categoryIds) => patchBlock(block.id, { categoryIds })}
                      />
                    )}
                    {["best_sellers", "new_products", "promos"].includes(block.id) && (
                      <>
                        <CategorySelector
                          label="Catégories des produits affichés"
                          selected={block.categoryIds}
                          onChange={(categoryIds) => patchBlock(block.id, { categoryIds })}
                          disabled={block.productIds.length > 0}
                        />
                        <ProductSelector
                          selected={block.productIds}
                          onChange={(productIds) => patchBlock(block.id, { productIds })}
                        />
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="pt-4 border-t border-border/40 space-y-3">
        <div className="flex items-center gap-2">
          <Megaphone className="text-primary" size={18} />
          <h3 className="font-display text-base font-bold text-foreground">Bannière d'annonces</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Messages défilants affichés sous le hero banner. Supporte le formatage&nbsp;:
          <code className="mx-1 px-1 py-0.5 rounded-sm bg-muted/60 text-[10px]">**gras**</code>
          <code className="mx-1 px-1 py-0.5 rounded-sm bg-muted/60 text-[10px]">*italique*</code>
          <code className="mx-1 px-1 py-0.5 rounded-sm bg-muted/60 text-[10px]">[lien](https://…)</code>
        </p>

        <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-card card-neon-border">
          {[
            { label: "Fond", value: bgColor, setValue: setBgColor, presets: ANNOUNCEMENT_BG_PRESETS, reset: DEFAULT_ANNOUNCEMENT_BG },
            { label: "Texte", value: textColor, setValue: setTextColor, presets: ANNOUNCEMENT_TEXT_PRESETS, reset: DEFAULT_ANNOUNCEMENT_TEXT },
          ].map((c) => (
            <div key={c.label} className="space-y-1.5">
              <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">{c.label}</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={c.value}
                  onChange={(e) => c.setValue(e.target.value)}
                  className="w-10 h-9 rounded-sm cursor-pointer bg-transparent border border-border/40 shrink-0"
                />
                <Input
                  value={c.value}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    if (/^#[0-9a-fA-F]{0,6}$/.test(v)) c.setValue(v);
                  }}
                  className="h-9 text-xs font-mono uppercase"
                  maxLength={7}
                />
              </div>
              <div className="grid grid-cols-6 gap-1">
                {c.presets.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    onClick={() => c.setValue(hex)}
                    className={`h-6 rounded-sm border transition-transform hover:scale-110 ${
                      c.value.toLowerCase() === hex.toLowerCase() ? "border-primary ring-2 ring-primary/40" : "border-border/40"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          ))}
          <div className="col-span-2 rounded-lg overflow-hidden border border-border/40">
            <div
              className="px-3 py-2 text-sm text-center"
              style={{ backgroundColor: bgColor, color: textColor }}
            >
              Aperçu de la bannière
            </div>
          </div>
        </div>


        {announcements.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">Aucune annonce. Ajoutez-en une ci-dessous.</p>
        ) : (
          <div className="space-y-2">
            {announcements.map((a, i) => (
              <div key={a.id} className={`p-3 rounded-xl bg-card card-neon-border space-y-2 ${!a.enabled ? "opacity-60" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">Message #{i + 1}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleAnnouncement(a.id)}
                      aria-label={a.enabled ? "Masquer" : "Afficher"}
                      className={`p-2 rounded-lg border transition-colors ${
                        a.enabled
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      {a.enabled ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAnnouncement(a.id)}
                      aria-label="Supprimer"
                      className="p-2 rounded-lg border border-border bg-card text-muted-foreground hover:text-destructive hover:border-destructive transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <Textarea
                  value={a.text}
                  onChange={(e) => updateAnnouncementText(a.id, e.target.value)}
                  placeholder="Ex : **Livraison offerte** dès 50€ ! [En savoir plus](https://…)"
                  maxLength={500}
                  rows={2}
                  className="text-sm"
                />
                <p className="text-[10px] text-muted-foreground text-right">{a.text.length}/500</p>
              </div>
            ))}
          </div>
        )}

        <Button
          type="button"
          variant="outline"
          className="w-full gap-2"
          onClick={addAnnouncement}
          disabled={announcements.length >= 30}
        >
          <Plus size={16} /> Ajouter une annonce
        </Button>
      </div>

      <Button className="w-full gap-2" onClick={save} disabled={saving || loading}>
        <Save size={16} /> {saving ? "Enregistrement..." : "Enregistrer la configuration"}
      </Button>
    </div>
  );
};

export default AdminHomePageConfig;
