import { useEffect, useMemo, useState } from "react";
import { adminWebsiteInvoke } from "@/lib/website/website-admin-client";
import { Save, Loader2, RotateCcw, Palette, Plus, Copy, Trash2, Pencil, Check, X, Star, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { applyTheme } from "@/hooks/useThemeSettings";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface ThemeColors {
  background: string;
  foreground: string;
  primary_color: string;
  primary_foreground: string;
  secondary: string;
  accent: string;
  muted: string;
  muted_foreground: string;
  border: string;
  glow_violet: string;
  glow_blue: string;
  gradient_from: string;
  gradient_to: string;
  card: string;
  card_foreground: string;
  popover: string;
  popover_foreground: string;
  destructive: string;
  destructive_foreground: string;
}

interface Palette extends ThemeColors {
  id: string;
  name: string;
  is_default: boolean;
  is_builtin: boolean;
}

const DEFAULT_COLORS: ThemeColors = {
  background: "210 25% 8%",
  foreground: "0 0% 95%",
  primary_color: "265 85% 65%",
  primary_foreground: "0 0% 100%",
  secondary: "210 20% 16%",
  accent: "280 70% 60%",
  muted: "210 15% 20%",
  muted_foreground: "210 10% 55%",
  border: "265 30% 22%",
  glow_violet: "265 90% 70%",
  glow_blue: "220 85% 60%",
  gradient_from: "265 85% 65%",
  gradient_to: "220 85% 60%",
  card: "210 20% 12%",
  card_foreground: "0 0% 95%",
  popover: "210 20% 12%",
  popover_foreground: "0 0% 95%",
  destructive: "0 84% 60%",
  destructive_foreground: "0 0% 98%",
};

const FIELDS: { key: keyof ThemeColors; label: string }[] = [
  { key: "background", label: "Fond" },
  { key: "foreground", label: "Texte principal" },
  { key: "primary_color", label: "Couleur principale" },
  { key: "primary_foreground", label: "Texte sur principale" },
  { key: "secondary", label: "Secondaire" },
  { key: "accent", label: "Accent" },
  { key: "muted", label: "Atténué" },
  { key: "muted_foreground", label: "Texte atténué" },
  { key: "border", label: "Bordures" },
  { key: "card", label: "Fond des cartes" },
  { key: "card_foreground", label: "Texte des cartes" },
  { key: "popover", label: "Fond des menus déroulants" },
  { key: "popover_foreground", label: "Texte des menus déroulants" },
  { key: "destructive", label: "Alerte / Danger" },
  { key: "destructive_foreground", label: "Texte sur Alerte" },
  { key: "glow_violet", label: "Lueur violette" },
  { key: "glow_blue", label: "Lueur bleue" },
  { key: "gradient_from", label: "Dégradé titres (début)" },
  { key: "gradient_to", label: "Dégradé titres (fin)" },
];


const hslToHex = (hsl: string): string => {
  const m = hsl.trim().match(/^(\d+)\s+(\d+)%\s+(\d+)%$/);
  if (!m) return "#000000";
  const h = parseInt(m[1]) / 360, s = parseInt(m[2]) / 100, l = parseInt(m[3]) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

const hexToHsl = (hex: string): string => {
  const m = hex.replace("#", "").match(/.{2}/g);
  if (!m) return "0 0% 0%";
  const r = parseInt(m[0], 16) / 255, g = parseInt(m[1], 16) / 255, b = parseInt(m[2], 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
};

const pickColors = (p: Palette): ThemeColors => ({
  background: p.background, foreground: p.foreground,
  primary_color: p.primary_color, primary_foreground: p.primary_foreground,
  secondary: p.secondary, accent: p.accent, muted: p.muted,
  muted_foreground: p.muted_foreground, border: p.border,
  glow_violet: p.glow_violet, glow_blue: p.glow_blue,
  gradient_from: p.gradient_from, gradient_to: p.gradient_to,
  card: p.card, card_foreground: p.card_foreground,
  popover: p.popover, popover_foreground: p.popover_foreground,
  destructive: p.destructive, destructive_foreground: p.destructive_foreground,
});


const AdminTheme = ({ onEditorActive }: { onEditorActive?: (active: boolean) => void }) => {
  const [palettes, setPalettes] = useState<Palette[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingColors, setEditingColors] = useState<ThemeColors>(DEFAULT_COLORS);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  useEffect(() => {
    onEditorActive?.(editorOpen);
    return () => onEditorActive?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorOpen]);


  const sessionToken = localStorage.getItem("plugs_market_token");

  const selected = useMemo(() => palettes.find((p) => p.id === selectedId) || null, [palettes, selectedId]);
  const defaultPalette = useMemo(() => palettes.find((p) => p.is_default) || null, [palettes]);

  const load = async (preserveSelection = false) => {
    const { data } = await adminWebsiteInvoke({ body: { action: "list_palettes" } });
    if (data?.success) {
      const list: Palette[] = data.palettes || [];
      setPalettes(list);
      setSelectedId((prev) => {
        if (preserveSelection && prev && list.some((p) => p.id === prev)) return prev;
        const def = list.find((p) => p.is_default) || list[0] || null;
        return def?.id || null;
      });
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (selected) {
      const c = pickColors(selected);
      setEditingColors(c);
      applyTheme(c as any);
    }
  }, [selected?.id]);

  // Restaure la palette par défaut à la sortie sans sauvegarde
  useEffect(() => {
    return () => {
      if (defaultPalette) applyTheme(pickColors(defaultPalette) as any);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const invoke = async (action: string, body: Record<string, any> = {}) => {
    if (!sessionToken) { toast.error("Non authentifié"); return null; }
    const { data, error } = await adminWebsiteInvoke({
      body: { action, session_token: sessionToken, ...body },
    });
    if (error || !data?.success) {
      toast.error(data?.error || error?.message || "Erreur");
      return null;
    }
    return data;
  };

  const updateField = (k: keyof ThemeColors, v: string) => {
    const next = { ...editingColors, [k]: v };
    setEditingColors(next);
    applyTheme(next as any);
  };

  const isDirty = useMemo(() => {
    if (!selected) return false;
    return FIELDS.some(({ key }) => editingColors[key] !== selected[key]);
  }, [editingColors, selected]);

  const saveColors = async () => {
    if (!selected) return;
    setSaving(true);
    const res = await invoke("update_palette", { id: selected.id, colors: editingColors });
    setSaving(false);
    if (res) {
      toast.success("Palette sauvegardée ✓");
      if (selected.is_default) {
        try { localStorage.setItem("theme_settings_cache", JSON.stringify(editingColors)); } catch {}
      }
      await load(true);
      setEditorOpen(false);
    }
  };

  const resetEdits = () => {
    if (!selected) return;
    const c = pickColors(selected);
    setEditingColors(c);
    applyTheme(c as any);
  };

  const openEditor = (id: string) => {
    setSelectedId(id);
    const p = palettes.find((x) => x.id === id);
    if (p) { const c = pickColors(p); setEditingColors(c); applyTheme(c as any); }
    setEditorOpen(true);
    window.scrollTo({ top: 0 });
  };

  const closeEditor = () => {
    resetEdits();
    setEditorOpen(false);
    if (defaultPalette) applyTheme(pickColors(defaultPalette) as any);
    window.scrollTo({ top: 0 });
  };


  const setAsDefault = async (id: string) => {
    setBusy(id);
    const res = await invoke("set_default_palette", { id });
    setBusy(null);
    if (res) {
      toast.success("Palette par défaut mise à jour ✓");
      const target = palettes.find((p) => p.id === id);
      if (target) {
        try { localStorage.setItem("theme_settings_cache", JSON.stringify(pickColors(target))); } catch {}
      }
      await load(true);
    }
  };

  const duplicate = async (id: string) => {
    setBusy(id);
    const res = await invoke("duplicate_palette", { id });
    setBusy(null);
    if (res?.palette) {
      toast.success("Palette dupliquée ✓");
      await load();
      setSelectedId(res.palette.id);
    }
  };

  const startRename = (p: Palette) => {
    setRenamingId(p.id);
    setRenameValue(p.name);
  };

  const commitRename = async () => {
    if (!renamingId) return;
    const name = renameValue.trim();
    if (!name) { setRenamingId(null); return; }
    const original = palettes.find((p) => p.id === renamingId);
    if (original && name === original.name) { setRenamingId(null); return; }
    setBusy(renamingId);
    const res = await invoke("update_palette", { id: renamingId, name });
    setBusy(null);
    if (res) {
      toast.success("Nom mis à jour ✓");
      setRenamingId(null);
      await load(true);
    }
  };

  const doDelete = async (id: string) => {
    setBusy(id);
    const res = await invoke("delete_palette", { id });
    setBusy(null);
    setConfirmDeleteId(null);
    if (res) {
      toast.success("Palette supprimée");
      await load();
    }
  };

  const createNew = async () => {
    const name = newName.trim();
    if (!name) { toast.error("Nom requis"); return; }
    setBusy("__new__");
    const res = await invoke("create_palette", { name, colors: editingColors });
    setBusy(null);
    if (res?.palette) {
      toast.success("Palette créée ✓");
      setCreating(false);
      setNewName("");
      await load();
      setSelectedId(res.palette.id);
    }
  };

  if (loading) return <div className="text-center py-10 text-muted-foreground">Chargement…</div>;

  const toDelete = confirmDeleteId ? palettes.find((p) => p.id === confirmDeleteId) : null;

  // ---- Page conteneur : éditeur de palette ----
  if (editorOpen && selected) {
    return (
      <div className="fixed inset-0 z-[70] bg-background overflow-y-auto">
        <div className="sticky top-0 z-10 app-safe-top flex items-center gap-3 px-4 py-3 bg-background/95 backdrop-blur-sm border-b border-border">
          <Button size="sm" variant="ghost" className="h-9 w-9 p-0 shrink-0" onClick={closeEditor} aria-label="Retour">
            <ArrowLeft size={18} />
          </Button>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold truncate">Personnalisation — {selected.name}</h3>
            <p className="text-[10px] text-muted-foreground">Aperçu en direct dans tout le panel</p>
          </div>
          {isDirty && (
            <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-sm bg-amber-500/20 text-amber-500 ring-1 ring-amber-500/40 shrink-0">
              Non sauvegardé
            </span>
          )}
        </div>

        <div className="px-4 py-4 space-y-3 pb-40 max-w-2xl mx-auto">
          {FIELDS.map(({ key, label }) => (
            <div key={key} className="flex items-center gap-3">
              <input
                type="color"
                value={hslToHex(editingColors[key])}
                onChange={(e) => updateField(key, hexToHsl(e.target.value))}
                className="w-10 h-10 rounded-sm border border-border bg-transparent cursor-pointer shrink-0"
                aria-label={label}
              />
              <div className="flex-1 min-w-0">
                <Label className="text-[11px] text-muted-foreground">{label}</Label>
                <Input
                  value={editingColors[key]}
                  onChange={(e) => updateField(key, e.target.value)}
                  className="h-8 text-xs font-mono"
                  placeholder="265 85% 65%"
                />
              </div>
            </div>
          ))}
          <p className="text-[10px] text-muted-foreground">Format HSL : <code>H S% L%</code> (ex: <code>265 85% 65%</code>)</p>
        </div>

        <div className="fixed bottom-0 left-0 right-0 z-[80] flex gap-2 px-4 pt-4 pb-4 bg-background border-t border-primary/20 shadow-[0_-16px_48px_rgba(0,0,0,0.6)]">
          <Button onClick={saveColors} disabled={saving || !isDirty} className="flex-1 gap-2">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Sauvegarder
          </Button>
          <Button onClick={closeEditor} variant="outline" className="gap-2">
            <RotateCcw size={16} /> Annuler
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-4">
      {/* Résumé thème par défaut */}
      {defaultPalette && (
        <div
          className="p-4 rounded-xl card-neon-border neon-glow relative overflow-hidden"
          style={{ background: `linear-gradient(135deg, hsl(${defaultPalette.gradient_from} / 0.18), hsl(${defaultPalette.gradient_to} / 0.10))` }}
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/15 ring-1 ring-primary/30">
              <Star size={18} className="text-primary fill-primary/40" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Thème actif pour tous les membres</p>
              <p className="text-base font-semibold neon-text truncate">{defaultPalette.name}</p>
            </div>
            <div className="flex gap-1 shrink-0">
              {(["primary_color","accent","gradient_to","background"] as const).map((k) => (
                <span key={k} className="w-6 h-6 rounded-sm ring-1 ring-border" style={{ background: `hsl(${defaultPalette[k]})` }} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Liste des palettes */}
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Palette size={16} className="text-primary" /> Mes palettes ({palettes.length})
          </h3>
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1"
            onClick={() => { setCreating(true); setNewName(""); }}
          >
            <Plus size={14} /> Nouvelle
          </Button>
        </div>

        {creating && (
          <div className="p-3 rounded-lg border border-primary/40 bg-primary/5 space-y-2">
            <Label className="text-xs">Nom de la nouvelle palette</Label>
            <div className="flex gap-2">
              <Input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ma palette personnalisée"
                className="h-9 text-sm"
                onKeyDown={(e) => { if (e.key === "Enter") createNew(); if (e.key === "Escape") setCreating(false); }}
                maxLength={60}
              />
              <Button size="sm" onClick={createNew} disabled={busy === "__new__"} className="h-9">
                {busy === "__new__" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setCreating(false)} className="h-9">
                <X size={14} />
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Les couleurs actuellement éditées seront copiées dans la nouvelle palette.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2">
          {palettes.map((p) => {
            const isSel = p.id === selectedId;
            const isRenaming = renamingId === p.id;
            return (
              <div
                key={p.id}
                className={`p-3 rounded-lg border transition ${isSel ? "border-primary/70 bg-primary/5 ring-1 ring-primary/40" : "border-border hover:border-primary/40"}`}
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openEditor(p.id)}
                    className="flex gap-1 shrink-0"
                    aria-label={`Modifier ${p.name}`}
                  >
                    <span className="w-5 h-5 rounded-sm ring-1 ring-border" style={{ background: `hsl(${p.primary_color})` }} />
                    <span className="w-5 h-5 rounded-sm ring-1 ring-border" style={{ background: `hsl(${p.accent})` }} />
                    <span className="w-5 h-5 rounded-sm ring-1 ring-border" style={{ background: `hsl(${p.background})` }} />
                  </button>

                  <div className="flex-1 min-w-0" onClick={() => !isRenaming && openEditor(p.id)}>
                    {isRenaming ? (
                      <div className="flex gap-1">
                        <Input
                          autoFocus
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenamingId(null); }}
                          className="h-7 text-xs"
                          maxLength={60}
                        />
                        <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={commitRename} disabled={busy === p.id}>
                          {busy === p.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setRenamingId(null)}>
                          <X size={12} />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap cursor-pointer">
                        <p className="text-sm font-medium truncate">{p.name}</p>
                        {p.is_default && (
                          <span className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded-sm bg-primary/20 text-primary ring-1 ring-primary/40">
                            Défaut
                          </span>
                        )}
                        {p.is_builtin && (
                          <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-muted text-muted-foreground">
                            Intégrée
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {!isRenaming && (
                    <div className="flex items-center gap-1 shrink-0">
                      {!p.is_default && (
                        <Button
                          size="sm" variant="ghost" className="h-7 w-7 p-0"
                          onClick={() => setAsDefault(p.id)}
                          disabled={busy === p.id}
                          title="Définir comme défaut"
                        >
                          <Star size={13} />
                        </Button>
                      )}
                      <Button
                        size="sm" variant="ghost" className="h-7 w-7 p-0"
                        onClick={() => startRename(p)}
                        title="Renommer"
                      >
                        <Pencil size={13} />
                      </Button>
                      <Button
                        size="sm" variant="ghost" className="h-7 w-7 p-0"
                        onClick={() => duplicate(p.id)}
                        disabled={busy === p.id}
                        title="Dupliquer"
                      >
                        <Copy size={13} />
                      </Button>
                      {!p.is_default && (
                        <Button
                          size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                          onClick={() => setConfirmDeleteId(p.id)}
                          title="Supprimer"
                        >
                          <Trash2 size={13} />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground text-center">
        Touchez une palette pour ouvrir l'éditeur de couleurs.
      </p>


      <AlertDialog open={!!confirmDeleteId} onOpenChange={(o) => !o && setConfirmDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer cette palette ?</AlertDialogTitle>
            <AlertDialogDescription>
              La palette <b>{toDelete?.name}</b> sera définitivement supprimée. Cette action est irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => toDelete && doDelete(toDelete.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminTheme;
