import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, KeyRound, Plus, Trash2, Loader2, Eye, Copy, Upload, Package,
  ChevronDown, ChevronRight, AlertTriangle, Link2, Save, Search,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import AdminFixedPage from "@/components/AdminFixedPage";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { keysInvoke } from "@/lib/keys/keys-admin-client";

type Variant = {
  id: string; pack_id: string; label: string; sort_order: number;
  low_stock_threshold: number; available: number; used: number; total: number; low: boolean;
};
type Pack = {
  id: string; title: string; description: string | null; is_active: boolean;
  sort_order: number; variants: Variant[]; available: number; used: number;
};
type StoredKey = {
  id: string; masked: string; note: string | null; is_used: boolean;
  used_at: string | null; order_id: string | null; created_at: string;
};
type ProductVariantLite = {
  id: string; label: string; group_name: string; full_label: string;
  key_variant_id: string; available: number; keys_per_unit?: number;
};
type ProductLite = {
  id: string; name: string; key_pack_id: string | null;
  default_key_variant_id: string; default_keys_per_unit?: number; variants: ProductVariantLite[];
};
type PendingOrder = {
  order_item_id: string; order_id: string; status: string; created_at: string;
  product_name: string; variant_label: string; quantity: number;
};


const call = async (action: string, payload: Record<string, unknown> = {}) => {
  const token = localStorage.getItem("plugs_market_token");
  const { data, error } = await keysInvoke({ body: { action, session_token: token, ...payload } });
  if (error) throw new Error(error.message);
  if (!data?.success) throw new Error(data?.error || "Erreur");
  return data as any;
};

