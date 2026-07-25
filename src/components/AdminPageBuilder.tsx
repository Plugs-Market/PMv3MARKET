import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Plus, Trash2, Save, Eye, EyeOff, Copy, Pencil, Layers, Home,
  Heading1, Type, Image as ImageIcon, MousePointerClick, Minus, MoveVertical,
  GripVertical, ExternalLink, Loader2,
  LayoutGrid, Star, Sparkles, MessageSquareQuote, Flame, Newspaper, LayoutPanelTop,
  Megaphone, PanelTop, ChevronUp, ChevronDown,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { scrollToPageTop } from "@/lib/scroll";
import { resolvePageLink, safePageUrl, RESERVED_PAGE_TAGS } from "@/lib/pageLinks";
import AdminHomePageConfig from "@/components/AdminHomePageConfig";
import AdminNavMenus from "@/components/AdminNavMenus";

import ScrollToTopButton from "@/components/ScrollToTopButton";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import { markdownUser } from "@/lib/markdownUser";
import PageHomeSection, { type HomeSectionId } from "@/components/PageHomeSection";
import PageNavBar from "@/components/PageNavBar";
import PageImageGallery from "@/components/PageImageGallery";
import HeroBanner from "@/components/HeroBanner";
import PageAnnouncements from "@/components/PageAnnouncements";
import { useShopData } from "@/hooks/useShopData";


export type PageBlockType =
  | "heading" | "text" | "image" | "button" | "divider" | "spacer"
  | "categories" | "best_sellers" | "new_products" | "reviews" | "promos" | "blog"
  | "nav_bar" | "hero_banner" | "announcements";

export interface PageBlock {
  id: string;
  type: PageBlockType;
  text: string;
  url: string;
  level: number;
  align: "left" | "center" | "right";
  size: number;
  images?: string[];
  buttons?: { label: string; url: string }[];
  announcements?: { id: string; text: string; enabled: boolean }[];
  items?: string[];
  productIds?: string[];
  bgColor?: string | null;
  textColor?: string | null;
}

export interface CustomPage {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  blocks: PageBlock[];
  is_published: boolean;
  show_in_nav: boolean;
  sort_order: number;
}

const BLOCK_DEFS: Record<PageBlockType, { label: string; icon: any }> = {
  heading: { label: "Titre", icon: Heading1 },
  text: { label: "Texte", icon: Type },
  image: { label: "Image", icon: ImageIcon },
  button: { label: "Bouton", icon: MousePointerClick },
  divider: { label: "Séparateur", icon: Minus },
  spacer: { label: "Espace", icon: MoveVertical },
  categories: { label: "Catégories", icon: LayoutGrid },
  best_sellers: { label: "Best-sellers", icon: Star },
  new_products: { label: "Nouveautés", icon: Sparkles },
  reviews: { label: "Avis clients", icon: MessageSquareQuote },
  promos: { label: "Promotions", icon: Flame },
  blog: { label: "Derniers articles", icon: Newspaper },
  nav_bar: { label: "Nav-Bar", icon: LayoutPanelTop },
  hero_banner: { label: "Hero Banner", icon: PanelTop },
  announcements: { label: "Annonces défilantes", icon: Megaphone },
};

export const HOME_SECTION_TYPES: PageBlockType[] = [
  "categories", "best_sellers", "new_products", "reviews", "promos", "blog",
];

const isSectionBlock = (t: PageBlockType) => HOME_SECTION_TYPES.includes(t);

const newBlock = (type: PageBlockType): PageBlock => ({
  id: crypto.randomUUID?.() ?? String(Math.random()),
  type,
  text: type === "heading" ? "Nouveau titre" : type === "text" ? "Votre texte ici…" : type === "button" ? "Cliquez ici" : "",
  url: "",
  level: 2,
  align: "left",
  size: isSectionBlock(type) ? 12 : 24,
  images: [],
  buttons: type === "button" ? [{ label: "Cliquez ici", url: "" }] : [],
  announcements: type === "announcements"
    ? [{ id: crypto.randomUUID?.() ?? String(Math.random()), text: "Votre annonce ici…", enabled: true }]
    : [],
  items: [],
  productIds: [],
  bgColor: null,
  textColor: null,
});


const HEADER_TYPES: PageBlockType[] = ["hero_banner", "announcements"];
const isHeaderBlock = (t: PageBlockType) => HEADER_TYPES.includes(t);

/** Hero + annonces toujours en tête, Nav-Bar toujours en dernier. */
const sortNavBarLast = (blocks: PageBlock[]): PageBlock[] => {
  const hero = blocks.filter((b) => b.type === "hero_banner");
  const ann = blocks.filter((b) => b.type === "announcements");
  const navBars = blocks.filter((b) => b.type === "nav_bar");
  const others = blocks.filter((b) => !isHeaderBlock(b.type) && b.type !== "nav_bar");
  return [...hero, ...ann, ...others, ...navBars];
};

