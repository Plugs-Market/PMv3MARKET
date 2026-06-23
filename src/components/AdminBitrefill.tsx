import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Ticket, Search, KeyRound, Loader2, Plug, CheckCircle2, AlertCircle, RefreshCw, Package, Trash2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useShopData } from "@/hooks/useShopData";
import { toast } from "sonner";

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

const AdminBitrefill = ({ onBack }: { onBack: () => void }) => {
  const { categories, refetch: refetchShop } = useShopData();
  const [pingLoading, setPingLoading] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [balance, setBalance] = useState<any>(null);

  const [q, setQ] = useState("");
  const [country, setCountry] = useState(ANY_COUNTRY);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<BrProduct[]>([]);

  const [detail, setDetail] = useState<BrProduct | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pkgId, setPkgId] = useState<string>("");
  const [catId, setCatId] = useState<string>("");
  const [subId, setSubId] = useState<string>("");
  const [markup, setMarkup] = useState<number>(15);
  const [importing, setImporting] = useState(false);

  const [imported, setImported] = useState<ImportedRow[]>([]);
  const [importedLoading, setImportedLoading] = useState(false);

  const invoke = async (action: string, payload: Record<string, unknown> = {}) => {
    const session_token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-bitrefill", {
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

  const handleSearch = async () => {
    setSearching(true);
    try {
      const d = await invoke("search", { q, country: country === ANY_COUNTRY ? "" : country, limit: 40 });
      const list = Array.isArray(d.products) ? d.products : (d.products?.products || []);
      setResults(list);
      if (!list.length) toast.info("Aucun résultat");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSearching(false);
    }
  };

  const openImport = async (p: BrProduct) => {
    setDetail(p);
    setPkgId("");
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

  const handleImport = async () => {
    if (!detail || !pkgId) { toast.error("Choisis un package"); return; }
    setImporting(true);
    try {
      const d = await invoke("import_product", {
        product_id: detail.id,
        package_id: pkgId,
        category_id: catId || null,
        subcategory_id: subId || null,
        markup_percent: markup,
      });
      toast.success(`Produit importé : ${d.name} — ${d.price} €`);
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

  const subcats = useMemo(() => {
    const cat = categories.find((c) => c.id === catId);
    return cat?.subcategories || [];
  }, [categories, catId]);

  return (
    <div className="px-4 py-6 pb-32 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <Ticket className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Bitrefill API</h2>
      </div>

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
        <div className="flex items-center gap-2 mb-3">
          <Search size={16} className="text-primary" />
          <h3 className="font-semibold">Catalogue Bitrefill</h3>
        </div>
        <div className="flex gap-2 mb-3">
          <Input placeholder="amazon, netflix, eSIM…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleSearch()} />
          <Select value={country} onValueChange={setCountry}>
            <SelectTrigger className="w-28"><SelectValue placeholder="Pays" /></SelectTrigger>
            <SelectContent>
              {COUNTRIES.map((c) => <SelectItem key={c} value={c}>{c === ANY_COUNTRY ? "Tous" : c}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button onClick={handleSearch} disabled={searching}>
            {searching ? <Loader2 className="animate-spin" size={16} /> : <Search size={16} />}
          </Button>
        </div>

        {results.length > 0 && (
          <div className="grid grid-cols-2 gap-2 mt-3">
            {results.map((p) => (
              <button key={p.id} onClick={() => openImport(p)} className="text-left rounded-xl p-2 bg-background/40 hover:bg-primary/10 border border-border/40 hover:border-primary/40 transition">
                {p.image ? <img src={p.image} alt={p.name} className="w-full h-20 object-contain rounded-lg mb-1.5" /> : <div className="w-full h-20 rounded-lg bg-muted mb-1.5" />}
                <p className="text-xs font-semibold line-clamp-1">{p.name}</p>
                <p className="text-[10px] text-muted-foreground">{p.country_code || p.country || ""} · {p.currency || ""}</p>
              </button>
            ))}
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
                {r.image_url ? <img src={r.image_url} alt="" className="w-10 h-10 object-contain rounded" /> : <div className="w-10 h-10 rounded bg-muted" />}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{(r.bitrefill_meta as any)?.name || r.bitrefill_product_id}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {(r.bitrefill_meta as any)?.value || r.bitrefill_package_id} · {r.bitrefill_currency} · {r.price} €
                  </p>
                </div>
                <Button size="icon" variant="ghost" onClick={() => handleSync(r.id)} title="Resync"><RefreshCw size={14} /></Button>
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
            <DialogDescription>Choisis le montant, la catégorie de destination et la marge.</DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-3">
              <div>
                <Label className="text-xs">Package / Montant</Label>
                <Select value={pkgId} onValueChange={setPkgId}>
                  <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
                  <SelectContent>
                    {(detail?.packages || []).map((p) => {
                      const id = p.id || String(p.value);
                      const price = p.price_eur ?? p.eur_price ?? p.price ?? 0;
                      return (
                        <SelectItem key={id} value={id}>
                          {p.value} {p.currency || detail?.currency || ""} — {Number(price).toFixed(2)} € (achat)
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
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

              {pkgId && (() => {
                const p = (detail?.packages || []).find((x) => (x.id || String(x.value)) === pkgId);
                const base = Number(p?.price_eur ?? p?.eur_price ?? p?.price ?? 0);
                const final = Math.round(base * (1 + markup / 100) * 100) / 100;
                return (
                  <div className="text-xs p-2 rounded-lg bg-primary/5 border border-primary/20">
                    Prix de vente boutique : <span className="font-bold text-primary">{final.toFixed(2)} €</span> <span className="text-muted-foreground">(achat {base.toFixed(2)} €)</span>
                  </div>
                );
              })()}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetail(null)} disabled={importing}>Annuler</Button>
            <Button onClick={handleImport} disabled={importing || !pkgId}>
              {importing ? <Loader2 className="animate-spin" size={16} /> : "Importer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminBitrefill;
