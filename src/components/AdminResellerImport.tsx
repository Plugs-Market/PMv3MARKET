import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, PackagePlus, Loader2, Search, Download, RefreshCw, Link2Off, Tags, Info, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import { callReseller, type ResellerSource } from "@/components/AdminResellerSource";
import { useArchiveConfirm } from "@/hooks/useArchiveConfirm";
import { preloadShopData } from "@/hooks/useShopData";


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
  created_at?: string | null;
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
  const { confirmArchive, archiveDialog } = useArchiveConfirm();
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
  const [importFilter, setImportFilter] = useState("all");
  const [sort, setSort] = useState("default");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportedProduct[]>([]);
  const [loadingImported, setLoadingImported] = useState(true);
  const [variantsProduct, setVariantsProduct] = useState<RemoteProduct | null>(null);
  const [infoProduct, setInfoProduct] = useState<RemoteProduct | null>(null);

  // Filtres de l'onglet « Importés »
  const [impSearch, setImpSearch] = useState("");
  const [impSource, setImpSource] = useState("all");
  const [impSort, setImpSort] = useState("default");
  const [impFiltersOpen, setImpFiltersOpen] = useState(false);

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

  const [syncing, setSyncing] = useState(false);

  // Resynchronise les prix d'achat / variantes depuis la boutique fournisseur.
  const syncPrices = async (silent = false) => {
    setSyncing(true);
    try {
      const d = await callReseller("sync_prices");
      if (!silent) {
        if (d.updated > 0) toast.success(`${d.updated} produit(s) mis à jour depuis le fournisseur`);
        else toast.success("Prix déjà à jour");
        (d.errors || []).forEach((msg: string) => toast.error(msg));
      }
      if (d.updated > 0) {
        await loadImported();
        void preloadShopData(true);
      }
    } catch (e: any) {
      if (!silent) toast.error(e.message);
    } finally {
      setSyncing(false);
    }
  };

  const [repairing, setRepairing] = useState(false);

  // Rattrape les déclinaisons / groupes de prix ajoutés par le fournisseur.
  // Les prix de vente déjà présents (y compris modifiés à la main) ne sont
  // jamais touchés : seul le coût d'achat fournisseur est rafraîchi.
  const repairVariants = async () => {
    setRepairing(true);
    try {
      const d = await callReseller("variants_repair");
      const added = Number(d.added_variants) || 0;
      const obsolete = (d.report || []).reduce(
        (n: number, r: any) => n + (Array.isArray(r?.removed) ? r.removed.length : 0),
        0,
      );
      if (added > 0) {
        toast.success(
          `${added} déclinaison(s) ajoutée(s)` +
            (obsolete > 0 ? ` — ${obsolete} retirée(s) chez le fournisseur` : ""),
        );
        await loadImported();
        void preloadShopData(true);
      } else if (obsolete > 0) {
        toast.success(`Aucun ajout — ${obsolete} déclinaison(s) n'existent plus chez le fournisseur`);
      } else {
        toast.success("Déclinaisons à jour, aucun prix modifié");
      }
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setRepairing(false);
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
    loadImported().then(() => syncPrices(true));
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
      const isRemoteCat = targetCat.startsWith("remote:");
      const remoteCatName = isRemoteCat
        ? remoteCats.find((c) => c.id === targetCat.slice(7))?.name || null
        : null;
      const d = await callReseller("import_product", {
        source_id: sourceId,
        remote_id: p.id,
        markup_percent: Number(markup) || 0,
        category_id: targetCat === "none" || isRemoteCat ? null : targetCat,
        category_name: remoteCatName,
      });
      setImportedIds((prev) => [...prev, p.id]);

      toast.success(`« ${p.name} » importé à ${Number(d.price).toFixed(2)} €`);
      loadImported();
      void preloadShopData(true);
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
      setImportedIds((prev) => prev.filter((x) => x !== id));
      toast.success("Produit supprimé de la boutique");
      void preloadShopData(true);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };



  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const order = new Map(products.map((p, i) => [p.id, i]));
    const list = products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (catFilter !== "all" && !(p.category_ids || []).includes(catFilter)) return false;
      if (importFilter === "imported" && !importedIds.includes(p.id)) return false;
      if (importFilter === "not_imported" && importedIds.includes(p.id)) return false;
      return true;
    });
    const ts = (p: RemoteProduct) =>
      p.created_at ? new Date(p.created_at).getTime() : -(order.get(p.id) ?? 0);
    const sorted = [...list];
    if (sort === "new") sorted.sort((a, b) => ts(b) - ts(a));
    else if (sort === "old") sorted.sort((a, b) => ts(a) - ts(b));
    else if (sort === "cheap") sorted.sort((a, b) => a.reseller_price - b.reseller_price);
    else if (sort === "expensive") sorted.sort((a, b) => b.reseller_price - a.reseller_price);
    return sorted;
  }, [products, search, catFilter, importFilter, importedIds, sort]);

  const filtersActive =
    search.trim() !== "" || catFilter !== "all" || importFilter !== "all" || sort !== "default";

  const resetFilters = () => {
    setSearch("");
    setCatFilter("all");
    setImportFilter("all");
    setSort("default");
  };

  const impName = (p: ImportedProduct) => {
    const remote = products.find((r) => r.id === p.reseller_remote_id);
    return remote?.name || p.reseller_meta?.supplier_name || "Produit importé";
  };

  const filteredImported = useMemo(() => {
    const q = impSearch.trim().toLowerCase();
    const list = imported.filter((p) => {
      if (q && !impName(p).toLowerCase().includes(q)) return false;
      if (impSource !== "all" && p.reseller_source_id !== impSource) return false;
      return true;
    });
    const ts = (p: ImportedProduct) =>
      new Date(p.reseller_meta?.imported_at || p.created_at || 0).getTime();
    const sorted = [...list];
    if (impSort === "new") sorted.sort((a, b) => ts(b) - ts(a));
    else if (impSort === "old") sorted.sort((a, b) => ts(a) - ts(b));
    else if (impSort === "cheap") sorted.sort((a, b) => Number(a.price) - Number(b.price));
    else if (impSort === "expensive") sorted.sort((a, b) => Number(b.price) - Number(a.price));
    else if (impSort === "name") sorted.sort((a, b) => impName(a).localeCompare(impName(b)));
    return sorted;
  }, [imported, products, impSearch, impSource, impSort]);

  const impFiltersActive = impSearch.trim() !== "" || impSource !== "all" || impSort !== "default";

  const resetImpFilters = () => {
    setImpSearch("");
    setImpSource("all");
    setImpSort("default");
  };




  const finalPrice = (p: RemoteProduct) =>
    Math.round(p.reseller_price * (1 + (Number(markup) || 0) / 100) * 100) / 100;

  return (
    <Tabs defaultValue="catalog" className="w-full">
    <AdminFixedPage
      header={
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <PackagePlus className="text-primary" size={24} />
            <h2 className="font-display text-xl font-bold neon-text">Import API fournisseur</h2>
          </div>
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="catalog" className="text-xs gap-1">
              <Search size={13} /> Fournisseur
            </TabsTrigger>
            <TabsTrigger value="imported" className="text-xs gap-1">
              <PackagePlus size={13} /> Importés ({imported.length})
            </TabsTrigger>
          </TabsList>
        </div>
      }
    >
      {archiveDialog}

        <TabsContent value="catalog" className="mt-0">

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
                    <Label className="text-[10px]">Catégorie cible</Label>
                    <Select value={targetCat} onValueChange={setTargetCat}>
                      <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Aucune</SelectItem>
                        {remoteCats.length > 0 && (
                          <SelectGroup>
                            <SelectLabel className="text-[10px]">Catégories fournisseur</SelectLabel>
                            {remoteCats.map((c) => (
                              <SelectItem key={`r-${c.id}`} value={`remote:${c.id}`}>{c.name}</SelectItem>
                            ))}
                          </SelectGroup>
                        )}
                        {localCats.length > 0 && (
                          <SelectGroup>
                            <SelectLabel className="text-[10px]">Mes catégories</SelectLabel>
                            {localCats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                          </SelectGroup>
                        )}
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
            <>
              <div className="flex items-center justify-between gap-2 mb-3">
                <p className="text-[11px] text-muted-foreground">
                  {filtered.length} produit{filtered.length > 1 ? "s" : ""} sur {products.length}
                </p>
                <div className="flex items-center gap-1">
                  {filtersActive && (
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={resetFilters} aria-label="Réinitialiser les filtres">
                      <X size={14} />
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="icon"
                    className={`h-8 w-8 relative ${filtersActive ? "border-primary/50 text-primary" : ""}`}
                    onClick={() => setFiltersOpen(true)}
                    aria-label="Filtres"
                  >
                    <SlidersHorizontal size={14} />
                    {filtersActive && <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-primary" />}
                  </Button>
                </div>
              </div>

              <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
                <DialogContent className="max-w-sm">
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base">
                      <SlidersHorizontal size={16} className="text-primary" /> Filtres & tri
                    </DialogTitle>
                  </DialogHeader>
                  <div className="space-y-2">
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Rechercher un produit…"
                        className="pl-9 h-10"
                      />
                    </div>

                    <Select value={catFilter} onValueChange={setCatFilter}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Toutes les catégories</SelectItem>
                        {remoteCats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                      </SelectContent>
                    </Select>

                    <Select value={importFilter} onValueChange={setImportFilter}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Import : tous</SelectItem>
                        <SelectItem value="not_imported">Non importés</SelectItem>
                        <SelectItem value="imported">Déjà importés</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select value={sort} onValueChange={setSort}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">Ordre du fournisseur</SelectItem>
                        <SelectItem value="new">Nouveautés d'abord</SelectItem>
                        <SelectItem value="old">Plus anciens d'abord</SelectItem>
                        <SelectItem value="cheap">Prix : moins cher</SelectItem>
                        <SelectItem value="expensive">Prix : plus cher</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Button variant="outline" size="sm" className="flex-1 gap-1" onClick={resetFilters} disabled={!filtersActive}>
                      <X size={12} /> Réinitialiser
                    </Button>
                    <Button size="sm" className="flex-1" onClick={() => setFiltersOpen(false)}>
                      Voir {filtered.length} produits
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </>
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
        </TabsContent>

        <TabsContent value="imported" className="mt-0">
      <div>

        <div className="mb-3 space-y-2">
          <h3 className="font-display text-sm font-bold">
            Produits importés{" "}
            <span className="text-muted-foreground font-normal">({imported.length})</span>
          </h3>
          <div className="grid grid-cols-3 gap-1.5 w-full">
            <Button variant="outline" size="sm" className="gap-1 h-8 px-1 min-w-0 text-[11px]" onClick={() => syncPrices(false)} disabled={syncing}>
              {syncing ? <Loader2 className="animate-spin shrink-0" size={13} /> : <RefreshCw className="shrink-0" size={13} />}
              <span className="truncate">Sync prix</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1 h-8 px-1 min-w-0 text-[11px]"
              onClick={repairVariants}
              disabled={repairing}
            >
              {repairing ? <Loader2 className="animate-spin shrink-0" size={13} /> : <RefreshCw className="shrink-0" size={13} />}
              <span className="truncate">Déclinaisons</span>
            </Button>
            <Button variant="outline" size="sm" className="gap-1 h-8 px-1 min-w-0 text-[11px]" onClick={loadImported} disabled={loadingImported}>
              {loadingImported ? <Loader2 className="animate-spin shrink-0" size={13} /> : <RefreshCw className="shrink-0" size={13} />}
              <span className="truncate">Actualiser</span>
            </Button>
          </div>
        </div>

        {imported.length > 0 && (
          <>
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-[11px] text-muted-foreground">
                {filteredImported.length} produit{filteredImported.length > 1 ? "s" : ""} sur {imported.length}
              </p>
              <div className="flex items-center gap-1">
                {impFiltersActive && (
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={resetImpFilters} aria-label="Réinitialiser les filtres">
                    <X size={14} />
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="icon"
                  className={`h-8 w-8 relative ${impFiltersActive ? "border-primary/50 text-primary" : ""}`}
                  onClick={() => setImpFiltersOpen(true)}
                  aria-label="Filtres"
                >
                  <SlidersHorizontal size={14} />
                  {impFiltersActive && <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-primary" />}
                </Button>
              </div>
            </div>

            <Dialog open={impFiltersOpen} onOpenChange={setImpFiltersOpen}>
              <DialogContent className="max-w-sm">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <SlidersHorizontal size={16} className="text-primary" /> Filtres & tri
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-2">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={impSearch}
                      onChange={(e) => setImpSearch(e.target.value)}
                      placeholder="Rechercher un produit…"
                      className="pl-9 h-10"
                    />
                  </div>

                  <Select value={impSource} onValueChange={setImpSource}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Tous les fournisseurs</SelectItem>
                      {sources.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>

                  <Select value={impSort} onValueChange={setImpSort}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">Ordre par défaut</SelectItem>
                      <SelectItem value="new">Importés récemment</SelectItem>
                      <SelectItem value="old">Importés en premier</SelectItem>
                      <SelectItem value="cheap">Prix : moins cher</SelectItem>
                      <SelectItem value="expensive">Prix : plus cher</SelectItem>
                      <SelectItem value="name">Nom (A → Z)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex gap-2 pt-1">
                  <Button variant="outline" size="sm" className="flex-1 gap-1" onClick={resetImpFilters} disabled={!impFiltersActive}>
                    <X size={12} /> Réinitialiser
                  </Button>
                  <Button size="sm" className="flex-1" onClick={() => setImpFiltersOpen(false)}>
                    Voir {filteredImported.length} produits
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </>
        )}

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
            {filteredImported.map((p) => {

              const meta = p.reseller_meta || {};
              const src = sources.find((s) => s.id === p.reseller_source_id);
              const remote = products.find((r) => r.id === p.reseller_remote_id) || null;
              const buy = meta.reseller_price != null ? Number(meta.reseller_price) : remote?.reseller_price ?? null;
              const pub = remote?.public_price ?? null;
              const variantCount = remote
                ? (remote.variants?.length || 0) +
                  (remote.variant_groups || []).reduce((n, g) => n + g.variants.length, 0)
                : 0;
              return (
                <Card key={p.id} className="p-3 flex gap-3 items-center bg-card/60">
                  {p.image_url ? (
                    <img src={p.image_url} alt={meta.supplier_name || "Produit importé"} loading="lazy" className="w-14 h-14 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="w-14 h-14 rounded-lg bg-muted shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{remote?.name || meta.supplier_name || "Produit importé"}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {pub != null && <>Public {pub.toFixed(2)} € · </>}
                      {buy != null && (
                        <>Achat <span className="text-primary">{buy.toFixed(2)} €</span> · </>
                      )}
                      Revente <span className="text-emerald-400">{Number(p.price).toFixed(2)} €</span>
                    </p>
                    <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                      {src?.label || meta.supplier_label || "Fournisseur"}
                      {meta.markup_percent != null && <> · Marge {meta.markup_percent}%</>}
                    </p>
                    {variantCount > 0 && (
                      <Badge variant="secondary" className="mt-1 text-[9px]">
                        {variantCount} variantes
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {remote && (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          title="Voir les variantes de prix"
                          aria-label="Voir les variantes de prix"
                          onClick={() => setVariantsProduct(remote)}
                        >
                          <Tags size={14} />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          title="Voir les infos du produit"
                          aria-label="Voir les infos du produit"
                          onClick={() => setInfoProduct(remote)}
                        >
                          <Info size={14} />
                        </Button>
                      </div>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1 h-8 text-destructive"
                      title="Détacher du fournisseur"
                      aria-label="Détacher du fournisseur"
                      onClick={() =>
                        confirmArchive(() => unlinkProduct(p.id), {
                          title: "Supprimer ce produit ?",
                          description:
                            "Le produit sera détaché du fournisseur et supprimé de votre boutique. Les commandes, factures, tickets et transactions liés sont conservés.",
                          confirmLabel: "Supprimer",
                        })
                      }
                      disabled={busy === p.id}
                    >
                      {busy === p.id ? <Loader2 className="animate-spin" size={13} /> : <Link2Off size={13} />}
                    </Button>
                  </div>
                </Card>
              );
            })}
            {filteredImported.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-6">Aucun produit ne correspond.</p>
            )}


          </div>
        )}
      </div>
        </TabsContent>
      </Tabs>



      {/* Popup variantes de prix */}
      <Dialog open={!!variantsProduct} onOpenChange={(o) => !o && setVariantsProduct(null)}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base pr-6 truncate">
              Variantes · {variantsProduct?.name}
            </DialogTitle>
          </DialogHeader>
          {variantsProduct && (() => {
            const groups = [
              ...(variantsProduct.variants?.length
                ? [{ name: "Sans groupe", variants: variantsProduct.variants }]
                : []),
              ...(variantsProduct.variant_groups || []),
            ].filter((g) => (g.variants || []).length > 0);
            if (groups.length === 0) {
              return (
                <p className="text-sm text-muted-foreground py-4">
                  Ce produit n'a pas de variante de prix.
                </p>
              );
            }
            return (
              <div className="space-y-4">
                {groups.map((g, gi) => (
                  <div key={gi} className="space-y-1.5">
                    <p className="text-xs font-semibold text-primary">{g.name}</p>
                    <div className="space-y-1">
                      {g.variants.map((v, vi) => (
                        <div key={vi} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-2">
                          <span className="text-xs truncate">{v.label}</span>
                          <span className="text-[11px] shrink-0 text-muted-foreground">
                            Public {Number(v.public_price).toFixed(2)} € ·{" "}
                            <span className="text-primary">Achat {Number(v.reseller_price).toFixed(2)} €</span>
                            {v.promo_price != null && (
                              <> · <span className="text-amber-400">Promo {Number(v.promo_price).toFixed(2)} €</span></>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Popup infos produit */}
      <Dialog open={!!infoProduct} onOpenChange={(o) => !o && setInfoProduct(null)}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base pr-6 truncate">{infoProduct?.name}</DialogTitle>
          </DialogHeader>
          {infoProduct && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2 text-[11px]">
                <Badge variant="secondary">Public {infoProduct.public_price.toFixed(2)} €</Badge>
                <Badge variant="secondary">Achat {infoProduct.reseller_price.toFixed(2)} €</Badge>
                <Badge variant="secondary">Revente {finalPrice(infoProduct).toFixed(2)} €</Badge>
                {infoProduct.product_type && <Badge variant="outline">{infoProduct.product_type}</Badge>}
              </div>

              {infoProduct.description ? (
                <p className="text-xs text-muted-foreground whitespace-pre-wrap">{infoProduct.description}</p>
              ) : (
                <p className="text-xs text-muted-foreground italic">Aucune description.</p>
              )}

              {(() => {
                const imgs = Array.from(
                  new Set([
                    ...(infoProduct.image_url ? [infoProduct.image_url] : []),
                    ...(infoProduct.image_urls || []),
                  ]),
                );
                if (imgs.length === 0) return null;
                return (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold">Photos ({imgs.length})</p>
                    <div className="grid grid-cols-3 gap-2">
                      {imgs.map((u, i) => (
                        <img
                          key={i}
                          src={u}
                          alt={`${infoProduct.name} ${i + 1}`}
                          loading="lazy"
                          className="w-full aspect-square rounded-lg object-cover"
                        />
                      ))}
                    </div>
                  </div>
                );
              })()}

              {(infoProduct.video_urls || []).length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold">Vidéos ({infoProduct.video_urls!.length})</p>
                  <div className="space-y-2">
                    {infoProduct.video_urls!.map((u, i) => (
                      <video key={i} src={u} controls playsInline preload="metadata" className="w-full rounded-lg" />
                    ))}
                  </div>
                </div>
              )}

              <div className="text-[11px] text-muted-foreground">
                {(infoProduct.variants?.length || 0) +
                  (infoProduct.variant_groups || []).reduce((n, g) => n + g.variants.length, 0)}{" "}
                variante(s) de prix disponibles.
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AdminFixedPage>
    </Tabs>



  );
};

export default AdminResellerImport;
