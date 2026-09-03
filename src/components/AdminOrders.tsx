import { useState, useEffect, useRef, useMemo } from "react";
import { adminUsersInvoke } from "@/lib/users/users-admin-client";

import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  RefreshCw, Package, ChevronDown, ChevronUp, MessageCircle, ShieldCheck,
  Plus, Minus, Wallet, Archive, ArchiveRestore, Truck, SlidersHorizontal,
  CheckSquare, X, Bitcoin, CreditCard, Gift as GiftIcon, Receipt, Loader2,
} from "lucide-react";
import { toast } from "sonner";
import AdminTickets from "@/components/AdminTickets";
import { useArchiveConfirm } from "@/hooks/useArchiveConfirm";
import ShippingInfoDialog from "@/components/ShippingInfoDialog";
import UserInfoDialog from "@/components/UserInfoDialog";
import { shopInvoke } from "@/lib/shop/shop-admin-client";
import { useListScrollRestore } from "@/hooks/useListScrollRestore";

interface OrderItem {
  id: string;
  product_id?: string;
  product_name: string;
  variant_label: string | null;
  quantity: number;
  price: number;
  reseller_label?: string | null;
}

interface TicketInfo {
  id: string;
  status: string;
  message_count: number;
}

interface Order {
  id: string;
  user_id: string;
  username: string;
  total: number;
  status: string;
  created_at: string;
  payment_method?: string | null;
  items: OrderItem[];
  ticket: TicketInfo | null;
  is_verified: boolean;
  has_meetup: boolean;
  reseller_labels?: string[];

}

