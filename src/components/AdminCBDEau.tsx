import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Leaf, Search, KeyRound, Loader2, Plug, CheckCircle2, AlertCircle, RefreshCw, Package, Pencil, ExternalLink, Link2, Unlink, Trash2 } from "lucide-react";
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
import { cbdeauAdminInvoke } from "@/lib/commerce/commerce-admin-client";

type CbdProduct = {
  id: string; // reference
  name: string;
  image?: string;
  price?: number;
  price_ht?: number;
  tva?: number;
  qty?: number;
  ean13?: string;
  idcbdeau?: string;
  reference?: string;
  categories?: string[];
  url?: string;
  description?: string;
  images?: string[];
  poids?: number;
};

type ImportedRow = {
  id: string;
  price: number;
  image_url: string | null;
  cbdeau_reference: string;
  cbdeau_product_id: string | null;
  cbdeau_meta: Record<string, any> | null;
  created_at: string;
};

const initial = (s?: string) => (s || "?").trim().charAt(0).toUpperCase();

const AdminCBDEau = ({ onBack }: { onBack: () => void }) => {
  const { categories, refetch: refetchShop } = useShopData();
  const [pingLoading, setPingLoading] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [feedInfo, setFeedInfo] = useState<any>(null);

  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [results, setResults] = useState<CbdProduct[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hideUnavail, setHideUnavail] = useState(true);
  const [catFilter, setCatFilter] = useState<string>("");
  const [allCats, setAllCats] = useState<string[]>([]);
  const [vipDiscount, setVipDiscount] = useState<number>(() => {
    const saved = Number(localStorage.getItem("cbdeau_vip_discount") || "0");
    return Number.isFinite(saved) ? saved : 0;
  });
  useEffect(() => { localStorage.setItem("cbdeau_vip_discount", String(vipDiscount)); }, [vipDiscount]);
  const PAGE_SIZE = 40;

  const [detail, setDetail] = useState<CbdProduct | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [catId, setCatId] = useState("");
  const [subId, setSubId] = useState("");
  const [markup, setMarkup] = useState(30);
  const [importing, setImporting] = useState(false);

  const [imported, setImported] = useState<ImportedRow[]>([]);
  const [importedLoading, setImportedLoading] = useState(false);

  const [editRow, setEditRow] = useState<ImportedRow | null>(null);
  const [editMarkup, setEditMarkup] = useState(30);
  const [editSaving, setEditSaving] = useState(false);

  // Mode d'import: nouveau produit ou attacher à une variante existante
  const [importMode, setImportMode] = useState<"new" | "attach">("new");
  const [shopProducts, setShopProducts] = useState<any[]>([]);
  const [attachProductId, setAttachProductId] = useState("");
  const [attachVariantId, setAttachVariantId] = useState("");
  const [attachQuery, setAttachQuery] = useState("");

  const [attachedVariants, setAttachedVariants] = useState<any[]>([]);

  const invoke = async (action: string, payload: Record<string, unknown> = {}) => {
    const session_token = localStorage.getItem("plugs_market_token");
    const { data, error } = await cbdeauAdminInvoke({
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
      setFeedInfo(d.balance || null);
    } catch (e: any) {
      toast.error(e.message); setConnected(false);
    } finally { setPingLoading(false); }
  };

  const loadImported = async () => {
    setImportedLoading(true);
    try {
      const d = await invoke("list_imported");
      setImported(d.products || []);
    } catch (e: any) { toast.error(e.message); }
    finally { setImportedLoading(false); }
  };

  const loadShopProducts = async () => {
    try {
      const d = await invoke("list_shop_products");
      setShopProducts(d.products || []);
    } catch (e: any) { toast.error(e.message); }
  };

  const loadAttachedVariants = async () => {
    try {
      const d = await invoke("list_attached_variants");
      setAttachedVariants(d.variants || []);
    } catch (e: any) { toast.error(e.message); }
  };

  useEffect(() => { runPing(); loadImported(); loadAttachedVariants(); /* eslint-disable-next-line */ }, []);

  useEffect(() => {
    const t = setTimeout(() => { handleSearch(1, false); }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [q, hideUnavail, catFilter, vipDiscount]);

  const handleSearch = async (nextPage = 1, append = false) => {
    if (append) setLoadingMore(true); else setSearching(true);
    try {
      const d = await invoke("search", {
        q, limit: PAGE_SIZE, page: nextPage,
        hide_unavailable: hideUnavail,
        category: catFilter || undefined,
        vip_discount_percent: vipDiscount,
      });
      const list = Array.isArray(d.products) ? d.products : [];
      setResults((prev) => append ? [...prev, ...list] : list);
      setTotal(Number(d.total || list.length));
      setPage(nextPage);
      if (Array.isArray(d.categories) && d.categories.length) setAllCats(d.categories);
    } catch (e: any) { toast.error(e.message); }
    finally { setSearching(false); setLoadingMore(false); }
  };

  const handleLoadMore = () => handleSearch(page + 1, true);

  const openImport = async (p: CbdProduct) => {
    setDetail(p);
    setCatId(""); setSubId(""); setMarkup(30);
    setImportMode("new");
    setAttachProductId(""); setAttachVariantId(""); setAttachQuery("");
    setDetailLoading(true);
    loadShopProducts();
    try {
      const d = await invoke("product_detail", { id: p.id, vip_discount_percent: vipDiscount });
      setDetail(d.product);
      // Auto-marge = remise VIP GOLD = (prix public - prix VIP) / prix public * 100
      const pub = Number((d.product as any)?.price_public ?? 0);
      const vip = Number((d.product as any)?.price ?? 0);
      if (pub > 0 && vip > 0 && pub > vip) {
        setMarkup(Math.round(((pub - vip) / pub) * 100));
      }
    } catch (e: any) { toast.error(e.message); }
    finally { setDetailLoading(false); }
  };

  const handleImport = async () => {
    if (!detail) return;
    setImporting(true);
    try {
      if (importMode === "attach") {
        if (!attachVariantId) { toast.error("Sélectionne une variante"); setImporting(false); return; }
        const d = await invoke("attach_to_variant", {
          variant_id: attachVariantId, reference: detail.id, markup_percent: markup,
          vip_discount_percent: vipDiscount,
        });
        toast.success(`Variante liée — ${d.price} €`);
        setDetail(null); refetchShop(); loadAttachedVariants();
      } else {
        const d = await invoke("import_product", {
          product_id: detail.id,
          category_id: catId || null,
          subcategory_id: subId || null,
          markup_percent: markup,
          vip_discount_percent: vipDiscount,
        });
        toast.success(`Importé : ${d.name} — ${d.price} €`);
        setDetail(null); refetchShop(); loadImported();
      }
    } catch (e: any) { toast.error(e.message); }
    finally { setImporting(false); }
  };

  const handleSync = async (id: string) => {
    try {
      const d = await invoke("sync_product", { id, vip_discount_percent: vipDiscount });
      toast.success(`Mis à jour : ${d.price} € (stock ${d.stock})`);
      loadImported(); refetchShop();
    } catch (e: any) { toast.error(e.message); }
  };

  const handleUnlink = async (id: string) => {
    if (!confirm("Délier ce produit de CBD'EAU ? Le produit reste dans la boutique.")) return;
    try { await invoke("unlink_product", { id }); toast.success("Délié"); loadImported(); }
    catch (e: any) { toast.error(e.message); }
  };

  const handleSyncVariant = async (variantId: string) => {
    try {
      const d = await invoke("sync_variant", { variant_id: variantId, vip_discount_percent: vipDiscount });
      toast.success(`Variante mise à jour : ${d.price} €`);
      loadAttachedVariants(); refetchShop();
    } catch (e: any) { toast.error(e.message); }
  };

  const handleDetachVariant = async (variantId: string) => {
    if (!confirm("Délier cette variante de CBD'EAU ?")) return;
    try { await invoke("detach_variant", { variant_id: variantId }); toast.success("Variante déliée"); loadAttachedVariants(); }
    catch (e: any) { toast.error(e.message); }
  };

  const openEdit = (row: ImportedRow) => {
    setEditRow(row);
    setEditMarkup(Number((row.cbdeau_meta as any)?.markup_percent ?? 30));
  };

  const handleSaveEdit = async () => {
    if (!editRow) return;
    setEditSaving(true);
    try {
      const d = await invoke("update_markup", { id: editRow.id, markup_percent: editMarkup });
      toast.success(`Marge mise à jour — ${d.price} €`);
      setEditRow(null); loadImported(); refetchShop();
    } catch (e: any) { toast.error(e.message); }
    finally { setEditSaving(false); }
  };

  const subcats = useMemo(() => {
    const cat = categories.find((c) => c.id === catId);
    return cat?.subcategories || [];
  }, [categories, catId]);

  const detailBase = Number((detail as any)?.price ?? 0);
  const detailFinal = Math.round(detailBase * (1 + markup / 100) * 100) / 100;

  const filteredShop = useMemo(() => {
    if (!attachQuery.trim()) return shopProducts;
    const s = attachQuery.toLowerCase();
    return shopProducts.filter((p) => (p.name || "").toLowerCase().includes(s));
  }, [shopProducts, attachQuery]);

  const selectedShopProduct = shopProducts.find((p) => p.id === attachProductId);

  return (
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
          <Leaf className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">CBD'EAU API</h2>
        </div>
      }
    >

      {/* Connexion */}
      <div className="rounded-2xl p-4 mb-6 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2"><Plug size={16} className="text-primary" /><h3 className="font-semibold">Connexion</h3></div>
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
        {connected && feedInfo && (
          <p className="text-xs text-muted-foreground mb-3">
            Flux XML : <span className="text-foreground font-semibold">{feedInfo.count} produits</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2 mb-3">
          <Button size="sm" variant="outline" onClick={runPing} disabled={pingLoading}>
            <RefreshCw size={14} className="mr-1.5" /> Tester
          </Button>
          <p className="text-[11px] text-muted-foreground self-center">
            <KeyRound size={11} className="inline -mt-0.5" /> Clé stockée dans <code className="text-primary">CBDEAU_API_KEY</code>
          </p>
        </div>
        <div className="pt-3 border-t border-border/30">
          <Label className="text-xs">Remise additionnelle (%) — optionnelle</Label>
          <Input
            type="number" min={0} max={95} step={0.5}
            value={vipDiscount}
            onChange={(e) => setVipDiscount(Math.max(0, Math.min(95, Number(e.target.value) || 0)))}
            className="h-9 text-xs mt-1"
            placeholder="0"
          />
          <p className="text-[10px] text-muted-foreground mt-1">
            Les <span className="text-primary">prix Drop (VIP GOLD)</span> sont récupérés automatiquement depuis le flux CSV CBD'EAU. Laisse à 0 pour utiliser tes tarifs réels ; saisis une valeur uniquement pour appliquer une remise supplémentaire.
          </p>
        </div>
      </div>

      {/* Catalogue */}
      <div className="rounded-2xl p-4 mb-6 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2"><Search size={16} className="text-primary" /><h3 className="font-semibold">Catalogue CBD'EAU</h3></div>
          {results.length > 0 && (
            <span className="text-[10px] text-muted-foreground">
              {results.length}{total > results.length ? ` / ${total}` : ""}
            </span>
          )}
        </div>
        <div className="relative mb-2">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          {searching && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-primary" />}
          <Input placeholder="Nom, référence, EAN ou idcbdeau…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9 pr-9 h-11" />
        </div>

        <div className="grid grid-cols-2 gap-2 mb-3">
          <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
            <input type="checkbox" checked={hideUnavail} onChange={(e) => setHideUnavail(e.target.checked)} className="accent-primary" />
            Cacher rupture
          </label>
          <Select value={catFilter || "all"} onValueChange={(v) => setCatFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Catégorie" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toutes catégories</SelectItem>
              {allCats.slice(0, 200).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-2 admin-inner-scroll pr-1">
          {results.map((p) => (
            <button key={p.id} onClick={() => openImport(p)}
              className="rounded-xl p-2 bg-background/60 border border-border/40 hover:border-primary/60 transition text-left">
              <div className="aspect-square rounded-lg overflow-hidden bg-card mb-2 flex items-center justify-center">
                {p.image ? <img src={p.image} alt={p.name} className="w-full h-full object-cover" loading="lazy" />
                  : <span className="text-2xl text-muted-foreground">{initial(p.name)}</span>}
              </div>
              <p className="text-[11px] font-medium line-clamp-2 min-h-[2.4em]">{p.name}</p>
              <div className="flex items-center justify-between mt-1">
                <span className="text-[11px] text-primary font-semibold">{(p.price ?? 0).toFixed(2)} €</span>
                <span className={`text-[10px] ${(p.qty || 0) > 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {(p.qty || 0) > 0 ? `Stock ${p.qty}` : "Rupture"}
                </span>
              </div>
              <p className="text-[9px] text-muted-foreground mt-0.5">REF {p.reference}</p>
            </button>
          ))}
        </div>

        {results.length === 0 && !searching && (
          <p className="text-xs text-muted-foreground text-center py-6">Aucun produit. Tape un nom, ou choisis une catégorie.</p>
        )}

        {results.length < total && (
          <div className="mt-4 flex justify-center">
            <Button size="sm" variant="outline" onClick={handleLoadMore} disabled={loadingMore}>
              {loadingMore ? <Loader2 size={14} className="animate-spin mr-1.5" /> : null}
              Afficher 40 de plus ({results.length}/{total})
            </Button>
          </div>
        )}
      </div>

      {/* Variantes liées */}
      {attachedVariants.length > 0 && (
        <div className="rounded-2xl p-4 mb-6 bg-card/50 backdrop-blur-md card-neon-border">
          <div className="flex items-center gap-2 mb-3">
            <Link2 size={16} className="text-primary" />
            <h3 className="font-semibold">Variantes liées ({attachedVariants.length})</h3>
          </div>
          <div className="space-y-2">
            {attachedVariants.map((v) => (
              <div key={v.id} className="flex items-center gap-2 p-2 rounded-lg bg-background/50 border border-border/30">
                <div className="w-8 h-8 rounded-md bg-card flex items-center justify-center overflow-hidden shrink-0">
                  {v.product_image ? <img src={v.product_image} alt="" className="w-full h-full object-cover" />
                    : <span className="text-xs">{initial(v.product_name)}</span>}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate">{v.product_name}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{v.label} • {v.price.toFixed(2)} € • REF {v.cbdeau_reference}</p>
                </div>
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleSyncVariant(v.id)}><RefreshCw size={12} /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-red-400" onClick={() => handleDetachVariant(v.id)}><Unlink size={12} /></Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Importés */}
      <div className="rounded-2xl p-4 mb-6 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center gap-2 mb-3"><Package size={16} className="text-primary" /><h3 className="font-semibold">Produits importés ({imported.length})</h3></div>
        {importedLoading ? (
          <Loader2 className="animate-spin mx-auto" size={20} />
        ) : imported.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">Aucun produit CBD'EAU importé.</p>
        ) : (
          <div className="space-y-2">
            {imported.map((row) => (
              <div key={row.id} className="flex items-center gap-2 p-2 rounded-lg bg-background/50 border border-border/30">
                <div className="w-10 h-10 rounded-md bg-card flex items-center justify-center overflow-hidden shrink-0">
                  {row.image_url ? <img src={row.image_url} alt="" className="w-full h-full object-cover" />
                    : <Package size={16} className="text-muted-foreground" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate">{(row.cbdeau_meta as any)?.name || row.cbdeau_reference}</p>
                  <p className="text-[10px] text-muted-foreground">REF {row.cbdeau_reference} • {row.price.toFixed(2)} € • marge {(row.cbdeau_meta as any)?.markup_percent ?? 0}%</p>
                </div>
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(row)}><Pencil size={12} /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleSync(row.id)}><RefreshCw size={12} /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-red-400" onClick={() => handleUnlink(row.id)}><Trash2 size={12} /></Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Dialog import */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">{detail?.name || "Importer"}</DialogTitle>
            <DialogDescription className="text-xs">
              {detail?.url && <a href={detail.url} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-1">Voir sur cbdeau.fr <ExternalLink size={10} /></a>}
            </DialogDescription>
          </DialogHeader>
          {detailLoading ? <Loader2 className="animate-spin mx-auto my-6" /> : detail && (
            <div className="space-y-3">
              {detail.image && <img src={detail.image} alt={detail.name} className="w-full aspect-square object-cover rounded-lg" />}
              <div className="text-xs space-y-1">
                {vipDiscount > 0 ? (
                  <>
                    <p>Prix public TTC : <span className="text-muted-foreground line-through">{(detail as any).price_public?.toFixed(2)} €</span></p>
                    <p>Ton prix VIP TTC (-{vipDiscount}%) : <span className="text-primary font-semibold">{detail.price?.toFixed(2)} €</span></p>
                  </>
                ) : (
                  <>
                    <p>Prix HT : <span className="text-foreground">{detail.price_ht?.toFixed(2)} €</span></p>
                    <p>Prix TTC ({detail.tva}%) : <span className="text-foreground font-semibold">{detail.price?.toFixed(2)} €</span></p>
                  </>
                )}
                <p>Stock : <span className={`${(detail.qty || 0) > 0 ? "text-emerald-400" : "text-red-400"}`}>{detail.qty}</span></p>
                {detail.ean13 && <p>EAN : <span className="text-muted-foreground">{detail.ean13}</span></p>}
                {detail.categories?.length ? <p className="text-muted-foreground">{detail.categories.join(" • ")}</p> : null}
              </div>

              <div className="flex gap-2 text-xs">
                <button onClick={() => setImportMode("new")} className={`flex-1 py-2 rounded-lg border transition ${importMode === "new" ? "border-primary bg-primary/10 text-primary" : "border-border/40"}`}>Nouveau produit</button>
                <button onClick={() => setImportMode("attach")} className={`flex-1 py-2 rounded-lg border transition ${importMode === "attach" ? "border-primary bg-primary/10 text-primary" : "border-border/40"}`}>Lier à une variante</button>
              </div>

              {importMode === "new" ? (
                <>
                  <div>
                    <Label className="text-xs">Menu</Label>
                    <Select value={catId || "none"} onValueChange={(v) => { setCatId(v === "none" ? "" : v); setSubId(""); }}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Aucun" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Aucun</SelectItem>
                        {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {subcats.length > 0 && (
                    <div>
                      <Label className="text-xs">Sous-catégorie</Label>
                      <Select value={subId || "none"} onValueChange={(v) => setSubId(v === "none" ? "" : v)}>
                        <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Aucune" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Aucune</SelectItem>
                          {subcats.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <Label className="text-xs">Produit existant</Label>
                    <Input placeholder="Rechercher…" value={attachQuery} onChange={(e) => setAttachQuery(e.target.value)} className="h-9 text-xs mb-1" />
                    <div className="max-h-32 overflow-y-auto space-y-1 border border-border/40 rounded-lg p-1">
                      {filteredShop.slice(0, 30).map((p) => (
                        <button key={p.id} onClick={() => { setAttachProductId(p.id); setAttachVariantId(""); }}
                          className={`w-full text-left text-xs p-1.5 rounded-sm ${attachProductId === p.id ? "bg-primary/15 text-primary" : "hover:bg-card"}`}>
                          {p.name} <span className="text-[10px] text-muted-foreground">({p.variants?.length || 0} var.)</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  {selectedShopProduct && (
                    <div>
                      <Label className="text-xs">Variante</Label>
                      <Select value={attachVariantId || "none"} onValueChange={(v) => setAttachVariantId(v === "none" ? "" : v)}>
                        <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Choisir…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">—</SelectItem>
                          {(selectedShopProduct.variants || []).map((v: any) => (
                            <SelectItem key={v.id} value={v.id}>
                              {v.label || "(sans nom)"} — {v.price.toFixed(2)} €
                              {v.cbdeau_reference ? " 🔗" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              )}

              <div>
                <Label className="text-xs">Marge (%)</Label>
                <Input type="number" value={markup} onChange={(e) => setMarkup(Number(e.target.value))} className="h-9 text-xs" />
                <p className="text-[10px] text-muted-foreground mt-1">
                  Prix final : <span className="text-primary font-semibold">{detailFinal.toFixed(2)} €</span> (base TTC {detailBase.toFixed(2)} € × {(1 + markup / 100).toFixed(2)})
                </p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetail(null)}>Annuler</Button>
            <Button onClick={handleImport} disabled={importing || detailLoading}>
              {importing && <Loader2 className="animate-spin mr-1.5" size={14} />}
              {importMode === "attach" ? "Lier" : "Importer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog edit marge */}
      <Dialog open={!!editRow} onOpenChange={(o) => !o && setEditRow(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="text-base">Modifier la marge</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Label className="text-xs">Marge (%)</Label>
            <Input type="number" value={editMarkup} onChange={(e) => setEditMarkup(Number(e.target.value))} className="h-9 text-xs" />
            {editRow && (() => {
              const base = Number((editRow.cbdeau_meta as any)?.base_price_ttc || 0);
              const final = Math.round(base * (1 + editMarkup / 100) * 100) / 100;
              return <p className="text-[10px] text-muted-foreground">Nouveau prix : <span className="text-primary font-semibold">{final.toFixed(2)} €</span></p>;
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditRow(null)}>Annuler</Button>
            <Button onClick={handleSaveEdit} disabled={editSaving}>
              {editSaving && <Loader2 className="animate-spin mr-1.5" size={14} />} Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminFixedPage>
  );
};

export default AdminCBDEau;
