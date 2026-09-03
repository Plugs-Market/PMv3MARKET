import type { ReactElement } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CreditCard, Bitcoin, Loader2, ListOrdered, RefreshCw, Check, Settings, History, SlidersHorizontal, CheckSquare, X, Copy } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import UserInfoDialog from "@/components/UserInfoDialog";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { scrollToPageTop } from "@/lib/scroll";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { shopInvoke } from "@/lib/shop/shop-admin-client";

interface PaymentMethod {
  id: string;
  code: string;
  label: string;
  is_enabled: boolean;
  sort_order: number;
}

interface RechargeTx {
  id: string;
  method: "btc" | "ltc" | "eth" | "ton" | "pcs" | "paypal_ff";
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

const ICONS: Record<string, ReactElement> = {
  btc: <div className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center"><Bitcoin size={20} className="text-orange-500" /></div>,
  ltc: <div className="w-10 h-10 rounded-full bg-blue-400/20 flex items-center justify-center"><span className="text-xl font-bold">Ł</span></div>,
  eth: <div className="w-10 h-10 rounded-full bg-indigo-400/20 flex items-center justify-center"><span className="text-xl font-bold">Ξ</span></div>,
  ton: <div className="w-10 h-10 rounded-full bg-cyan-400/20 flex items-center justify-center"><span className="text-xl">💎</span></div>,
  pcs: <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center"><CreditCard size={20} className="text-blue-500" /></div>,
  paypal_ff: <div className="w-10 h-10 rounded-full bg-sky-500/20 flex items-center justify-center"><span className="text-base font-bold text-sky-400">P</span></div>,
};

const METHOD_LABELS: Record<string, string> = { btc: "BTC", ltc: "LTC", eth: "ETH", ton: "TON", pcs: "PCS", paypal_ff: "PayPal F&F" };

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  confirmed: "bg-green-500/20 text-green-400",
  completed: "bg-green-500/20 text-green-400",
  expired: "bg-red-500/20 text-red-400",
  cancelled: "bg-muted text-muted-foreground",
  open: "bg-yellow-500/20 text-yellow-400",
  en_attente: "bg-yellow-500/20 text-yellow-400",
  payee: "bg-green-500/20 text-green-400",
  livree: "bg-green-500/20 text-green-400",
  annulee: "bg-red-500/20 text-red-400",
  remboursee: "bg-muted text-muted-foreground",
};

const CRYPTO_STATUSES = ["pending", "confirmed", "expired", "cancelled"] as const;
const PCS_STATUSES = ["open", "completed", "cancelled"] as const;
const ORDER_STATUSES = ["en_attente", "payee", "livree", "annulee", "remboursee"] as const;
const getStatusOptions = (method: string): readonly string[] =>
  method === "pcs" ? PCS_STATUSES : method === "paypal_ff" ? ORDER_STATUSES : CRYPTO_STATUSES;

const fmtDate = (s: string) => {
  try {
    const d = new Date(s);
    return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) +
      " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  } catch { return s; }
};

const CONFIG_TAB: Record<string, string> = { btc: "wallet", ltc: "ltcwallet", eth: "ethwallet", ton: "tonwallet" };