const AdminKeysStorage = ({ onBack }: { onBack: () => void }) => {
  const [tab, setTab] = useState<"packs" | "stock" | "link">("packs");
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    try {
      const d = await call("overview");
      setPacks(d.packs || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { reload(); }, []);

  return (
    <AdminFixedPage
      header={
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <KeyRound className="text-primary" size={24} />
            <h2 className="font-display text-xl font-bold neon-text flex-1">Keys Storage</h2>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {([["packs", "Packs"], ["stock", "Stock"], ["link", "Boutique"]] as const).map(([id, label]) => (
              <Button
                key={id}
                size="sm"
                variant={tab === id ? "default" : "outline"}
                className="rounded-xl text-xs"
                onClick={() => setTab(id as typeof tab)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      }
    >
      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : tab === "packs" ? (
        <PacksTab packs={packs} reload={reload} />
      ) : tab === "stock" ? (
        <StockTab packs={packs} reload={reload} />
      ) : (
        <LinkTab packs={packs} />
      )}
      <ScrollToTopButton />
    </AdminFixedPage>
  );
};

/* -------------------------------- Packs ---------------------------------- */

function LowStockAlert({ packs, onOpenPack }: { packs: Pack[]; onOpenPack: (packId: string) => void }) {
  const lowVariants = useMemo(() => packs.flatMap((p) =>
    p.variants
      .filter((v) => v.available <= 0 || v.low)
      .map((v) => ({ pack: p, variant: v, empty: v.available <= 0 }))
  ), [packs]);

  if (lowVariants.length === 0) return null;

  return (
    <div className="p-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 backdrop-blur space-y-2">
      <div className="flex items-center gap-2 text-amber-400">
        <AlertTriangle size={16} />
        <p className="text-xs font-semibold">
          {lowVariants.length} déclinaison{lowVariants.length > 1 ? "s" : ""} en stock faible ou vide
        </p>
      </div>
      <div className="space-y-1.5">
        {lowVariants.map(({ pack, variant, empty }) => (
          <button
            key={variant.id}
            onClick={() => onOpenPack(pack.id)}
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg bg-background/40 hover:bg-background/70 text-left"
          >
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold shrink-0 ${empty ? "bg-red-500/20 text-red-400" : "bg-amber-500/20 text-amber-400"}`}>
              {empty ? "VIDE" : "BAS"}
            </span>
            <span className="text-xs flex-1 min-w-0">
              <span className="font-semibold">{pack.title}</span>
              <span className="text-muted-foreground"> — {variant.label}</span>
            </span>
            <span className="text-[10px] text-muted-foreground shrink-0">{variant.available} dispo</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function PacksTab({ packs, reload }: { packs: Pack[]; reload: () => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [newVariant, setNewVariant] = useState<Record<string, string>>({});

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); await reload(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 pb-24">
      <div className="p-3 rounded-2xl border border-primary/25 bg-card/40 backdrop-blur space-y-2">
        <Label className="text-xs">Nouveau pack</Label>
        <div className="flex gap-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Licences Antivirus" />
          <Button
            disabled={busy || !title.trim()}
            onClick={() => run(async () => {
              await call("pack_create", { title: title.trim() });
              setTitle("");
              toast.success("Pack créé");
            })}
          >
            <Plus size={16} />
          </Button>
        </div>
      </div>

      <LowStockAlert
        packs={packs}
        onOpenPack={(packId) => setOpen(packId)}
      />

      {packs.length === 0 && (
        <p className="text-center text-sm text-muted-foreground py-8">Aucun pack pour le moment.</p>
      )}

      {packs.map((pack) => (
        <div key={pack.id} className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
          <button
            className="w-full flex items-center gap-2 px-3 py-3 text-left"
            onClick={() => setOpen(open === pack.id ? null : pack.id)}
          >
            {open === pack.id ? <ChevronDown size={16} className="text-primary" /> : <ChevronRight size={16} className="text-primary" />}
            <span className="flex-1 font-semibold text-sm truncate">{pack.title}</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30">
              {pack.available} dispo
            </span>
            <span className="text-[10px] text-muted-foreground">{pack.used} utilisées</span>
          </button>

          {open === pack.id && (
            <div className="px-3 pb-3 space-y-3 border-t border-border/40 pt-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Pack actif</Label>
                <Switch
                  checked={pack.is_active}
                  onCheckedChange={(v) => run(async () => { await call("pack_update", { id: pack.id, is_active: v }); })}
                />
              </div>

              <div className="space-y-2">
                {pack.variants.map((v) => (
                  <div key={v.id} className="flex items-center gap-2 p-2 rounded-xl bg-background/40 border border-border/40">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">{v.label}</p>
                      <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                        {v.available} dispo · {v.used} utilisées
                        {v.low && <span className="text-amber-400 flex items-center gap-0.5"><AlertTriangle size={10} /> stock bas</span>}
                      </p>
                    </div>
                    <div className="shrink-0 flex flex-col items-center gap-0.5">
                      <span className="text-[9px] uppercase tracking-wide text-muted-foreground">Stock bas</span>
                      <Input
                        type="number"
                        className="w-16 h-8 text-xs text-center"
                        defaultValue={v.low_stock_threshold}
                        title="Seuil en dessous duquel une alerte de stock bas s'affiche"
                        onBlur={(e) => run(async () => {
                          await call("variant_update", { id: v.id, low_stock_threshold: Number(e.target.value) || 0 });
                        })}
                      />
                    </div>

                    <Button
                      size="icon" variant="ghost" className="h-8 w-8 text-destructive"
                      onClick={() => {
                        if (!confirm(`Supprimer « ${v.label} » et toutes ses clés ?`)) return;
                        run(async () => { await call("variant_delete", { id: v.id }); toast.success("Déclinaison supprimée"); });
                      }}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <Input
                  value={newVariant[pack.id] || ""}
                  onChange={(e) => setNewVariant({ ...newVariant, [pack.id]: e.target.value })}
                  placeholder="Nouvelle déclinaison (ex. 1 month)"
                />
                <Button
                  variant="outline"
                  disabled={busy || !(newVariant[pack.id] || "").trim()}
                  onClick={() => run(async () => {
                    await call("variant_create", { pack_id: pack.id, label: (newVariant[pack.id] || "").trim() });
                    setNewVariant({ ...newVariant, [pack.id]: "" });
                    toast.success("Déclinaison ajoutée");
                  })}
                >
                  <Plus size={16} />
                </Button>
              </div>

              <Button
                variant="outline"
                className="w-full border-destructive/40 text-destructive hover:bg-destructive/10"
                onClick={() => {
                  if (!confirm(`Supprimer le pack « ${pack.title} » et toutes ses clés ?`)) return;
                  run(async () => { await call("pack_delete", { id: pack.id }); toast.success("Pack supprimé"); });
                }}
              >
                <Trash2 size={14} className="mr-2" /> Supprimer le pack
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* -------------------------------- Stock ----------------------------------- */

function StockTab({ packs, reload }: { packs: Pack[]; reload: () => Promise<void> }) {
  const [packId, setPackId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState<StoredKey[]>([]);
  const [filter, setFilter] = useState<"all" | "available" | "used">("all");
  const [search, setSearch] = useState("");
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [listing, setListing] = useState(false);

  const pack = packs.find((p) => p.id === packId) || null;
  const variants = pack?.variants || [];

  const loadKeys = async (vid: string, f = filter) => {
    if (!vid) { setKeys([]); return; }
    setListing(true);
    try {
      const d = await call("keys_list", { variant_id: vid, filter: f, page_size: 100 });
      setKeys(d.keys || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setListing(false);
    }
  };

  useEffect(() => { if (variantId) loadKeys(variantId, filter); /* eslint-disable-next-line */ }, [variantId, filter]);

  const parsedCount = useMemo(
    () => raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).length,
    [raw],
  );

  const visible = keys.filter((k) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (k.masked || "").toLowerCase().includes(q) || (k.note || "").toLowerCase().includes(q) || (revealed[k.id] || "").toLowerCase().includes(q);
  });

  const importKeys = async () => {
    if (!variantId) { toast.error("Choisis une déclinaison"); return; }
    setBusy(true);
    try {
      const d = await call("keys_import", { variant_id: variantId, raw });
      toast.success(`${d.inserted} clé(s) ajoutée(s)${d.duplicates ? ` — ${d.duplicates} doublon(s) ignoré(s)` : ""}`);
      setRaw("");
      await Promise.all([reload(), loadKeys(variantId)]);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const onFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => setRaw(String(reader.result || ""));
    reader.readAsText(file);
  };

  return (
    <div className="space-y-3 pb-24">
      <div className="p-3 rounded-2xl border border-primary/25 bg-card/40 backdrop-blur space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <Select value={packId} onValueChange={(v) => { setPackId(v); setVariantId(""); setKeys([]); }}>
            <SelectTrigger><SelectValue placeholder="Pack" /></SelectTrigger>
            <SelectContent>
              {packs.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={variantId} onValueChange={setVariantId} disabled={!packId}>
            <SelectTrigger><SelectValue placeholder="Déclinaison" /></SelectTrigger>
            <SelectContent>
              {variants.map((v) => <SelectItem key={v.id} value={v.id}>{v.label} ({v.available})</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <Textarea
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          rows={5}
          placeholder={"Une clé par ligne\nOu CSV : valeur;note"}
          className="font-mono text-xs"
        />
        <div className="flex items-center gap-2">
          <label className="flex-1">
            <input type="file" accept=".csv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
            <span className="flex items-center justify-center gap-2 h-9 rounded-md border border-border/60 text-xs cursor-pointer hover:bg-primary/5">
              <Upload size={14} /> Importer un CSV
            </span>
          </label>
          <Button className="flex-1" disabled={busy || !variantId || parsedCount === 0} onClick={importKeys}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <>Ajouter {parsedCount || ""}</>}
          </Button>
        </div>
      </div>

      {variantId && (
        <>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8 h-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher" />
            </div>
            <Select value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
              <SelectTrigger className="w-32 h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes</SelectItem>
                <SelectItem value="available">Disponibles</SelectItem>
                <SelectItem value="used">Utilisées</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {listing ? (
            <p className="text-center text-sm text-muted-foreground py-6">Chargement…</p>
          ) : visible.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-6">Aucune clé.</p>
          ) : (
            visible.map((k) => (
              <div key={k.id} className="p-2.5 rounded-xl border border-border/40 bg-card/40 space-y-1">
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono break-all">{revealed[k.id] || k.masked}</code>
                  {revealed[k.id] ? (
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => navigator.clipboard.writeText(revealed[k.id]).then(() => toast.success("Copié"))}>
                      <Copy size={12} />
                    </Button>
                  ) : (
                    <Button
                      size="icon" variant="ghost" className="h-7 w-7"
                      onClick={async () => {
                        try {
                          const d = await call("key_reveal", { id: k.id });
                          setRevealed((r) => ({ ...r, [k.id]: d.value }));
                        } catch (e: any) { toast.error(e.message); }
                      }}
                    >
                      <Eye size={12} />
                    </Button>
                  )}
                  {!k.is_used && (
                    <Button
                      size="icon" variant="ghost" className="h-7 w-7 text-destructive"
                      onClick={async () => {
                        if (!confirm("Supprimer cette clé ?")) return;
                        try { await call("key_delete", { id: k.id }); await Promise.all([reload(), loadKeys(variantId)]); }
                        catch (e: any) { toast.error(e.message); }
                      }}
                    >
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {k.is_used
                    ? `Utilisée le ${new Date(k.used_at || k.created_at).toLocaleString("fr-FR")}${k.order_id ? ` — commande ${k.order_id.slice(0, 8)}` : ""}`
                    : `Ajoutée le ${new Date(k.created_at).toLocaleString("fr-FR")}`}
                  {k.note ? ` · ${k.note}` : ""}
                </p>
              </div>
            ))
          )}

          <Button
            variant="outline"
            className="w-full border-destructive/40 text-destructive hover:bg-destructive/10"
            onClick={async () => {
              if (!confirm("Purger définitivement les clés déjà utilisées de cette déclinaison ?")) return;
              try {
                await call("keys_purge_used", { variant_id: variantId });
                toast.success("Clés utilisées purgées");
                await Promise.all([reload(), loadKeys(variantId)]);
              } catch (e: any) { toast.error(e.message); }
            }}
          >
            <Trash2 size={14} className="mr-2" /> Purger les clés utilisées
          </Button>
        </>
      )}
    </div>
  );
}

/* ---------------------------- Liaison boutique ---------------------------- */

function LinkTab({ packs }: { packs: Pack[] }) {
  const [products, setProducts] = useState<ProductLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const reloadProducts = async () => {
    try {
      const d = await call("products_list");
      setProducts(d.products || []);
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  };

  useEffect(() => { reloadProducts(); }, []);

  const filtered = products.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-3 pb-24">
      <div className="p-3 rounded-2xl border border-primary/25 bg-card/40 backdrop-blur space-y-2">
        <Label className="text-xs flex items-center gap-1.5">
          <Link2 size={12} className="text-primary" /> Produits à livraison par clés
        </Label>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8 h-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un produit" />
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Seuls les produits de type <span className="text-primary">KEYS</span> apparaissent ici. Les liaisons sont aussi
          modifiables directement depuis la fiche du produit.
        </p>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-8 text-sm">Chargement…</p>
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground text-center py-8 text-sm">Aucun produit de type KEYS.</p>
      ) : (
        filtered.map((p) => (
          <ProductLinkCard
            key={p.id}
            product={p}
            packs={packs}
            open={openId === p.id}
            onToggle={() => setOpenId(openId === p.id ? null : p.id)}
            onSaved={reloadProducts}
          />
        ))
      )}

      <PendingOrdersCard />
      <RedeliverCard />
    </div>
  );
}

/** Carte dépliable : liaison pack + variantes de clés pour un produit KEYS. */
function ProductLinkCard({
  product, packs, open, onToggle, onSaved,
}: {
  product: ProductLite;
  packs: Pack[];
  open: boolean;
  onToggle: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [packId, setPackId] = useState(product.key_pack_id || "");
  const [map, setMap] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (product.variants.length === 0) init["__default__"] = product.default_key_variant_id;
    for (const v of product.variants) init[v.full_label] = v.key_variant_id;
    return init;
  });
  const [qtyMap, setQtyMap] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    if (product.variants.length === 0) init["__default__"] = Math.max(1, product.default_keys_per_unit ?? 1);
    for (const v of product.variants) init[v.full_label] = Math.max(1, v.keys_per_unit ?? 1);
    return init;
  });
  const [saving, setSaving] = useState(false);

  const packVariants = packs.find((x) => x.id === packId)?.variants || [];
  const labels = product.variants.length > 0 ? product.variants.map((v) => v.full_label) : ["__default__"];
  const linkedCount = labels.filter((l) => map[l]).length;
  const lowStock = product.variants.some((v) => v.key_variant_id && v.available === 0);

  const save = async () => {
    setSaving(true);
    try {
      await call("links_save", { product_id: product.id, pack_id: packId || null, map, qty_map: qtyMap });
      toast.success("Liaison enregistrée");
      await onSaved();
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };

  return (
    <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
      <button type="button" onClick={onToggle} className="w-full flex items-center gap-2 p-3 text-left">
        {open ? <ChevronDown size={16} className="text-primary shrink-0" /> : <ChevronRight size={16} className="text-muted-foreground shrink-0" />}
        <Package size={14} className="text-primary shrink-0" />
        <span className="flex-1 text-sm font-semibold truncate">{product.name}</span>
        {lowStock && <AlertTriangle size={13} className="text-amber-400 shrink-0" />}
        <span className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 ${
          linkedCount > 0 ? "border-primary/40 text-primary bg-primary/10" : "border-border text-muted-foreground"
        }`}>
          {linkedCount}/{labels.length} liée(s)
        </span>
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-2 border-t border-border/40 pt-3">
          <Select value={packId || "__none__"} onValueChange={(v) => { setPackId(v === "__none__" ? "" : v); setMap({}); }}>
            <SelectTrigger className="h-9"><SelectValue placeholder="Pack de clés" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Aucun (désactiver)</SelectItem>
              {packs.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
            </SelectContent>
          </Select>

          {packId && labels.map((label) => {
            const selected = packVariants.find((v) => v.id === map[label]);
            return (
              <div key={label} className="p-2.5 rounded-xl border border-border/40 bg-secondary/20 space-y-1.5">
                <p className="text-xs font-semibold flex items-center justify-between gap-2">
                  <span className="truncate">{label === "__default__" ? "Produit sans déclinaison" : label}</span>
                  {selected && (
                    <span className={`text-[10px] shrink-0 ${selected.available > 0 ? "text-emerald-400" : "text-red-400"}`}>
                      {selected.available} dispo
                    </span>
                  )}
                </p>
                <div className="flex items-center gap-1.5">
                  <Select
                    value={map[label] || "__none__"}
                    onValueChange={(v) => setMap({ ...map, [label]: v === "__none__" ? "" : v })}
                  >
                    <SelectTrigger className="h-9 text-xs flex-1 min-w-0"><SelectValue placeholder="Déclinaison du pack" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Aucune</SelectItem>
                      {packVariants.map((v) => (
                        <SelectItem key={v.id} value={v.id}>{v.label} ({v.available} dispo)</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-1 shrink-0">
                    <Input
                      type="number"
                      min={1}
                      max={1000}
                      inputMode="numeric"
                      className="h-9 w-16 text-xs text-center"
                      title="Nombre de clés à générer par unité achetée"
                      value={qtyMap[label] ?? 1}
                      onChange={(e) => setQtyMap({ ...qtyMap, [label]: Math.min(1000, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
                    />
                    <span className="text-[10px] text-muted-foreground">clé(s)</span>
                  </div>
                </div>
              </div>
            );
          })}

          <Button className="w-full h-9" disabled={saving} onClick={save}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : <><Save size={15} className="mr-2" /> Enregistrer la liaison</>}
          </Button>
        </div>
      )}
    </div>
  );
}

/* --------------------- Commandes en attente de clés ----------------------- */

function PendingOrdersCard() {
  const [orders, setOrders] = useState<PendingOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try { const d = await call("pending_orders"); setOrders(d.orders || []); }
    catch { /* silencieux */ } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  if (loading) return null;

  return (
    <div className="p-3 rounded-2xl border border-amber-500/30 bg-card/40 backdrop-blur space-y-2">
      <Label className="text-xs flex items-center gap-1.5">
        <AlertTriangle size={12} className="text-amber-400" /> Commandes en attente de clés ({orders.length})
      </Label>
      {orders.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">Toutes les commandes payées ont reçu leurs clés.</p>
      ) : (
        orders.map((o) => {
          const isBusy = busy === o.order_item_id;
          const confirming = confirmId === o.order_item_id;
          return (
            <div key={o.order_item_id} className="p-2.5 rounded-xl border border-border/40 bg-secondary/20 flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold truncate">{o.product_name}</p>
                <p className="text-[10px] text-muted-foreground truncate">
                  {o.variant_label || "sans déclinaison"} · ×{o.quantity} · #{o.order_id.slice(0, 8)}
                </p>
                {confirming && (
                  <p className="text-[10px] text-amber-400 mt-1">
                    Annuler le rattrapage ? Cette commande ne sera plus proposée.
                  </p>
                )}
              </div>
              {confirming ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-8 text-xs"
                    disabled={isBusy}
                    onClick={async () => {
                      setBusy(o.order_item_id);
                      try {
                        await call("pending_dismiss", { order_item_id: o.order_item_id });
                        toast.success("Rattrapage annulé");
                        setConfirmId(null);
                        await load();
                      } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
                    }}
                  >
                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : "Confirmer"}
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setConfirmId(null)}>
                    Retour
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={isBusy}
                    onClick={async () => {
                      setBusy(o.order_item_id);
                      try {
                        const d = await call("deliver_order", { order_id: o.order_id });
                        toast.success(d.delivered > 0 ? `${d.delivered} clé(s) attribuée(s)` : "Aucune clé disponible");
                        await load();
                      } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
                    }}
                  >
                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : "Livrer"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs text-muted-foreground"
                    disabled={isBusy}
                    onClick={() => setConfirmId(o.order_item_id)}
                  >
                    Annuler
                  </Button>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

/* ------------------------ Relance de livraison clés ----------------------- */

function RedeliverCard() {
  const [orderId, setOrderId] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <div className="p-3 rounded-2xl border border-primary/25 bg-card/40 backdrop-blur space-y-2">
      <Label className="text-xs flex items-center gap-1.5">
        <KeyRound size={12} className="text-primary" /> Relancer la livraison des clés
      </Label>
      <p className="text-[11px] text-muted-foreground">
        Colle l'identifiant d'une commande payée pour attribuer les clés manquantes (sans double attribution).
      </p>
      <div className="flex gap-2">
        <Input
          className="h-9 flex-1"
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          placeholder="ID de commande"
        />
        <Button
          size="sm"
          className="h-9"
          disabled={busy || !orderId.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              const d = await call("deliver_order", { order_id: orderId.trim() });
              toast.success(d.delivered > 0 ? `${d.delivered} clé(s) attribuée(s)` : "Aucune clé à attribuer");
            } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
          }}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : "Relancer"}
        </Button>
      </div>
    </div>
  );
}

export default AdminKeysStorage;

