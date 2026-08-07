import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Boxes, Search, Save, Package, AlertCircle, Loader2,
  Plus, Minus, History as HistoryIcon, TrendingUp, TrendingDown, Wallet, Scale, Hash, BarChart3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { useShopData, type DBProduct, type DBProductVariantGroup } from "@/hooks/useShopData";
import { toast } from "sonner";
import { shopInvoke } from "@/lib/shop/shop-admin-client";

type Unit = "unit" | "g";

interface StockRow {
  id: string;
  product_id: string;
  variant_group_id: string | null;
  quantity: number;
}

interface MovementRow {
  id: string;
  product_id: string;
  variant_group_id: string | null;
  variant_id: string | null;
  movement_type: "add" | "remove" | "adjust";
  delta: number;
  total_price: number | null;
  unit: Unit;
  note: string | null;
  admin_username: string;
  created_at: string;
}

const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
  const token = localStorage.getItem("plugs_market_token");
  const { data, error } = await shopInvoke({
    body: { action, session_token: token, ...extra },
  });
  if (error || !data?.success) {
    throw new Error(data?.error || error?.message || "Erreur serveur");
  }
  return data;
};

const fmtQty = (q: number, unit: Unit) =>
  unit === "g" ? `${(Math.round(q * 100) / 100).toLocaleString("fr-FR")} g` : `${Math.floor(q)}`;

const groupUnit = (productUnit: Unit, g: DBProductVariantGroup): Unit =>
  (g.stock_unit === "g" || g.stock_unit === "unit") ? (g.stock_unit as Unit) : productUnit;