export const RechargeTransactionsPage = ({ onBack }: { onBack: () => void }) => {
  useBodyScrollLock();
  const [txs, setTxs] = useState<RechargeTx[]>([]);
  const [loadingTxs, setLoadingTxs] = useState(true);
  const [filterMethod, setFilterMethod] = useState<"all" | "btc" | "ltc" | "eth" | "ton" | "pcs" | "paypal_ff">("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterKind, setFilterKind] = useState<"all" | "wallet" | "order">("all");
  const [filterPeriod, setFilterPeriod] = useState<"all" | "today" | "7d" | "30d">("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest" | "amount_desc" | "amount_asc">("newest");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [updatingTx, setUpdatingTx] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [statusChange, setStatusChange] = useState<{ tx: RechargeTx; newStatus: string } | null>(null);
  const [infoUser, setInfoUser] = useState<{ id: string; username: string } | null>(null);

  const PAGE_SIZE = 50;
  const [visible, setVisible] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadTxs = async () => {
    setLoadingTxs(true);
    setVisible(PAGE_SIZE);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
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
  useEffect(() => { setVisible(PAGE_SIZE); }, [filterMethod, filterStatus, filterKind, filterPeriod, searchQuery, sortOrder]);

  const callUpdate = async (tx: RechargeTx, newStatus: string) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
      body: { action: "update_recharge_status", session_token: token, method: tx.method, id: tx.id, status: newStatus },
    });
    return !error && data?.success;
  };

  const updateTxStatus = async (tx: RechargeTx, newStatus: string) => {
    if (newStatus === tx.status) return;
    const key = `${tx.method}-${tx.id}`;
    setUpdatingTx(key);
    const prev = txs;
    setTxs((cur) => cur.map((t) => (t.method === tx.method && t.id === tx.id ? { ...t, status: newStatus } : t)));
    const ok = await callUpdate(tx, newStatus);
    if (!ok) {
      toast.error("Erreur lors de la mise à jour");
      setTxs(prev);
    } else {
      toast.success(`Statut : ${newStatus}`);
    }
    setUpdatingTx(null);
  };

  const stats = useMemo(() => {
    const byStatus: Record<string, number> = {};
    let totalAmount = 0;
    for (const t of txs) {
      byStatus[t.status] = (byStatus[t.status] || 0) + 1;
      if (t.status === "confirmed" || t.status === "completed") totalAmount += Number(t.amount_eur) || 0;
    }
    return { total: txs.length, byStatus, totalAmount };
  }, [txs]);

  const periodCutoff = useMemo(() => {
    const now = Date.now();
    if (filterPeriod === "today") return now - 24 * 3600 * 1000;
    if (filterPeriod === "7d") return now - 7 * 24 * 3600 * 1000;
    if (filterPeriod === "30d") return now - 30 * 24 * 3600 * 1000;
    return 0;
  }, [filterPeriod]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let arr = txs.filter((t) => {
      if (filterMethod !== "all" && t.method !== filterMethod) return false;
      if (filterStatus !== "all" && t.status !== filterStatus) return false;
      if (filterKind !== "all" && (t.kind || "wallet") !== filterKind) return false;
      if (periodCutoff && new Date(t.created_at).getTime() < periodCutoff) return false;
      if (q) {
        const hay = `${t.username} ${t.id} ${t.txid || ""} ${t.order_id || ""} ${t.kind_label || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    arr = [...arr].sort((a, b) => {
      if (sortOrder === "newest") return +new Date(b.created_at) - +new Date(a.created_at);
      if (sortOrder === "oldest") return +new Date(a.created_at) - +new Date(b.created_at);
      if (sortOrder === "amount_desc") return b.amount_eur - a.amount_eur;
      return a.amount_eur - b.amount_eur;
    });
    return arr;
  }, [txs, filterMethod, filterStatus, filterKind, periodCutoff, searchQuery, sortOrder]);

  const shown = filtered.slice(0, visible);
  const hasMore = visible < filtered.length;

  useEffect(() => {
    if (!hasMore || loadingTxs) return;
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setVisible((v) => Math.min(v + PAGE_SIZE, filtered.length));
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadingTxs, filtered.length]);

  const activeFilterCount =
    (filterMethod !== "all" ? 1 : 0) +
    (filterStatus !== "all" ? 1 : 0) +
    (filterKind !== "all" ? 1 : 0) +
    (filterPeriod !== "all" ? 1 : 0) +
    (sortOrder !== "newest" ? 1 : 0);
  const resetFilters = () => {
    setFilterMethod("all"); setFilterStatus("all"); setFilterKind("all");
    setFilterPeriod("all"); setSortOrder("newest");
  };

  const keyOf = (t: RechargeTx) => `${t.method}-${t.id}`;
  const toggleSelect = (k: string) => {
    setSelected((prev) => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n; });
  };
  const selectAllVisible = () => setSelected(new Set(shown.map(keyOf)));
  const clearSelection = () => setSelected(new Set());
  const exitSelectionMode = () => { setSelectionMode(false); clearSelection(); };

  const bulkUpdateStatus = async (newStatus: string) => {
    if (selected.size === 0) return;
    setBulkLoading(true);
    const targets = txs.filter((t) => selected.has(keyOf(t)));
    let ok = 0, ko = 0;
    for (const t of targets) {
      if (t.status === newStatus) { ok++; continue; }
      const success = await callUpdate(t, newStatus);
      if (success) ok++; else ko++;
    }
    if (ok) toast.success(`${ok} mis à jour`);
    if (ko) toast.error(`${ko} en échec`);
    setBulkStatusOpen(false);
    setBulkLoading(false);
    exitSelectionMode();
    loadTxs();
  };

  const allStatusOptions = ["pending", "detected", "confirmed", "completed", "expired", "cancelled", "open"];

  return (
    <div className="px-4 pt-4 max-w-2xl mx-auto admin-scroll-page">
      <div className="admin-sticky-head space-y-3 pb-3">

      <div className="flex items-center gap-3">

        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ListOrdered className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Transactions</h2>
      </div>

      {/* Stats banner */}
      <div className="grid grid-cols-4 gap-2">
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total</p>
          <p className="text-sm font-bold text-primary mt-0.5">{stats.total}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">En attente</p>
          <p className="text-sm font-bold text-yellow-400 mt-0.5">{(stats.byStatus.pending || 0) + (stats.byStatus.open || 0) + (stats.byStatus.detected || 0)}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Confirmées</p>
          <p className="text-sm font-bold text-green-400 mt-0.5">{(stats.byStatus.confirmed || 0) + (stats.byStatus.completed || 0)}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Volume</p>
          <p className="text-sm font-bold text-cyan-400 mt-0.5">{stats.totalAmount.toFixed(0)}€</p>
        </div>
      </div>

      {/* Header toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-primary font-medium">
          {filtered.length} / {stats.total} transaction{stats.total > 1 ? "s" : ""}
        </p>
        <div className="flex items-center gap-1">
          <Button
            variant={selectionMode ? "default" : "ghost"}
            size="icon"
            onClick={() => { if (selectionMode) exitSelectionMode(); else setSelectionMode(true); }}
            className="shrink-0 h-8 w-8"
            title="Mode sélection"
          >
            <CheckSquare size={15} />
          </Button>
          <Button
            variant={showFilters ? "default" : "ghost"}
            size="icon"
            onClick={() => setShowFilters((v) => !v)}
            className="shrink-0 h-8 w-8 relative"
            title="Filtres"
          >
            <SlidersHorizontal size={15} />
            {activeFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </Button>
          <Button variant="ghost" size="icon" onClick={loadTxs} disabled={loadingTxs} className="shrink-0 h-8 w-8" title="Rafraîchir">
            <RefreshCw size={15} className={loadingTxs ? "animate-spin" : ""} />
          </Button>
        </div>
      </div>

      <Input
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="🔍 Rechercher par nom, ID, txid ou commande..."
        className="w-full h-9 text-sm"
      />

      {showFilters && (
        <div className="rounded-xl border border-border/60 bg-card/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-foreground">Filtres avancés</p>
            {activeFilterCount > 0 && (
              <button onClick={resetFilters} className="text-[11px] text-primary hover:underline">Réinitialiser</button>
            )}
          </div>

          <div className="flex gap-1.5 flex-wrap">
            {([
              ["all", "Toutes"], ["today", "24h"], ["7d", "7 jours"], ["30d", "30 jours"],
            ] as [typeof filterPeriod, string][]).map(([v, label]) => (
              <button
                key={v}
                onClick={() => setFilterPeriod(v)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                  filterPeriod === v
                    ? "bg-primary/20 border-primary/50 text-primary"
                    : "bg-background border-border/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={filterMethod}
              onChange={(e) => setFilterMethod(e.target.value as typeof filterMethod)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="all">💳 Toutes méthodes</option>
              <option value="btc">₿ BTC</option>
              <option value="ltc">Ł LTC</option>
              <option value="eth">Ξ ETH</option>
              <option value="ton">💎 TON</option>
              <option value="pcs">💳 PCS</option>
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="all">📋 Tous statuts</option>
              <option value="pending">🟡 En attente</option>
              <option value="confirmed">🟢 Confirmé</option>
              <option value="completed">🟢 Complété</option>
              <option value="expired">🔴 Expiré</option>
              <option value="cancelled">⚫ Annulé</option>
            </select>
            <select
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value as typeof filterKind)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="all">🗂️ Tous types</option>
              <option value="wallet">💰 Wallet</option>
              <option value="order">🛒 Commande</option>
            </select>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as typeof sortOrder)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="newest">🕐 Récents</option>
              <option value="oldest">🕐 Anciens</option>
              <option value="amount_desc">💶 Montant ↓</option>
              <option value="amount_asc">💶 Montant ↑</option>
            </select>
          </div>
        </div>
      )}
      </div>

      <div className="admin-scroll-body space-y-3">

      {selectionMode && (
        <div className="sticky top-0 z-20 app-safe-top rounded-xl border border-primary/40 bg-card/95 backdrop-blur-sm p-2 flex items-center gap-2">
          <span className="text-xs font-medium text-foreground px-1">
            {selected.size} sélection{selected.size > 1 ? "s" : ""}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2" onClick={selectAllVisible}>Tout</Button>
            <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2" onClick={clearSelection}>Aucun</Button>
            <Button
              size="sm" variant="outline"
              className="h-7 text-[11px] px-2 gap-1"
              disabled={selected.size === 0 || bulkLoading}
              onClick={() => setBulkStatusOpen(true)}
            >
              Statut
            </Button>
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={exitSelectionMode}>
              <X size={14} />
            </Button>
          </div>
        </div>
      )}

      {loadingTxs ? (
        <div className="flex justify-center py-12">
          <Loader2 className="animate-spin text-primary" size={20} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <ListOrdered size={40} className="text-muted-foreground" />
          <p className="text-muted-foreground text-sm">Aucune transaction</p>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {shown.map((t) => {
              const k = keyOf(t);
              const isSelected = selected.has(k);
              return (
                <div
                  key={k}
                  onClick={() => { if (selectionMode) toggleSelect(k); }}
                  className={`p-3 rounded-xl bg-card card-neon-border flex items-center gap-3 ${selectionMode ? "cursor-pointer" : ""} ${isSelected ? "ring-2 ring-primary" : ""}`}
                >
                  {selectionMode && (
                    <span className={`h-4 w-4 rounded-sm border flex items-center justify-center shrink-0 ${isSelected ? "bg-primary border-primary" : "border-border"}`}>
                      {isSelected && <span className="h-2 w-2 rounded-xs bg-primary-foreground" />}
                    </span>
                  )}
                  <div className="shrink-0">{ICONS[t.method] || <div className="w-10 h-10 rounded-full bg-muted" />}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={(e) => { e.stopPropagation(); if (!selectionMode) setInfoUser({ id: t.user_id, username: t.username }); }}
                        className="font-semibold text-foreground truncate hover:text-primary transition-colors text-left"
                      >
                        {t.username}
                      </button>
                      <span className="text-[10px] font-bold text-muted-foreground shrink-0">{METHOD_LABELS[t.method]}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      <span className={`px-1.5 py-0.5 rounded-sm text-[9px] font-semibold uppercase ${
                        t.kind === "order" ? "bg-purple-500/20 text-purple-300" : "bg-cyan-500/20 text-cyan-300"
                      }`}>
                        {t.kind === "order" ? "Commande" : "Wallet"}
                      </span>
                      <span className="text-[10px] text-muted-foreground truncate" title={t.kind_label}>
                        {t.kind_label || (t.kind === "order" ? "Paiement commande" : "Rechargement wallet")}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{fmtDate(t.created_at)}</p>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <span className="font-bold text-foreground whitespace-nowrap">{t.amount_eur.toFixed(2)}€</span>
                    <button
                      type="button"
                      disabled={updatingTx === k}
                      onClick={() => setStatusChange({ tx: t, newStatus: t.status })}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase transition hover:opacity-80 cursor-pointer ${STATUS_STYLES[t.status] || "bg-muted text-muted-foreground"}`}
                    >
                      {updatingTx === k ? "..." : t.status}
                    </button>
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

      {/* Bulk status dialog */}
      <Dialog open={bulkStatusOpen} onOpenChange={setBulkStatusOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Changer le statut</DialogTitle>
            <DialogDescription>
              {selected.size} transaction{selected.size > 1 ? "s" : ""} sélectionnée{selected.size > 1 ? "s" : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-2 py-2">
            {allStatusOptions.map((s) => (
              <button
                key={s}
                onClick={() => bulkUpdateStatus(s)}
                disabled={bulkLoading}
                className="flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-card hover:bg-card/80 text-sm"
              >
                <span className="font-medium capitalize">{s}</span>
                <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_STYLES[s] || "bg-muted text-muted-foreground"}`}>{s}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Single status change confirm */}
      <Dialog open={!!statusChange} onOpenChange={(o) => !o && setStatusChange(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Changer le statut</DialogTitle>
            <DialogDescription>
              {statusChange && `${statusChange.tx.username} · ${statusChange.tx.amount_eur.toFixed(2)}€`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-2 py-2">
            {statusChange && getStatusOptions(statusChange.tx.method).map((s) => (
              <button
                key={s}
                onClick={async () => {
                  const tx = statusChange.tx;
                  setStatusChange(null);
                  await updateTxStatus(tx, s);
                }}
                className="flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-card hover:bg-card/80 text-sm"
              >
                <span className="font-medium capitalize">{s}</span>
                <div className="flex items-center gap-2">
                  {statusChange.tx.status === s && <Check size={12} className="text-primary" />}
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_STYLES[s] || "bg-muted text-muted-foreground"}`}>{s}</span>
                </div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <UserInfoDialog
        userId={infoUser?.id || null}
        onClose={() => setInfoUser(null)}
      />
    </div>
  );
};




const PayPalFFSettingsDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [paypal_email, setPaypalEmail] = useState("");
  const [instructions, setInstructions] = useState("");
  const [is_active, setIsActive] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const [ipn_only, setIpnOnly] = useState(false);
  const [min_amount, setMinAmount] = useState<number>(5);
  const [max_amount, setMaxAmount] = useState<number>(10000);
  const [ipnUrl, setIpnUrl] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    (async () => {
      setLoading(true);
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await shopInvoke({
        body: { action: "get_paypal_ff_settings", session_token: token },
      });
      if (data?.success) {
        const s = data.settings || {};
        setPaypalEmail(s.paypal_email || "");
        setInstructions(s.instructions || "");
        setIsActive(!!s.is_active);
        setSandbox(!!s.sandbox);
        setIpnOnly(!!s.ipn_only);
        setMinAmount(Number(s.min_amount) || 5);
        setMaxAmount(Number(s.max_amount) || 10000);
        setIpnUrl(data.ipn_url || "");
      }
      setLoading(false);
    })();
  }, [open]);

  const save = async () => {
    if (is_active && !paypal_email.trim()) {
      toast.error("L'email PayPal est requis pour activer ce mode de paiement");
      return;
    }
    setSaving(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
      body: {
        action: "update_paypal_ff_settings",
        session_token: token,
        paypal_email, instructions, is_active, sandbox, ipn_only, min_amount, max_amount,
      },
    });
    setSaving(false);
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur d'enregistrement");
      return;
    }
    toast.success("Configuration PayPal F&F enregistrée");
    onClose();
  };

  const copyIpn = () => {
    if (!ipnUrl) return;
    try {
      navigator.clipboard.writeText(ipnUrl);
      toast.success("URL IPN copiée");
    } catch {}
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Configuration PayPal F&F</DialogTitle>
          <DialogDescription>
            Vérification automatique via IPN PayPal (Instant Payment Notification) — fallback manuel par ID de transaction.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" size={20} /></div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300/90 space-y-2">
              <p><strong>Vérification automatique activée</strong> dès qu'IPN est configuré côté PayPal. Aucun saisie utilisateur requise : PayPal nous notifie en temps réel quand le paiement arrive.</p>
              <ol className="list-decimal pl-4 space-y-0.5 text-[11px] text-emerald-200/80">
                <li>PayPal → Paramètres du compte → Notifications</li>
                <li>Instant Payment Notifications → Modifier</li>
                <li>Coller l'URL IPN ci-dessous, cocher "Recevoir les messages IPN"</li>
                <li>Enregistrer</li>
              </ol>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">URL IPN à coller dans PayPal</label>
              <div className="flex gap-2 mt-1">
                <Input readOnly value={ipnUrl} className="font-mono text-[11px] h-9" />
                <Button type="button" variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={copyIpn}>
                  <Copy size={14} />
                </Button>
              </div>
            </div>

            <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-3 text-xs text-yellow-300/90">
              ⚠️ L'email PayPal ci-dessous doit être votre <strong>email PayPal principal</strong> (celui qui reçoit les paiements). Sans correspondance exacte, l'IPN sera rejeté.
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Email PayPal du marchand *</label>
              <Input value={paypal_email} onChange={(e) => setPaypalEmail(e.target.value)} placeholder="votre@email.com" />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Instructions affichées au client</label>
              <textarea
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                rows={3}
                className="w-full mt-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder="Ex: Utilisez impérativement l'option 'Proche et Famille'..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Min (€)</label>
                <Input type="number" min={1} value={min_amount} onChange={(e) => setMinAmount(Number(e.target.value) || 1)} />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Max (€)</label>
                <Input type="number" min={1} value={max_amount} onChange={(e) => setMaxAmount(Number(e.target.value) || 10000)} />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-semibold">Mode Sandbox (test)</p>
                <p className="text-xs text-muted-foreground">Vérifie les IPN sur ipnpb.sandbox.paypal.com</p>
              </div>
              <Switch checked={sandbox} onCheckedChange={setSandbox} />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3">
              <div className="pr-3">
                <p className="text-sm font-semibold text-emerald-300">IPN seul (recommandé)</p>
                <p className="text-xs text-muted-foreground">Désactive la validation manuelle par l'utilisateur. Seule la notification PayPal valide le paiement (0 risque de fraude).</p>
              </div>
              <Switch checked={ipn_only} onCheckedChange={setIpnOnly} />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-semibold">Activer PayPal F&F</p>
                <p className="text-xs text-muted-foreground">Visible côté utilisateur uniquement si activé</p>
              </div>
              <Switch checked={is_active} onCheckedChange={setIsActive} />
            </div>

            <div className="flex gap-2 pt-2">
              <Button variant="outline" onClick={onClose} className="flex-1" disabled={saving}>Annuler</Button>
              <Button onClick={save} disabled={saving} className="flex-1">
                {saving && <Loader2 className="animate-spin mr-2" size={14} />}Enregistrer
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

const MinOrderSettingsDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [amount, setAmount] = useState<number>(0);

  useEffect(() => {
    if (!open) return;
    (async () => {
      setLoading(true);
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await shopInvoke({
        body: { action: "get_min_order_settings", session_token: token },
      });
      if (data?.success) {
        setEnabled(!!data.min_order_enabled);
        setAmount(Number(data.min_order_amount) || 0);
      }
      setLoading(false);
    })();
  }, [open]);

  const save = async () => {
    if (enabled && (!amount || amount <= 0)) {
      toast.error("Saisissez un montant minimum supérieur à 0 €");
      return;
    }
    setSaving(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
      body: {
        action: "update_min_order_settings",
        session_token: token,
        min_order_enabled: enabled,
        min_order_amount: amount,
      },
    });
    setSaving(false);
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur d'enregistrement");
      return;
    }
    toast.success("Montant minimum enregistré");
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Montant minimum de commande</DialogTitle>
          <DialogDescription>
            Empêche la validation du panier tant que le sous-total est inférieur au montant configuré.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" size={20} /></div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div className="pr-3">
                <p className="text-sm font-semibold">Activer le minimum d'achat</p>
                <p className="text-xs text-muted-foreground">Applicable à toute la boutique</p>
              </div>
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Montant minimum (€)</label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
                disabled={!enabled}
              />
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="outline" onClick={onClose} className="flex-1" disabled={saving}>Annuler</Button>
              <Button onClick={save} disabled={saving} className="flex-1">
                {saving && <Loader2 className="animate-spin mr-2" size={14} />}Enregistrer
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

const AdminPaymentMethods = ({ onBack, onNavigate }: { onBack: () => void; onNavigate?: (tab: string) => void }) => {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingCode, setUpdatingCode] = useState<string | null>(null);
  const [view, setView] = useState<"methods" | "transactions">("methods");
  const [showPayPalConfig, setShowPayPalConfig] = useState(false);
  const [showMinOrderConfig, setShowMinOrderConfig] = useState(false);

  const load = async () => {
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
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
    const { data, error } = await shopInvoke({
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
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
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
      }
    >
      <p className="text-sm text-muted-foreground mb-4">
        Activez ou désactivez les modes de paiement disponibles pour le rechargement du solde.
      </p>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="animate-spin text-primary" size={24} />
        </div>
      ) : (
        <div className="space-y-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowMinOrderConfig(true)}
            className="w-full justify-center gap-2"
          >
            <Settings size={14} />
            Configurer le montant minimum de commande
          </Button>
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
                {m.code === "paypal_ff" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowPayPalConfig(true)}
                    className="w-full justify-center gap-2"
                  >
                    <Settings size={14} />
                    Configurer PayPal F&F
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <PayPalFFSettingsDialog open={showPayPalConfig} onClose={() => setShowPayPalConfig(false)} />
      <MinOrderSettingsDialog open={showMinOrderConfig} onClose={() => setShowMinOrderConfig(false)} />
    </AdminFixedPage>
  );
};

export default AdminPaymentMethods;