export const normalizePageBlocks = (raw: unknown): PageBlock[] => {
  if (!Array.isArray(raw)) return [];
  return sortNavBarLast(
    raw
      .filter((b: any) => b && BLOCK_DEFS[b.type as PageBlockType])
      .map((b: any) => ({
        id: String(b.id ?? crypto.randomUUID?.() ?? Math.random()),
        type: b.type as PageBlockType,
        text: String(b.text ?? ""),
        url: String(b.url ?? ""),
        level: Number(b.level) || 2,
        align: (["left", "center", "right"].includes(b.align) ? b.align : "left") as PageBlock["align"],
        size: Number(b.size) || 24,
        images: Array.isArray(b.images) ? b.images.map((u: unknown) => String(u)).filter(Boolean) : (b.url ? [String(b.url)] : []),
        buttons: Array.isArray(b.buttons) && b.buttons.length > 0
          ? b.buttons.map((x: any) => ({ label: String(x?.label ?? ""), url: String(x?.url ?? "") }))
          : (b.type === "button" ? [{ label: String(b.text ?? ""), url: String(b.url ?? "") }] : []),
        announcements: Array.isArray(b.announcements)
          ? b.announcements
              .filter((a: any) => a && typeof a.text === "string")
              .map((a: any) => ({
                id: String(a.id ?? crypto.randomUUID?.() ?? Math.random()),
                text: String(a.text).slice(0, 500),
                enabled: a.enabled !== false,
              }))
          : [],
        items: Array.isArray(b.items) ? b.items.map((v: unknown) => String(v)).filter(Boolean) : [],
        productIds: Array.isArray(b.productIds) ? b.productIds.map((v: unknown) => String(v)).filter(Boolean) : [],
        bgColor: b.bgColor ? String(b.bgColor) : null,
        textColor: b.textColor ? String(b.textColor) : null,
      }))
  );
};

interface Props {
  onBack: () => void;
  onEditorActive?: (active: boolean) => void;
  onOpenHomePageConfig?: () => void;
}

