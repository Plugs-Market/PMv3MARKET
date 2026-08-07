import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Gamepad2, Search, KeyRound, Loader2, Plug, CheckCircle2, AlertCircle, RefreshCw, Package, Trash2, Download, Pencil, ExternalLink, SlidersHorizontal, X, Link2, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useShopData } from "@/hooks/useShopData";
import { toast } from "sonner";
import { kinguinAdminInvoke } from "@/lib/commerce/commerce-admin-client";

type KgProduct = {
  id: string;
  name: string;
  image?: string;
  price?: number;
  qty?: number;
  platform?: string;
  regionalLimitations?: string;
  releaseDate?: string;
  description?: string;
  url?: string;
};

const kinguinUrl = (id: string | number) => `https://www.kinguin.net/category/${id}`;

type ImportedRow = {
  id: string;
  price: number;
  image_url: string | null;
  kinguin_product_id: string;
  kinguin_meta: Record<string, any> | null;
  created_at: string;
};

const productInitial = (name?: string) => (name || "?").trim().charAt(0).toUpperCase();

const AdminKinguin = ({ onBack }: { onBack: () => void }) => {
  const { categories, refetch: refetchShop } = useShopData();
  const [pingLoading, setPingLoading] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [balance, setBalance] = useState<any>(null);

  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [results, setResults] = useState<KgProduct[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [searchHint, setSearchHint] = useState<string | null>(null);
  const [page, setPage] = useState<number>(1);
  const PAGE_SIZE = 40;


  // Filtres
  const [showFilters, setShowFilters] = useState(false);
  const [fGenre, setFGenre] = useState<string>("");
  const [fPlatform, setFPlatform] = useState<string>("");
  const [fRegion, setFRegion] = useState<string>("");
  const [fPriceFrom, setFPriceFrom] = useState<string>("");
  const [fPriceTo, setFPriceTo] = useState<string>("");
  const [fHideUnavail, setFHideUnavail] = useState<boolean>(true);
  const [fSortBy, setFSortBy] = useState<string>("bestseller");
  const [fSortType, setFSortType] = useState<string>("desc");

  const [detail, setDetail] = useState<KgProduct | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [catId, setCatId] = useState<string>("");
  const [subId, setSubId] = useState<string>("");
  const [markup, setMarkup] = useState<number>(15);
  const [importing, setImporting] = useState(false);

  const [imported, setImported] = useState<ImportedRow[]>([]);
  const [importedLoading, setImportedLoading] = useState(false);

  // Edit (markup)
  const [editRow, setEditRow] = useState<ImportedRow | null>(null);
  const [editMarkup, setEditMarkup] = useState<number>(15);
  const [editSaving, setEditSaving] = useState(false);

  // Mode d'import: nouveau produit ou attacher à une variante existante
  const [importMode, setImportMode] = useState<"new" | "attach">("new");
  const [shopProducts, setShopProducts] = useState<any[]>([]);
  const [shopLoading, setShopLoading] = useState(false);
  const [attachProductId, setAttachProductId] = useState<string>("");
  const [attachVariantId, setAttachVariantId] = useState<string>("");
  const [attachQuery, setAttachQuery] = useState<string>("");

  // Variantes liées Kinguin
  const [attachedVariants, setAttachedVariants] = useState<any[]>([]);
  const [attachedLoading, setAttachedLoading] = useState(false);

  const invoke = async (action: string, payload: Record<string, unknown> = {}) => {
    const session_token = localStorage.getItem("plugs_market_token");
    const { data, error } = await kinguinAdminInvoke({
      body: { action, session_token, ...payload },
    });
    if (error) throw new Error(error.message);
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  };

  const runPing = async () => {
    setPingLoading(true);
    try {
      const d = await invoke("ping");
      setConfigured(!!d.configured);
      setConnected(!!d.connected);
      setBalance(d.balance || null);
    } catch (e: any) {
      toast.error(e.message);
      setConnected(false);
    } finally {
      setPingLoading(false);
    }
  };

  const loadImported = async () => {
    setImportedLoading(true);
    try {
      const d = await invoke("list_imported");
      setImported(d.products || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setImportedLoading(false);
    }
  };

  const loadShopProducts = async () => {
    setShopLoading(true);
    try {
      const d = await invoke("list_shop_products");
      setShopProducts(d.products || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setShopLoading(false);
    }
  };

  const loadAttachedVariants = async () => {
    setAttachedLoading(true);
    try {
      const d = await invoke("list_attached_variants");
      setAttachedVariants(d.variants || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setAttachedLoading(false);
    }
  };

  useEffect(() => { runPing(); loadImported(); loadAttachedVariants(); /* eslint-disable-next-line */ }, []);

  // Auto-search avec debounce (relance aussi quand un filtre change)
  useEffect(() => {
    if (!q.trim() && !fGenre && !fPlatform && !fRegion && !fPriceFrom && !fPriceTo) {
      setResults([]); setTotal(0); return;
    }
    const t = setTimeout(() => { handleSearch(); }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [q, fGenre, fPlatform, fRegion, fPriceFrom, fPriceTo, fHideUnavail, fSortBy, fSortType]);

  const activeFilterCount = [fGenre, fPlatform, fRegion, fPriceFrom, fPriceTo].filter(Boolean).length + (fHideUnavail ? 1 : 0);

  const resetFilters = () => {
    setFGenre(""); setFPlatform(""); setFRegion("");
    setFPriceFrom(""); setFPriceTo("");
    setFHideUnavail(true); setFSortBy("bestseller"); setFSortType("desc");
  };

  const handleSearch = async (nextPage = 1, append = false) => {
    if (append) setLoadingMore(true); else setSearching(true);
    try {
      const d = await invoke("search", {
        q, limit: PAGE_SIZE, page: nextPage,
        genre: fGenre || undefined,
        platform: fPlatform || undefined,
        region: fRegion || undefined,
        price_from: fPriceFrom || undefined,
        price_to: fPriceTo || undefined,
        hide_unavailable: fHideUnavail,
        sort_by: fSortBy,
        sort_type: fSortType,
      });
      const list = Array.isArray(d.products) ? d.products : [];
      setResults((prev) => append ? [...prev, ...list] : list);
      setTotal(Number(d.total || list.length));
      setSearchHint(list.length === 0 ? (d.hint || null) : null);
      setPage(nextPage);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSearching(false);
      setLoadingMore(false);
    }
  };

  const handleLoadMore = () => handleSearch(page + 1, true);


  const openImport = async (p: KgProduct) => {
    setDetail(p);
    setCatId("");
    setSubId("");
    setMarkup(15);
    setImportMode("new");
    setAttachProductId("");
    setAttachVariantId("");
    setAttachQuery("");
    setDetailLoading(true);
    loadShopProducts();
    try {
      const d = await invoke("product_detail", { id: p.id });
      setDetail(d.product);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleImport = async () => {
    if (!detail) return;
    setImporting(true);
    try {
      if (importMode === "attach") {
        if (!attachVariantId) {
          toast.error("Sélectionne une variante");
          setImporting(false);
          return;
        }
        const d = await invoke("attach_to_variant", {
          variant_id: attachVariantId,
          kinguin_product_id: detail.id,
          markup_percent: markup,
        });
        toast.success(`Variante liée à ${d.name} — ${d.price} €`);
        setDetail(null);
        refetchShop();
        loadAttachedVariants();
        loadShopProducts();
      } else {
        const d = await invoke("import_product", {
          product_id: detail.id,
          category_id: catId || null,
          subcategory_id: subId || null,
          markup_percent: markup,
        });
        toast.success(`Produit importé : ${d.name} — ${d.price} €`);
        setDetail(null);
        refetchShop();
        loadImported();
      }
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setImporting(false);
    }
  };

  const handleSync = async (id: string) => {
    try {
      const d = await invoke("sync_product", { id });
      toast.success(`Prix mis à jour : ${d.price} €`);
      loadImported();
      refetchShop();
    } catch (e: any) { toast.error(e.message); }
  };

  const handleUnlink = async (id: string) => {
    if (!confirm("Délier ce produit de Kinguin ? Le produit reste dans la boutique mais ne sera plus synchronisé.")) return;
    try {
      await invoke("unlink_product", { id });
      toast.success("Produit délié");
      loadImported();
    } catch (e: any) { toast.error(e.message); }
  };

  const handleSyncVariant = async (variantId: string) => {
    try {
      const d = await invoke("sync_variant", { variant_id: variantId });
      toast.success(`Prix variante mis à jour : ${d.price} €`);
      loadAttachedVariants();
      refetchShop();
    } catch (e: any) { toast.error(e.message); }
  };

  const handleDetachVariant = async (variantId: string) => {
    if (!confirm("Délier cette variante de Kinguin ?")) return;
    try {
      await invoke("detach_variant", { variant_id: variantId });
      toast.success("Variante déliée");
      loadAttachedVariants();
    } catch (e: any) { toast.error(e.message); }
  };


  const openEdit = (row: ImportedRow) => {
    setEditRow(row);
    setEditMarkup(Number((row.kinguin_meta as any)?.markup_percent ?? 15));
  };

  const handleSaveEdit = async () => {
    if (!editRow) return;
    setEditSaving(true);
    try {
      const d = await invoke("update_markup", { id: editRow.id, markup_percent: editMarkup });
      toast.success(`Marge mise à jour — ${d.price} €`);
      setEditRow(null);
      loadImported();
      refetchShop();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setEditSaving(false);
    }
  };

  const subcats = useMemo(() => {
    const cat = categories.find((c) => c.id === catId);
    return cat?.subcategories || [];
  }, [categories, catId]);

  const detailPrice = Number((detail as any)?.price ?? 0);
  const detailFinal = Math.round(detailPrice * (1 + markup / 100) * 100) / 100;

  return (
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
          <Gamepad2 className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Kinguin API</h2>
        </div>
      }
    >

      {/* Connexion */}
      <div className="rounded-2xl p-4 mb-6 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Plug size={16} className="text-primary" />
            <h3 className="font-semibold">Connexion</h3>
          </div>
          {pingLoading ? (
            <Loader2 className="animate-spin text-muted-foreground" size={16} />
          ) : connected ? (
            <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30"><CheckCircle2 size={12} className="mr-1" /> Connecté</Badge>
          ) : configured ? (
            <Badge variant="destructive"><AlertCircle size={12} className="mr-1" /> Clé invalide</Badge>
          ) : (
            <Badge variant="outline"><AlertCircle size={12} className="mr-1" /> Non configuré</Badge>
          )}
        </div>
        {connected && balance && (
          <p className="text-xs text-muted-foreground mb-3">
            Solde Kinguin : <span className="text-foreground font-semibold">{balance.balance ?? "—"} {balance.currency || "EUR"}</span>
            {balance.email && <span className="ml-2 text-[10px]">({balance.email})</span>}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={runPing} disabled={pingLoading}>
            <RefreshCw size={14} className="mr-1.5" /> Tester
          </Button>
          <p className="text-[11px] text-muted-foreground self-center">
            <KeyRound size={11} className="inline -mt-0.5" /> Clé stockée dans le secret <code className="text-primary">KINGUIN_API_KEY</code>
          </p>
        </div>
      </div>

      {/* Recherche */}
      <div className="rounded-2xl p-4 mb-6 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Search size={16} className="text-primary" />
            <h3 className="font-semibold">Catalogue Kinguin</h3>
          </div>
          <div className="flex items-center gap-2">
            {results.length > 0 && (
              <span className="text-[10px] text-muted-foreground">
                {results.length}{total > results.length ? ` / ${total.toLocaleString("fr-FR")}` : ""}
              </span>
            )}
            <Button
              size="sm"
              variant={showFilters || activeFilterCount > 0 ? "default" : "outline"}
              className="h-7 px-2 text-[11px]"
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal size={12} className="mr-1" />
              Filtres{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
            </Button>
          </div>
        </div>
        <div className="relative mb-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          {searching && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-primary" />}
          <Input
            placeholder="Nom, ID Kinguin (ex: 444871) ou URL kinguin.net…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9 pr-9 h-11"
          />
        </div>
        <p className="text-[10px] text-muted-foreground mb-3">
          Astuce : pour les Top-Up, Gift Cards & abonnements (non indexés par la recherche texte de Kinguin), collez l'URL kinguin.net ou l'ID numérique du produit.
        </p>

        {showFilters && (
          <div className="rounded-xl border border-border/50 bg-background/40 p-3 mb-3 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-primary">Filtrage avancé</p>
              {activeFilterCount > 0 && (
                <button onClick={resetFilters} className="text-[10px] text-muted-foreground hover:text-primary flex items-center gap-1">
                  <X size={11} /> Réinitialiser
                </button>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={fHideUnavail}
                onChange={(e) => setFHideUnavail(e.target.checked)}
                className="accent-primary"
              />
              Cacher rupture de stock
            </label>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-[10px] text-muted-foreground">Plateforme</Label>
                <Select value={fPlatform || "all"} onValueChange={(v) => setFPlatform(v === "all" ? "" : v)}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Toutes" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Toutes</SelectItem>
                    {["Steam","Origin","EA App","Ubisoft","Battle.net","GOG","Epic","Xbox Live","PSN","Nintendo","Rockstar","Other"].map((p) => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[10px] text-muted-foreground">Région</Label>
                <Select value={fRegion || "all"} onValueChange={(v) => setFRegion(v === "all" ? "" : v)}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Toutes" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Toutes</SelectItem>
                    {["REGION FREE","EUROPE","NORTH AMERICA","UNITED STATES","UNITED KINGDOM","REST OF THE WORLD","RU VPN","TR VPN","AR VPN","JAPAN","CHINA","SOUTH AMERICA","ASIA"].map((r) => (
                      <SelectItem key={r} value={r}>{r}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <Label className="text-[10px] text-muted-foreground">Genre</Label>
                <Select value={fGenre || "all"} onValueChange={(v) => setFGenre(v === "all" ? "" : v)}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Tous" /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    <SelectItem value="all">Tous</SelectItem>
                    {["Action","Adventure","RPG","Strategy","Simulation","Sport","Racing","Indie","Casual","FPS","Third-Person Shooter","MMO","Open World","Hack and Slash","Co-op","Story rich","Life Simulation","Point & click"].map((g) => (
                      <SelectItem key={g} value={g}>{g}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[10px] text-muted-foreground">Prix min (€)</Label>
                <Input type="number" min={0} className="h-9 text-xs" value={fPriceFrom} onChange={(e) => setFPriceFrom(e.target.value)} placeholder="0" />
              </div>
              <div>
                <Label className="text-[10px] text-muted-foreground">Prix max (€)</Label>
                <Input type="number" min={0} className="h-9 text-xs" value={fPriceTo} onChange={(e) => setFPriceTo(e.target.value)} placeholder="∞" />
              </div>
              <div>
                <Label className="text-[10px] text-muted-foreground">Trier par</Label>
                <Select value={fSortBy} onValueChange={setFSortBy}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bestseller">Bestseller</SelectItem>
                    <SelectItem value="price">Prix</SelectItem>
                    <SelectItem value="name">Nom</SelectItem>
                    <SelectItem value="releaseDate">Date de sortie</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[10px] text-muted-foreground">Ordre</Label>
                <Select value={fSortType} onValueChange={setFSortType}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="asc">Croissant</SelectItem>
                    <SelectItem value="desc">Décroissant</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        )}


        {searching && results.length === 0 && (
          <div className="py-8 flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="animate-spin" size={20} />
            <p className="text-xs">Recherche en cours…</p>
          </div>
        )}

        {!searching && q.trim() && results.length === 0 && (
          <div className="py-8 px-4 text-center">
            <Package className="mx-auto mb-2 text-muted-foreground/60" size={28} />
            <p className="text-xs text-muted-foreground">Aucun produit trouvé pour "{q}"</p>
            {searchHint && (
              <p className="mt-3 text-[11px] leading-relaxed text-amber-400/80 bg-amber-500/5 border border-amber-500/20 rounded-lg p-3 text-left">
                {searchHint}
              </p>
            )}
          </div>
        )}

        {results.length > 0 && (
          <div className="grid grid-cols-2 gap-3 mt-2 admin-inner-scroll pr-1">
            {results.map((p) => {
              const inStock = (p.qty ?? 1) > 0;
              const url = p.url || kinguinUrl(p.id);
              return (
                <div
                  key={p.id}
                  className="group relative text-left rounded-xl overflow-hidden bg-background/60 border border-border/40 hover:border-primary/60 hover:shadow-[0_0_18px_-4px_hsl(var(--primary)/0.5)] transition-all"
                >
                  <button
                    onClick={() => openImport(p)}
                    className="block w-full text-left"
                  >
                    <div className="relative w-full aspect-[16/10] bg-gradient-to-br from-primary/10 via-background to-accent/10 flex items-center justify-center overflow-hidden">
                      {p.image ? (
                        <img
                          src={p.image}
                          alt={p.name}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.remove("hidden"); }}
                        />
                      ) : null}
                      <div className={`${p.image ? "hidden " : ""}absolute inset-0 flex items-center justify-center font-display text-3xl font-bold text-primary/70`}>
                        {productInitial(p.name)}
                      </div>
                      {p.platform && (
                        <span className="absolute top-1.5 left-1.5 text-[10px] bg-background/80 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-border/40 line-clamp-1 max-w-[70%]">
                          🕹 {p.platform}
                        </span>
                      )}
                      {!inStock && (
                        <span className="absolute bottom-1.5 right-1.5 text-[9px] bg-destructive/80 text-white px-1.5 py-0.5 rounded-md">
                          Rupture
                        </span>
                      )}
                    </div>
                    <div className="p-2">
                      <p className="text-xs font-semibold line-clamp-1 group-hover:text-primary transition">{p.name}</p>
                      <div className="flex items-center justify-between mt-0.5">
                        <p className="text-[10px] text-muted-foreground">{p.regionalLimitations || "—"}</p>
                        <span className="text-[10px] font-bold text-primary">{Number(p.price ?? 0).toFixed(2)} €</span>
                      </div>
                    </div>
                  </button>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    title="Voir sur Kinguin"
                    className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1 text-[10px] bg-background/80 hover:bg-primary/20 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-border/40 hover:border-primary/60 text-primary transition"
                  >
                    <ExternalLink size={11} />
                  </a>
                </div>
              );
            })}
          </div>
        )}

        {results.length > 0 && results.length < total && (
          <div className="mt-4 flex flex-col items-center gap-1">
            <Button size="sm" variant="outline" onClick={handleLoadMore} disabled={loadingMore}>
              {loadingMore ? <Loader2 className="animate-spin mr-2" size={14} /> : null}
              Afficher 40 de plus
            </Button>
            <p className="text-[10px] text-muted-foreground">{results.length} / {total} produits</p>
          </div>
        )}
      </div>


      {/* Produits importés */}
      <div className="rounded-2xl p-4 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Package size={16} className="text-primary" />
            <h3 className="font-semibold">Produits importés ({imported.length})</h3>
          </div>
          <Button size="sm" variant="ghost" onClick={loadImported} disabled={importedLoading}>
            <RefreshCw size={14} className={importedLoading ? "animate-spin" : ""} />
          </Button>
        </div>
        {imported.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">Aucun produit Kinguin importé.</p>
        ) : (
          <ul className="space-y-2">
            {imported.map((r) => (
              <li key={r.id} className="flex items-center gap-3 p-2 rounded-lg bg-background/40 border border-border/40">
                {r.image_url ? (
                  <img
                    src={r.image_url}
                    alt=""
                    className="w-10 h-10 object-cover rounded-sm bg-background/60"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.remove("hidden"); }}
                  />
                ) : null}
                <div className={`${r.image_url ? "hidden " : ""}w-10 h-10 rounded-sm bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center text-xs font-bold text-primary`}>
                  {productInitial((r.kinguin_meta as any)?.name || r.kinguin_product_id)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{(r.kinguin_meta as any)?.name || r.kinguin_product_id}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {(r.kinguin_meta as any)?.platform || "—"} · {r.price} €
                  </p>
                </div>
                <Button asChild size="icon" variant="ghost" title="Voir sur Kinguin">
                  <a href={(r.kinguin_meta as any)?.url || kinguinUrl(r.kinguin_product_id)} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={14} className="text-primary" />
                  </a>
                </Button>
                <Button size="icon" variant="ghost" onClick={() => handleSync(r.id)} title="Resync"><RefreshCw size={14} /></Button>
                <Button size="icon" variant="ghost" onClick={() => openEdit(r)} title="Modifier marge"><Pencil size={14} className="text-primary" /></Button>
                <Button size="icon" variant="ghost" onClick={() => handleUnlink(r.id)} title="Délier"><Trash2 size={14} className="text-destructive" /></Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Variantes liées Kinguin */}
      <div className="rounded-2xl p-4 mt-4 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Link2 size={16} className="text-primary" />
            <h3 className="font-semibold">Variantes liées ({attachedVariants.length})</h3>
          </div>
          <Button size="sm" variant="ghost" onClick={loadAttachedVariants} disabled={attachedLoading}>
            <RefreshCw size={14} className={attachedLoading ? "animate-spin" : ""} />
          </Button>
        </div>
        {attachedVariants.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">
            Aucune variante liée. Lance une recherche puis choisis « Attacher à une variante ».
          </p>
        ) : (
          <ul className="space-y-2">
            {attachedVariants.map((v) => (
              <li key={v.id} className="flex items-center gap-3 p-2 rounded-lg bg-background/40 border border-border/40">
                {v.product_image ? (
                  <img src={v.product_image} alt="" className="w-10 h-10 object-cover rounded-sm bg-background/60" />
                ) : (
                  <div className="w-10 h-10 rounded-sm bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center text-xs font-bold text-primary">
                    {productInitial(v.product_name)}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{v.product_name}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {v.label} · {v.price} € · marge {v.kinguin_margin_percent ?? 0}%
                  </p>
                  <p className="text-[10px] text-primary truncate">→ Kinguin {v.kinguin_product_id} {v.kinguin_meta?.name ? `· ${v.kinguin_meta.name}` : ""}</p>
                </div>
                <Button asChild size="icon" variant="ghost" title="Voir sur Kinguin">
                  <a href={v.kinguin_meta?.url || kinguinUrl(v.kinguin_product_id)} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={14} className="text-primary" />
                  </a>
                </Button>
                <Button size="icon" variant="ghost" onClick={() => handleSyncVariant(v.id)} title="Resync prix"><RefreshCw size={14} /></Button>
                <Button size="icon" variant="ghost" onClick={() => handleDetachVariant(v.id)} title="Délier"><Unlink size={14} className="text-destructive" /></Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Dialog import / attach */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Download size={18} className="text-primary" /> {detail?.name}</DialogTitle>
            <DialogDescription>
              {importMode === "new"
                ? "Crée un nouveau produit dans ta boutique avec la marge appliquée."
                : "Attache ce produit Kinguin à une variante existante. La livraison se déclenchera quand un client achètera cette variante."}
            </DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-3">
              {/* Toggle mode */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-background/40 border border-border/40">
                <button
                  type="button"
                  onClick={() => setImportMode("new")}
                  className={`text-[11px] py-2 rounded-md font-semibold transition ${importMode === "new" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <Download size={12} className="inline mr-1 -mt-0.5" /> Nouveau produit
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode("attach")}
                  className={`text-[11px] py-2 rounded-md font-semibold transition ${importMode === "attach" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <Link2 size={12} className="inline mr-1 -mt-0.5" /> Attacher à variante
                </button>
              </div>

              <div className="p-3 rounded-lg bg-background/40 border border-border/40 text-xs space-y-1">
                <p><span className="text-muted-foreground">Plateforme :</span> <span className="font-semibold">{(detail as any)?.platform || "—"}</span></p>
                <p><span className="text-muted-foreground">Région :</span> <span className="font-semibold">{(detail as any)?.regionalLimitations || "—"}</span></p>
                <p><span className="text-muted-foreground">Prix Kinguin :</span> <span className="font-bold">{detailPrice.toFixed(2)} €</span></p>
                <p><span className="text-muted-foreground">Prix de vente :</span> <span className="font-bold text-primary">{detailFinal.toFixed(2)} €</span></p>
                <a
                  href={(detail as any)?.url || kinguinUrl(detail?.id || "")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 mt-1 text-[11px] text-primary hover:underline"
                >
                  <ExternalLink size={11} /> Voir la page sur Kinguin
                </a>
              </div>

              {importMode === "new" ? (
                <>
                  <div>
                    <Label className="text-xs">Menu</Label>
                    <Select value={catId} onValueChange={(v) => { setCatId(v); setSubId(""); }}>
                      <SelectTrigger><SelectValue placeholder="Aucun" /></SelectTrigger>
                      <SelectContent>
                        {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  {subcats.length > 0 && (
                    <div>
                      <Label className="text-xs">Sous-catégorie</Label>
                      <Select value={subId} onValueChange={setSubId}>
                        <SelectTrigger><SelectValue placeholder="Aucune" /></SelectTrigger>
                        <SelectContent>
                          {subcats.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <Label className="text-xs">Produit de la boutique</Label>
                    <Input
                      value={attachQuery}
                      onChange={(e) => setAttachQuery(e.target.value)}
                      placeholder={shopLoading ? "Chargement…" : "Rechercher un produit…"}
                      className="mb-2"
                    />
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-border/40 bg-background/40 divide-y divide-border/30">
                      {shopProducts
                        .filter((p) => !attachQuery.trim() || (p.name || "").toLowerCase().includes(attachQuery.trim().toLowerCase()))
                        .map((p) => {
                          const vCount = (p.variants || []).length;
                          const active = attachProductId === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => { setAttachProductId(p.id); setAttachVariantId(""); }}
                              className={`w-full text-left px-2 py-1.5 text-xs flex items-center justify-between gap-2 transition ${active ? "bg-primary/20 text-primary" : "hover:bg-background/60"}`}
                            >
                              <span className="truncate">{p.name}</span>
                              <span className={`text-[10px] ${vCount === 0 ? "text-amber-400" : "text-muted-foreground"}`}>
                                {vCount === 0 ? "0 variante" : `${vCount} var.`}
                              </span>
                            </button>
                          );
                        })}
                      {!shopLoading && shopProducts.length === 0 && (
                        <p className="text-[11px] text-muted-foreground p-3 text-center">Aucun produit</p>
                      )}
                    </div>
                  </div>

                  {attachProductId && (() => {
                    const selProd = shopProducts.find((p) => p.id === attachProductId);
                    const variants = selProd?.variants || [];
                    if (variants.length === 0) {
                      return (
                        <p className="text-[11px] text-amber-400">
                          Ce produit n'a aucune variante. Ajoute d'abord une déclinaison depuis la gestion produits.
                        </p>
                      );
                    }
                    return (
                      <div>
                        <Label className="text-xs">Variante à lier</Label>
                        <Select value={attachVariantId} onValueChange={setAttachVariantId}>
                          <SelectTrigger><SelectValue placeholder="Sélectionner une variante" /></SelectTrigger>
                          <SelectContent className="max-h-72">
                            {variants.map((v: any) => (
                              <SelectItem key={v.id} value={v.id}>
                                {v.label} — {Number(v.price).toFixed(2)} €
                                {v.kinguin_product_id ? "  ⚠ déjà liée" : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {attachVariantId && variants.find((v: any) => v.id === attachVariantId)?.kinguin_product_id && (
                          <p className="text-[10px] text-amber-400 mt-1">Cette variante est déjà liée à un produit Kinguin. Confirmer écrasera le lien.</p>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}

              <div>
                <Label className="text-xs">Marge (%)</Label>
                <Input type="number" value={markup} onChange={(e) => setMarkup(Number(e.target.value) || 0)} min={0} max={300} />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetail(null)} disabled={importing}>Annuler</Button>
            <Button onClick={handleImport} disabled={importing || !detail || detailLoading || (importMode === "attach" && !attachVariantId)}>
              {importing ? <Loader2 className="animate-spin" size={16} /> : (importMode === "attach" ? "Attacher" : "Importer")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* Dialog édition marge */}
      <Dialog open={!!editRow} onOpenChange={(o) => !o && setEditRow(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Pencil size={18} className="text-primary" /> Modifier la marge</DialogTitle>
            <DialogDescription>Le prix de vente sera recalculé sur la base du prix Kinguin actuel.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="text-xs p-2 rounded-lg bg-background/40 border border-border/40 space-y-1">
              <p>Prix Kinguin : <span className="font-bold">{Number((editRow?.kinguin_meta as any)?.base_price_eur ?? 0).toFixed(2)} €</span></p>
              {editRow && (
                <a
                  href={(editRow.kinguin_meta as any)?.url || kinguinUrl(editRow.kinguin_product_id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                >
                  <ExternalLink size={11} /> Voir la page sur Kinguin
                </a>
              )}
            </div>
            <div>
              <Label className="text-xs">Marge (%)</Label>
              <Input type="number" value={editMarkup} onChange={(e) => setEditMarkup(Number(e.target.value) || 0)} min={0} max={300} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditRow(null)} disabled={editSaving}>Annuler</Button>
            <Button onClick={handleSaveEdit} disabled={editSaving}>
              {editSaving ? <Loader2 className="animate-spin" size={16} /> : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminFixedPage>
  );
};

export default AdminKinguin;
