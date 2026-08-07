import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Ticket, Search, KeyRound, Loader2, Plug, CheckCircle2, AlertCircle, RefreshCw, Package, Trash2, Download, Pencil, ExternalLink } from "lucide-react";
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
import { bitrefillAdminInvoke } from "@/lib/commerce/commerce-admin-client";

type BrPackage = { id?: string; value?: string | number; price_eur?: number; eur_price?: number; price?: number; currency?: string };
type BrProduct = {
  id: string;
  name: string;
  image?: string;
  images?: string[];
  country?: string;
  country_code?: string;
  currency?: string;
  packages?: BrPackage[];
  range?: { min?: number; max?: number };
  type?: string;
  in_stock?: boolean;
  recipient_type?: string;
};

const pickImage = (p: any): string | null => {
  const raw = p?.image || p?.images?.[0] || p?.logoImage || p?.logo || p?.icon || null;
  if (!raw || typeof raw !== "string") return null;
  if (raw.startsWith("//")) return "https:" + raw;
  if (raw.startsWith("http")) return raw;
  return "https://www.bitrefill.com" + (raw.startsWith("/") ? raw : "/" + raw);
};

type ImportedRow = {
  id: string;
  price: number;
  image_url: string | null;
  bitrefill_product_id: string;
  bitrefill_package_id: string;
  bitrefill_currency: string | null;
  bitrefill_country: string | null;
  bitrefill_meta: Record<string, unknown> | null;
  created_at: string;
};

const ANY_COUNTRY = "any";
const COUNTRIES = [ANY_COUNTRY, "US", "FR", "GB", "DE", "ES", "IT", "BR", "CA", "AU", "JP", "IN", "MX"];

const countryFlag = (code?: string | null) => {
  if (!code || code.length !== 2) return "🌍";
  const base = 0x1f1e6;
  const cc = code.toUpperCase();
  return String.fromCodePoint(base + (cc.charCodeAt(0) - 65)) + String.fromCodePoint(base + (cc.charCodeAt(1) - 65));
};

const productInitial = (name?: string) => (name || "?").trim().charAt(0).toUpperCase();

const bitrefillUrl = (id: string) => `https://www.bitrefill.com/buy/${encodeURIComponent(id)}`;

