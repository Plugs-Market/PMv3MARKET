import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CreditCard, Bitcoin, Loader2, ListOrdered, RefreshCw, Check, Settings, History, SlidersHorizontal, CheckSquare, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import UserInfoDialog from "@/components/UserInfoDialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { scrollToPageTop } from "@/lib/scroll";

interface PaymentMethod {
  id: string;
  code: string;
  label: string;
  is_enabled: boolean;
  sort_order: number;
}

interface RechargeTx {
  id: string;
  method: "btc" | "ltc" | "eth" | "pcs";
  user_id: string;
  username: string;
  amount_eur: number;
  crypto_amount: string | null;
  status: string;
  txid: string | null;
  created_at: string;
  confirmed_at: string | null;
  kind?: "wallet" | "order";
  kind_label?: string;
  order_id?: string | null;
}

const ICONS: Record<string, JSX.Element> = {
  btc: <div className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center"><Bitcoin size={20} className="text-orange-500" /></div>,
  ltc: <div className="w-10 h-10 rounded-full bg-blue-400/20 flex items-center justify-center"><span className="text-xl font-bold">Ł</span></div>,
  eth: <div className="w-10 h-10 rounded-full bg-indigo-400/20 flex items-center justify-center"><span className="text-xl font-bold">Ξ</span></div>,
  pcs: <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center"><CreditCard size={20} className="text-blue-500" /></div>,
};

const METHOD_LABELS: Record<string, string> = { btc: "BTC", ltc: "LTC", eth: "ETH", pcs: "PCS" };

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  confirmed: "bg-green-500/20 text-green-400",
  completed: "bg-green-500/20 text-green-400",
  expired: "bg-red-500/20 text-red-400",
  cancelled: "bg-muted text-muted-foreground",
  open: "bg-yellow-500/20 text-yellow-400",
};

const CRYPTO_STATUSES = ["pending", "confirmed", "expired", "cancelled"] as const;
const PCS_STATUSES = ["open", "completed", "cancelled"] as const;
const getStatusOptions = (method: string): readonly string[] =>
  method === "pcs" ? PCS_STATUSES : CRYPTO_STATUSES;

const fmtDate = (s: string) => {
  try {
    const d = new Date(s);
    return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) +
      " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  } catch { return s; }
};

const CONFIG_TAB: Record<string, string> = { btc: "wallet", ltc: "ltcwallet", eth: "ethwallet" };

export const RechargeTransactionsPage = ({ onBack }: { onBack: () => void }) => {
  const [txs, setTxs] = useState<RechargeTx[]>([]);
  const [loadingTxs, setLoadingTxs] = useState(true);
  const [filter, setFilter] = useState<"all" | "btc" | "ltc" | "eth" | "pcs">("all");
  const [updatingTx, setUpdatingTx] = useState<string | null>(null);

  const PAGE_SIZE = 50;
  const [visible, setVisible] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadTxs = async () => {
    setLoadingTxs(true);
    setVisible(PAGE_SIZE);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action: "list_recharge_transactions", session_token: token, limit: 500 },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur chargement transactions");
    } else {
      setTxs(data.transactions || []);
    }
    setLoadingTxs(false);
  };

  useEffect(() => { loadTxs(); }, []);
  useEffect(() => { setVisible(PAGE_SIZE); }, [filter]);

  const updateTxStatus = async (tx: RechargeTx, newStatus: string) => {
    if (newStatus === tx.status) return;
    const key = `${tx.method}-${tx.id}`;
    setUpdatingTx(key);
    const prev = txs;
    setTxs((cur) => cur.map((t) => (t.method === tx.method && t.id === tx.id ? { ...t, status: newStatus } : t)));
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action: "update_recharge_status", session_token: token, method: tx.method, id: tx.id, status: newStatus },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur lors de la mise à jour");
      setTxs(prev);
    } else {
      toast.success(`Statut mis à jour : ${newStatus}`);
    }
    setUpdatingTx(null);
  };

  const filtered = filter === "all" ? txs : txs.filter((t) => t.method === filter);
  const shown = filtered.slice(0, visible);
  const hasMore = visible < filtered.length;

  useEffect(() => {
    if (!hasMore || loadingTxs) return;
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        setVisible((v) => Math.min(v + PAGE_SIZE, filtered.length));
      }
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadingTxs, filtered.length]);

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ListOrdered className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Transactions de rechargement</h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={loadTxs}
          disabled={loadingTxs}
          className="shrink-0"
          aria-label="Rafraîchir"
        >
          <RefreshCw size={16} className={loadingTxs ? "animate-spin" : ""} />
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {(["all", "btc", "ltc", "eth", "pcs"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
              filter === f
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/70"
            }`}
          >
            {f === "all" ? "Tous" : METHOD_LABELS[f]}
          </button>
        ))}
      </div>

      {loadingTxs ? (
        <div className="flex justify-center py-8">
          <Loader2 className="animate-spin text-primary" size={20} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-8 text-sm text-muted-foreground bg-card card-neon-border rounded-xl">
          Aucune transaction
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {shown.map((t) => {
              const key = `${t.method}-${t.id}`;
              return (
                <div key={key} className="p-3 rounded-xl bg-card card-neon-border flex items-center gap-3">
                  <div className="shrink-0">{ICONS[t.method] || <div className="w-10 h-10 rounded-full bg-muted" />}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground truncate">{t.username}</span>
                      <span className="text-[10px] font-bold text-muted-foreground shrink-0">{METHOD_LABELS[t.method]}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase ${
                        t.kind === "order"
                          ? "bg-purple-500/20 text-purple-300"
                          : "bg-cyan-500/20 text-cyan-300"
                      }`}>
                        {t.kind === "order" ? "Commande" : "Wallet"}
                      </span>
                      <span className="text-[10px] text-muted-foreground truncate" title={t.kind_label}>
                        {t.kind_label || (t.kind === "order" ? "Paiement commande" : "Rechargement wallet")}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{fmtDate(t.created_at)}</p>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="font-bold text-foreground whitespace-nowrap">{t.amount_eur.toFixed(2)}€</span>
                    <Popover>
                      <PopoverTrigger asChild disabled={updatingTx === key}>
                        <button
                          type="button"
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase transition hover:opacity-80 cursor-pointer ${STATUS_STYLES[t.status] || "bg-muted text-muted-foreground"}`}
                        >
                          {updatingTx === key ? "..." : t.status}
                        </button>
                      </PopoverTrigger>
                      <PopoverContent className="w-44 p-1" align="end">
                        <div className="text-[10px] text-muted-foreground px-2 py-1 uppercase font-semibold">
                          Modifier le statut
                        </div>
                        {getStatusOptions(t.method).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => updateTxStatus(t, s)}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-muted text-xs"
                          >
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${STATUS_STYLES[s] || "bg-muted text-muted-foreground"}`}>
                              {s}
                            </span>
                            {t.status === s && <Check size={12} className="text-primary" />}
                          </button>
                        ))}
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              );
            })}
          </div>

          {hasMore && (
            <div ref={sentinelRef} className="flex justify-center py-6">
              <Loader2 className="animate-spin text-primary" size={18} />
            </div>
          )}

          <p className="text-center text-[10px] text-muted-foreground mt-3">
            {shown.length} / {filtered.length} transaction(s)
          </p>
        </>
      )}
    </div>
  );
};