const AdminPageBuilder = ({ onBack, onEditorActive }: Props) => {
  const [pages, setPages] = useState<CustomPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"list" | "home_config" | "nav_menu">("list");
  const [editing, setEditing] = useState<CustomPage | null>(null);
  const [saving, setSaving] = useState(false);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [navMenus, setNavMenus] = useState<{ id: string; name: string; is_default?: boolean }[]>([]);

  const sessionToken = () => localStorage.getItem("plugs_market_token");

  const call = async (action: string, payload: Record<string, unknown> = {}) => {
    const { data, error } = await supabase.functions.invoke("admin-pages", {
      body: { action, session_token: sessionToken(), ...payload },
    });
    if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
    return data;
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await call("list_pages");
      setPages((data.pages || []).map((p: any) => ({ ...p, blocks: normalizePageBlocks(p.blocks) })));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    (async () => {
      try {
        const data = await call("list_nav_menus");
        setNavMenus(data.menus || []);
      } catch { /* ignore */ }
    })();
  }, []);
  useEffect(() => { onEditorActive?.(!!editing); return () => onEditorActive?.(false); }, [editing]);

  const createPage = async () => {
    setCreating(true);
    try {
      const data = await call("create_page", { title: "Nouvelle page", blocks: [newBlock("heading")] });
      const page = { ...data.page, blocks: normalizePageBlocks(data.page.blocks) };
      setPages((p) => [...p, page]);
      setEditing(page);
      scrollToPageTop();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const savePage = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const data = await call("update_page", {
        id: editing.id,
        title: editing.title,
        slug: editing.slug,
        description: editing.description ?? "",
        blocks: sortNavBarLast(editing.blocks),
        is_published: editing.is_published,
        show_in_nav: editing.show_in_nav,
      });
      const page = { ...data.page, blocks: normalizePageBlocks(data.page.blocks) };
      setPages((prev) => prev.map((p) => (p.id === page.id ? page : p)));
      toast.success("Page enregistrée");
      setEditing(null);
      scrollToPageTop();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const deletePage = async (id: string) => {
    if (!confirm("Supprimer définitivement cette page ?")) return;
    try {
      await call("delete_page", { id });
      setPages((p) => p.filter((x) => x.id !== id));
      toast.success("Page supprimée");
    } catch (e) { toast.error((e as Error).message); }
  };

  const duplicatePage = async (id: string) => {
    try {
      const data = await call("duplicate_page", { id });
      setPages((p) => [...p, { ...data.page, blocks: normalizePageBlocks(data.page.blocks) }]);
      toast.success("Page dupliquée");
    } catch (e) { toast.error((e as Error).message); }
  };

  const togglePublish = async (page: CustomPage) => {
    try {
      const data = await call("update_page", { id: page.id, is_published: !page.is_published });
      setPages((prev) => prev.map((p) => (p.id === page.id ? { ...p, is_published: data.page.is_published } : p)));
    } catch (e) { toast.error((e as Error).message); }
  };

  const patchBlock = (id: string, patch: Partial<PageBlock>) =>
    setEditing((e) => (e ? { ...e, blocks: e.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) } : e));

  const moveBlock = (index: number, dir: -1 | 1) =>
    setEditing((e) => {
      if (!e) return e;
      const block = e.blocks[index];
      if (!block || block.type === "nav_bar" || isHeaderBlock(block.type)) return e;
      const next = [...e.blocks];
      const target = index + dir;
      if (target < 0 || target >= next.length) return e;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...e, blocks: sortNavBarLast(next) };
    });

  const previewHtml = useMemo(
    () => (editing ? editing.blocks : []),
    [editing],
  );

  // ---------------- Home page config passthrough ----------------
  if (view === "home_config") {
    return <AdminHomePageConfig onBack={() => { setView("list"); scrollToPageTop(); }} />;
  }

  if (view === "nav_menu") {
    return <AdminNavMenus onBack={() => { setView("list"); scrollToPageTop(); }} onEditorActive={onEditorActive} />;
  }


  // ---------------- Fullscreen editor ----------------
  if (editing) {
    return (
      <div className="fixed inset-0 z-50 bg-background overflow-y-auto">
        <div className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b border-border">
          <div className="px-4 py-3 max-w-2xl mx-auto flex items-center gap-3">
            <Button variant="ghost" onClick={() => setEditing(null)} className="shrink-0 -ml-2 gap-2 px-2 text-foreground">
              <ArrowLeft size={20} />
              <span className="text-sm font-medium">Retour</span>
            </Button>
            <div className="min-w-0 flex-1">
              <p className="font-display font-bold text-foreground truncate">{editing.title || "Page"}</p>
              <p className="text-[11px] text-muted-foreground truncate">/p/{editing.slug}</p>
            </div>
            {editing.is_published ? (
              <span className="text-[10px] px-2 py-1 rounded-full bg-primary/15 text-primary shrink-0">Publiée</span>
            ) : (
              <span className="text-[10px] px-2 py-1 rounded-full bg-muted text-muted-foreground shrink-0">Brouillon</span>
            )}
          </div>
        </div>

        <div className="px-4 py-6 pb-44 max-w-2xl mx-auto space-y-5">
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
            <div className="space-y-2">
              <Label>Titre de la page</Label>
              <Input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>Adresse (slug)</Label>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground shrink-0">/p/</span>
                <Input value={editing.slug} onChange={(e) => setEditing({ ...editing, slug: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Description (SEO)</Label>
              <Textarea rows={2} value={editing.description ?? ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">Page publiée</p>
                <p className="text-[11px] text-muted-foreground">Visible par les visiteurs</p>
              </div>
              <Switch checked={editing.is_published} onCheckedChange={(v) => setEditing({ ...editing, is_published: v })} />
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Layers size={16} className="text-primary" /> Blocs de contenu
            </h3>

            {editing.blocks.length === 0 && (
              <p className="text-xs text-muted-foreground">Aucun bloc. Ajoutez-en un ci-dessous.</p>
            )}

            {(() => {
              const contentBlocks = editing.blocks.filter((b) => b.type !== "nav_bar" && !isHeaderBlock(b.type));
              return editing.blocks.map((block, i) => {
                if (block.type === "nav_bar" || isHeaderBlock(block.type)) return null;
                const contentIndex = contentBlocks.findIndex((b) => b.id === block.id);
                const def = BLOCK_DEFS[block.type];
                const Icon = def.icon;
                return (
                  <div key={block.id} className="p-3 rounded-xl bg-card card-neon-border space-y-3">
                    <div className="flex items-center gap-2">
                      <GripVertical size={14} className="text-muted-foreground shrink-0" />
                      <Icon size={14} className="text-primary shrink-0" />
                      <span className="text-xs font-semibold text-foreground flex-1">{def.label}</span>
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveBlock(i, -1)} disabled={contentIndex === 0}>↑</Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveBlock(i, 1)} disabled={contentIndex === contentBlocks.length - 1}>↓</Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                        onClick={() => setEditing({ ...editing, blocks: editing.blocks.filter((b) => b.id !== block.id) })}>
                        <Trash2 size={14} />
                      </Button>
                    </div>

                    {block.type === "heading" && (
                      <div className="space-y-2">
                        <Input value={block.text} onChange={(e) => patchBlock(block.id, { text: e.target.value })} placeholder="Titre" />
                        <div className="flex gap-2">
                          {[1, 2, 3].map((lvl) => (
                            <Button key={lvl} size="sm" variant={block.level === lvl ? "default" : "outline"}
                              onClick={() => patchBlock(block.id, { level: lvl })}>H{lvl}</Button>
                          ))}
                        </div>
                      </div>
                    )}

                    {block.type === "text" && (
                      <Textarea rows={4} value={block.text} onChange={(e) => patchBlock(block.id, { text: e.target.value })}
                        placeholder="Texte (markdown supporté)" />
                    )}

                    {block.type === "image" && (() => {
                      const imgs = block.images && block.images.length > 0 ? block.images : (block.url ? [block.url] : []);
                      const setImgs = (next: string[]) => patchBlock(block.id, { images: next, url: next[0] ?? "" });
                      return (
                        <div className="space-y-2">
                          {imgs.length > 0 && (
                            <div className="grid grid-cols-3 gap-1.5">
                              {imgs.map((src, ii) => (
                                <div key={`${src}-${ii}`} className="relative aspect-square rounded-lg overflow-hidden border border-border bg-card/60">
                                  <img src={src} alt="" className="h-full w-full object-cover" />
                                  <button type="button" aria-label="Retirer l'image"
                                    onClick={() => setImgs(imgs.filter((_, k) => k !== ii))}
                                    className="absolute top-1 right-1 h-6 w-6 rounded-full bg-background/80 border border-border flex items-center justify-center text-destructive">
                                    <Trash2 size={12} />
                                  </button>
                                  <div className="absolute bottom-1 left-1 flex gap-1">
                                    <button type="button" aria-label="Déplacer à gauche" disabled={ii === 0}
                                      onClick={() => { const n = [...imgs]; [n[ii - 1], n[ii]] = [n[ii], n[ii - 1]]; setImgs(n); }}
                                      className="h-5 w-5 rounded bg-background/80 border border-border text-[10px] disabled:opacity-30">←</button>
                                    <button type="button" aria-label="Déplacer à droite" disabled={ii === imgs.length - 1}
                                      onClick={() => { const n = [...imgs]; [n[ii + 1], n[ii]] = [n[ii], n[ii + 1]]; setImgs(n); }}
                                      className="h-5 w-5 rounded bg-background/80 border border-border text-[10px] disabled:opacity-30">→</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          <Input
                            value={imgs.length <= 1 ? (imgs[0] ?? "") : ""}
                            onChange={(e) => setImgs(e.target.value ? [e.target.value, ...imgs.slice(1)] : imgs.slice(1))}
                            placeholder={imgs.length > 1 ? `${imgs.length} images — utilisez la bibliothèque` : "URL de l'image"}
                            disabled={imgs.length > 1}
                          />
                          <Button variant="outline" size="sm" className="w-full" onClick={() => setPickerFor(block.id)}>
                            {imgs.length > 0 ? "Ajouter des images depuis la bibliothèque" : "Choisir depuis la bibliothèque"}
                          </Button>
                          <p className="text-[10px] text-muted-foreground">
                            Plusieurs images : affichage en grille avec lecture en carrousel plein écran.
                          </p>
                        </div>
                      );
                    })()}

                    {block.type === "button" && (() => {
                      const btns = block.buttons && block.buttons.length > 0
                        ? block.buttons
                        : [{ label: block.text, url: block.url }];
                      const setBtns = (next: { label: string; url: string }[]) =>
                        patchBlock(block.id, { buttons: next, text: next[0]?.label ?? "", url: next[0]?.url ?? "" });
                      return (
                        <div className="space-y-3">
                          {btns.map((b, bi) => (
                            <div key={bi} className="space-y-2 rounded-lg border border-border/60 p-2">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-muted-foreground flex-1">Bouton {bi + 1}</span>
                                <Button variant="ghost" size="icon" className="h-6 w-6" disabled={bi === 0}
                                  onClick={() => { const n = [...btns]; [n[bi - 1], n[bi]] = [n[bi], n[bi - 1]]; setBtns(n); }}>←</Button>
                                <Button variant="ghost" size="icon" className="h-6 w-6" disabled={bi === btns.length - 1}
                                  onClick={() => { const n = [...btns]; [n[bi + 1], n[bi]] = [n[bi], n[bi + 1]]; setBtns(n); }}>→</Button>
                                <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" disabled={btns.length === 1}
                                  onClick={() => setBtns(btns.filter((_, k) => k !== bi))}>
                                  <Trash2 size={12} />
                                </Button>
                              </div>
                              <Input value={b.label} placeholder="Libellé"
                                onChange={(e) => setBtns(btns.map((x, k) => (k === bi ? { ...x, label: e.target.value } : x)))} />
                              <Input value={b.url} placeholder="Lien (https://…, /cart ou {slug})"
                                onChange={(e) => setBtns(btns.map((x, k) => (k === bi ? { ...x, url: e.target.value } : x)))} />
                              <Select value="" onValueChange={(v) => setBtns(btns.map((x, k) => (k === bi ? { ...x, url: v } : x)))}>
                                <SelectTrigger className="h-8 text-[11px]">
                                  <SelectValue placeholder="Insérer une page…" />
                                </SelectTrigger>
                                <SelectContent>
                                  {Object.keys(RESERVED_PAGE_TAGS).map((t) => (
                                    <SelectItem key={t} value={`{${t}}`}>{`{${t}}`} → {RESERVED_PAGE_TAGS[t]}</SelectItem>
                                  ))}
                                  {pages.map((p) => (
                                    <SelectItem key={p.id} value={`{${p.slug}}`}>{`{${p.slug}}`} → {p.title}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {b.url.includes("{") && (
                                <p className="text-[10px] text-muted-foreground">Résolu en : {resolvePageLink(b.url)}</p>
                              )}
                            </div>
                          ))}
                          <Button variant="outline" size="sm" className="w-full" disabled={btns.length >= 8}
                            onClick={() => setBtns([...btns, { label: "Cliquez ici", url: "" }])}>
                            + Ajouter un bouton
                          </Button>
                          <p className="text-[10px] text-muted-foreground">
                            Plusieurs boutons : affichés sur la même ligne. Utilisez les balises {"{slug}"} pour lier une page du site.
                          </p>

                        </div>
                      );
                    })()}

                    {block.type === "spacer" && (
                      <div className="space-y-1">
                        <Label className="text-[11px]">Hauteur : {block.size}px</Label>
                        <input type="range" min={8} max={120} step={4} value={block.size}
                          onChange={(e) => patchBlock(block.id, { size: Number(e.target.value) })} className="w-full accent-primary" />
                      </div>
                    )}

                    {isSectionBlock(block.type) && (
                      <div className="space-y-1">
                        <Label className="text-[11px]">Nombre d'éléments affichés : {block.size}</Label>
                        <input type="range" min={1} max={50} step={1} value={block.size}
                          onChange={(e) => patchBlock(block.id, { size: Number(e.target.value) })} className="w-full accent-primary" />
                        <p className="text-[10px] text-muted-foreground">Section dynamique identique à celle de la page d'accueil.</p>
                        {block.type === "categories" && (
                          <CategorySelector
                            selected={block.items ?? []}
                            onChange={(items) => patchBlock(block.id, { items })}
                          />
                        )}
                        {["best_sellers", "new_products", "promos"].includes(block.type) && (
                          <>
                            <CategorySelector
                              label="Catégories des produits affichés"
                              selected={block.items ?? []}
                              onChange={(items) => patchBlock(block.id, { items })}
                              disabled={(block.productIds ?? []).length > 0}
                            />
                            <ProductSelector
                              selected={block.productIds ?? []}
                              onChange={(productIds) => patchBlock(block.id, { productIds })}
                            />
                          </>
                        )}
                      </div>
                    )}

                    {block.type !== "divider" && block.type !== "spacer" && !isSectionBlock(block.type) && (
                      <div className="flex gap-2">
                        {(["left", "center", "right"] as const).map((a) => (
                          <Button key={a} size="sm" variant={block.align === a ? "default" : "outline"}
                            onClick={() => patchBlock(block.id, { align: a })}>
                            {a === "left" ? "Gauche" : a === "center" ? "Centre" : "Droite"}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              });
            })()}

            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(BLOCK_DEFS) as PageBlockType[]).filter((t) => !isSectionBlock(t) && t !== "nav_bar" && !isHeaderBlock(t)).map((t) => {
                const Icon = BLOCK_DEFS[t].icon;
                return (
                  <button key={t}
                    onClick={() => setEditing({ ...editing, blocks: [...editing.blocks, newBlock(t)] })}
                    className="p-3 rounded-xl bg-card card-neon-border flex flex-col items-center gap-1 hover:neon-glow transition-all active:scale-95">
                    <Icon size={16} className="text-primary" />
                    <span className="text-[10px] text-foreground">{BLOCK_DEFS[t].label}</span>
                  </button>
                );
              })}
            </div>

            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2 pt-2">
              <Home size={16} className="text-primary" /> Blocs de la Home Page
            </h3>
            <p className="text-[11px] text-muted-foreground -mt-2">
              Ajoutez les mêmes sections dynamiques que la page d'accueil.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {HOME_SECTION_TYPES.map((t) => {
                const Icon = BLOCK_DEFS[t].icon;
                return (
                  <button key={t}
                    onClick={() => setEditing({ ...editing, blocks: [...editing.blocks, newBlock(t)] })}
                    className="p-3 rounded-xl bg-card card-neon-border flex flex-col items-center gap-1 hover:neon-glow transition-all active:scale-95">
                    <Icon size={16} className="text-primary" />
                    <span className="text-[10px] text-foreground text-center leading-tight">{BLOCK_DEFS[t].label}</span>
                  </button>
                );
              })}
            </div>

            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2 pt-4">
              <PanelTop size={16} className="text-primary" /> En-tête de page
            </h3>
            <p className="text-[11px] text-muted-foreground -mt-2">
              Hero Banner et bandeau d'annonces défilantes, identiques à la page d'accueil. Toujours placés en haut de la page.
            </p>
            <div className="space-y-2">
              {HEADER_TYPES.map((t) => {
                const Icon = BLOCK_DEFS[t].icon;
                const existing = editing.blocks.find((b) => b.type === t);
                if (!existing) {
                  return (
                    <button key={t}
                      onClick={() => setEditing({ ...editing, blocks: sortNavBarLast([...editing.blocks, newBlock(t)]) })}
                      className="w-full p-3 rounded-xl bg-card card-neon-border flex items-center justify-center gap-2 hover:neon-glow transition-all active:scale-95">
                      <Icon size={16} className="text-primary" />
                      <span className="text-[10px] text-foreground">Ajouter {BLOCK_DEFS[t].label}</span>
                    </button>
                  );
                }
                const anns = existing.announcements ?? [];
                const patchAnns = (next: PageBlock["announcements"]) => patchBlock(existing.id, { announcements: next });
                return (
                  <div key={t} className="p-3 rounded-xl bg-card card-neon-border space-y-3">
                    <div className="flex items-center gap-2">
                      <Icon size={14} className="text-primary shrink-0" />
                      <span className="text-xs font-semibold text-foreground flex-1">{BLOCK_DEFS[t].label}</span>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                        onClick={() => setEditing({ ...editing, blocks: editing.blocks.filter((b) => b.id !== existing.id) })}>
                        <Trash2 size={14} />
                      </Button>
                    </div>

                    {t === "announcements" && (
                      <div className="space-y-2">
                        <p className="text-[11px] text-muted-foreground">
                          Annonces propres à cette page (indépendantes de la page d'accueil).
                        </p>
                        {anns.map((a, ai) => (
                          <div key={a.id} className="flex items-start gap-2">
                            <Textarea
                              value={a.text}
                              onChange={(e) => patchAnns(anns.map((x) => (x.id === a.id ? { ...x, text: e.target.value.slice(0, 500) } : x)))}
                              placeholder={`Annonce ${ai + 1}`}
                              rows={2}
                              className="text-xs bg-secondary/40"
                            />
                            <div className="flex flex-col gap-1 shrink-0">
                              <Switch
                                checked={a.enabled}
                                onCheckedChange={(v) => patchAnns(anns.map((x) => (x.id === a.id ? { ...x, enabled: v } : x)))}
                              />
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                                onClick={() => patchAnns(anns.filter((x) => x.id !== a.id))}>
                                <Trash2 size={13} />
                              </Button>
                            </div>
                          </div>
                        ))}
                        <Button variant="outline" size="sm" className="w-full text-xs"
                          onClick={() => patchAnns([...anns, { id: crypto.randomUUID?.() ?? String(Math.random()), text: "", enabled: true }])}>
                          <Plus size={13} className="mr-1" /> Ajouter une annonce
                        </Button>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div className="space-y-1">
                            <Label className="text-[10px] text-muted-foreground">Couleur de fond</Label>
                            <div className="flex items-center gap-2">
                              <input type="color" value={existing.bgColor || "#0b1220"}
                                onChange={(e) => patchBlock(existing.id, { bgColor: e.target.value })}
                                className="h-8 w-10 rounded bg-transparent border border-border" />
                              <Button variant="ghost" size="sm" className="text-[10px] px-2"
                                onClick={() => patchBlock(existing.id, { bgColor: null })}>Auto</Button>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[10px] text-muted-foreground">Couleur du texte</Label>
                            <div className="flex items-center gap-2">
                              <input type="color" value={existing.textColor || "#ffffff"}
                                onChange={(e) => patchBlock(existing.id, { textColor: e.target.value })}
                                className="h-8 w-10 rounded bg-transparent border border-border" />
                              <Button variant="ghost" size="sm" className="text-[10px] px-2"
                                onClick={() => patchBlock(existing.id, { textColor: null })}>Auto</Button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2 pt-4">
              <LayoutPanelTop size={16} className="text-primary" /> Nav-Bar en bas de page
            </h3>
            <p className="text-[11px] text-muted-foreground -mt-2">
              Barre de navigation fixée automatiquement en bas de la page. Elle est toujours le dernier bloc.
            </p>
            {(() => {
              const navBarBlock = editing.blocks.find((b) => b.type === "nav_bar");
              if (!navBarBlock) {
                return (
                  <button
                    onClick={() => setEditing({ ...editing, blocks: sortNavBarLast([...editing.blocks, newBlock("nav_bar")]) })}
                    className="w-full p-3 rounded-xl bg-card card-neon-border flex items-center justify-center gap-2 hover:neon-glow transition-all active:scale-95">
                    <LayoutPanelTop size={16} className="text-primary" />
                    <span className="text-[10px] text-foreground">Ajouter une Nav-Bar</span>
                  </button>
                );
              }
              return (
                <div className="p-3 rounded-xl bg-card card-neon-border space-y-3">
                  <div className="flex items-center gap-2">
                    <LayoutPanelTop size={14} className="text-primary shrink-0" />
                    <span className="text-xs font-semibold text-foreground flex-1">Nav-Bar</span>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                      onClick={() => setEditing({ ...editing, blocks: editing.blocks.filter((b) => b.id !== navBarBlock.id) })}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-[11px]">Barre de navigation à afficher</Label>
                    <Select value={navBarBlock.url || undefined} onValueChange={(v) => patchBlock(navBarBlock.id, { url: v })}>
                      <SelectTrigger><SelectValue placeholder="Choisir un menu…" /></SelectTrigger>
                      <SelectContent>
                        {navMenus.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name}{m.is_default ? " (par défaut)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground">
                      Menus créés dans l'outil Nav Menu. Affiché en bas de cette page.
                    </p>
                  </div>
                </div>
              );
            })()}
          </div>


          <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Eye size={16} className="text-primary" /> Aperçu
            </h3>
            <div className="rounded-lg border border-border p-3 space-y-3">
              {previewHtml.map((b) => (
                <PageBlockRenderer key={b.id} block={b} preview />
              ))}
            </div>
          </div>
        </div>

        <div className="fixed bottom-0 inset-x-0 z-20 bg-background/95 backdrop-blur border-t border-border">
          <div className="px-4 py-3 mb-[30px] max-w-2xl mx-auto flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setEditing(null)} disabled={saving}>Annuler</Button>
            <Button className="flex-1 gap-2" onClick={savePage} disabled={saving}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Enregistrer
            </Button>
          </div>
        </div>


        {pickerFor && (
          <MediaLibraryPicker
            open={!!pickerFor}
            onClose={() => setPickerFor(null)}
            accept="image"
            multiple
            onSelect={(items: MediaLibraryItem[]) => {
              const urls = items.map((it) => it.url).filter(Boolean);
              if (urls.length > 0) {
                const current = editing?.blocks.find((b) => b.id === pickerFor);
                const existing = current?.images && current.images.length > 0 ? current.images : (current?.url ? [current.url] : []);
                const merged = Array.from(new Set([...existing, ...urls]));
                patchBlock(pickerFor, { images: merged, url: merged[0] ?? "" });
              }
              setPickerFor(null);
            }}
          />
        )}
      </div>
    );
  }

  // ---------------- List ----------------
  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Layers className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Page Builder</h2>
      </div>

      <p className="text-xs text-muted-foreground mb-4">
        Créez et modifiez les pages de votre site. Les pages publiées sont accessibles via <code>/p/adresse</code>.
      </p>

      {/* Home page — page système */}
      <button
        onClick={() => { setView("home_config"); scrollToPageTop(); }}
        className="w-full mb-4 p-4 rounded-xl bg-card card-neon-border flex items-center gap-3 text-left hover:neon-glow transition-all active:scale-[0.99]"
      >
        <div className="w-10 h-10 rounded-full bg-primary/15 flex items-center justify-center shrink-0">
          <Home size={18} className="text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground flex items-center gap-2">
            Home Page
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary">Système</span>
          </p>
          <p className="text-xs text-muted-foreground truncate">Sections, ordre d'affichage et annonces de la page d'accueil</p>
        </div>
        <Pencil size={16} className="text-muted-foreground shrink-0" />
      </button>

      {/* Nav Menu — système */}
      <button
        onClick={() => { setView("nav_menu"); scrollToPageTop(); }}
        className="w-full mb-4 p-4 rounded-xl bg-card card-neon-border flex items-center gap-3 text-left hover:neon-glow transition-all active:scale-[0.99]"
      >
        <div className="w-10 h-10 rounded-full bg-primary/15 flex items-center justify-center shrink-0">
          <LayoutPanelTop size={18} className="text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground flex items-center gap-2">
            Nav Menu
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary">Système</span>
          </p>
          <p className="text-xs text-muted-foreground truncate">Boutons, icônes, liens et ordre de la barre de navigation</p>
        </div>
        <Pencil size={16} className="text-muted-foreground shrink-0" />
      </button>


      <Button className="w-full gap-2 mb-4" onClick={createPage} disabled={creating}>
        {creating ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Créer une nouvelle page
      </Button>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement…</p>
      ) : pages.length === 0 ? (
        <p className="text-muted-foreground text-center py-10 text-sm">Aucune page personnalisée pour le moment.</p>
      ) : (
        <div className="space-y-3">
          {pages.map((page) => (
            <div key={page.id} className="p-4 rounded-xl bg-card card-neon-border space-y-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground truncate">{page.title}</p>
                  <p className="text-[11px] text-muted-foreground truncate">/p/{page.slug} · {page.blocks.length} bloc(s)</p>
                </div>
                <span className={`text-[10px] px-2 py-1 rounded-full shrink-0 ${page.is_published ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>
                  {page.is_published ? "Publiée" : "Brouillon"}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="flex-1 gap-1.5" onClick={() => { setEditing(page); scrollToPageTop(); }}>
                  <Pencil size={14} /> Modifier
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => togglePublish(page)}>
                  {page.is_published ? <EyeOff size={14} /> : <Eye size={14} />}
                </Button>
                {page.is_published && (
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => window.open(`/p/${page.slug}`, "_blank")}>
                    <ExternalLink size={14} />
                  </Button>
                )}
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => duplicatePage(page.id)}>
                  <Copy size={14} />
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5 text-destructive" onClick={() => deletePage(page.id)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ScrollToTopButton />
    </div>
  );
};


/** Sélecteur de catégories (bloc Catégories + sections produits). */
export const CategorySelector = ({
  selected,
  onChange,
  label = "Catégories affichées",
  disabled = false,
}: { selected: string[]; onChange: (v: string[]) => void; label?: string; disabled?: boolean }) => {
  const { categories } = useShopData();
  const all = selected.length === 0;
  const sorted = categories.slice().sort((a, b) => a.sort_order - b.sort_order);

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  return (
    <div className={`space-y-2 pt-2 border-t border-border/50 ${disabled ? "opacity-50 pointer-events-none" : ""}`}>
      <Label className="text-[11px]">{label}</Label>
      <div className="flex gap-2">
        <Button size="sm" variant={all ? "default" : "outline"} onClick={() => onChange([])}>
          Toutes
        </Button>
        <Button
          size="sm"
          variant={!all ? "default" : "outline"}
          onClick={() => { if (all && sorted[0]) onChange([sorted[0].id]); }}
        >
          Sélection
        </Button>
      </div>
      {!all && (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-border/50 divide-y divide-border/40">
          {sorted.length === 0 && (
            <p className="text-[11px] text-muted-foreground p-2">Aucune catégorie disponible.</p>
          )}
          {sorted.map((cat) => (
            <label key={cat.id} className="flex items-center gap-2 p-2 text-xs cursor-pointer hover:bg-muted/40">
              <input
                type="checkbox"
                className="accent-primary"
                checked={selected.includes(cat.id)}
                onChange={() => toggle(cat.id)}
              />
              <span className="truncate">{cat.name}</span>
            </label>
          ))}
        </div>
      )}
      <p className="text-[10px] text-muted-foreground">
        {disabled
          ? "Ignoré : une sélection manuelle de produits est active."
          : all ? "Toutes les catégories seront affichées." : `${selected.length} catégorie(s) sélectionnée(s).`}
      </p>
    </div>
  );
};

/** Sélection manuelle de produits (recherche, ajout, retrait, ordre). */
export const ProductSelector = ({ selected, onChange }: { selected: string[]; onChange: (v: string[]) => void }) => {
  const { products } = useShopData();
  const [search, setSearch] = useState("");

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.is_active !== false && !selected.includes(p.id) && p.name.toLowerCase().includes(q))
      .slice(0, 20);
  }, [products, search, selected]);

  const move = (index: number, dir: -1 | 1) => {
    const next = [...selected];
    const t = index + dir;
    if (t < 0 || t >= next.length) return;
    [next[index], next[t]] = [next[t], next[index]];
    onChange(next);
  };

  return (
    <div className="space-y-2 pt-2 border-t border-border/50">
      <Label className="text-[11px]">Produits spécifiques (prioritaire)</Label>
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Rechercher un produit…"
        className="h-8 text-xs"
      />
      {search.trim() && (
        <div className="max-h-40 overflow-y-auto rounded-lg border border-border/50 divide-y divide-border/40">
          {results.length === 0 ? (
            <p className="text-[11px] text-muted-foreground p-2">Aucun produit trouvé.</p>
          ) : (
            results.map((p) => (
              <button
                key={p.id}
                onClick={() => { onChange([...selected, p.id]); setSearch(""); }}
                className="w-full flex items-center gap-2 p-2 text-xs text-left hover:bg-muted/40"
              >
                <Plus size={12} className="text-primary shrink-0" />
                <span className="truncate">{p.name}</span>
              </button>
            ))
          )}
        </div>
      )}
      {selected.length > 0 && (
        <div className="rounded-lg border border-border/50 divide-y divide-border/40">
          {selected.map((id, i) => (
            <div key={id} className="flex items-center gap-2 p-2 text-xs">
              <span className="text-muted-foreground w-4 shrink-0">{i + 1}</span>
              <span className="truncate flex-1">{byId.get(id)?.name ?? "Produit introuvable"}</span>
              <Button size="icon" variant="ghost" className="h-6 w-6" disabled={i === 0} onClick={() => move(i, -1)}>
                <ChevronUp size={12} />
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6" disabled={i === selected.length - 1} onClick={() => move(i, 1)}>
                <ChevronDown size={12} />
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive"
                onClick={() => onChange(selected.filter((x) => x !== id))}>
                <Trash2 size={12} />
              </Button>
            </div>
          ))}
        </div>
      )}
      <p className="text-[10px] text-muted-foreground">
        {selected.length === 0
          ? "Aucun produit sélectionné : la section reste automatique."
          : `${selected.length} produit(s) affiché(s) dans cet ordre.`}
      </p>
    </div>
  );
};



export const PageBlockRenderer = ({ block, preview }: { block: PageBlock; preview?: boolean }) => {
  if (block.type === "nav_bar") return <PageNavBar menuId={block.url} preview={preview} />;
  if (block.type === "hero_banner") return <div className="-mx-4 sm:-mx-4"><HeroBanner /></div>;
  if (block.type === "announcements") return (
    <div className="-mx-4 sm:-mx-4">
      <PageAnnouncements items={block.announcements ?? []} bgColor={block.bgColor} textColor={block.textColor} />
    </div>
  );
  const alignClass = block.align === "center" ? "text-center" : block.align === "right" ? "text-right" : "text-left";

  if (isSectionBlock(block.type)) {
    return (
      <PageHomeSection
        sectionId={block.type as HomeSectionId}
        limit={Math.max(1, Math.min(50, block.size || 12))}
        categoryIds={block.items ?? []}
        productIds={block.productIds ?? []}
      />
    );
  }
  if (block.type === "divider") return <hr className="border-border/60" />;

  if (block.type === "spacer") return <div style={{ height: block.size }} />;
  if (block.type === "heading") {
    const Tag = (block.level === 1 ? "h1" : block.level === 2 ? "h2" : "h3") as any;
    const size = block.level === 1 ? "text-2xl neon-text" : block.level === 2 ? "text-xl" : "text-base";
    return <Tag className={`font-display font-bold text-foreground ${size} ${alignClass}`}>{block.text}</Tag>;
  }
  if (block.type === "text") {
    return (
      <div className={`text-sm text-muted-foreground leading-relaxed ${alignClass}`}
        dangerouslySetInnerHTML={{ __html: markdownUser(block.text || "") }} />
    );
  }
  if (block.type === "image") {
    const imgs = block.images && block.images.length > 0 ? block.images : (block.url ? [block.url] : []);
    if (imgs.length === 0) return null;
    return <PageImageGallery images={imgs} alt={block.text || ""} align={block.align} />;
  }
  if (block.type === "button") {
    const btns = (block.buttons && block.buttons.length > 0
      ? block.buttons
      : [{ label: block.text, url: block.url }])
      // SECURITY: bloque javascript:/data: et autres schémas dangereux
      .map((b) => ({ ...b, url: safePageUrl(resolvePageLink(b.url)) }))
      .filter((b) => b.url);
    if (btns.length === 0) return null;
    const justify = block.align === "center" ? "justify-center" : block.align === "right" ? "justify-end" : "justify-start";
    return (
      <div className={`flex flex-wrap items-center gap-2 ${justify}`}>
        {btns.map((b, i) => {
          const external = /^https?:\/\//i.test(b.url);
          return (
            <a key={i} href={b.url} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity">
              {b.label || "Ouvrir"}
            </a>
          );
        })}
      </div>
    );
  }

  return null;
};

export default AdminPageBuilder;
