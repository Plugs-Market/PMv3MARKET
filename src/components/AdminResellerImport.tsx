import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, PackagePlus, Loader2, Search, Download, RefreshCw, Link2Off, Tags, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { callReseller, type ResellerSource } from "@/components/AdminResellerSource";

type RemoteVariant = {
  label: string;
  public_price: number;
  reseller_price: number;
  promo_price: number | null;
};

type RemoteProduct = {
  id: string;
  name: string;
  description: string | null;
  public_price: number;
  reseller_price: number;
  image_url: string | null;
  image_urls?: string[];
  video_urls?: string[];
  product_type: string | null;
  category_ids: string[];
  variant_groups: { name: string; variants: RemoteVariant[] }[];
  variants: RemoteVariant[];
};


type LocalCat = { id: string; name: string };

type ImportedProduct = {
  id: string;
  price: number;
  image_url: string | null;
  reseller_source_id: string | null;
  reseller_remote_id: string | null;
  reseller_meta: {
    supplier_label?: string;
    supplier_name?: string;
    reseller_price?: number;
    markup_percent?: number;
    imported_at?: string;
  } | null;
  created_at: string;
};

const AdminResellerImport = ({ onBack }: { onBack: () => void }) => {
  const [sources, setSources] = useState<ResellerSource[]>([]);
  const [sourceId, setSourceId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [products, setProducts] = useState<RemoteProduct[]>([]);
  const [remoteCats, setRemoteCats] = useState<LocalCat[]>([]);
  const [localCats, setLocalCats] = useState<LocalCat[]>([]);
  const [importedIds, setImportedIds] = useState<string[]>([]);
  const [discount, setDiscount] = useState(0);
  const [markup, setMarkup] = useState("30");
  const [targetCat, setTargetCat] = useState<string>("none");
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportedProduct[]>([]);
  const [loadingImported, setLoadingImported] = useState(true);
  const [variantsProduct, setVariantsProduct] = useState<RemoteProduct | null>(null);
  const [infoProduct, setInfoProduct] = useState<RemoteProduct | null>(null);

  const loadImported = async () => {
    setLoadingImported(true);
    try {
      const d = await callReseller("list_imported");
      setImported(d.products || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoadingImported(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const d = await callReseller("source_list");
        const list: ResellerSource[] = d.sources || [];
        setSources(list);
        if (list.length > 0) setSourceId(list[0].id);
      } catch (e: any) {
        toast.error(e.message);
      }
    })();
    loadImported();
  }, []);


  const loadCatalog = async (id = sourceId) => {
    if (!id) return toast.error("Sélectionne un fournisseur");
    setLoading(true);
    try {
      const d = await callReseller("catalog", { source_id: id });
      setProducts(d.products || []);
      setRemoteCats(d.categories || []);
      setLocalCats(d.local_categories || []);
      setImportedIds(d.imported_ids || []);
      setDiscount(d.discount_percent || 0);
      setMarkup(String(d.default_markup_percent ?? 30));
      toast.success(`${(d.products || []).length} produits récupérés`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const importProduct = async (p: RemoteProduct) => {
    setBusy(p.id);
    try {
      const d = await callReseller("import_product", {
        source_id: sourceId,
        remote_id: p.id,
        markup_percent: Number(markup) || 0,
        category_id: targetCat === "none" ? null : targetCat,
      });
      setImportedIds((prev) => [...prev, p.id]);
      toast.success(`« ${p.name} » importé à ${Number(d.price).toFixed(2)} €`);
      loadImported();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const unlinkProduct = async (id: string) => {
    setBusy(id);
    try {
      await callReseller("unlink_product", { product_id: id });
      setImported((prev) => prev.filter((x) => x.id !== id));
      toast.success("Produit détaché du fournisseur");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };


  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (catFilter !== "all" && !(p.category_ids || []).includes(catFilter)) return false;
      return true;
    });
  }, [products, search, catFilter]);

  const finalPrice = (p: RemoteProduct) =>
    Math.round(p.reseller_price * (1 + (Number(markup) || 0) / 100) * 100) / 100;

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <PackagePlus className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Import API fournisseur</h2>
      </div>

      {sources.length === 0 ? (
        <Card className="p-4 text-sm text-muted-foreground bg-card/60">
          Aucun fournisseur configuré. Ajoute d'abord une clé dans <b>Outils → Clé API Revendeur</b>.
        </Card>
      ) : (
        <>
          <Card className="p-4 mb-4 space-y-3 bg-card/60">
            <div className="space-y-1.5">
              <Label className="text-xs">Fournisseur</Label>
              <Select value={sourceId} onValueChange={(v) => { setSourceId(v); setProducts([]); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sources.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <Button className="w-full gap-2" onClick={() => loadCatalog()} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" size={16} /> : <RefreshCw size={16} />}
              Charger le catalogue
            </Button>

            {products.length > 0 && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10px]">Ta marge (%)</Label>
                    <Input type="number" min="0" max="500" value={markup} onChange={(e) => setMarkup(e.target.value)} className="h-8" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px]">Catégorie locale cible</Label>
                    <Select value={targetCat} onValueChange={setTargetCat}>
                      <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Aucune</SelectItem>
                        {localCats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Remise fournisseur accordée : <b className="text-primary">{discount}%</b> sur le prix public.
                </p>
              </>
            )}
          </Card>

          {products.length > 0 && (
            <Card className="p-3 mb-4 space-y-2 bg-card/60">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un produit…"
                  className="pl-8 h-9"
                />
              </div>
              <Select value={catFilter} onValueChange={setCatFilter}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Toutes les catégories</SelectItem>
                  {remoteCats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Card>
          )}

          <div className="space-y-2">
            {filtered.map((p) => {
              const already = importedIds.includes(p.id);
              return (
                <Card key={p.id} className="p-3 flex gap-3 items-center bg-card/60">
                  {p.image_url ? (
                    <img src={p.image_url} alt={p.name} loading="lazy" className="w-14 h-14 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="w-14 h-14 rounded-lg bg-muted shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{p.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Public {p.public_price.toFixed(2)} € · Achat{" "}
                      <span className="text-primary">{p.reseller_price.toFixed(2)} €</span> · Revente{" "}
                      <span className="text-emerald-400">{finalPrice(p).toFixed(2)} €</span>
                    </p>
                    {(p.variant_groups?.length > 0 || p.variants?.length > 0) && (
                      <Badge variant="secondary" className="mt-1 text-[9px]">
                        {p.variants.length + p.variant_groups.reduce((n, g) => n + g.variants.length, 0)} variantes
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        title="Voir les variantes de prix"
                        aria-label="Voir les variantes de prix"
                        onClick={() => setVariantsProduct(p)}
                      >
                        <Tags size={14} />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        title="Voir les infos du produit"
                        aria-label="Voir les infos du produit"
                        onClick={() => setInfoProduct(p)}
                      >
                        <Info size={14} />
                      </Button>
                    </div>
                    {already ? (
                      <Badge className="text-[10px]">Importé</Badge>
                    ) : (
                      <Button size="sm" className="gap-1 h-8" onClick={() => importProduct(p)} disabled={busy === p.id}>
                        {busy === p.id ? <Loader2 className="animate-spin" size={13} /> : <Download size={13} />}
                        Importer
                      </Button>
                    )}
                  </div>

                </Card>
              );
            })}
            {products.length > 0 && filtered.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-6">Aucun produit ne correspond.</p>
            )}
          </div>
        </>
      )}

      <div className="mt-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-display text-sm font-bold">
            Produits importés{" "}
            <span className="text-muted-foreground font-normal">({imported.length})</span>
          </h3>
          <Button variant="ghost" size="sm" className="gap-1 h-8" onClick={loadImported} disabled={loadingImported}>
            {loadingImported ? <Loader2 className="animate-spin" size={13} /> : <RefreshCw size={13} />}
            Actualiser
          </Button>
        </div>

        {loadingImported ? (
          <Card className="p-4 flex items-center justify-center bg-card/60">
            <Loader2 className="animate-spin text-muted-foreground" size={18} />
          </Card>
        ) : imported.length === 0 ? (
          <Card className="p-4 text-sm text-muted-foreground bg-card/60">
            Aucun produit importé depuis un fournisseur pour le moment.
          </Card>
        ) : (
          <div className="space-y-2">
            {imported.map((p) => {
              const meta = p.reseller_meta || {};
              const src = sources.find((s) => s.id === p.reseller_source_id);
              return (
                <Card key={p.id} className="p-3 flex gap-3 items-center bg-card/60">
                  {p.image_url ? (
                    <img src={p.image_url} alt={meta.supplier_name || "Produit importé"} loading="lazy" className="w-12 h-12 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-muted shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{meta.supplier_name || "Produit importé"}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {src?.label || meta.supplier_label || "Fournisseur"}
                      {meta.reseller_price != null && <> · Achat {Number(meta.reseller_price).toFixed(2)} €</>}
                      {meta.markup_percent != null && <> · Marge {meta.markup_percent}%</>}
                      {" · Vente "}
                      <span className="text-emerald-400">{Number(p.price).toFixed(2)} €</span>
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1 shrink-0 text-destructive"
                    onClick={() => unlinkProduct(p.id)}
                    disabled={busy === p.id}
                  >
                    {busy === p.id ? <Loader2 className="animate-spin" size={13} /> : <Link2Off size={13} />}
                  </Button>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>

  );
};

export default AdminResellerImport;
