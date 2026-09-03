import { useEffect, useState } from "react";
import {
  ArrowLeft, Plus, Trash2, Save, Copy, Pencil, Loader2, Check, LayoutPanelTop,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { scrollToPageTop } from "@/lib/scroll";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import {
  NAV_ICON_NAMES, getNavIcon, normalizeNavItems, DEFAULT_NAV_ITEMS,
  type NavItem, type NavMenu, type NavItemKind,
} from "@/lib/navIcons";
import { adminPagesInvoke } from "@/lib/pages/pages-admin-client";

interface Props {
  onBack: () => void;
  onEditorActive?: (active: boolean) => void;
}

const KIND_LABEL: Record<NavItemKind, string> = {
  tab: "Onglet accueil",
  route: "Page du site",
  url: "Lien externe",
};

const TAB_TARGETS = [
  { value: "menu", label: "Accueil (produits)" },
  { value: "reviews", label: "Avis" },
  { value: "contact", label: "Profil" },
];

const AdminNavMenus = ({ onBack, onEditorActive }: Props) => {
  const [menus, setMenus] = useState<NavMenu[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<NavMenu | null>(null);

  const sessionToken = () => localStorage.getItem("plugs_market_token");

  const call = async (action: string, payload: Record<string, unknown> = {}) => {
    const { data, error } = await adminPagesInvoke({
      body: { action, session_token: sessionToken(), ...payload },
    });
    if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
    return data;
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await call("list_nav_menus");
      setMenus((data.menus || []).map((m: any) => ({ ...m, items: normalizeNavItems(m.items) })));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => { onEditorActive?.(!!editing); return () => onEditorActive?.(false); }, [editing]);

  const createMenu = async () => {
    setCreating(true);
    try {
      const data = await call("create_nav_menu", { name: "Nouveau menu", items: DEFAULT_NAV_ITEMS });
      const menu = { ...data.menu, items: normalizeNavItems(data.menu.items) };
      setMenus((m) => [...m, menu]);
      setEditing(menu);
      scrollToPageTop();
    } catch (e) { toast.error((e as Error).message); } finally { setCreating(false); }
  };

  const saveMenu = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const data = await call("update_nav_menu", { id: editing.id, name: editing.name, items: editing.items });
      const menu = { ...data.menu, items: normalizeNavItems(data.menu.items) };
      setMenus((prev) => prev.map((m) => (m.id === menu.id ? menu : m)));
      toast.success("Menu enregistré");
      setEditing(null);
      scrollToPageTop();
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  };

  const duplicateMenu = async (id: string) => {
    try {
      const data = await call("duplicate_nav_menu", { id });
      setMenus((m) => [...m, { ...data.menu, items: normalizeNavItems(data.menu.items) }]);
      toast.success("Menu dupliqué");
    } catch (e) { toast.error((e as Error).message); }
  };

  const deleteMenu = async (id: string) => {
    if (!confirm("Supprimer définitivement ce menu ?")) return;
    try {
      await call("delete_nav_menu", { id });
      setMenus((m) => m.filter((x) => x.id !== id));
      toast.success("Menu supprimé");
    } catch (e) { toast.error((e as Error).message); }
  };

  const setDefault = async (id: string) => {
    try {
      await call("set_default_nav_menu", { id });
      setMenus((m) => m.map((x) => ({ ...x, is_default: x.id === id })));
      toast.success("Menu défini par défaut");
    } catch (e) { toast.error((e as Error).message); }
  };

  const patchItem = (id: string, patch: Partial<NavItem>) =>
    setEditing((e) => (e ? { ...e, items: e.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) } : e));

  const moveItem = (index: number, dir: -1 | 1) =>
    setEditing((e) => {
      if (!e) return e;
      const next = [...e.items];
      const t = index + dir;
      if (t < 0 || t >= next.length) return e;
      [next[index], next[t]] = [next[t], next[index]];
      return { ...e, items: next };
    });

  const addItem = () =>
    setEditing((e) => {
      if (!e) return e;
      if (e.items.length >= 8) { toast.error("8 boutons maximum"); return e; }
      const item: NavItem = {
        id: crypto.randomUUID?.() ?? String(Math.random()),
        label: "Nouveau",
        icon: "Circle",
        kind: "route",
        target: "/",
      };
      return { ...e, items: [...e.items, item] };
    });

  // ---------------- Editor ----------------
  if (editing) {
    return (
      <div className="fixed inset-0 z-50 bg-background overflow-y-auto">
        <div className="sticky top-0 z-10 bg-background/95 app-safe-top backdrop-blur-sm border-b border-border">
          <div className="px-4 py-3 max-w-2xl mx-auto flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => setEditing(null)} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <div className="min-w-0 flex-1">
              <p className="font-display font-bold text-foreground truncate">{editing.name || "Nav Menu"}</p>
              <p className="text-[11px] text-muted-foreground truncate">{editing.items.length} bouton(s)</p>
            </div>
            {editing.is_default && (
              <span className="text-[10px] px-2 py-1 rounded-full bg-primary/15 text-primary shrink-0">Par défaut</span>
            )}
          </div>
        </div>

        <div className="px-4 py-6 pb-44 max-w-2xl mx-auto space-y-5">
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-2">
            <Label>Nom du menu</Label>
            <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          </div>

          {/* Aperçu */}
          <div className="p-4 rounded-xl bg-card card-neon-border">
            <p className="text-xs text-muted-foreground mb-3">Aperçu</p>
            <div className="max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow p-0.5">
              <div className="flex items-stretch h-11 overflow-hidden rounded-full">
                {editing.items.map((it, i) => {
                  const Icon = getNavIcon(it.icon);
                  return (
                    <div key={it.id}
                      className={`flex-1 flex items-center justify-center text-muted-foreground ${
                        i === 0 ? "rounded-l-full" : i === editing.items.length - 1 ? "rounded-r-full" : ""
                      }`}>
                      <Icon size={20} />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">Boutons</h3>
            {editing.items.map((item, i) => {
              const Icon = getNavIcon(item.icon);
              return (
                <div key={item.id} className="p-3 rounded-xl bg-card card-neon-border space-y-3">
                  <div className="flex items-center gap-2">
                    <Icon size={16} className="text-primary shrink-0" />
                    <span className="text-xs font-semibold text-foreground flex-1 truncate">{item.label || "Sans nom"}</span>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveItem(i, -1)} disabled={i === 0}>↑</Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveItem(i, 1)} disabled={i === editing.items.length - 1}>↓</Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                      onClick={() => setEditing({ ...editing, items: editing.items.filter((x) => x.id !== item.id) })}>
                      <Trash2 size={14} />
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px]">Libellé</Label>
                    <Input value={item.label} onChange={(e) => patchItem(item.id, { label: e.target.value })} />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px]">Icône</Label>
                    <div className="grid grid-cols-8 gap-1.5 max-h-32 overflow-y-auto p-1 rounded-lg border border-border">
                      {NAV_ICON_NAMES.map((name) => {
                        const I = getNavIcon(name);
                        const active = item.icon === name;
                        return (
                          <button key={name} type="button" onClick={() => patchItem(item.id, { icon: name })}
                            className={`aspect-square rounded-md flex items-center justify-center transition-colors ${
                              active ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-primary/10"
                            }`}>
                            <I size={16} />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px]">Type de lien</Label>
                    <div className="flex gap-2 flex-wrap">
                      {(Object.keys(KIND_LABEL) as NavItemKind[]).map((k) => (
                        <Button key={k} size="sm" variant={item.kind === k ? "default" : "outline"}
                          onClick={() => patchItem(item.id, { kind: k, target: k === "tab" ? "menu" : "" })}>
                          {KIND_LABEL[k]}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px]">Destination</Label>
                    {item.kind === "tab" ? (
                      <div className="flex gap-2 flex-wrap">
                        {TAB_TARGETS.map((t) => (
                          <Button key={t.value} size="sm" variant={item.target === t.value ? "default" : "outline"}
                            onClick={() => patchItem(item.id, { target: t.value })}>
                            {t.label}
                          </Button>
                        ))}
                      </div>
                    ) : (
                      <Input value={item.target} onChange={(e) => patchItem(item.id, { target: e.target.value })}
                        placeholder={item.kind === "url" ? "https://…" : "/chat, /infos, /p/ma-page…"} />
                    )}
                  </div>
                </div>
              );
            })}

            <Button variant="outline" className="w-full gap-2" onClick={addItem}>
              <Plus size={16} /> Ajouter un bouton
            </Button>
          </div>
        </div>

        <div className="fixed bottom-0 inset-x-0 z-20 bg-background/95 backdrop-blur-sm border-t border-border">
          <div className="px-4 py-3 mb-[30px] max-w-2xl mx-auto flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setEditing(null)} disabled={saving}>Annuler</Button>
            <Button className="flex-1 gap-2" onClick={saveMenu} disabled={saving}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Enregistrer
            </Button>
          </div>
        </div>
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
        <LayoutPanelTop className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Nav Menu</h2>
      </div>

      <p className="text-xs text-muted-foreground mb-4">
        Configurez la barre de navigation du site : icônes, liens et ordre des boutons. Le menu défini par défaut
        s'applique à toutes les pages utilisateur.
      </p>

      <Button className="w-full gap-2 mb-4" onClick={createMenu} disabled={creating}>
        {creating ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Créer un nouveau menu
      </Button>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement…</p>
      ) : menus.length === 0 ? (
        <p className="text-muted-foreground text-center py-10 text-sm">Aucun menu pour le moment.</p>
      ) : (
        <div className="space-y-3">
          {menus.map((menu) => (
            <div key={menu.id} className="p-4 rounded-xl bg-card card-neon-border space-y-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground truncate">{menu.name}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{menu.items.length} bouton(s)</p>
                </div>
                {menu.is_default && (
                  <span className="text-[10px] px-2 py-1 rounded-full bg-primary/15 text-primary shrink-0">Par défaut</span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {menu.items.map((it) => {
                  const I = getNavIcon(it.icon);
                  return (
                    <div key={it.id} className="w-8 h-8 rounded-lg bg-muted/40 flex items-center justify-center text-muted-foreground">
                      <I size={15} />
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="flex-1 gap-1.5" onClick={() => { setEditing(menu); scrollToPageTop(); }}>
                  <Pencil size={14} /> Modifier
                </Button>
                {!menu.is_default && (
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setDefault(menu.id)} title="Définir par défaut">
                    <Check size={14} />
                  </Button>
                )}
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => duplicateMenu(menu.id)}>
                  <Copy size={14} />
                </Button>
                {!menu.is_default && (
                  <Button size="sm" variant="outline" className="gap-1.5 text-destructive" onClick={() => deleteMenu(menu.id)}>
                    <Trash2 size={14} />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <ScrollToTopButton />
    </div>
  );
};

export default AdminNavMenus;
