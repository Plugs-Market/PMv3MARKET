import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Copy, Loader2, Wallet, Search, CheckCircle2, Clock } from "lucide-react";
import { toast } from "sonner";
import { shopInvoke } from "@/lib/shop/shop-admin-client";

interface RechargeCoupon {
  id: string;
  code: string;
  amount_eur: number;
  coupon_type?: string | null;
  batch_id: string | null;
  is_active: boolean;
  expires_at: string | null;
  created_at: string;
  redeemed_by: string | null;
  redeemed_at: string | null;
  redeemed_username: string | null;
  assigned_to?: string | null;
  assigned_username?: string | null;

}

type FilterKind = "all" | "available" | "used" | "expired";

const COUPON_TYPES = [
  { value: "wallet_recharge", label: "RECHARGEMENT WALLET" },
  { value: "member_welcome", label: "MEMBRES BIENVENUE" },
] as const;

const typeLabel = (v?: string | null) =>
  COUPON_TYPES.find((t) => t.value === (v || "wallet_recharge"))?.label || "RECHARGEMENT WALLET";

const isExpired = (c: RechargeCoupon) => !!c.expires_at && new Date(c.expires_at).getTime() < Date.now();

const copyText = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  } catch {
    toast.error("Copie impossible");
  }
};

const AdminRechargeCoupons = () => {
  const [coupons, setCoupons] = useState<RechargeCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<FilterKind>("all");
  const [search, setSearch] = useState("");

  // Formulaire de génération
  const [count, setCount] = useState("10");
  const [amount, setAmount] = useState("25");
  const [prefix, setPrefix] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [couponType, setCouponType] = useState<string>("wallet_recharge");

  // Résultat du dernier lot généré
  const [lastBatch, setLastBatch] = useState<{ code: string; amount_eur: number }[] | null>(null);

  const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({ body: { action, session_token: token, ...extra } });
    if (error || data?.error || data?.success === false) {
      toast.error(data?.error || error?.message || "Erreur");
      return null;
    }
    return data;
  };

  const load = async () => {
    setLoading(true);
    const data = await callAdmin("list_recharge_coupons");
    if (data) setCoupons((data.coupons || []) as RechargeCoupon[]);
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const handleGenerate = async () => {
    const n = parseInt(count, 10);
    const amt = parseFloat(amount);
    if (!Number.isFinite(n) || n < 1 || n > 500) { toast.error("Quantité entre 1 et 500"); return; }
    if (!Number.isFinite(amt) || amt <= 0) { toast.error("Montant invalide"); return; }
    setSaving(true);
    const data = await callAdmin("generate_recharge_coupons", {
      count: n,
      amount_eur: amt,
      prefix: prefix || undefined,
      expires_at: expiresAt || null,
      coupon_type: couponType,
    });
    setSaving(false);
    if (!data) return;
    setLastBatch((data.coupons || []) as { code: string; amount_eur: number }[]);
    setShowModal(false);
    toast.success(`${n} code(s) généré(s)`);
    void load();
  };

  const toggleActive = async (c: RechargeCoupon) => {
    const ok = await callAdmin("update_recharge_coupon", { coupon_id: c.id, is_active: !c.is_active });
    if (ok) {
      setCoupons((prev) => prev.map((x) => (x.id === c.id ? { ...x, is_active: !c.is_active } : x)));
    }
  };

  const remove = async (c: RechargeCoupon) => {
    if (c.redeemed_at) { toast.error("Ce code a déjà été utilisé"); return; }
    if (!confirm(`Supprimer le code ${c.code} ?`)) return;
    const ok = await callAdmin("delete_recharge_coupon", { coupon_id: c.id });
    if (ok) setCoupons((prev) => prev.filter((x) => x.id !== c.id));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return coupons.filter((c) => {
      if (filter === "used" && !c.redeemed_at) return false;
      if (filter === "available" && (c.redeemed_at || !c.is_active || isExpired(c))) return false;
      if (filter === "expired" && !isExpired(c)) return false;
      if (q && !c.code.includes(q) && !String(c.amount_eur).includes(q)) return false;
      return true;
    });
  }, [coupons, filter, search]);

  const circulating = useMemo(
    () => coupons.filter((c) => !c.redeemed_at && c.is_active && !isExpired(c)).reduce((s, c) => s + Number(c.amount_eur || 0), 0),
    [coupons],
  );
  const usedTotal = useMemo(
    () => coupons.filter((c) => c.redeemed_at).reduce((s, c) => s + Number(c.amount_eur || 0), 0),
    [coupons],
  );

  const copyList = (list: { code: string }[]) => {
    if (list.length === 0) return;
    void copyText(list.map((c) => c.code).join("\n"), `${list.length} code(s) copié(s)`);
  };

  return (
    <div className="space-y-4">
      <Button className="w-full gap-2" onClick={() => setShowModal(true)}>
        <Plus size={16} /> Générer des codes
      </Button>

      <div className="grid grid-cols-2 gap-2">
        <div className="p-3 rounded-xl bg-card border border-border">
          <p className="text-xs text-muted-foreground">En circulation</p>
          <p className="font-bold text-primary">{circulating.toFixed(2)} €</p>
        </div>
        <div className="p-3 rounded-xl bg-card border border-border">
          <p className="text-xs text-muted-foreground">Déjà utilisés</p>
          <p className="font-bold text-foreground">{usedTotal.toFixed(2)} €</p>
        </div>
      </div>

      {lastBatch && lastBatch.length > 0 && (
        <div className="p-4 rounded-xl bg-primary/5 border border-primary/30 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Dernier lot — {lastBatch.length} code(s)</p>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => copyList(lastBatch)}>
              <Copy size={14} /> Tout copier
            </Button>
          </div>
          <div className="max-h-40 overflow-y-auto space-y-1">
            {lastBatch.map((c) => (
              <button
                key={c.code}
                onClick={() => void copyText(c.code, "Code copié")}
                className="w-full flex items-center justify-between gap-2 text-xs font-mono p-2 rounded-lg bg-background/60 hover:bg-secondary text-left"
              >
                <span className="truncate">{c.code}</span>
                <span className="text-primary shrink-0">{Number(c.amount_eur).toFixed(2)} €</span>
              </button>
            ))}
          </div>
          <Button size="sm" variant="ghost" className="w-full" onClick={() => setLastBatch(null)}>Masquer</Button>
        </div>
      )}

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un code" className="pl-8" />
        </div>
        <Select value={filter} onValueChange={(v) => setFilter(v as FilterKind)}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous</SelectItem>
            <SelectItem value="available">Disponibles</SelectItem>
            <SelectItem value="used">Utilisés</SelectItem>
            <SelectItem value="expired">Expirés</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <p className="text-center text-muted-foreground py-8">Chargement...</p>
      ) : filtered.length === 0 ? (
        <p className="text-center text-muted-foreground py-8">Aucun code</p>
      ) : (
        <div className="space-y-2">
          {filtered.map((c) => {
            const expired = isExpired(c);
            return (
              <div key={c.id} className="p-4 rounded-xl bg-card border border-border space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => void copyText(c.code, "Code copié")}
                    className="flex items-center gap-2 min-w-0 text-left"
                  >
                    <Wallet size={16} className="text-primary shrink-0" />
                    <span className="font-mono font-bold text-foreground truncate">{c.code}</span>
                    <Copy size={12} className="text-muted-foreground shrink-0" />
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {!c.redeemed_at && <Switch checked={c.is_active} onCheckedChange={() => void toggleActive(c)} />}
                    {!c.redeemed_at && (
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => void remove(c)}>
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="bg-primary/10 text-primary px-2 py-1 rounded-full">{Number(c.amount_eur).toFixed(2)} €</span>
                  <span className="bg-secondary text-muted-foreground px-2 py-1 rounded-full">{typeLabel(c.coupon_type)}</span>
                  {c.redeemed_at ? (
                    <span className="bg-secondary text-foreground px-2 py-1 rounded-full flex items-center gap-1">
                      <CheckCircle2 size={10} /> Utilisé par {c.redeemed_username || "—"} le {new Date(c.redeemed_at).toLocaleDateString("fr-FR")}
                    </span>
                  ) : expired ? (
                    <span className="bg-destructive/20 text-destructive px-2 py-1 rounded-full">Expiré</span>
                  ) : !c.is_active ? (
                    <span className="bg-destructive/20 text-destructive px-2 py-1 rounded-full">Désactivé</span>
                  ) : (
                    <span className="bg-secondary text-muted-foreground px-2 py-1 rounded-full">Disponible</span>
                  )}
                  {c.expires_at && !c.redeemed_at && !expired && (
                    <span className="bg-secondary text-muted-foreground px-2 py-1 rounded-full flex items-center gap-1">
                      <Clock size={10} /> Expire le {new Date(c.expires_at).toLocaleDateString("fr-FR")}
                    </span>
                  )}
                  {c.assigned_username && !c.redeemed_at && (
                    <span className="bg-primary/10 text-primary px-2 py-1 rounded-full">
                      Assigné à {c.assigned_username}
                    </span>
                  )}

                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={showModal} onOpenChange={(open) => { if (!open) setShowModal(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Générer des codes de rechargement</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs text-muted-foreground">Nombre de codes (1-500)</Label>
              <Input type="number" min="1" max="500" value={count} onChange={(e) => setCount(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Montant par code (€)</Label>
              <Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Préfixe (optionnel)</Label>
              <Input value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} placeholder="EX: PM" className="mt-1 font-mono" maxLength={12} />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Expiration (optionnel)</Label>
              <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Type de code</Label>
              <Select value={couponType} onValueChange={setCouponType}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {COUPON_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowModal(false)}>Annuler</Button>
            <Button onClick={() => void handleGenerate()} disabled={saving}>
              {saving && <Loader2 size={14} className="animate-spin mr-1" />}
              Générer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminRechargeCoupons;