const AdminStocks = ({ onBack }: { onBack: () => void }) => {
  const { products, loading: loadingProducts, refetch } = useShopData();
  const [stocks, setStocks] = useState<StockRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loadingStocks, setLoadingStocks] = useState(true);
  const [loadingMoves, setLoadingMoves] = useState(false);
  const [tab, setTab] = useState<"stocks" | "history">("stocks");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  // Movement dialog
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveCtx, setMoveCtx] = useState<{
    type: "add" | "remove";
    productId: string;
    variantGroupId: string | null;
    label: string;
    unit: Unit;
  } | null>(null);
  const [moveQty, setMoveQty] = useState("");
  const [movePrice, setMovePrice] = useState("");
  const [moveNote, setMoveNote] = useState("");
  const [moveSubmitting, setMoveSubmitting] = useState(false);

  // Stats dialog
  const [statsOpen, setStatsOpen] = useState(false);

  const loadStocks = async () => {
    setLoadingStocks(true);
    try {
      const data = await callAdmin("list_stocks");
      setStocks(data.stocks || []);
    } catch (e: any) {
      toast.error(e.message || "Impossible de charger les stocks");
    } finally {
      setLoadingStocks(false);
    }
  };

  const loadMovements = async () => {
    setLoadingMoves(true);
    try {
      const data = await callAdmin("list_stock_movements", { limit: 300 });
      setMovements(data.movements || []);
    } catch (e: any) {
      toast.error(e.message || "Impossible de charger l'historique");
    } finally {
      setLoadingMoves(false);
    }
  };

  useEffect(() => {
    loadStocks();
    loadMovements();
  }, []);

  // Aggregations
  const totalsByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of stocks) map.set(s.product_id, (map.get(s.product_id) || 0) + Number(s.quantity || 0));
    return map;
  }, [stocks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...products].sort((a, b) => a.name.localeCompare(b.name));
    return q ? list.filter((p) => p.name.toLowerCase().includes(q)) : list;
  }, [products, search]);

  const selected = useMemo(
    () => products.find((p) => p.id === selectedId) || null,
    [products, selectedId]
  );

  // Init drafts when opening a product (per group)
  useEffect(() => {
    if (!selected) return;
    const next: Record<string, number> = {};
    if (selected.variant_groups.length > 0) {
      for (const g of selected.variant_groups) {
        const found = stocks.find((s) => s.product_id === selected.id && s.variant_group_id === g.id);
        next[g.id] = Number(found?.quantity ?? 0);
      }
    } else {
      const found = stocks.find((s) => s.product_id === selected.id && !s.variant_group_id);
      next["_none_"] = Number(found?.quantity ?? 0);
    }
    setDrafts(next);
  }, [selected, stocks]);

  const productUnit: Unit = (selected?.stock_unit === "g" ? "g" : "unit");

  const handleSaveAdjustments = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const items: { variant_group_id: string | null; quantity: number; unit: Unit }[] = [];
      if (selected.variant_groups.length > 0) {
        for (const g of selected.variant_groups) {
          items.push({
            variant_group_id: g.id,
            quantity: drafts[g.id] ?? 0,
            unit: groupUnit(productUnit, g),
          });
        }
      } else {
        items.push({ variant_group_id: null, quantity: drafts["_none_"] ?? 0, unit: productUnit });
      }
      await callAdmin("set_stocks_bulk", { product_id: selected.id, items, unit: productUnit });
      toast.success("Stock ajusté");
      await Promise.all([loadStocks(), loadMovements()]);
    } catch (e: any) {
      toast.error(e.message || "Échec de la sauvegarde");
    } finally {
      setSaving(false);
    }
  };

  const setProductUnit = async (unit: Unit) => {
    if (!selected) return;
    try {
      await callAdmin("set_product_unit", { product_id: selected.id, unit });
      toast.success(`Unité produit : ${unit === "g" ? "grammes" : "à l'unité"}`);
      await refetch();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const setGroupUnit = async (variant_group_id: string, unit: Unit | null) => {
    try {
      await callAdmin("set_variant_group_unit", { variant_group_id, unit });
      toast.success("Unité du type mise à jour");
      await refetch();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const openMove = (
    type: "add" | "remove",
    productId: string,
    variantGroupId: string | null,
    label: string,
    unit: Unit,
  ) => {
    setMoveCtx({ type, productId, variantGroupId, label, unit });
    setMoveQty("");
    setMovePrice("");
    setMoveNote("");
    setMoveOpen(true);
  };

  const submitMove = async () => {
    if (!moveCtx) return;
    const qty = Number(moveQty.replace(",", "."));
    if (!isFinite(qty) || qty <= 0) {
      toast.error("Quantité invalide");
      return;
    }
    const priceVal = movePrice.trim();
    const price = priceVal === "" ? null : Number(priceVal.replace(",", "."));
    if (price !== null && (!isFinite(price) || price < 0)) {
      toast.error("Prix invalide");
      return;
    }
    setMoveSubmitting(true);
    try {
      await callAdmin("add_stock_movement", {
        product_id: moveCtx.productId,
        variant_group_id: moveCtx.variantGroupId,
        movement_type: moveCtx.type,
        quantity: qty,
        total_price: price,
        unit: moveCtx.unit,
        note: moveNote.trim() || null,
      });
      toast.success(moveCtx.type === "add" ? "Stock ajouté" : "Stock retiré");
      setMoveOpen(false);
      await Promise.all([loadStocks(), loadMovements()]);
    } catch (e: any) {
      toast.error(e.message || "Échec");
    } finally {
      setMoveSubmitting(false);
    }
  };

  // P&L for history tab
  const pnl = useMemo(() => {
    let spent = 0;
    let earned = 0;
    for (const m of movements) {
      if (m.total_price === null) continue;
      if (m.movement_type === "add") spent += m.total_price;
      else if (m.movement_type === "remove") earned += m.total_price;
    }
    return { spent, earned, margin: earned - spent };
  }, [movements]);

  const productNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of products) m.set(p.id, p.name);
    return m;
  }, [products]);

  const groupNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of products) for (const g of p.variant_groups) m.set(g.id, g.name);
    return m;
  }, [products]);

  const renderProductDetail = (p: DBProduct) => {
    const groups = p.variant_groups;
    const hasGroups = groups.length > 0;
    const totalDraft = Object.values(drafts).reduce((a, b) => a + (Number(b) || 0), 0);

    return (
      <div className="space-y-4">
        {/* Header card */}
        <div className="flex items-center gap-3 rounded-xl bg-card/80 backdrop-blur-xs card-neon-border p-3">
          {p.image_url ? (
            <img src={p.image_url} alt={p.name} className="w-14 h-14 rounded-lg object-cover" />
          ) : (
            <div className="w-14 h-14 rounded-lg bg-muted flex items-center justify-center">
              <Package size={20} className="text-muted-foreground" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="font-semibold truncate">{p.name}</p>
            <p className="text-xs text-muted-foreground">
              {hasGroups ? `${groups.length} type(s)` : "Stock global"}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase text-muted-foreground">Total</p>
            <p className="text-xl font-bold text-primary">
              {fmtQty(totalDraft, productUnit)}
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="w-full gap-2"
          onClick={() => setStatsOpen(true)}
        >
          <BarChart3 size={14} /> Voir les statistiques détaillées
        </Button>

        {/* Stock tracking toggle */}
        <div className="rounded-xl bg-card card-neon-border p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold">Détection du stock côté visiteurs</p>
              <p className="text-[11px] text-muted-foreground">
                Si activé, le produit n'est plus achetable lorsqu'il est en rupture.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={p.stock_tracking_enabled}
              onClick={async () => {
                try {
                  await callAdmin("set_stock_tracking", {
                    product_id: p.id,
                    enabled: !p.stock_tracking_enabled,
                  });
                  toast.success(
                    !p.stock_tracking_enabled
                      ? "Détection du stock activée"
                      : "Détection du stock désactivée"
                  );
                  await refetch();
                } catch (e: any) {
                  toast.error(e.message || "Erreur");
                }
              }}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                p.stock_tracking_enabled ? "bg-primary" : "bg-muted"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-background shadow-lg ring-0 transition-transform ${
                  p.stock_tracking_enabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Unit selector (product-level) */}
        <div className="rounded-xl bg-card card-neon-border p-3">
          <p className="text-xs font-semibold uppercase text-muted-foreground mb-2">Unité de mesure (produit)</p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={productUnit === "unit" ? "default" : "outline"}
              className="flex-1"
              onClick={() => setProductUnit("unit")}
            >
              <Hash size={14} /> À l'unité
            </Button>
            <Button
              type="button"
              size="sm"
              variant={productUnit === "g" ? "default" : "outline"}
              className="flex-1"
              onClick={() => setProductUnit("g")}
            >
              <Scale size={14} /> Grammes
            </Button>
          </div>
          {hasGroups && (
            <p className="text-[10px] text-muted-foreground mt-2">
              Chaque type peut surcharger cette unité ci-dessous.
            </p>
          )}
        </div>

        {/* Groups (types) or single stock */}
        {hasGroups ? (
          <div className="space-y-3">
            {groups.map((g) => {
              const u: Unit = groupUnit(productUnit, g);
              const groupVariants = p.variants.filter((v) => v.group_id === g.id);
              return (
                <div key={g.id} className="rounded-xl bg-card card-neon-border p-3 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate">{g.name || "Type sans nom"}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {groupVariants.length} déclinaison(s) · {u === "g" ? "grammes" : "à l'unité"}
                      </p>
                    </div>
                    <Input
                      type="number"
                      min={0}
                      step={u === "g" ? 0.01 : 1}
                      inputMode="decimal"
                      value={drafts[g.id] ?? 0}
                      onChange={(e) =>
                        setDrafts((d) => ({
                          ...d,
                          [g.id]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-24 text-right"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => openMove("add", p.id, g.id, g.name, u)}
                    >
                      <Plus size={12} /> Ajouter
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => openMove("remove", p.id, g.id, g.name, u)}
                    >
                      <Minus size={12} /> Retirer
                    </Button>
                    <div className="flex items-center gap-1 ml-auto">
                      <button
                        type="button"
                        onClick={() => setGroupUnit(g.id, "unit")}
                        className={`text-[10px] px-2 py-1 rounded-sm ${
                          g.stock_unit === "unit" || (!g.stock_unit && productUnit === "unit")
                            ? "bg-primary/20 text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        unité
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupUnit(g.id, "g")}
                        className={`text-[10px] px-2 py-1 rounded-sm ${
                          g.stock_unit === "g" || (!g.stock_unit && productUnit === "g")
                            ? "bg-primary/20 text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        grammes
                      </button>
                    </div>
                  </div>

                  {groupVariants.length > 0 && (
                    <div className="pt-2 border-t border-border/50 space-y-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">
                        Déduction par déclinaison vendue
                      </p>
                      {groupVariants
                        .sort((a, b) => a.sort_order - b.sort_order)
                        .map((v) => (
                          <div key={v.id} className="flex items-center gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium truncate">{v.label}</p>
                              <p className="text-[10px] text-muted-foreground">{v.price.toFixed(2)} €</p>
                            </div>
                            <Input
                              type="number"
                              min={0}
                              step={u === "g" ? 0.01 : 1}
                              inputMode="decimal"
                              placeholder="0"
                              defaultValue={v.stock_deduction ?? ""}
                              onBlur={async (e) => {
                                const raw = e.target.value.trim();
                                const val = raw === "" ? null : Number(raw.replace(",", "."));
                                if (val !== null && (!isFinite(val) || val < 0)) {
                                  toast.error("Valeur invalide");
                                  return;
                                }
                                if ((v.stock_deduction ?? null) === val) return;
                                try {
                                  await callAdmin("set_variant_stock_deduction", {
                                    variant_id: v.id,
                                    deduction: val,
                                  });
                                  toast.success("Déduction mise à jour");
                                  await refetch();
                                } catch (err: any) {
                                  toast.error(err.message);
                                }
                              }}
                              className="w-20 h-8 text-right text-xs"
                            />
                            <span className="text-[10px] text-muted-foreground w-10">
                              {u === "g" ? "g" : "u."}
                            </span>
                          </div>
                        ))}
                      <p className="text-[10px] text-muted-foreground">
                        Quantité retirée du stock du type lors de la vente d'1 unité de cette déclinaison.
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl bg-card card-neon-border p-3 space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <p className="text-sm font-medium">Stock global</p>
                <p className="text-[11px] text-muted-foreground">
                  Aucun type · {productUnit === "g" ? "grammes" : "à l'unité"}
                </p>
              </div>
              <Input
                type="number"
                min={0}
                step={productUnit === "g" ? 0.01 : 1}
                inputMode="decimal"
                value={drafts["_none_"] ?? 0}
                onChange={(e) =>
                  setDrafts((d) => ({ ...d, _none_: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-24 text-right"
              />
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => openMove("add", p.id, null, p.name, productUnit)}
              >
                <Plus size={14} /> Ajouter
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => openMove("remove", p.id, null, p.name, productUnit)}
              >
                <Minus size={14} /> Retirer
              </Button>
            </div>
          </div>
        )}

        <Button
          variant="outline"
          size="sm"
          className="w-full gap-2 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
          onClick={async () => {
            if (!window.confirm(`Réinitialiser les statistiques de bénéfices et chiffre d'affaires de "${p.name}" ?\n\nLes mouvements de stock seront conservés mais leurs prix seront effacés.`)) return;
            try {
              await callAdmin("reset_product_stock_pnl", { product_id: p.id });
              toast.success("Stats P&L réinitialisées");
              await loadMovements();
            } catch (e: any) {
              toast.error(e.message || "Échec");
            }
          }}
        >
          <TrendingDown size={14} /> Réinitialiser bénéfices & CA
        </Button>

        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="flex-1" onClick={() => setSelectedId(null)}>
            Retour
          </Button>
          <Button className="flex-1" onClick={handleSaveAdjustments} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
            Ajuster
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground text-center">
          « Ajuster » modifie le stock sans prix (consigné comme ajustement). Utilise « Ajouter / Retirer » pour enregistrer un prix d'achat ou de vente.
        </p>
      </div>
    );
  };

  const pageHeader = (
    <div className="flex items-center gap-3">
      <Button
        variant="ghost"
        size="icon"
        onClick={selected ? () => setSelectedId(null) : onBack}
        className="shrink-0"
      >
        <ArrowLeft size={20} />
      </Button>
      <Boxes className="text-primary" size={24} />
      <h2 className="font-display text-xl font-bold neon-text">
        {selected ? "Stock du produit" : "Gestion des stocks"}
      </h2>
    </div>
  );

  return (
    <>
      {selected ? (
        <AdminFixedPage header={pageHeader}>{renderProductDetail(selected)}</AdminFixedPage>
      ) : (
        <Tabs value={tab} onValueChange={(v) => setTab(v as any)} className="w-full">
          <AdminFixedPage
            header={
              <div className="space-y-3">
                {pageHeader}
                <TabsList className="grid grid-cols-2 w-full">
                  <TabsTrigger value="stocks" className="gap-2"><Boxes size={14} /> Stocks</TabsTrigger>
                  <TabsTrigger value="history" className="gap-2"><HistoryIcon size={14} /> Historique</TabsTrigger>
                </TabsList>
                {tab === "stocks" && (
                  <div className="relative">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Rechercher un produit..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                )}
              </div>
            }
          >
          <TabsContent value="stocks" className="space-y-3 mt-0">


            {loadingProducts || loadingStocks ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="animate-spin mr-2" size={18} /> Chargement...
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-xl bg-card card-neon-border p-8 text-center">
                <AlertCircle className="mx-auto mb-2 text-muted-foreground" size={28} />
                <p className="text-sm text-muted-foreground">Aucun produit trouvé</p>
              </div>
            ) : (
              <div className="space-y-2">
                {filtered.map((p) => {
                  const total = totalsByProduct.get(p.id) ?? 0;
                  const groupCount = p.variant_groups.length;
                  const u: Unit = (p.stock_unit === "g" ? "g" : "unit");
                  return (
                    <button
                      key={p.id}
                      onClick={() => setSelectedId(p.id)}
                      className="w-full text-left flex items-center gap-3 rounded-xl bg-card/80 backdrop-blur-xs card-neon-border p-3 hover:border-primary/40 transition-colors"
                    >
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} className="w-12 h-12 rounded-lg object-cover shrink-0" />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0">
                          <Package size={18} className="text-muted-foreground" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{p.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {groupCount > 0 ? `${groupCount} type(s)` : "Stock global"} · {u === "g" ? "grammes" : "à l'unité"}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[10px] uppercase text-muted-foreground">Stock</p>
                        <p className={`text-base font-bold ${total > 0 ? "text-primary" : "text-muted-foreground"}`}>
                          {fmtQty(total, u)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="history" className="space-y-3 mt-0">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-card card-neon-border p-3 text-center">
                <Wallet size={14} className="mx-auto text-muted-foreground mb-1" />
                <p className="text-[10px] uppercase text-muted-foreground">Dépensé</p>
                <p className="text-sm font-bold text-destructive">{pnl.spent.toFixed(2)} €</p>
              </div>
              <div className="rounded-xl bg-card card-neon-border p-3 text-center">
                <TrendingUp size={14} className="mx-auto text-muted-foreground mb-1" />
                <p className="text-[10px] uppercase text-muted-foreground">Encaissé</p>
                <p className="text-sm font-bold text-primary">{pnl.earned.toFixed(2)} €</p>
              </div>
              <div className="rounded-xl bg-card card-neon-border p-3 text-center">
                <TrendingDown size={14} className="mx-auto text-muted-foreground mb-1" />
                <p className="text-[10px] uppercase text-muted-foreground">Marge</p>
                <p className={`text-sm font-bold ${pnl.margin >= 0 ? "text-primary" : "text-destructive"}`}>
                  {pnl.margin.toFixed(2)} €
                </p>
              </div>
            </div>

            {loadingMoves ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="animate-spin mr-2" size={18} /> Chargement...
              </div>
            ) : movements.length === 0 ? (
              <div className="rounded-xl bg-card card-neon-border p-8 text-center">
                <AlertCircle className="mx-auto mb-2 text-muted-foreground" size={28} />
                <p className="text-sm text-muted-foreground">Aucun mouvement de stock</p>
              </div>
            ) : (
              <div className="space-y-2">
                {movements.map((m) => {
                  const productName = productNameById.get(m.product_id) || "Produit supprimé";
                  const groupName = m.variant_group_id ? groupNameById.get(m.variant_group_id) : null;
                  const isAdd = m.movement_type === "add";
                  const isRemove = m.movement_type === "remove";
                  const Icon = isAdd ? Plus : isRemove ? Minus : Save;
                  const color = isAdd ? "text-primary" : isRemove ? "text-destructive" : "text-muted-foreground";
                  return (
                    <div key={m.id} className="rounded-xl bg-card/80 card-neon-border p-3">
                      <div className="flex items-start gap-2">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center bg-background ${color}`}>
                          <Icon size={14} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{productName}</p>
                          {groupName && (
                            <p className="text-[11px] text-muted-foreground truncate">Type : {groupName}</p>
                          )}
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            {new Date(m.created_at).toLocaleString("fr-FR")} · {m.admin_username}
                          </p>
                          {m.note && <p className="text-[11px] text-muted-foreground italic mt-1">{m.note}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-sm font-bold ${color}`}>
                            {m.delta > 0 ? "+" : ""}{fmtQty(Math.abs(m.delta), m.unit)}
                          </p>
                          {m.total_price !== null && (
                            <p className={`text-[11px] font-semibold ${isAdd ? "text-destructive" : "text-primary"}`}>
                              {isAdd ? "−" : "+"}{m.total_price.toFixed(2)} €
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>
          </AdminFixedPage>
        </Tabs>
      )}



      {/* Movement dialog */}
      <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {moveCtx?.type === "add" ? (
                <><Plus size={18} className="text-primary" /> Ajouter du stock</>
              ) : (
                <><Minus size={18} className="text-destructive" /> Retirer du stock</>
              )}
            </DialogTitle>
          </DialogHeader>

          {moveCtx && (
            <div className="space-y-3">
              <div className="rounded-lg bg-muted/40 p-2.5">
                <p className="text-xs text-muted-foreground">Cible</p>
                <p className="text-sm font-medium truncate">{moveCtx.label}</p>
                <p className="text-[11px] text-muted-foreground">
                  Unité : {moveCtx.unit === "g" ? "grammes" : "à l'unité"}
                </p>
              </div>

              <div>
                <label className="text-xs font-medium block mb-1">
                  Quantité {moveCtx.type === "add" ? "ajoutée" : "retirée"}
                </label>
                <Input
                  type="number"
                  min={0}
                  step={moveCtx.unit === "g" ? 0.01 : 1}
                  inputMode="decimal"
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                  placeholder={moveCtx.unit === "g" ? "ex: 50" : "ex: 10"}
                />
              </div>

              <div>
                <label className="text-xs font-medium block mb-1">
                  Prix {moveCtx.type === "add" ? "d'achat total (€)" : "de vente total (€)"}{" "}
                  <span className="text-muted-foreground font-normal">— optionnel</span>
                </label>
                <Input
                  type="number"
                  min={0}
                  step={0.01}
                  inputMode="decimal"
                  value={movePrice}
                  onChange={(e) => setMovePrice(e.target.value)}
                  placeholder="0.00"
                />
                <p className="text-[10px] text-muted-foreground mt-1">
                  {moveCtx.type === "add"
                    ? "Combien tu as dépensé pour ce stock"
                    : "Combien tu as encaissé pour cette sortie"}
                </p>
              </div>

              <div>
                <label className="text-xs font-medium block mb-1">
                  Note <span className="text-muted-foreground font-normal">— optionnel</span>
                </label>
                <Textarea
                  value={moveNote}
                  onChange={(e) => setMoveNote(e.target.value)}
                  placeholder="Détail, fournisseur, client..."
                  rows={2}
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setMoveOpen(false)} className="flex-1">
              Annuler
            </Button>
            <Button onClick={submitMove} disabled={moveSubmitting} className="flex-1">
              {moveSubmitting ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Stats dialog */}
      <Dialog open={statsOpen} onOpenChange={setStatsOpen}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BarChart3 size={18} className="text-primary" /> Statistiques de stock
            </DialogTitle>
          </DialogHeader>
          {selected && (() => {
            const productMoves = movements.filter((m) => m.product_id === selected.id);
            const adds = productMoves.filter((m) => m.movement_type === "add");
            const removes = productMoves.filter((m) => m.movement_type === "remove");
            const adjusts = productMoves.filter((m) => m.movement_type === "adjust");
            const sumQty = (arr: MovementRow[]) =>
              arr.reduce((a, m) => a + Math.abs(Number(m.delta) || 0), 0);
            const sumPrice = (arr: MovementRow[]) =>
              arr.reduce((a, m) => a + (Number(m.total_price) || 0), 0);
            const totalIn = sumQty(adds);
            const totalOut = sumQty(removes);
            const spent = sumPrice(adds);
            const earned = sumPrice(removes);
            const margin = earned - spent;
            const currentStock = totalsByProduct.get(selected.id) ?? 0;

            const byGroup = new Map<string | null, { in: number; out: number; spent: number; earned: number }>();
            for (const m of productMoves) {
              const k = m.variant_group_id;
              const cur = byGroup.get(k) || { in: 0, out: 0, spent: 0, earned: 0 };
              const q = Math.abs(Number(m.delta) || 0);
              const p = Number(m.total_price) || 0;
              if (m.movement_type === "add") { cur.in += q; cur.spent += p; }
              else if (m.movement_type === "remove") { cur.out += q; cur.earned += p; }
              byGroup.set(k, cur);
            }

            return (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-card card-neon-border p-3">
                    <p className="text-[10px] uppercase text-muted-foreground">Stock actuel</p>
                    <p className="text-lg font-bold text-primary">{fmtQty(currentStock, productUnit)}</p>
                  </div>
                  <div className="rounded-lg bg-card card-neon-border p-3">
                    <p className="text-[10px] uppercase text-muted-foreground">Mouvements</p>
                    <p className="text-lg font-bold">{productMoves.length}</p>
                  </div>
                  <div className="rounded-lg bg-card card-neon-border p-3">
                    <p className="text-[10px] uppercase text-muted-foreground flex items-center gap-1">
                      <TrendingUp size={10} /> Entrées
                    </p>
                    <p className="text-base font-semibold text-primary">{fmtQty(totalIn, productUnit)}</p>
                    <p className="text-[10px] text-muted-foreground">{adds.length} mvt(s)</p>
                  </div>
                  <div className="rounded-lg bg-card card-neon-border p-3">
                    <p className="text-[10px] uppercase text-muted-foreground flex items-center gap-1">
                      <TrendingDown size={10} /> Sorties
                    </p>
                    <p className="text-base font-semibold text-destructive">{fmtQty(totalOut, productUnit)}</p>
                    <p className="text-[10px] text-muted-foreground">{removes.length} mvt(s)</p>
                  </div>
                </div>

                <div className="rounded-lg bg-card card-neon-border p-3 space-y-2">
                  <p className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1">
                    <Wallet size={12} /> Bilan financier
                  </p>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Dépensé (achats)</span>
                    <span className="font-semibold">{spent.toFixed(2)} €</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Encaissé (ventes)</span>
                    <span className="font-semibold text-primary">{earned.toFixed(2)} €</span>
                  </div>
                  <div className="flex justify-between text-sm pt-1 border-t border-border/50">
                    <span className="font-semibold">Marge</span>
                    <span className={`font-bold ${margin >= 0 ? "text-primary" : "text-destructive"}`}>
                      {margin >= 0 ? "+" : ""}{margin.toFixed(2)} €
                    </span>
                  </div>
                </div>

                {selected.variant_groups.length > 0 && (
                  <div className="rounded-lg bg-card card-neon-border p-3 space-y-2">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">
                      Détail par type
                    </p>
                    {selected.variant_groups.map((g) => {
                      const u = groupUnit(productUnit, g);
                      const s = byGroup.get(g.id) || { in: 0, out: 0, spent: 0, earned: 0 };
                      return (
                        <div key={g.id} className="rounded-md bg-muted/30 p-2 space-y-1">
                          <p className="text-sm font-medium truncate">{g.name || "Type sans nom"}</p>
                          <div className="grid grid-cols-2 gap-x-2 text-[11px] text-muted-foreground">
                            <span>↑ {fmtQty(s.in, u)} · {s.spent.toFixed(2)} €</span>
                            <span>↓ {fmtQty(s.out, u)} · {s.earned.toFixed(2)} €</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {adjusts.length > 0 && (
                  <p className="text-[10px] text-muted-foreground text-center">
                    {adjusts.length} ajustement(s) manuel(s) non comptabilisé(s) dans le bilan financier.
                  </p>
                )}
              </div>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatsOpen(false)} className="w-full">
              Fermer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>

  );
};

export default AdminStocks;