const AdminPaymentMethods = ({ onBack, onNavigate }: { onBack: () => void; onNavigate?: (tab: string) => void }) => {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingCode, setUpdatingCode] = useState<string | null>(null);
  const [view, setView] = useState<"methods" | "transactions">("methods");

  const load = async () => {
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action: "list_payment_methods", session_token: token },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur de chargement");
    } else {
      setMethods(data.methods || []);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const toggle = async (m: PaymentMethod, value: boolean) => {
    setUpdatingCode(m.code);
    setMethods((prev) => prev.map((x) => (x.code === m.code ? { ...x, is_enabled: value } : x)));
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action: "update_payment_method", session_token: token, code: m.code, is_enabled: value },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      setMethods((prev) => prev.map((x) => (x.code === m.code ? { ...x, is_enabled: !value } : x)));
    } else {
      toast.success(value ? `${m.label} activé` : `${m.label} désactivé`);
    }
    setUpdatingCode(null);
  };

  if (view === "transactions") {
    return <RechargeTransactionsPage onBack={() => { setView("methods"); scrollToPageTop(); }} />;
  }

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <CreditCard className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Modes de paiement</h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => { setView("transactions"); scrollToPageTop(); }}
          className="shrink-0"
          aria-label="Historique des transactions"
          title="Historique des transactions"
        >
          <History size={18} />
        </Button>
      </div>

      <p className="text-sm text-muted-foreground mb-4">
        Activez ou désactivez les modes de paiement disponibles pour le rechargement du solde.
      </p>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="animate-spin text-primary" size={24} />
        </div>
      ) : (
        <div className="space-y-3">
          {methods.map((m) => {
            const configTab = CONFIG_TAB[m.code];
            return (
              <div key={m.id} className="space-y-2">
                <div className="p-4 rounded-xl bg-card card-neon-border flex items-center gap-4">
                  {ICONS[m.code] || <div className="w-10 h-10 rounded-full bg-muted" />}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground">{m.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.is_enabled ? "Disponible pour les utilisateurs" : "Masqué côté utilisateur"}
                    </p>
                  </div>
                  {updatingCode === m.code ? (
                    <Loader2 className="animate-spin text-primary" size={18} />
                  ) : (
                    <Switch
                      checked={m.is_enabled}
                      onCheckedChange={(v) => toggle(m, v)}
                    />
                  )}
                </div>
                {configTab && onNavigate && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate(configTab)}
                    className="w-full justify-center gap-2"
                  >
                    <Settings size={14} />
                    Configurer le wallet {METHOD_LABELS[m.code]}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminPaymentMethods;
