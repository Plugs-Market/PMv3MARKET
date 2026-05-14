import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Boxes, Search, Save, Package, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useShopData, type DBProduct } from "@/hooks/useShopData";
import { toast } from "sonner";

interface StockRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  quantity: number;
}

const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
  const token = localStorage.getItem("plugs_market_token");
  const { data, error } = await supabase.functions.invoke("admin-shop", {
    body: { action, session_token: token, ...extra },
  });
  if (error || !data?.success) {
    throw new Error(data?.error || error?.message || "Erreur serveur");
  }
  return data;
};

const AdminStocks = ({ onBack }: { onBack: () => void }) => {
  const { products, loading: loadingProducts } = useShopData();
  const [stocks, setStocks] = useState<StockRow[]>([]);
  const [loadingStocks, setLoadingStocks] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, number>>({}); // key = variant_id || "_none_"
  const [saving, setSaving] = useState(false);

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

  useEffect(() => { loadStocks(); }, []);

  // Quantité totale par produit
  const totalsByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of stocks) {
      map.set(s.product_id, (map.get(s.product_id) || 0) + (s.quantity || 0));
    }
    return map;
  }, [stocks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...products].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return list;
    return list.filter((p) => p.name.toLowerCase().includes(q));
  }, [products, search]);

  const selected = useMemo(
    () => products.find((p) => p.id === selectedId) || null,
    [products, selectedId]
  );

  // Initialise les brouillons à l'ouverture d'un produit
  useEffect(() => {
    if (!selected) return;
    const next: Record<string, number> = {};
    if (selected.variants.length > 0) {
      for (const v of selected.variants) {
        const key = v.id || "_none_";
        const found = stocks.find((s) => s.product_id === selected.id && s.variant_id === v.id);
        next[key] = found?.quantity ?? 0;
      }
    } else {
      const found = stocks.find((s) => s.product_id === selected.id && s.variant_id === null);
      next["_none_"] = found?.quantity ?? 0;
    }
    setDrafts(next);
  }, [selected, stocks]);

  const handleSave = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const items: { variant_id: string | null; quantity: number }[] = [];
      if (selected.variants.length > 0) {
        for (const v of selected.variants) {
          const key = v.id || "_none_";
          items.push({ variant_id: v.id || null, quantity: drafts[key] ?? 0 });
        }
      } else {
        items.push({ variant_id: null, quantity: drafts["_none_"] ?? 0 });
      }
      await callAdmin("set_stocks_bulk", { product_id: selected.id, items });
      toast.success("Stock mis à jour");
      await loadStocks();
    } catch (e: any) {
      toast.error(e.message || "Échec de la sauvegarde");
    } finally {
      setSaving(false);
    }
  };

  // Group variants by group_id pour affichage
  const variantsByGroup = useMemo(() => {
    if (!selected) return [] as { group: { id: string | null; name: string }; variants: typeof selected.variants }[];
    const map = new Map<string, { group: { id: string | null; name: string }; variants: typeof selected.variants }>();
    for (const v of selected.variants) {
      const gid = v.group_id || "_none_";
      const gName =
        selected.variant_groups.find((g) => g.id === v.group_id)?.name ||
        (gid === "_none_" ? "Déclinaisons" : "");
      if (!map.has(gid)) map.set(gid, { group: { id: v.group_id || null, name: gName || "Déclinaisons" }, variants: [] });
      map.get(gid)!.variants.push(v);
    }
    return Array.from(map.values());
  }, [selected]);

  const renderProductDetail = (p: DBProduct) => {
    const hasVariants = p.variants.length > 0;
    const totalDraft = Object.values(drafts).reduce((a, b) => a + (Number(b) || 0), 0);

    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl bg-card/80 backdrop-blur-sm card-neon-border p-3">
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
              {hasVariants ? `${p.variants.length} déclinaison(s)` : "Sans déclinaison"}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase text-muted-foreground">Total</p>
            <p className="text-xl font-bold text-primary">{totalDraft}</p>
          </div>
        </div>

        {hasVariants ? (
          <div className="space-y-3">
            {variantsByGroup.map((grp, gi) => (
              <div key={grp.group.id || `g-${gi}`} className="rounded-xl bg-card card-neon-border p-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground mb-2">
                  {grp.group.name}
                </p>
                <div className="space-y-2">
                  {grp.variants.map((v) => {
                    const key = v.id || "_none_";
                    return (
                      <div key={v.id} className="flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{v.label}</p>
                          <p className="text-[11px] text-muted-foreground">{Number(v.price).toFixed(2)} €</p>
                        </div>
                        <Input
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={drafts[key] ?? 0}
                          onChange={(e) =>
                            setDrafts((d) => ({ ...d, [key]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))
                          }
                          className="w-24 text-right"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-card card-neon-border p-3">
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <p className="text-sm font-medium">Stock global</p>
                <p className="text-[11px] text-muted-foreground">Aucune déclinaison détectée</p>
              </div>
              <Input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={drafts["_none_"] ?? 0}
                onChange={(e) =>
                  setDrafts((d) => ({ ...d, _none_: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))
                }
                className="w-24 text-right"
              />
            </div>
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="flex-1" onClick={() => setSelectedId(null)}>
            Retour
          </Button>
          <Button className="flex-1" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
            Enregistrer
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={selected ? () => setSelectedId(null) : onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Boxes className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">
          {selected ? "Stock du produit" : "Gestion des stocks"}
        </h2>
      </div>

      {selected ? (
        renderProductDetail(selected)
      ) : (
        <>
          <div className="relative mb-4">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Rechercher un produit..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>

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
                const variantCount = p.variants.length;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedId(p.id)}
                    className="w-full text-left flex items-center gap-3 rounded-xl bg-card/80 backdrop-blur-sm card-neon-border p-3 hover:border-primary/40 transition-colors"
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
                        {variantCount > 0 ? `${variantCount} déclinaison(s)` : "Sans déclinaison"}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] uppercase text-muted-foreground">Stock</p>
                      <p className={`text-lg font-bold ${total > 0 ? "text-primary" : "text-muted-foreground"}`}>
                        {total}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default AdminStocks;