const STATUS_OPTIONS = [
  { value: "en_attente", label: "En attente", color: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30" },
  { value: "payee", label: "Payée", color: "bg-blue-500/20 text-blue-400 border-blue-500/30" },
  { value: "livree", label: "Livrée", color: "bg-green-500/20 text-green-400 border-green-500/30" },
  { value: "annulee", label: "Annulée", color: "bg-destructive/20 text-destructive border-destructive/30" },
];

const TICKET_STATUS: Record<string, { label: string; color: string }> = {
  open: { label: "Ouvert", color: "bg-yellow-500/20 text-yellow-400" },
  replied: { label: "Répondu", color: "bg-green-500/20 text-green-400" },
  closed: { label: "Fermé", color: "bg-muted text-muted-foreground" },
};

const PAYMENT_LABELS: Record<string, string> = {
  btc: "Bitcoin", ltc: "Litecoin", eth: "Ethereum",
  wallet: "Wallet", gift: "Gift", bitrefill: "Bitrefill",
};

const paymentIcon = (pm?: string | null) => {
  switch ((pm || "").toLowerCase()) {
    case "btc": case "ltc": case "eth": return <Bitcoin size={11} />;
    case "wallet": return <Wallet size={11} />;
    case "gift": return <GiftIcon size={11} />;
    default: return <CreditCard size={11} />;
  }
};

const getStatusStyle = (status: string) =>
  STATUS_OPTIONS.find((s) => s.value === status)?.color || "bg-primary/20 text-primary border-primary/30";
const getStatusLabel = (status: string) =>
  STATUS_OPTIONS.find((s) => s.value === status)?.label || status;

type Period = "all" | "today" | "7d" | "30d";

const AdminOrders = ({
  onFullScreenChange,
  archivedView: archivedViewProp = false,
}: {
  onFullScreenChange?: (fs: boolean) => void;
  archivedView?: boolean;
}) => {
  const [archivedView, setArchivedView] = useState(archivedViewProp);
  const { confirmArchive, archiveDialog } = useArchiveConfirm();
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [shippingOrder, setShippingOrder] = useState<Order | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterTicketStatus, setFilterTicketStatus] = useState("all");
  const [filterPayment, setFilterPayment] = useState("all");
  const [filterPeriod, setFilterPeriod] = useState<Period>("all");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "amount_desc" | "amount_asc">("newest");
  const [showFilters, setShowFilters] = useState(false);

  // Selection mode
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);

  // Status change confirm
  const [statusChange, setStatusChange] = useState<{ order: Order; newStatus: string } | null>(null);

  // Wallet
  const [walletUserId, setWalletUserId] = useState<string | null>(null);
  const [infoUserId, setInfoUserId] = useState<string | null>(null);
  const [walletAmount, setWalletAmount] = useState("");
  const [walletLoading, setWalletLoading] = useState(false);

  // Chat
  const [chatOrder, setChatOrder] = useState<Order | null>(null);
  const listScrollRef = useListScrollRestore<HTMLDivElement>(chatOrder?.id ?? null);

  const token = localStorage.getItem("plugs_market_token");

  const [statsOrders, setStatsOrders] = useState<Order[]>([]);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const [mainRes, otherRes] = await Promise.all([
        shopInvoke({
          body: { action: "list_orders", session_token: token, archived: archivedView },
        }),
        shopInvoke({
          body: { action: "list_orders", session_token: token, archived: !archivedView },
        }),
      ]);
      const { data, error } = mainRes;
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      const mainOrders = (data.orders || []).map((order: any) => ({
        ...order,
        is_verified: !!order.is_verified,
        has_meetup: !!order.has_meetup,
      }));
      setOrders(mainOrders);
      const otherOrders = (otherRes?.data?.orders || []).map((order: any) => ({
        ...order,
        is_verified: !!order.is_verified,
        has_meetup: !!order.has_meetup,
      }));
      setStatsOrders([...mainOrders, ...otherOrders]);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  const doArchiveOrder = async (orderId: string) => {
    try {
      const { data } = await shopInvoke({
        body: { action: archivedView ? "unarchive_order" : "archive_order", session_token: token, order_id: orderId },
      });
      if (data?.success) {
        toast.success(archivedView ? "Commande désarchivée" : "Commande archivée");
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
      } else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur"); }
  };

  const archiveOrder = (orderId: string) =>
    confirmArchive(() => doArchiveOrder(orderId), {
      unarchive: archivedView,
      description: archivedView
        ? "Cette commande sera de nouveau visible dans la liste active."
        : "Cette commande sera déplacée dans les archives. Vous pourrez la restaurer à tout moment.",
    });

  const updateStatus = async (orderId: string, newStatus: string) => {
    setUpdatingId(orderId);
    try {
      const { data, error } = await shopInvoke({
        body: { action: "update_order_status", session_token: token, order_id: orderId, status: newStatus },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o)));
      toast.success("Statut mis à jour");
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setUpdatingId(null);
    }
  };

  const adjustWallet = async (userId: string, amount: number) => {
    if (!amount || amount === 0) return;
    setWalletLoading(true);
    try {
      const { data: listData } = await adminUsersInvoke({
        body: { action: "list_users", session_token: token },
      });
      const targetUser = listData?.users?.find((u: any) => u.id === userId);
      if (!targetUser) { toast.error("Utilisateur introuvable"); return; }
      const newBalance = Math.max(0, Number(targetUser.balance_eur) + amount);
      const { data, error } = await adminUsersInvoke({
        body: { action: "update_balance", session_token: token, target_user_id: userId, new_balance: newBalance },
      });
      if (error || !data?.success) { toast.error("Erreur lors de la mise à jour du solde"); return; }
      toast.success(`Solde mis à jour : ${amount > 0 ? "+" : ""}${amount.toFixed(2)}€ → ${newBalance.toFixed(2)}€`);
      setWalletAmount("");
      setWalletUserId(null);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setWalletLoading(false);
    }
  };

  useEffect(() => { fetchOrders(); /* eslint-disable-next-line */ }, [archivedView]);

  useEffect(() => {
    onFullScreenChange?.(!!chatOrder?.ticket);
  }, [chatOrder?.ticket?.id]);

  // Stats sur TOUTES les commandes (actives + archivées)
  const stats = useMemo(() => {
    const source = statsOrders.length ? statsOrders : orders;
    const byStatus: Record<string, number> = {};
    let total = 0;
    for (const o of source) {
      byStatus[o.status] = (byStatus[o.status] || 0) + 1;
      if (o.status === "payee" || o.status === "livree") total += Number(o.total || 0);
    }
    return { count: orders.length, total, byStatus };
  }, [orders, statsOrders]);

  const paymentMethodsAvailable = useMemo(() => {
    const set = new Set<string>();
    for (const o of orders) if (o.payment_method) set.add(o.payment_method);
    return Array.from(set);
  }, [orders]);

  const filteredOrders = useMemo(() => {
    let result = [...orders];

    if (filterStatus !== "all") result = result.filter((o) => o.status === filterStatus);
    if (filterTicketStatus !== "all") {
      if (filterTicketStatus === "none") result = result.filter((o) => !o.ticket);
      else result = result.filter((o) => o.ticket?.status === filterTicketStatus);
    }
    if (filterPayment !== "all") result = result.filter((o) => (o.payment_method || "") === filterPayment);

    if (filterPeriod !== "all") {
      const now = Date.now();
      const ranges: Record<Period, number> = { all: 0, today: 24, "7d": 24 * 7, "30d": 24 * 30 };
      const cutoff = now - ranges[filterPeriod] * 3600 * 1000;
      result = result.filter((o) => new Date(o.created_at).getTime() >= cutoff);
    }

    const min = parseFloat(minAmount); const max = parseFloat(maxAmount);
    if (!Number.isNaN(min)) result = result.filter((o) => Number(o.total) >= min);
    if (!Number.isNaN(max)) result = result.filter((o) => Number(o.total) <= max);

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((o) =>
        o.username.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q) ||
        o.items.some((item) => item.product_name.toLowerCase().includes(q))
      );
    }

    result.sort((a, b) => {
      switch (sortBy) {
        case "amount_desc": return Number(b.total) - Number(a.total);
        case "amount_asc": return Number(a.total) - Number(b.total);
        case "oldest": return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        case "newest":
        default: return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
    return result;
  }, [orders, searchQuery, filterStatus, filterTicketStatus, filterPayment, filterPeriod, minAmount, maxAmount, sortBy]);

  const activeFilterCount =
    (filterStatus !== "all" ? 1 : 0) +
    (filterTicketStatus !== "all" ? 1 : 0) +
    (filterPayment !== "all" ? 1 : 0) +
    (filterPeriod !== "all" ? 1 : 0) +
    (minAmount ? 1 : 0) +
    (maxAmount ? 1 : 0);

  const resetFilters = () => {
    setFilterStatus("all"); setFilterTicketStatus("all"); setFilterPayment("all");
    setFilterPeriod("all"); setMinAmount(""); setMaxAmount(""); setSortBy("newest");
  };

  // ---- Selection helpers
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const selectAllVisible = () => setSelected(new Set(filteredOrders.map((o) => o.id)));
  const clearSelection = () => setSelected(new Set());
  const exitSelectionMode = () => { setSelectionMode(false); setSelected(new Set()); };

  const bulkUpdateStatus = async (newStatus: string) => {
    if (selected.size === 0) return;
    setBulkLoading(true);
    let ok = 0, fail = 0;
    for (const id of selected) {
      try {
        const { data } = await shopInvoke({
          body: { action: "update_order_status", session_token: token, order_id: id, status: newStatus },
        });
        if (data?.success) ok++; else fail++;
      } catch { fail++; }
    }
    setOrders((prev) => prev.map((o) => selected.has(o.id) ? { ...o, status: newStatus } : o));
    setBulkLoading(false); setBulkStatusOpen(false); exitSelectionMode();
    toast[fail ? "warning" : "success"](`Statut: ${ok} OK${fail ? ` · ${fail} échec` : ""}`);
  };

  const doBulkArchive = async () => {
    if (selected.size === 0) return;
    setBulkLoading(true);
    let ok = 0, fail = 0;
    for (const id of selected) {
      try {
        const { data } = await shopInvoke({
          body: { action: archivedView ? "unarchive_order" : "archive_order", session_token: token, order_id: id },
        });
        if (data?.success) ok++; else fail++;
      } catch { fail++; }
    }
    setOrders((prev) => prev.filter((o) => !selected.has(o.id)));
    setBulkLoading(false); exitSelectionMode();
    toast[fail ? "warning" : "success"](`${archivedView ? "Désarchivage" : "Archivage"}: ${ok} OK${fail ? ` · ${fail} échec` : ""}`);
  };

  const bulkArchive = () => {
    if (selected.size === 0) return;
    confirmArchive(() => doBulkArchive(), {
      unarchive: archivedView,
      title: archivedView ? "Désarchiver la sélection ?" : "Archiver la sélection ?",
      description: `${selected.size} commande(s) seront ${archivedView ? "restaurées" : "archivées"}.`,
    });
  };

  // Ticket chat view — delegate to AdminTickets
  if (chatOrder?.ticket) {
    return (
      <AdminTickets
        initialOrderId={chatOrder.id}
        onBack={() => { setChatOrder(null); onFullScreenChange?.(false); }}
        onFullScreenChange={onFullScreenChange}
        archivedView={archivedView}
      />
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="admin-sticky-head space-y-3 pb-3">

      {/* Stats banner */}
      <div className="grid grid-cols-4 gap-2">

        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">CA encaissé</p>
          <p className="text-sm font-bold text-primary mt-0.5 truncate">{stats.total.toFixed(2)} €</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">En attente</p>
          <p className="text-sm font-bold text-yellow-400 mt-0.5">{stats.byStatus.en_attente || 0}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Payées</p>
          <p className="text-sm font-bold text-blue-400 mt-0.5">{stats.byStatus.payee || 0}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Livrées</p>
          <p className="text-sm font-bold text-green-400 mt-0.5">{stats.byStatus.livree || 0}</p>
        </div>
      </div>

      {/* Header toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-primary font-medium">
          {filteredOrders.length} / {stats.count} commande{stats.count > 1 ? "s" : ""}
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
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setArchivedView((v) => !v)}
            className="shrink-0 h-8 w-8"
            title={archivedView ? "Voir les commandes actives" : "Voir les commandes archivées"}
          >
            {archivedView ? <ArchiveRestore size={15} className="text-primary" /> : <Archive size={15} />}
          </Button>
          <Button variant="ghost" size="icon" onClick={fetchOrders} className="shrink-0 h-8 w-8" title="Rafraîchir">
            <RefreshCw size={15} />
          </Button>
        </div>
      </div>

      <Input
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="🔍 Rechercher par nom, ID ou produit..."
        className="w-full h-9 text-sm"
      />

      {/* Filtres avancés (collapsible) */}
      {showFilters && (
        <div className="rounded-xl border border-border/60 bg-card/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-foreground">Filtres avancés</p>
            {activeFilterCount > 0 && (
              <button onClick={resetFilters} className="text-[11px] text-primary hover:underline">
                Réinitialiser
              </button>
            )}
          </div>

          {/* Période rapide */}
          <div className="flex gap-1.5 flex-wrap">
            {([
              ["all", "Toutes"], ["today", "24h"], ["7d", "7 jours"], ["30d", "30 jours"],
            ] as [Period, string][]).map(([v, label]) => (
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
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="all">📦 Tous statuts</option>
              {STATUS_OPTIONS.map((s) => (<option key={s.value} value={s.value}>{s.label}</option>))}
            </select>
            <select
              value={filterTicketStatus}
              onChange={(e) => setFilterTicketStatus(e.target.value)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="all">🎫 Tous tickets</option>
              <option value="open">Ouvert</option>
              <option value="replied">Répondu</option>
              <option value="closed">Fermé</option>
              <option value="none">Sans ticket</option>
            </select>
            <select
              value={filterPayment}
              onChange={(e) => setFilterPayment(e.target.value)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="all">💳 Tous paiements</option>
              {paymentMethodsAvailable.map((pm) => (
                <option key={pm} value={pm}>{PAYMENT_LABELS[pm] || pm}</option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="newest">🕐 Récents</option>
              <option value="oldest">🕐 Anciens</option>
              <option value="amount_desc">💰 Montant ↓</option>
              <option value="amount_asc">💰 Montant ↑</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number" placeholder="Min €" value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className="h-8 text-xs"
            />
            <Input
              type="number" placeholder="Max €" value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
        </div>
      )}
      </div>

      <div ref={listScrollRef} className="admin-scroll-body space-y-3">

      {/* Sélection — barre d'actions groupées */}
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
            <Button
              size="sm" variant="outline"
              className="h-7 text-[11px] px-2 gap-1"
              disabled={selected.size === 0 || bulkLoading}
              onClick={bulkArchive}
            >
              {archivedView ? <ArchiveRestore size={12} /> : <Archive size={12} />}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={exitSelectionMode}>
              <X size={14} />
            </Button>
          </div>
        </div>
      )}

      {/* Liste des commandes */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="animate-spin text-primary" />
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <Package size={40} className="text-muted-foreground" />
          <p className="text-muted-foreground text-sm">Aucune commande</p>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 gap-2">
          <Receipt size={32} className="text-muted-foreground" />
          <p className="text-muted-foreground text-sm">Aucune commande ne correspond aux filtres</p>
          <button onClick={resetFilters} className="text-xs text-primary hover:underline">Réinitialiser</button>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredOrders.map((order) => {
            const ticketSt = order.ticket ? (TICKET_STATUS[order.ticket.status] || TICKET_STATUS.open) : null;
            const isOpen = expandedOrder === order.id;
            const isSelected = selected.has(order.id);
            return (
              <div
                key={order.id}
                data-list-item-id={order.id}
                className={`rounded-xl bg-card border overflow-hidden transition-colors ${
                  isSelected ? "border-primary/60 ring-1 ring-primary/30" : "card-neon-border"
                }`}
              >
                {/* Header compact */}
                <div className="p-3 flex items-start gap-2">
                  {selectionMode && (
                    <div className="pt-0.5">
                      <Checkbox checked={isSelected} onCheckedChange={() => toggleSelect(order.id)} />
                    </div>
                  )}

                  <button
                    onClick={() => !selectionMode && setExpandedOrder(isOpen ? null : order.id)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="text-sm font-semibold text-foreground truncate hover:text-primary transition-colors underline decoration-dotted underline-offset-2"
                        onClick={(e) => { e.stopPropagation(); setInfoUserId(order.user_id); }}
                      >
                        {order.username}
                      </span>
                      {order.has_meetup && order.is_verified && <ShieldCheck size={13} className="text-green-400 shrink-0" />}
                      <span className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border shrink-0 ${getStatusStyle(order.status)}`}>
                        {getStatusLabel(order.status)}
                      </span>
                    </div>

                    <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1 text-[11px] text-muted-foreground">
                      <span className="truncate">
                        {new Date(order.created_at).toLocaleDateString("fr-FR", {
                          day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
                        })}
                      </span>
                      <span className="opacity-50">·</span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        {paymentIcon(order.payment_method)}
                        {PAYMENT_LABELS[order.payment_method || ""] || order.payment_method || "—"}
                      </span>
                      {(order.reseller_labels || []).length > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border border-primary/40 bg-primary/15 text-primary shrink-0">
                          API
                        </span>
                      )}
                      <span className="ml-auto text-sm font-bold text-primary">{Number(order.total).toFixed(2)} €</span>
                    </div>

                  </button>
                </div>

                {/* Quick actions row */}
                {!selectionMode && (
                  <div className="px-3 pb-2 flex items-center gap-1">
                    {order.ticket ? (
                      <button
                        onClick={() => setChatOrder(order)}
                        className={`flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium border ${ticketSt!.color} border-current/30`}
                        title={`Ticket ${ticketSt!.label}`}
                      >
                        <MessageCircle size={12} />
                        Ticket{order.ticket.message_count > 0 ? ` · ${order.ticket.message_count}` : ""}
                      </button>
                    ) : (
                      <span className="flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] text-muted-foreground border border-border/40">
                        Pas de ticket
                      </span>
                    )}
                    <button
                      onClick={() => setShippingOrder(order)}
                      className="h-7 px-2 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] text-foreground border border-border/40 hover:bg-secondary/60"
                      title="Infos de livraison"
                    >
                      <Truck size={12} />
                    </button>
                    <button
                      onClick={() => setStatusChange({ order, newStatus: order.status })}
                      className="h-7 px-2 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] text-foreground border border-border/40 hover:bg-secondary/60"
                      title="Changer statut"
                    >
                      <Receipt size={12} />
                    </button>
                    <button
                      onClick={() => archiveOrder(order.id)}
                      className="h-7 px-2 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] text-foreground border border-border/40 hover:bg-secondary/60"
                      title={archivedView ? "Désarchiver" : "Archiver"}
                    >
                      {archivedView ? <ArchiveRestore size={12} /> : <Archive size={12} />}
                    </button>
                    <button
                      onClick={() => setExpandedOrder(isOpen ? null : order.id)}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-muted-foreground border border-border/40 hover:bg-secondary/60"
                      title={isOpen ? "Réduire" : "Détails"}
                    >
                      {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>
                )}

                {/* Détails */}
                {isOpen && !selectionMode && (
                  <div className="px-3 pb-3 border-t border-border pt-2.5 space-y-2">
                    <p className="text-[11px] text-muted-foreground font-mono">
                      ID: {order.id}
                    </p>
                    <div className="space-y-1.5">
                      {order.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-secondary/50">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="text-sm text-foreground truncate">{item.product_name}</p>
                              {item.reseller_label && (
                                <span
                                  className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border border-accent/40 bg-accent/15 text-accent max-w-[110px] truncate shrink-0"
                                  title={`Fournisseur : ${item.reseller_label}`}
                                >
                                  {item.reseller_label}
                                </span>
                              )}
                            </div>
                            {item.variant_label && (
                              <p className="text-xs text-muted-foreground">{item.variant_label}</p>
                            )}
                          </div>
                          <div className="text-right shrink-0 ml-3">
                            <p className="text-sm font-medium text-foreground">×{item.quantity}</p>
                            <p className="text-xs text-primary">{(item.price * item.quantity).toFixed(2)} €</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      </div>

      {/* Wallet dialog */}
      <Dialog
        open={!!walletUserId}
        onOpenChange={(open) => { if (!open) { setWalletUserId(null); setWalletAmount(""); } }}
      >
        <DialogContent className="w-[90vw] max-w-xs p-4 space-y-3">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Wallet size={14} className="text-primary" />
              Ajuster le solde
            </DialogTitle>
          </DialogHeader>
          <Input
            type="number" step="0.01" placeholder="Montant (€)"
            value={walletAmount} onChange={(e) => setWalletAmount(e.target.value)}
            className="text-xs h-8"
          />
          <div className="flex gap-2">
            <Button
              size="sm" variant="outline"
              className="flex-1 gap-1 text-xs h-8 border-green-500/30 text-green-400 hover:bg-green-500/10"
              disabled={!walletAmount || walletLoading}
              onClick={() => { const v = parseFloat(walletAmount); if (v > 0 && walletUserId) adjustWallet(walletUserId, v); else toast.error("Montant positif requis"); }}
            >
              <Plus size={12} /> Ajouter
            </Button>
            <Button
              size="sm" variant="outline"
              className="flex-1 gap-1 text-xs h-8 border-destructive/30 text-destructive hover:bg-destructive/10"
              disabled={!walletAmount || walletLoading}
              onClick={() => { const v = parseFloat(walletAmount); if (v > 0 && walletUserId) adjustWallet(walletUserId, -v); else toast.error("Montant positif requis"); }}
            >
              <Minus size={12} /> Retirer
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Status change confirm dialog */}
      <Dialog
        open={!!statusChange}
        onOpenChange={(open) => { if (!open) setStatusChange(null); }}
      >
        <DialogContent className="w-[90vw] max-w-xs p-4 space-y-3">
          <DialogHeader>
            <DialogTitle className="text-sm">Changer le statut</DialogTitle>
            <DialogDescription className="text-[11px]">
              Commande {statusChange?.order.id.slice(0, 8)}… — {statusChange?.order.username}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {STATUS_OPTIONS.map((s) => (
              <button
                key={s.value}
                onClick={() => statusChange && setStatusChange({ ...statusChange, newStatus: s.value })}
                className={`p-2 rounded-lg text-[11px] font-bold uppercase border transition-all ${
                  statusChange?.newStatus === s.value
                    ? `${s.color} ring-2 ring-primary/40`
                    : "bg-background border-border/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button size="sm" variant="ghost" className="flex-1 h-8 text-xs" onClick={() => setStatusChange(null)}>
              Annuler
            </Button>
            <Button
              size="sm"
              className="flex-1 h-8 text-xs"
              disabled={!statusChange || statusChange.newStatus === statusChange.order.status || updatingId === statusChange?.order.id}
              onClick={async () => {
                if (!statusChange) return;
                await updateStatus(statusChange.order.id, statusChange.newStatus);
                setStatusChange(null);
              }}
            >
              {updatingId === statusChange?.order.id ? <Loader2 size={12} className="animate-spin" /> : "Confirmer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk status dialog */}
      <Dialog open={bulkStatusOpen} onOpenChange={setBulkStatusOpen}>
        <DialogContent className="w-[90vw] max-w-xs p-4 space-y-3">
          <DialogHeader>
            <DialogTitle className="text-sm">Changer le statut · {selected.size} commande(s)</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {STATUS_OPTIONS.map((s) => (
              <button
                key={s.value}
                disabled={bulkLoading}
                onClick={() => bulkUpdateStatus(s.value)}
                className={`p-2 rounded-lg text-[11px] font-bold uppercase border ${s.color} hover:opacity-90 disabled:opacity-50`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {shippingOrder && (
        <ShippingInfoDialog
          open={!!shippingOrder}
          onOpenChange={(v) => { if (!v) setShippingOrder(null); }}
          orderId={shippingOrder.id}
          orderStatus={shippingOrder.status}
          isAdmin
        />
      )}

      <UserInfoDialog userId={infoUserId} onClose={() => setInfoUserId(null)} />
      {archiveDialog}
    </div>
  );
};

export default AdminOrders;