const AdminBitrefill = ({ onBack }: { onBack: () => void }) => {
  const { categories, refetch: refetchShop } = useShopData();
  const [pingLoading, setPingLoading] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [balance, setBalance] = useState<any>(null);

  const [q, setQ] = useState("");
  const [country, setCountry] = useState(ANY_COUNTRY);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [results, setResults] = useState<BrProduct[]>([]);
  const [skip, setSkip] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const PAGE_SIZE = 40;


  const [detail, setDetail] = useState<BrProduct | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pkgIds, setPkgIds] = useState<string[]>([]);
  const [catId, setCatId] = useState<string>("");
  const [subId, setSubId] = useState<string>("");
  const [markup, setMarkup] = useState<number>(15);
  const [importing, setImporting] = useState(false);

  const [imported, setImported] = useState<ImportedRow[]>([]);
  const [importedLoading, setImportedLoading] = useState(false);

  // Edit dialog state
  const [editRow, setEditRow] = useState<ImportedRow | null>(null);
  const [editDetail, setEditDetail] = useState<BrProduct | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editPkgIds, setEditPkgIds] = useState<string[]>([]);
  const [editMarkup, setEditMarkup] = useState<number>(15);
  const [editSaving, setEditSaving] = useState(false);

  const invoke = async (action: string, payload: Record<string, unknown> = {}) => {
    const session_token = localStorage.getItem("plugs_market_token");
    const { data, error } = await bitrefillAdminInvoke({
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

  useEffect(() => { runPing(); loadImported(); /* eslint-disable-next-line */ }, []);

  // Auto-search avec debounce
  useEffect(() => {
    if (!q.trim()) { setResults([]); return; }
    const t = setTimeout(() => { handleSearch(); }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [q, country]);

  const handleSearch = async (nextSkip = 0, append = false) => {
    if (append) setLoadingMore(true); else setSearching(true);
    try {
      const d = await invoke("search", {
        q, country: country === ANY_COUNTRY ? "" : country,
        limit: PAGE_SIZE, skip: nextSkip,
      });
      const list: BrProduct[] = Array.isArray(d.products) ? d.products : (d.products?.products || []);
      setResults((prev) => append ? [...prev, ...list] : list);
      setSkip(nextSkip);
      setHasMore(list.length >= PAGE_SIZE);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSearching(false);
      setLoadingMore(false);
    }
  };

  const handleLoadMore = () => handleSearch(skip + PAGE_SIZE, true);


  const openImport = async (p: BrProduct) => {
    setDetail(p);
    setPkgIds([]);
    setCatId("");
    setSubId("");
    setMarkup(15);
    setDetailLoading(true);
    try {
      const d = await invoke("product_detail", { id: p.id });
      setDetail(d.product);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const togglePkg = (id: string) => {
    setPkgIds((cur) => cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };
  const toggleAllPkgs = () => {
    const all = (detail?.packages || []).map((p) => p.id || String(p.value));
    setPkgIds((cur) => cur.length === all.length ? [] : all);
  };

  const handleImport = async () => {
    if (!detail || pkgIds.length === 0) { toast.error("Choisis au moins un package"); return; }
    setImporting(true);
    try {
      const d = await invoke("import_product", {
        product_id: detail.id,
        package_ids: pkgIds,
        category_id: catId || null,
        subcategory_id: subId || null,
        markup_percent: markup,
      });
      const label = d.variants > 1 ? `${d.variants} déclinaisons à partir de ${d.price_from} €` : `${d.price_from} €`;
      toast.success(`Produit importé : ${d.name} — ${label}`);
      setDetail(null);
      refetchShop();
      loadImported();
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
    if (!confirm("Délier ce produit de Bitrefill ? Le produit reste dans la boutique mais ne sera plus synchronisé.")) return;
    try {
      await invoke("unlink_product", { id });
      toast.success("Produit délié");
      loadImported();
    } catch (e: any) { toast.error(e.message); }
  };

  const openEdit = async (row: ImportedRow) => {
    setEditRow(row);
    setEditDetail(null);
    const meta: any = row.bitrefill_meta || {};
    const variantPackages: Record<string, string> = meta?.variant_packages || {};
    const preselected = Object.values(variantPackages).map(String);
    setEditPkgIds(preselected.length ? preselected : [String(row.bitrefill_package_id)]);
    setEditMarkup(Number(meta?.markup_percent ?? 15));
    setEditLoading(true);
    try {
      const d = await invoke("product_detail", { id: row.bitrefill_product_id });
      setEditDetail(d.product);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setEditLoading(false);
    }
  };

  const toggleEditPkg = (id: string) => {
    setEditPkgIds((cur) => cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };
  const toggleAllEditPkgs = () => {
    const all = (editDetail?.packages || []).map((p) => p.id || String(p.value));
    setEditPkgIds((cur) => cur.length === all.length ? [] : all);
  };

  const handleSaveEdit = async () => {
    if (!editRow || editPkgIds.length === 0) { toast.error("Choisis au moins un package"); return; }
    setEditSaving(true);
    try {
      const d = await invoke("update_variants", {
        id: editRow.id,
        package_ids: editPkgIds,
        markup_percent: editMarkup,
      });
      toast.success(`Variantes mises à jour : ${d.variants} déclinaison${d.variants > 1 ? "s" : ""} — dès ${d.price_from} €`);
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

  return (
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
          <Ticket className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Bitrefill API</h2>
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
            <Badge variant="destructive"><AlertCircle size={12} className="mr-1" /> Token invalide</Badge>
          ) : (
            <Badge variant="outline"><AlertCircle size={12} className="mr-1" /> Non configuré</Badge>
          )}
        </div>
        {connected && balance && (
          <p className="text-xs text-muted-foreground mb-3">
            Solde Bitrefill : <span className="text-foreground font-semibold">{balance.balance ?? balance.amount ?? "—"} {balance.currency || "EUR"}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={runPing} disabled={pingLoading}>
            <RefreshCw size={14} className="mr-1.5" /> Tester
          </Button>
          <p className="text-[11px] text-muted-foreground self-center">
            <KeyRound size={11} className="inline -mt-0.5" /> Token stocké dans le secret <code className="text-primary">BITREFILL_API_KEY</code>
          </p>
        </div>
      </div>

      {/* Recherche */}
      <div className="rounded-2xl p-4 mb-6 bg-card/50 backdrop-blur-md card-neon-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Search size={16} className="text-primary" />
            <h3 className="font-semibold">Catalogue Bitrefill</h3>
          </div>
          {results.length > 0 && (
            <span className="text-[10px] text-muted-foreground">{results.length} résultat{results.length > 1 ? "s" : ""}</span>
          )}
        </div>
        <div className="flex gap-2 mb-1">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            {searching && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-primary" />}
            <Input
              placeholder="Rechercher : amazon, netflix, steam, eSIM…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9 pr-9 h-11"
            />
          </div>
          <Select value={country} onValueChange={setCountry}>
            <SelectTrigger className="w-[88px] h-11"><SelectValue placeholder="Pays" /></SelectTrigger>
            <SelectContent>
              {COUNTRIES.map((c) => (
                <SelectItem key={c} value={c}>
                  <span className="mr-1">{c === ANY_COUNTRY ? "🌍" : countryFlag(c)}</span>
                  {c === ANY_COUNTRY ? "Tous" : c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-[10px] text-muted-foreground mb-3">Tapez pour rechercher automatiquement.</p>

        {searching && results.length === 0 && (
          <div className="py-8 flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="animate-spin" size={20} />
            <p className="text-xs">Recherche en cours…</p>
          </div>
        )}

        {!searching && q.trim() && results.length === 0 && (
          <div className="py-8 text-center">
            <Package className="mx-auto mb-2 text-muted-foreground/60" size={28} />
            <p className="text-xs text-muted-foreground">Aucun produit trouvé pour "{q}"</p>
          </div>
        )}

        {results.length > 0 && (
          <div className="grid grid-cols-2 gap-3 mt-2 admin-inner-scroll pr-1">
            {results.map((p) => {
              const img = pickImage(p);
              const cc = p.country_code || p.country || "";
              const inStock = p.in_stock !== false;
              const url = bitrefillUrl(p.id);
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
                      {img ? (
                        <img
                          src={img}
                          alt={p.name}
                          loading="lazy"
                          className="w-full h-full object-contain p-2 group-hover:scale-105 transition-transform"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.remove("hidden"); }}
                        />
                      ) : null}
                      <div className={`${img ? "hidden " : ""}absolute inset-0 flex items-center justify-center font-display text-3xl font-bold text-primary/70`}>
                        {productInitial(p.name)}
                      </div>
                      {cc && (
                        <span className="absolute top-1.5 left-1.5 text-[10px] bg-background/80 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-border/40">
                          {countryFlag(cc)} {cc}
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
                        <p className="text-[10px] text-muted-foreground">{p.currency || "—"}</p>
                        {p.packages && p.packages.length > 0 && (
                          <span className="text-[9px] text-primary/80">{p.packages.length} montants</span>
                        )}
                      </div>
                    </div>
                  </button>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    title="Voir sur Bitrefill"
                    className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1 text-[10px] bg-background/80 hover:bg-primary/20 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-border/40 hover:border-primary/60 text-primary transition"
                  >
                    <ExternalLink size={11} />
                  </a>
                </div>
              );
            })}
          </div>
        )}

        {results.length > 0 && hasMore && (
          <div className="mt-4 flex flex-col items-center gap-1">
            <Button size="sm" variant="outline" onClick={handleLoadMore} disabled={loadingMore}>
              {loadingMore ? <Loader2 className="animate-spin mr-2" size={14} /> : null}
              Afficher 40 de plus
            </Button>
            <p className="text-[10px] text-muted-foreground">{results.length} produits chargés</p>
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
          <p className="text-xs text-muted-foreground text-center py-4">Aucun produit Bitrefill importé.</p>
        ) : (
          <ul className="space-y-2">
            {imported.map((r) => (
              <li key={r.id} className="flex items-center gap-3 p-2 rounded-lg bg-background/40 border border-border/40">
                {r.image_url ? (
                  <img
                    src={r.image_url}
                    alt=""
                    className="w-10 h-10 object-contain rounded-sm bg-background/60 p-0.5"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.remove("hidden"); }}
                  />
                ) : null}
                <div className={`${r.image_url ? "hidden " : ""}w-10 h-10 rounded-sm bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center text-xs font-bold text-primary`}>
                  {productInitial((r.bitrefill_meta as any)?.name || r.bitrefill_product_id)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{(r.bitrefill_meta as any)?.name || r.bitrefill_product_id}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {(r.bitrefill_meta as any)?.value || r.bitrefill_package_id} · {r.bitrefill_currency} · {r.price} €
                  </p>
                </div>
                <Button asChild size="icon" variant="ghost" title="Voir sur Bitrefill">
                  <a href={bitrefillUrl(r.bitrefill_product_id)} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={14} className="text-primary" />
                  </a>
                </Button>
                <Button size="icon" variant="ghost" onClick={() => handleSync(r.id)} title="Resync"><RefreshCw size={14} /></Button>
                <Button size="icon" variant="ghost" onClick={() => openEdit(r)} title="Modifier les variantes"><Pencil size={14} className="text-primary" /></Button>
                <Button size="icon" variant="ghost" onClick={() => handleUnlink(r.id)} title="Délier"><Trash2 size={14} className="text-destructive" /></Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Dialog import */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Download size={18} className="text-primary" /> Importer {detail?.name}</DialogTitle>
            <DialogDescription>Sélectionne un ou plusieurs montants — chacun deviendra une déclinaison du produit.</DialogDescription>
            {detail && (
              <a
                href={bitrefillUrl(detail.id)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline w-fit"
              >
                <ExternalLink size={11} /> Voir la page sur Bitrefill
              </a>
            )}
          </DialogHeader>

          {detailLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <Label className="text-xs">Packages / Montants ({pkgIds.length}/{detail?.packages?.length || 0})</Label>
                  <button type="button" onClick={toggleAllPkgs} className="text-[10px] text-primary hover:underline">
                    {pkgIds.length === (detail?.packages?.length || 0) ? "Tout désélectionner" : "Tout sélectionner"}
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-border/40 divide-y divide-border/30 bg-background/40">
                  {(detail?.packages || []).map((p) => {
                    const id = p.id || String(p.value);
                    const base = Number(p.price_eur ?? p.eur_price ?? p.price ?? 0);
                    const final = Math.round(base * (1 + markup / 100) * 100) / 100;
                    const checked = pkgIds.includes(id);
                    return (
                      <label
                        key={id}
                        className={`flex items-center gap-2 px-2.5 py-2 cursor-pointer text-xs hover:bg-primary/5 ${checked ? "bg-primary/10" : ""}`}
                      >
                        <input
                          type="checkbox"
                          className="accent-primary"
                          checked={checked}
                          onChange={() => togglePkg(id)}
                        />
                        <span className="flex-1 truncate">
                          <span className="font-semibold">{p.value} {p.currency || detail?.currency || ""}</span>
                        </span>
                        <span className="text-muted-foreground">achat {base.toFixed(2)} €</span>
                        <span className="font-bold text-primary">→ {final.toFixed(2)} €</span>
                      </label>
                    );
                  })}
                  {(detail?.packages || []).length === 0 && (
                    <p className="text-[11px] text-muted-foreground text-center py-4">Aucun package disponible.</p>
                  )}
                </div>
              </div>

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

              <div>
                <Label className="text-xs">Marge (%)</Label>
                <Input type="number" value={markup} onChange={(e) => setMarkup(Number(e.target.value) || 0)} min={0} max={300} />
              </div>

              {pkgIds.length > 0 && (
                <div className="text-xs p-2 rounded-lg bg-primary/5 border border-primary/20">
                  <span className="font-bold text-primary">{pkgIds.length}</span> déclinaison{pkgIds.length > 1 ? "s" : ""} sera{pkgIds.length > 1 ? "nt" : ""} créée{pkgIds.length > 1 ? "s" : ""} sur ce produit.
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetail(null)} disabled={importing}>Annuler</Button>
            <Button onClick={handleImport} disabled={importing || pkgIds.length === 0}>
              {importing ? <Loader2 className="animate-spin" size={16} /> : `Importer ${pkgIds.length || ""}`.trim()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog édition variantes */}
      <Dialog open={!!editRow} onOpenChange={(o) => !o && setEditRow(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Pencil size={18} className="text-primary" /> Modifier les variantes</DialogTitle>
            <DialogDescription>Ajoute ou retire des montants — les déclinaisons du produit seront recréées.</DialogDescription>
            {editRow && (
              <a
                href={bitrefillUrl(editRow.bitrefill_product_id)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline w-fit"
              >
                <ExternalLink size={11} /> Voir la page sur Bitrefill
              </a>
            )}
          </DialogHeader>

          {editLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <Label className="text-xs">Packages / Montants ({editPkgIds.length}/{editDetail?.packages?.length || 0})</Label>
                  <button type="button" onClick={toggleAllEditPkgs} className="text-[10px] text-primary hover:underline">
                    {editPkgIds.length === (editDetail?.packages?.length || 0) ? "Tout désélectionner" : "Tout sélectionner"}
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-border/40 divide-y divide-border/30 bg-background/40">
                  {(editDetail?.packages || []).map((p) => {
                    const id = p.id || String(p.value);
                    const base = Number(p.price_eur ?? p.eur_price ?? p.price ?? 0);
                    const final = Math.round(base * (1 + editMarkup / 100) * 100) / 100;
                    const checked = editPkgIds.includes(id);
                    return (
                      <label
                        key={id}
                        className={`flex items-center gap-2 px-2.5 py-2 cursor-pointer text-xs hover:bg-primary/5 ${checked ? "bg-primary/10" : ""}`}
                      >
                        <input type="checkbox" className="accent-primary" checked={checked} onChange={() => toggleEditPkg(id)} />
                        <span className="flex-1 truncate">
                          <span className="font-semibold">{p.value} {p.currency || editDetail?.currency || ""}</span>
                        </span>
                        <span className="text-muted-foreground">achat {base.toFixed(2)} €</span>
                        <span className="font-bold text-primary">→ {final.toFixed(2)} €</span>
                      </label>
                    );
                  })}
                  {(editDetail?.packages || []).length === 0 && (
                    <p className="text-[11px] text-muted-foreground text-center py-4">Aucun package disponible.</p>
                  )}
                </div>
              </div>

              <div>
                <Label className="text-xs">Marge (%)</Label>
                <Input type="number" value={editMarkup} onChange={(e) => setEditMarkup(Number(e.target.value) || 0)} min={0} max={300} />
              </div>

              {editPkgIds.length > 0 && (
                <div className="text-xs p-2 rounded-lg bg-primary/5 border border-primary/20">
                  <span className="font-bold text-primary">{editPkgIds.length}</span> déclinaison{editPkgIds.length > 1 ? "s" : ""} sera{editPkgIds.length > 1 ? "nt" : ""} appliquée{editPkgIds.length > 1 ? "s" : ""} sur ce produit.
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditRow(null)} disabled={editSaving}>Annuler</Button>
            <Button onClick={handleSaveEdit} disabled={editSaving || editPkgIds.length === 0}>
              {editSaving ? <Loader2 className="animate-spin" size={16} /> : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminFixedPage>
  );
};

export default AdminBitrefill;
