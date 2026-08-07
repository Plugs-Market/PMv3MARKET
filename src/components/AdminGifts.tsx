import { useEffect, useState, useCallback } from "react";
import { ArrowLeft, Gift, Loader2, Plus, Search, Trash2, Power, PowerOff, Settings, Coins, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type GiftItem = {
  id: string;
  product_id: string;
  variant_id: string | null;
  points_cost: number;
  is_active: boolean;
  product: { id: string; name: string; image_url: string | null; price: number } | null;
  variant: { id: string; label: string; price: number; promo_price: number | null } | null;
};

type ProductSearchResult = {
  id: string;
  name: string;
  image_url: string | null;
  price: number;
  variants: { id: string; label: string; price: number; promo_price: number | null }[];
};

const AdminGifts = ({ onBack }: { onBack: () => void }) => {
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  const [showConfigDialog, setShowConfigDialog] = useState(false);
  const [editing, setEditing] = useState<GiftItem | null>(null);


  const call = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("gifts", {
      body: { action, session_token: token, ...extra },
    });
    if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
    return data;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const d = await call("admin_list");
      setGifts(d.gifts || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [call]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleDelete = async (id: string) => {
    if (!confirm("Supprimer ce cadeau ?")) return;
    try {
      await call("admin_delete", { id });
      toast.success("Cadeau supprimé");
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const handleToggle = async (g: GiftItem) => {
    try {
      await call("admin_upsert", {
        id: g.id,
        product_id: g.product_id,
        variant_id: g.variant_id,
        points_cost: g.points_cost,
        is_active: !g.is_active,
      });
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  return (
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Gift className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text flex-1">Gifts</h2>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setShowConfigDialog(true)}
            title="Configurer les récompenses en points"
            className="h-9 w-9"
          >
            <Coins size={16} />
          </Button>
          <Button
            onClick={() => { setEditing(null); setShowDialog(true); }}
            size="icon"
            title="Ajouter un cadeau"
            className="h-9 w-9"
          >
            <Plus size={16} />
          </Button>
        </div>
      }
    >

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : gifts.length === 0 ? (
        <p className="text-muted-foreground text-center py-12">Aucun cadeau configuré.</p>
      ) : (
        <div className="space-y-3">
          {gifts.map((g) => (
            <div key={g.id} className={`flex items-center gap-3 p-3 rounded-xl bg-card card-neon-border ${!g.is_active ? "opacity-60" : ""}`}>
              {g.product?.image_url ? (
                <img src={g.product.image_url} alt="" className="w-14 h-14 rounded-lg object-cover" />
              ) : (
                <div className="w-14 h-14 rounded-lg bg-muted" />
              )}
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-foreground truncate">{g.product?.name || "Produit supprimé"}</p>
                {g.variant && <p className="text-xs text-muted-foreground truncate">Variante : {g.variant.label}</p>}
                <p className="text-sm text-primary font-bold">{g.points_cost.toLocaleString("fr-FR")} pts</p>
              </div>
              <div className="flex flex-col gap-1">
                <button
                  onClick={() => { setEditing(g); setShowDialog(true); }}
                  className="text-xs text-primary hover:underline"
                >
                  Modifier
                </button>
                <div className="flex gap-1">
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleToggle(g)} title={g.is_active ? "Désactiver" : "Activer"}>
                    {g.is_active ? <Power size={14} className="text-green-400" /> : <PowerOff size={14} className="text-muted-foreground" />}
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleDelete(g.id)}>
                    <Trash2 size={14} className="text-destructive" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <GiftFormDialog
        open={showDialog}
        onOpenChange={setShowDialog}
        editing={editing}
        onSaved={() => { setShowDialog(false); refresh(); }}
        call={call}
      />
      <RewardsConfigDialog
        open={showConfigDialog}
        onOpenChange={setShowConfigDialog}
        call={call}
      />
    </AdminFixedPage>
  );
};

const RewardsConfigDialog = ({
  open,
  onOpenChange,
  call,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  call: (action: string, extra?: Record<string, unknown>) => Promise<any>;
}) => {
  type Tier = { min_total: number; points: number };
  type Rule = { rule_key: string; label: string; points: number; enabled: boolean; tiers: Tier[] };
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    call("admin_rewards_config_list")
      .then((d) =>
        setRules(
          (d.rules || []).map((r: any) => ({
            ...r,
            points: Number(r.points) || 0,
            tiers: Array.isArray(r.tiers)
              ? r.tiers.map((t: any) => ({
                  min_total: Number(t?.min_total) || 0,
                  points: Number(t?.points) || 0,
                }))
              : [],
          }))
        )
      )
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false));
  }, [open, call]);

  const updateRule = (idx: number, patch: Partial<Rule>) => {
    setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };
  const updateTier = (ridx: number, tidx: number, patch: Partial<Tier>) => {
    setRules((prev) =>
      prev.map((r, i) =>
        i === ridx ? { ...r, tiers: r.tiers.map((t, j) => (j === tidx ? { ...t, ...patch } : t)) } : r
      )
    );
  };
  const addTier = (ridx: number) => {
    setRules((prev) =>
      prev.map((r, i) => (i === ridx ? { ...r, tiers: [...r.tiers, { min_total: 0, points: 0 }] } : r))
    );
  };
  const removeTier = (ridx: number, tidx: number) => {
    setRules((prev) =>
      prev.map((r, i) => (i === ridx ? { ...r, tiers: r.tiers.filter((_, j) => j !== tidx) } : r))
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await call("admin_rewards_config_update", { rules });
      toast.success("Configuration sauvegardée");
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Coins size={18} className="text-primary" />Récompenses en points</DialogTitle>
          <DialogDescription>Configure les points offerts à l'utilisateur pour chaque action. Chaque récompense est récupérable une seule fois depuis son profil.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {loading ? (
            <div className="flex justify-center py-6"><Loader2 className="animate-spin text-primary" /></div>
          ) : rules.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">Aucune règle configurée.</p>
          ) : (
            rules.map((r, idx) => (
              <div key={r.rule_key} className="space-y-2 p-3 rounded-lg border border-border/40">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-sm font-semibold">{r.label}</Label>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() => updateRule(idx, { enabled: !r.enabled })}
                    title={r.enabled ? "Désactiver" : "Activer"}
                  >
                    {r.enabled ? <Power size={14} className="text-green-400" /> : <PowerOff size={14} className="text-muted-foreground" />}
                  </Button>
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground uppercase tracking-wide">
                    {r.rule_key === "order_completed" ? "Points par défaut (si aucun palier ne correspond)" : "Points offerts"}
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={r.points}
                    onChange={(e) => updateRule(idx, { points: Number(e.target.value) || 0 })}
                    placeholder="Points"
                  />
                </div>

                {r.rule_key === "order_completed" && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-[10px] text-muted-foreground uppercase tracking-wide">
                        Paliers par tranche d'achat
                      </Label>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        onClick={() => addTier(idx)}
                        title="Ajouter un palier"
                      >
                        <Plus size={14} />
                      </Button>
                    </div>
                    {r.tiers.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground italic">
                        Aucun palier. La valeur par défaut sera utilisée.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {r.tiers.map((t, tidx) => (
                          <div key={tidx} className="flex items-center gap-1.5">
                            <div className="flex-1">
                              <div className="relative">
                                <Input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={t.min_total}
                                  onChange={(e) => updateTier(idx, tidx, { min_total: Number(e.target.value) || 0 })}
                                  className="pl-9 h-9 text-sm"
                                  placeholder="Min"
                                />
                                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">≥ €</span>
                              </div>
                            </div>
                            <div className="flex-1">
                              <div className="relative">
                                <Input
                                  type="number"
                                  min={0}
                                  value={t.points}
                                  onChange={(e) => updateTier(idx, tidx, { points: Number(e.target.value) || 0 })}
                                  className="pr-10 h-9 text-sm"
                                  placeholder="Points"
                                />
                                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">pts</span>
                              </div>
                            </div>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 shrink-0"
                              onClick={() => removeTier(idx, tidx)}
                              title="Supprimer ce palier"
                            >
                              <X size={14} className="text-destructive" />
                            </Button>
                          </div>
                        ))}
                        <p className="text-[10px] text-muted-foreground">
                          Le palier le plus élevé atteint par le total de la commande sera appliqué.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
            <Button className="flex-1" onClick={handleSave} disabled={saving || loading}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : "Sauvegarder"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};


const GiftFormDialog = ({
  open,
  onOpenChange,
  editing,
  onSaved,
  call,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: GiftItem | null;
  onSaved: () => void;
  call: (action: string, extra?: Record<string, unknown>) => Promise<any>;
}) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProductSearchResult[]>([]);
  const [selected, setSelected] = useState<ProductSearchResult | null>(null);
  const [variantId, setVariantId] = useState<string>("__none__");
  const [points, setPoints] = useState<string>("");
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setPoints(String(editing.points_cost));
      setVariantId(editing.variant_id || "__none__");
      // load the selected product to allow variant editing
      (async () => {
        try {
          const d = await call("admin_search_products", { query: editing.product?.name || "" });
          const match = (d.products || []).find((p: ProductSearchResult) => p.id === editing.product_id);
          if (match) setSelected(match);
        } catch { /* ignore */ }
      })();
    } else {
      setQuery("");
      setResults([]);
      setSelected(null);
      setVariantId("__none__");
      setPoints("");
    }
  }, [open, editing, call]);

  const doSearch = async () => {
    setSearching(true);
    try {
      const d = await call("admin_search_products", { query });
      setResults(d.products || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSearching(false);
    }
  };

  const handleSave = async () => {
    if (!selected) { toast.error("Choisis un produit"); return; }
    const pts = Number(points);
    if (!Number.isFinite(pts) || pts < 0) { toast.error("Nombre de points invalide"); return; }
    setSaving(true);
    try {
      await call("admin_upsert", {
        id: editing?.id || null,
        product_id: selected.id,
        variant_id: variantId === "__none__" ? null : variantId,
        points_cost: Math.round(pts),
        is_active: editing?.is_active ?? true,
      });
      toast.success(editing ? "Cadeau mis à jour" : "Cadeau ajouté");
      onSaved();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Gift size={18} className="text-primary" />{editing ? "Modifier le cadeau" : "Ajouter un cadeau"}</DialogTitle>
          <DialogDescription>Sélectionne un produit (et une variante optionnelle) puis assigne un coût en points.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!editing && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Rechercher un produit</Label>
                <div className="flex gap-2">
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nom du produit" onKeyDown={(e) => { if (e.key === "Enter") doSearch(); }} />
                  <Button onClick={doSearch} variant="outline" size="icon" disabled={searching}>
                    {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                  </Button>
                </div>
              </div>

              {results.length > 0 && !selected && (
                <div className="max-h-64 overflow-y-auto space-y-1 border border-border/40 rounded-lg p-2">
                  {results.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => { setSelected(p); setVariantId("__none__"); }}
                      className="w-full flex items-center gap-2 p-2 rounded-md hover:bg-primary/10 text-left"
                    >
                      {p.image_url ? <img src={p.image_url} alt="" className="w-10 h-10 rounded-sm object-cover" /> : <div className="w-10 h-10 rounded-sm bg-muted" />}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{p.name}</p>
                        <p className="text-xs text-muted-foreground">{p.price.toFixed(2)} € · {p.variants.length} variante(s)</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {selected && (
            <div className="p-3 rounded-lg border border-primary/30 bg-primary/5 flex items-center gap-2">
              {selected.image_url ? <img src={selected.image_url} alt="" className="w-12 h-12 rounded-sm object-cover" /> : <div className="w-12 h-12 rounded-sm bg-muted" />}
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm truncate">{selected.name}</p>
                <p className="text-xs text-muted-foreground">{selected.price.toFixed(2)} €</p>
              </div>
              {!editing && (
                <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>Changer</Button>
              )}
            </div>
          )}

          {selected && selected.variants.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs">Variante (optionnel)</Label>
              <Select value={variantId} onValueChange={setVariantId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Produit complet (toutes variantes)</SelectItem>
                  {selected.variants.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.label} — {(v.promo_price ?? v.price).toFixed(2)} €
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">Coût en points</Label>
            <Input type="number" min={0} value={points} onChange={(e) => setPoints(e.target.value)} placeholder="ex: 500" />
          </div>

          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
            <Button className="flex-1" onClick={handleSave} disabled={saving || !selected}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : "Enregistrer"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default AdminGifts;
