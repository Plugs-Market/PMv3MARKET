import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import {
  ArrowLeft,
  Loader2,
  TrendingUp,
  ShoppingBag,
  ArrowLeftRight,
  Store,
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  Send,
  CheckCircle2,
  Truck,
  PackageCheck,
  RefreshCw,
  MessageSquarePlus,
  Wallet,
  Search,
  SlidersHorizontal,
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronUp,
  X,



} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import { scrollToPageTop } from "@/lib/scroll";
import { useArchiveConfirm } from "@/hooks/useArchiveConfirm";
import {
  archiveAdminResellerItem,
  getAdminResellerPurchases,
  getAdminResellerSales,
  getAdminResellerTransactions,
} from "@/lib/reseller/reseller-admin.functions";

type Section = "home" | "sales" | "purchases" | "transactions";

const callLegacy = async (action: string, payload: Record<string, unknown> = {}) => {
  const session_token = localStorage.getItem("plugs_market_token");
  const { data, error } = await supabase.functions.invoke("admin-reseller", {
    body: { action, session_token, ...payload },
  });
  if (!error && (data as any)?.success) return data as any;
  const message = await getAdminFunctionErrorMessage(data, error, "Opération impossible");
  if (message) throw new Error(message);
  return data as any;
};

const call = callLegacy;
const getSessionToken = () => localStorage.getItem("plugs_market_token");

const eur = (n: unknown) => `${(Number(n) || 0).toFixed(2)}€`;
const dt = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—";

const EXPLORER: Record<string, (tx: string) => string> = {
  btc: (tx) => `https://blockstream.info/tx/${tx}`,
  ltc: (tx) => `https://litecoinspace.org/tx/${tx}`,
  eth: (tx) => `https://etherscan.io/tx/${tx}`,
};

const statusVariant = (s: string) =>
  s === "sent" || s === "received"
    ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
    : s === "failed"
      ? "bg-destructive/15 text-destructive border-destructive/30"
      : s === "pending" || s === "processing"
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : "bg-muted text-muted-foreground border-border";

const TxLink = ({ currency, txid }: { currency?: string | null; txid?: string | null }) => {
  if (!txid) return null;
  const url = currency && EXPLORER[currency] ? EXPLORER[currency](txid) : null;
  const short = `${txid.slice(0, 10)}…${txid.slice(-6)}`;
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline break-all"
    >
      {short}
      <ExternalLink size={11} />
    </a>
  ) : (
    <span className="text-[11px] text-muted-foreground break-all">{short}</span>
  );
};

const Stat = ({ label, value }: { label: string; value: string }) => (
  <Card className="p-3 flex-1">
    <p className="text-[11px] text-muted-foreground">{label}</p>
    <p className="font-display text-lg font-bold neon-text">{value}</p>
  </Card>
);

const Empty = ({ text }: { text: string }) => (
  <p className="text-sm text-muted-foreground text-center py-10">{text}</p>
);

/* ------------------------------------------- Filtres persistants + popup */

const usePersistedState = (key: string, initial: string) => {
  const [value, setValue] = useState<string>(() => {
    try {
      return localStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  }, [key, value]);
  return [value, setValue] as const;
};

const ArchiveToggle = ({ archived, onToggle }: { archived: boolean; onToggle: () => void }) => (
  <Button
    variant="outline"
    size="icon"
    className={`h-8 w-8 ${archived ? "border-primary/50 text-primary" : ""}`}
    onClick={onToggle}
    title={archived ? "Voir les éléments actifs" : "Voir les éléments archivés"}
    aria-label={archived ? "Voir les éléments actifs" : "Voir les éléments archivés"}
  >
    {archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
  </Button>
);

const FiltersPopup = ({
  active,
  onReset,
  summary,
  extra,
  children,
}: {
  active: boolean;
  onReset: () => void;
  summary: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-[11px] text-muted-foreground">{summary}</p>
        <div className="flex items-center gap-1">
          {extra}
          {active && (
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={onReset}>

              <X size={14} />
            </Button>
          )}
          <Button
            variant="outline"
            size="icon"
            className={`h-8 w-8 relative ${active ? "border-primary/50 text-primary" : ""}`}
            onClick={() => setOpen(true)}
            aria-label="Filtres"
          >
            <SlidersHorizontal size={14} />
            {active && (
              <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-primary" />
            )}
          </Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal size={16} className="text-primary" /> Filtres & tri
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">{children}</div>
          <div className="flex gap-2 pt-1">
            <Button variant="outline" size="sm" className="flex-1 gap-1" onClick={onReset} disabled={!active}>
              <X size={12} /> Réinitialiser
            </Button>
            <Button size="sm" className="flex-1" onClick={() => setOpen(false)}>
              Fermer
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};


const SectionShell = ({
  title,
  icon: Icon,
  onBack,
  head,
  children,
}: {
  title: string;
  icon: any;
  onBack: () => void;
  head?: React.ReactNode;
  children: React.ReactNode;
}) => {
  useBodyScrollLock();
  return (
  <div className="px-4 pt-4 max-w-2xl mx-auto admin-scroll-page">
    <div className="admin-sticky-head mb-3">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Icon className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">{title}</h2>
      </div>
      {head && <div className="mt-3 space-y-3">{head}</div>}
    </div>
    <div className="admin-scroll-body">{children}</div>
  </div>
  );
};


/* ------------------------------------------------------------------ Ventes */

const SaleCard = ({
  sale: s,
  onUpdated,
  archived,
  onArchive,
}: {
  sale: any;
  onUpdated: (patch: any) => void;
  archived: boolean;
  onArchive: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [tracking, setTracking] = useState(s.tracking_number || "");
  const [message, setMessage] = useState(s.tracking_message || "");
  const [saving, setSaving] = useState(false);

  // Commande finalisée côté revendeur (livrée / annulée) + paiement encaissé :
  // le suivi n'est plus modifiable.
  const ful = String(s.fulfillment_status || "").toLowerCase();
  const isClosed = ["livrée", "livree", "annulée", "annulee"].includes(ful);
  const isPaid = String(s.status || "").toLowerCase() === "received";
  const locked = isClosed && isPaid;
  const closedLabel = ful.startsWith("annul") ? "annulée" : "livrée";


  const submit = async () => {
    if (!tracking.trim() && !message.trim()) {
      toast.error("Renseignez un suivi ou un message");
      return;
    }
    setSaving(true);
    try {
      const d = await call("set_sale_tracking", {
        sale_id: s.id,
        tracking_number: tracking,
        tracking_message: message,
      });
      onUpdated({
        tracking_number: tracking.trim() || null,
        tracking_message: message.trim() || null,
        tracking_sent_at: d.tracking_sent_at,
        fulfillment_status: tracking.trim() ? "expédiée" : "en cours",
      });
      setOpen(false);
      toast.success("Suivi envoyé au revendeur");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const hasTracking = !!(s.tracking_number || s.tracking_message);
  const itemsCount = Array.isArray(s.items) ? s.items.length : 0;

  return (
    <div
      className={`rounded-xl bg-card border overflow-hidden transition-colors ${
        expanded ? "border-primary/50" : "card-neon-border"
      }`}
    >
      {/* Header compact */}
      <button onClick={() => setExpanded((v) => !v)} className="w-full text-left p-3">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm font-semibold text-foreground truncate">
            {s.buyer_shop || s.api_key_label || "Revendeur"}
          </span>
          <span
            className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border border-current/30 shrink-0 ${statusVariant(s.status)}`}
          >
            {s.status}
          </span>
        </div>
        <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1 text-[11px] text-muted-foreground">
          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border border-primary/40 bg-primary/15 text-primary shrink-0">
            API
          </span>
          {s.fulfillment_status && (
            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border border-accent/40 bg-accent/15 text-accent shrink-0">
              {s.fulfillment_status}
            </span>
          )}
          <span className="truncate">
            {itemsCount > 0 ? `${itemsCount} produit${itemsCount > 1 ? "s" : ""} · ` : ""}
            {dt(s.created_at)}
          </span>
          <span className="ml-auto text-right leading-tight">
            <span className="block text-sm font-bold text-primary">{eur(s.amount_eur)}</span>
            {s.currency && (
              <span className="block text-[10px] text-muted-foreground uppercase">
                {Number(s.crypto_amount || 0).toFixed(6)} {s.currency}
              </span>
            )}
          </span>
        </div>
      </button>

      {/* Actions rapides */}
      <div className="px-3 pb-2 flex items-center gap-1">
        <span
          className={`flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium border ${
            hasTracking
              ? "text-accent border-accent/40 bg-accent/10"
              : "text-muted-foreground border-border/40"
          }`}
        >
          {hasTracking ? <PackageCheck size={12} /> : <Truck size={12} />}
          {hasTracking ? "Suivi transmis" : "Sans suivi"}
        </span>
        <button
          onClick={onArchive}
          className="h-7 px-2 inline-flex items-center justify-center rounded-lg text-[11px] text-foreground border border-border/40 hover:bg-secondary/60"
          title={archived ? "Désarchiver" : "Archiver"}
          aria-label={archived ? "Désarchiver" : "Archiver"}
        >
          {archived ? <ArchiveRestore size={12} /> : <Archive size={12} />}
        </button>
        <button
          onClick={() => setExpanded((v) => !v)}
          className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-muted-foreground border border-border/40 hover:bg-secondary/60"
          title={expanded ? "Réduire" : "Détails"}
        >
          {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
      </div>

      {/* Détails */}
      {expanded && (
        <div className="px-3 pb-3 border-t border-border pt-2.5 space-y-2">
          {s.api_key_label && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-[10px]">{s.api_key_label}</Badge>
            </div>
          )}

          {Array.isArray(s.items) && s.items.length > 0 && (
            <div className="space-y-1.5">
              {s.items.map((it: any, i: number) => (
                <div key={i} className="flex items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-secondary/50">
                  <p className="text-xs text-foreground truncate">
                    {it.product_name || "Produit"}
                    {it.variant_label ? ` — ${it.variant_label}` : ""}
                  </p>
                  <span className="text-xs text-muted-foreground shrink-0">
                    ×{it.quantity ?? 1}
                    {it.price != null ? ` · ${eur(it.price)}` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}

          {Array.isArray(s.shipping_info) && s.shipping_info.length > 0 && (
            <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 space-y-1">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                <Truck size={12} /> Livraison postale
              </p>
              {s.shipping_info.map((f: any, i: number) => (
                <p key={i} className="text-xs text-muted-foreground break-words">
                  <span className="text-foreground/80">{f.label} :</span> {f.value}
                </p>
              ))}
            </div>
          )}

          <TxLink currency={s.currency} txid={s.txid} />

          {hasTracking && (
            <div className="rounded-lg border border-accent/25 bg-accent/5 p-3 space-y-1">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-accent">
                <PackageCheck size={12} /> Suivi transmis {s.tracking_sent_at ? `• ${dt(s.tracking_sent_at)}` : ""}
              </p>
              {s.tracking_number && (
                <p className="text-xs break-all">
                  <span className="text-muted-foreground">Suivi :</span> {s.tracking_number}
                </p>
              )}
              {s.tracking_message && (
                <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{s.tracking_message}</p>
              )}
            </div>
          )}

          {locked ? (
            <div className="rounded-lg border border-primary/30 bg-primary/10 p-3 flex items-center gap-2">
              <PackageCheck size={14} className="text-primary shrink-0" />
              <p className="text-xs font-semibold text-primary">
                Commande {closedLabel} et paiement encaissé — suivi verrouillé
              </p>
            </div>
          ) : open ? (
            <div className="space-y-2 pt-1">
              <Input
                value={tracking}
                onChange={(e) => setTracking(e.target.value)}
                placeholder="Numéro de suivi du colis"
                maxLength={120}
              />
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Message / détails de l'envoi pour le revendeur"
                rows={3}
                maxLength={2000}
              />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => setOpen(false)}>
                  Annuler
                </Button>
                <Button size="sm" className="flex-1 gap-2" disabled={saving} onClick={submit}>
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  Envoyer
                </Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="w-full gap-2" onClick={() => setOpen(true)}>
              <PackageCheck size={14} />
              {hasTracking ? "Modifier le suivi" : "Ajouter un suivi de colis"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};



const SalesPage = ({ onBack }: { onBack: () => void }) => {
  const [loading, setLoading] = useState(true);
  const [sales, setSales] = useState<any[]>([]);
  const [total, setTotal] = useState(0);

  const [search, setSearch] = usePersistedState("reseller_sales_search", "");
  const [fBuyer, setFBuyer] = usePersistedState("reseller_sales_buyer", "all");
  const [fPayment, setFPayment] = usePersistedState("reseller_sales_payment", "all");
  const [fTracking, setFTracking] = usePersistedState("reseller_sales_tracking", "all");
  const [sort, setSort] = usePersistedState("reseller_sales_sort", "recent");


  const [archivedView, setArchivedView] = useState(false);
  const [archivedCount, setArchivedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const { confirmArchive, archiveDialog } = useArchiveConfirm();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const d = await getAdminResellerSales({ data: { sessionToken: getSessionToken(), archived: archivedView } });
        if (cancelled) return;
        setSales(d.sales || []);
        setTotal(d.total_eur || 0);
        setTotalCount(d.total_count ?? (d.sales || []).length);
        setTotalCount(d.total_count ?? (d.sales || []).length);
        setArchivedCount(d.archived_count || 0);
      } catch (e: any) {
        if (!cancelled) toast.error(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [archivedView]);

  const doToggleArchive = async (s: any) => {
    try {
      await archiveAdminResellerItem({ data: { sessionToken: getSessionToken(), scope: "sale", ref: s.id, archived: !archivedView } });
      setSales((prev) => prev.filter((r) => r.id !== s.id));
      setArchivedCount((c) => Math.max(0, c + (archivedView ? -1 : 1)));
      toast.success(archivedView ? "Vente désarchivée" : "Vente archivée");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const toggleArchive = (s: any) =>
    confirmArchive(() => doToggleArchive(s), {
      unarchive: archivedView,
      description: archivedView
        ? "Cette vente sera de nouveau visible dans la liste active."
        : "Cette vente sera déplacée dans les archives. Vous pourrez la restaurer à tout moment.",
    });


  const buyerOf = (s: any) => s.buyer_shop || s.api_key_label || "Revendeur";
  const buyers = Array.from(new Set(sales.map(buyerOf).filter(Boolean) as string[])).sort();

  const q = search.trim().toLowerCase();
  const filtered = sales
    .filter((s) => {
      if (fBuyer !== "all" && buyerOf(s) !== fBuyer) return false;
      if (fPayment === "paid" && !(s.status === "sent" || s.status === "received")) return false;
      if (fPayment === "unpaid" && (s.status === "sent" || s.status === "received")) return false;
      if (fPayment.startsWith("status:") && (s.status || "") !== fPayment.slice(7)) return false;
      if (fTracking === "sent" && !s.tracking_sent_at) return false;
      if (fTracking === "not_sent" && s.tracking_sent_at) return false;
      if (fTracking === "tracked" && !s.tracking_number) return false;
      if (fTracking === "untracked" && s.tracking_number) return false;
      if (!q) return true;
      const hay = [
        s.id,
        s.order_id,
        buyerOf(s),
        s.api_key_label,
        s.tracking_number,
        s.tracking_message,
        ...(Array.isArray(s.items)
          ? s.items.map((it: any) => `${it.product_name || ""} ${it.variant_label || ""}`)
          : []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) =>
      sort === "old"
        ? String(a.created_at || "").localeCompare(String(b.created_at || ""))
        : String(b.created_at || "").localeCompare(String(a.created_at || "")),
    );

  const paymentStatuses = Array.from(
    new Set(sales.map((s) => s.status).filter(Boolean) as string[]),
  ).sort();

  const resetFilters = () => {
    setSearch("");
    setFBuyer("all");
    setFPayment("all");
    setFTracking("all");
    setSort("recent");
  };
  const filtersActive =
    !!q || fBuyer !== "all" || fPayment !== "all" || fTracking !== "all" || sort !== "recent";

  return (
    <SectionShell
      title="Ventes"
      icon={TrendingUp}
      onBack={onBack}
      head={<>
      <div className="flex gap-3">
        <Stat label="Ventes revendeurs" value={String(totalCount)} />
        <Stat label="Chiffre encaissé" value={eur(total)} />
      </div>

      {!loading && sales.length > 0 && (

        <FiltersPopup
          active={filtersActive}
          onReset={resetFilters}
          summary={`${filtered.length} vente${filtered.length > 1 ? "s" : ""} sur ${sales.length}${
            archivedView ? " (archivées)" : archivedCount ? ` · ${archivedCount} archivée${archivedCount > 1 ? "s" : ""}` : ""
          }`}
          extra={<ArchiveToggle archived={archivedView} onToggle={() => setArchivedView((v) => !v)} />}
        >
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher (vendeur, produit, suivi…)"
              className="pl-9 h-10"
            />
          </div>

          <Select value={fBuyer} onValueChange={setFBuyer}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Vendeur" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les revendeurs</SelectItem>
              {buyers.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={fPayment} onValueChange={setFPayment}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Paiement" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Paiement : tous</SelectItem>
              <SelectItem value="paid">Payé / reçu</SelectItem>
              <SelectItem value="unpaid">En attente</SelectItem>
              {paymentStatuses.map((s) => (
                <SelectItem key={s} value={`status:${s}`}>Statut : {s}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={fTracking} onValueChange={setFTracking}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Suivi" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Suivi : tous</SelectItem>
              <SelectItem value="sent">Suivi transmis</SelectItem>
              <SelectItem value="not_sent">Non transmis</SelectItem>
              <SelectItem value="tracked">Avec numéro de suivi</SelectItem>
              <SelectItem value="untracked">Sans numéro de suivi</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Tri" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Plus récentes</SelectItem>
              <SelectItem value="old">Plus anciennes</SelectItem>
            </SelectContent>
          </Select>
        </FiltersPopup>
      )}
      </>}
    >




      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
      ) : sales.length === 0 ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <ArchiveToggle archived={archivedView} onToggle={() => setArchivedView((v) => !v)} />
          </div>
          <Empty
            text={
              archivedView
                ? "Aucune vente archivée."
                : "Aucune vente réalisée via vos clés API pour le moment."
            }
          />
        </div>
      ) : filtered.length === 0 ? (
        <Empty text="Aucune vente ne correspond à ces filtres." />
      ) : (
        <div className="space-y-3">
          {filtered.map((s) => (
            <SaleCard
              key={s.id}
              sale={s}
              archived={archivedView}
              onArchive={() => toggleArchive(s)}
              onUpdated={(patch) =>
                setSales((prev) => prev.map((r) => (r.id === s.id ? { ...r, ...patch } : r)))
              }
            />
          ))}
        </div>
      )}

      {archiveDialog}
    </SectionShell>
  );
};


/* ------------------------------------------------------------------ Achats */

const callPayout = async (action: string, payload: Record<string, unknown> = {}) => {
  const session_token = localStorage.getItem("plugs_market_token");
  const { data, error } = await supabase.functions.invoke("reseller-payout", {
    body: { action, session_token, ...payload },
  });
  // Une réponse de succès peut contenir un champ `message` informatif
  // ("1€ envoyés en BTC…") : il ne doit pas être traité comme une erreur.
  if (!error && (data as any)?.success) return data as any;
  const message = await getAdminFunctionErrorMessage(data, error, "Opération impossible");
  if (message) throw new Error(message);
  return data as any;
};

const CURRENCY_LABEL: Record<string, string> = { btc: "Bitcoin (BTC)", ltc: "Litecoin (LTC)", eth: "Ethereum (ETH)" };
const PAID_STATUSES = ["sent", "received", "processing"];

const PurchasesPage = ({ onBack }: { onBack: () => void }) => {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [cost, setCost] = useState(0);
  const [sale, setSale] = useState(0);
  const [sending, setSending] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [ticketing, setTicketing] = useState<string | null>(null);
  const [payRow, setPayRow] = useState<any | null>(null);
  const [payOptions, setPayOptions] = useState<any[] | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payLoading, setPayLoading] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  // Verrou synchrone : bloque les double-clics avant même le re-render React.
  const payLock = useRef(false);
  // Filtres / recherche
  const [search, setSearch] = usePersistedState("reseller_purchases_search", "");
  const [fReseller, setFReseller] = usePersistedState("reseller_purchases_reseller", "all");
  const [fPayment, setFPayment] = usePersistedState("reseller_purchases_payment", "all");
  const [fTracking, setFTracking] = usePersistedState("reseller_purchases_tracking", "all");
  const [fClient, setFClient] = usePersistedState("reseller_purchases_client", "all");
  const [sort, setSort] = usePersistedState("reseller_purchases_sort", "recent");
  const [archivedView, setArchivedView] = useState(false);
  const [archivedCount, setArchivedCount] = useState(0);
  const [expandedPurchase, setExpandedPurchase] = useState<string | null>(null);
  const { confirmArchive, archiveDialog } = useArchiveConfirm();

  const loadPurchases = useCallback(async (silent = false) => {
    try {
      const d = await getAdminResellerPurchases({ data: { sessionToken: getSessionToken(), archived: archivedView } });
      setRows(d.purchases || []);
      setCost(d.total_cost_eur || 0);
      setSale(d.total_sale_eur || 0);
      setArchivedCount(d.archived_count || 0);

    } catch (e: any) {
      if (!silent) toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [archivedView]);

  const doToggleArchivePurchase = async (p: any) => {
    try {
      await archiveAdminResellerItem({ data: { sessionToken: getSessionToken(), scope: "purchase", ref: p.id, archived: !archivedView } });
      setRows((prev) => prev.filter((r) => r.id !== p.id));
      setArchivedCount((c) => Math.max(0, c + (archivedView ? -1 : 1)));
      toast.success(archivedView ? "Achat désarchivé" : "Achat archivé");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const toggleArchivePurchase = (p: any) =>
    confirmArchive(() => doToggleArchivePurchase(p), {
      unarchive: archivedView,
      description: archivedView
        ? "Cet achat sera de nouveau visible dans la liste active."
        : "Cet achat sera déplacé dans les archives. Vous pourrez le restaurer à tout moment.",
    });


  const openPay = async (p: any) => {
    if (payLock.current) return;
    if (!p.source_id) {
      toast.error("Aucun fournisseur API lié à ce produit");
      return;
    }
    if (PAID_STATUSES.includes(String(p.status))) {
      toast.info("Ce fournisseur a déjà un paiement en cours ou envoyé");
      loadPurchases(true);
      return;
    }
    setPayRow(p);
    setPayOptions(null);
    setPayLoading(true);
    try {
      const d = await callPayout("payout_options", { order_id: p.order_id, source_id: p.source_id });
      if (d.already_paid) {
        toast.info("Ce fournisseur a déjà été payé pour cette commande");
        setPayRow(null);
        await loadPurchases(true);
        return;
      }
      setPayAmount(Number(d.amount_eur) || 0);
      setPayOptions(d.options || []);
    } catch (e: any) {
      toast.error(e.message);
      setPayRow(null);
    } finally {
      setPayLoading(false);
    }
  };

  const confirmPay = async (currency: string) => {
    if (!payRow || payLock.current) return;
    payLock.current = true;
    setPaying(currency);
    const target = payRow;
    try {
      const d = await callPayout("pay_order", {
        order_id: target.order_id,
        source_id: target.source_id,
        currency,
      });
      const po = d.payout || {};
      setRows((prev) =>
        prev.map((r) =>
          r.id === target.id
            ? { ...r, status: po.status || "sent", currency: po.currency || currency, txid: po.txid || null }
            : r,
        ),
      );
      toast.success(d.message || "Paiement envoyé au revendeur");
      setPayRow(null);
      // Resynchronisation serveur pour refléter le statut réel du paiement.
      await loadPurchases(true);
    } catch (e: any) {
      toast.error(e.message);
      // Le paiement a pu partir malgré l'erreur : on recharge l'état réel.
      await loadPurchases(true);
    } finally {
      payLock.current = false;
      setPaying(null);
    }
  };




  const syncTracking = async (p: any) => {
    setSyncing(p.id);
    try {
      const d = await call("sync_forward_tracking", { order_id: p.order_id, source_id: p.source_id });
      setRows((prev) =>
        prev.map((r) =>
          r.id === p.id
            ? { ...r, tracking_number: d.tracking_number, tracking_message: d.tracking_message }
            : r,
        ),
      );
      toast.success(
        d.tracking_number || d.tracking_message ? "Suivi récupéré" : "Aucun détail disponible pour l'instant",
      );
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSyncing(null);
    }
  };

  const sendToTicket = async (p: any) => {
    setTicketing(p.id);
    try {
      await call("send_tracking_to_ticket", { order_id: p.order_id, source_id: p.source_id });
      setRows((prev) =>
        prev.map((r) => (r.id === p.id ? { ...r, ticket_sent_at: new Date().toISOString() } : r)),
      );
      toast.success("Détails envoyés au client dans son ticket support");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setTicketing(null);
    }
  };

  const forwardOrder = async (p: any) => {
    if (!p.source_id) {
      toast.error("Aucun fournisseur API lié à ce produit");
      return;
    }
    setSending(p.id);
    try {
      const d = await call("forward_order", { order_id: p.order_id, source_id: p.source_id });
      toast.success(
        `Commande envoyée à ${p.source_label || "votre revendeur"} (${d.items_sent} produit${d.items_sent > 1 ? "s" : ""}${
          d.shipping_fields_sent ? " + infos de livraison" : ""
        })`,
      );
      setRows((prev) =>
        prev.map((r) =>
          r.id === p.id ? { ...r, forward_status: "sent", forwarded_at: new Date().toISOString(), forward_error: null } : r,
        ),
      );
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSending(null);
    }
  };

  useEffect(() => {
    loadPurchases();
  }, [loadPurchases]);


  const resellers = Array.from(
    new Set(rows.map((r) => r.source_label).filter(Boolean) as string[]),
  ).sort();
  const clientStatuses = Array.from(
    new Set(rows.map((r) => r.order?.status).filter(Boolean) as string[]),
  ).sort();

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((p) => {
    if (fReseller !== "all" && (p.source_label || "") !== fReseller) return false;
    if (fPayment === "paid" && p.status !== "sent") return false;
    if (fPayment === "unpaid" && p.status === "sent") return false;
    if (fTracking === "forwarded" && p.forward_status !== "sent") return false;
    if (fTracking === "not_forwarded" && p.forward_status === "sent") return false;
    if (fTracking === "tracked" && !p.tracking_number) return false;
    if (fTracking === "untracked" && p.tracking_number) return false;
    if (fClient === "sent_ticket" && !p.ticket_sent_at) return false;
    if (fClient === "not_sent_ticket" && p.ticket_sent_at) return false;
    if (fClient.startsWith("status:") && (p.order?.status || "") !== fClient.slice(7)) return false;
    if (!q) return true;
    const hay = [
      p.order_id,
      p.source_label,
      p.order?.username,
      p.tracking_number,
      p.tracking_message,
      ...(Array.isArray(p.items) ? p.items.map((it: any) => `${it.product_name || ""} ${it.variant_label || ""}`) : []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });

  const groupedOrders = Object.values(
    filtered.reduce((acc: Record<string, any>, p: any) => {
      const oid = p.order_id || p.id;
      if (!acc[oid]) acc[oid] = { order_id: oid, order: p.order, created_at: p.order?.created_at || p.created_at, groups: [] };
      acc[oid].groups.push(p);
      return acc;
    }, {} as Record<string, any>),
  ).sort((a: any, b: any) =>
    sort === "old"
      ? String(a.created_at || "").localeCompare(String(b.created_at || ""))
      : String(b.created_at || "").localeCompare(String(a.created_at || "")),
  );

  const resetFilters = () => {
    setSearch("");
    setFReseller("all");
    setFPayment("all");
    setFTracking("all");
    setFClient("all");
    setSort("recent");
  };
  const filtersActive =
    !!q || fReseller !== "all" || fPayment !== "all" || fTracking !== "all" || fClient !== "all" || sort !== "recent";

  return (
    <SectionShell
      title="Achats"
      icon={ShoppingBag}
      onBack={onBack}
      head={<>
      <div className="flex gap-3">
        <Stat label="Coût fournisseurs" value={eur(cost)} />
        <Stat label="Marge estimée" value={eur(sale - cost)} />
      </div>

      {!loading && rows.length > 0 && (
        <FiltersPopup
          active={filtersActive}
          onReset={resetFilters}
          summary={`${filtered.length} achat${filtered.length > 1 ? "s" : ""} sur ${rows.length}${
            archivedView ? " (archivés)" : archivedCount ? ` · ${archivedCount} archivé${archivedCount > 1 ? "s" : ""}` : ""
          }`}
          extra={<ArchiveToggle archived={archivedView} onToggle={() => setArchivedView((v) => !v)} />}
        >
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher (commande, client, produit, suivi…)"
              className="pl-9 h-10"
            />
          </div>

          <Select value={fReseller} onValueChange={setFReseller}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Revendeur" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les revendeurs</SelectItem>
              {resellers.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={fPayment} onValueChange={setFPayment}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Paiement" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Paiement : tous</SelectItem>
              <SelectItem value="paid">Revendeur payé</SelectItem>
              <SelectItem value="unpaid">Non payé</SelectItem>
            </SelectContent>
          </Select>

          <Select value={fTracking} onValueChange={setFTracking}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Suivi revendeur" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Suivi revendeur : tous</SelectItem>
              <SelectItem value="forwarded">Commande transmise</SelectItem>
              <SelectItem value="not_forwarded">Non transmise</SelectItem>
              <SelectItem value="tracked">Suivi reçu</SelectItem>
              <SelectItem value="untracked">Sans suivi</SelectItem>
            </SelectContent>
          </Select>

          <Select value={fClient} onValueChange={setFClient}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Livraison client" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Livraison client : tous</SelectItem>
              <SelectItem value="sent_ticket">Suivi envoyé au client</SelectItem>
              <SelectItem value="not_sent_ticket">Suivi non envoyé</SelectItem>
              {clientStatuses.map((s) => (
                <SelectItem key={s} value={`status:${s}`}>Commande : {s}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Tri" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Plus récentes</SelectItem>
              <SelectItem value="old">Plus anciennes</SelectItem>
            </SelectContent>
          </Select>
        </FiltersPopup>
      )}
      </>}
    >

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
      ) : rows.length === 0 ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <ArchiveToggle archived={archivedView} onToggle={() => setArchivedView((v) => !v)} />
          </div>
          <Empty
            text={
              archivedView
                ? "Aucun achat archivé."
                : "Aucune vente de produit importé d'un revendeur pour le moment."
            }
          />
        </div>

      ) : groupedOrders.length === 0 ? (
        <Empty text="Aucun achat ne correspond à ces filtres." />
      ) : (
        <div className="space-y-4">
          {groupedOrders
            .map((o: any) => (

              <div key={o.order_id} className="space-y-2">
                <div className="flex items-baseline justify-between gap-3 px-1">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground truncate">
                      Commande {o.order?.username ? `• ${o.order.username}` : ""}
                    </p>
                    <p className="text-[10px] text-muted-foreground font-mono truncate">{o.order_id}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] text-muted-foreground">{dt(o.created_at)}</p>
                    {o.groups.length > 1 && (
                      <p className="text-[10px] text-accent">{o.groups.length} fournisseurs</p>
                    )}
                  </div>
                </div>

                {o.groups.map((p: any) => {
                  const isOpen = expandedPurchase === p.id;
                  const forwarded = p.forward_status === "sent";
                  return (
                  <div
                    key={p.id}
                    className={`rounded-xl bg-card border overflow-hidden transition-colors ${
                      isOpen ? "border-primary/50" : "card-neon-border"
                    }`}
                  >
                    {/* Header compact */}
                    <button
                      onClick={() => setExpandedPurchase(isOpen ? null : p.id)}
                      className="w-full text-left p-3"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-semibold text-foreground truncate">
                          {p.source_label || "Fournisseur"}
                        </span>
                        <span
                          className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border border-current/30 shrink-0 ${statusVariant(p.status)}`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1 text-[11px] text-muted-foreground">
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border border-primary/40 bg-primary/15 text-primary shrink-0">
                          API
                        </span>
                        {p.order?.status && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border border-border/50 shrink-0">
                            {p.order.status}
                          </span>
                        )}
                        <span className="truncate">
                          {(p.items || []).length} produit{(p.items || []).length > 1 ? "s" : ""}
                        </span>
                        <span className="ml-auto text-right leading-tight">
                          <span className="block text-sm font-bold text-primary">
                            {eur(p.sale_eur ?? p.order?.total)}
                          </span>
                          <span className="block text-[10px] text-muted-foreground">
                            Achat {eur(p.amount_eur)}
                          </span>
                        </span>
                      </div>
                    </button>

                    {/* Actions rapides */}
                    <div className="px-3 pb-2 flex items-center gap-1">
                      <span
                        className={`flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium border ${
                          forwarded
                            ? "text-accent border-accent/40 bg-accent/10"
                            : "text-muted-foreground border-border/40"
                        }`}
                      >
                        {forwarded ? <CheckCircle2 size={12} /> : <Send size={12} />}
                        {forwarded ? (p.tracking_number ? "Suivi reçu" : "Transmise") : "Non transmise"}
                      </span>
                      <button
                        onClick={() => toggleArchivePurchase(p)}
                        className="h-7 px-2 inline-flex items-center justify-center rounded-lg text-[11px] text-foreground border border-border/40 hover:bg-secondary/60"
                        title={archivedView ? "Désarchiver" : "Archiver"}
                        aria-label={archivedView ? "Désarchiver" : "Archiver"}
                      >
                        {archivedView ? <ArchiveRestore size={12} /> : <Archive size={12} />}
                      </button>
                      <button
                        onClick={() => setExpandedPurchase(isOpen ? null : p.id)}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-muted-foreground border border-border/40 hover:bg-secondary/60"
                        title={isOpen ? "Réduire" : "Détails"}
                      >
                        {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                      </button>
                    </div>

                    {/* Détails */}
                    {isOpen && (
                    <div className="px-3 pb-3 border-t border-border pt-2.5 space-y-2">
                    {Array.isArray(p.items) && p.items.length > 0 && (
                      <div className="space-y-1.5">
                        {p.items.map((it: any, i: number) => (
                          <div key={i} className="flex items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-secondary/50">
                            <p className="text-xs text-foreground truncate">
                              {it.product_name || "Produit"}
                              {it.variant_label ? ` — ${it.variant_label}` : ""}
                            </p>
                            <span className="text-xs text-muted-foreground shrink-0">×{it.quantity ?? 1}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <TxLink currency={p.currency} txid={p.txid} />
                    {p.forward_status === "sent" ? (() => {
                      const orderClosed = ["livree", "annulee"].includes(String(p.order?.status || ""));
                      const ticketClosed = ["closed", "ferme", "fermé", "resolved", "archived"].includes(
                        String(p.ticket_status || "").toLowerCase(),
                      );
                      const trackingLocked = orderClosed || ticketClosed;
                      const paid = p.status === "sent" || p.status === "received";
                      return (
                      <div className="rounded-lg border border-accent/25 bg-accent/5 p-3 space-y-2">
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-accent">
                          <CheckCircle2 size={12} /> Transmise le {dt(p.forwarded_at)}
                        </p>
                        {p.tracking_number && (
                          <p className="text-xs break-all">
                            <span className="text-muted-foreground">Suivi :</span> {p.tracking_number}
                          </p>
                        )}
                        {p.tracking_message && (
                          <div className="rounded-md border border-border/40 bg-background/40 p-2 space-y-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              Détails revendeur (privé — admin uniquement)
                            </p>
                            <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">
                              {p.tracking_message}
                            </p>
                          </div>
                        )}
                        {!p.tracking_number && !p.tracking_message && !trackingLocked && (
                          <p className="text-[11px] text-muted-foreground">
                            Aucun détail reçu du revendeur pour l'instant.
                          </p>
                        )}
                        {!trackingLocked && (
                          <>
                            <div className="flex flex-col gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                className="w-full gap-2"
                                disabled={syncing === p.id}
                                onClick={() => syncTracking(p)}
                              >
                                {syncing === p.id ? (
                                  <Loader2 size={14} className="animate-spin" />
                                ) : (
                                  <RefreshCw size={14} />
                                )}
                                Récupérer le suivi du revendeur
                              </Button>
                              <Button
                                size="sm"
                                className="w-full gap-2"
                                disabled={ticketing === p.id || !p.tracking_number}
                                onClick={() => sendToTicket(p)}
                              >
                                {ticketing === p.id ? (
                                  <Loader2 size={14} className="animate-spin" />
                                ) : (
                                  <MessageSquarePlus size={14} />
                                )}
                                Envoyer le suivi au client (ticket)
                              </Button>
                            </div>

                            {p.ticket_sent_at && (
                              <p className="text-[10px] text-muted-foreground text-center">
                                Suivi envoyé au client le {dt(p.ticket_sent_at)}
                              </p>
                            )}
                          </>
                        )}

                        <div className="pt-2 border-t border-border/40">
                          {trackingLocked && paid ? (
                            <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                              <CheckCircle2 size={12} />
                              {orderClosed && String(p.order?.status) === "annulee"
                                ? "Commande annulée"
                                : "Commande livrée"}{" "}
                              et revendeur payé
                              {p.currency ? ` en ${String(p.currency).toUpperCase()}` : ""}
                            </p>
                          ) : paid ? (
                            <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                              <CheckCircle2 size={12} /> Revendeur payé
                              {p.currency ? ` en ${String(p.currency).toUpperCase()}` : ""}
                            </p>
                          ) : p.status === "processing" ? (
                            <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-amber-400">
                              <Loader2 size={12} className="animate-spin" /> Paiement en cours…
                            </p>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="w-full gap-2"
                              disabled={
                                !p.source_id || !!paying || (payLoading && payRow?.id === p.id)
                              }
                              onClick={() => openPay(p)}
                            >
                              {payLoading && payRow?.id === p.id ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <Wallet size={14} />
                              )}
                              Payer le revendeur ({eur(p.amount_eur)})
                            </Button>
                          )}
                        </div>


                      </div>
                      );
                    })() : (
                      <>
                        <Button
                          size="sm"
                          className="w-full gap-2"
                          disabled={!p.source_id || sending === p.id}
                          onClick={() => forwardOrder(p)}
                        >
                          {sending === p.id ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Send size={14} />
                          )}
                          Envoyer la commande au revendeur
                        </Button>
                        {p.forwarded_at && p.forward_status === "failed" && (
                          <p className="text-[10px] text-destructive text-center">
                            Échec le {dt(p.forwarded_at)}
                            {p.forward_error ? ` — ${p.forward_error}` : ""}
                          </p>
                        )}
                      </>
                    )}
                    </div>
                    )}
                  </div>
                  );
                })}
              </div>
            ))}
        </div>
      )}

      <Dialog open={!!payRow} onOpenChange={(o) => { if (!o && !paying) setPayRow(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">
              Payer {payRow?.source_label || "le revendeur"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Montant à régler : <span className="font-semibold text-primary">{eur(payAmount)}</span>
          </p>
          {payLoading || !payOptions ? (
            <div className="flex justify-center py-6"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-2">
              {payOptions.map((o: any) => (
                <Button
                  key={o.currency}
                  variant={o.available ? "outline" : "ghost"}
                  className="w-full h-auto py-3 flex-col items-start gap-1"
                  disabled={!o.available || !!paying}
                  onClick={() => confirmPay(o.currency)}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="font-semibold">{CURRENCY_LABEL[o.currency] || o.currency}</span>
                    {paying === o.currency && <Loader2 size={14} className="animate-spin" />}
                  </span>
                  <span className="text-[11px] text-muted-foreground font-normal">
                    {o.available
                      ? `≈ ${Number(o.crypto_amount).toFixed(8)} ${o.currency.toUpperCase()} • frais ~${eur(o.fee_eur)}`
                      : o.reason || "Indisponible"}
                  </span>
                </Button>
              ))}
              {payOptions.every((o: any) => !o.available) && (
                <p className="text-[11px] text-destructive text-center">
                  Aucun wallet commun disponible avec un solde suffisant.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      {archiveDialog}
    </SectionShell>

  );
};

/* ------------------------------------------------------------ Transactions */

const PAY_STATUS_LABEL: Record<string, string> = {
  sent: "Paiement envoyé",
  received: "Paiement reçu",
  pending: "En attente de paiement",
  processing: "Paiement en cours",
  failed: "Paiement échoué",
  manual: "Validation manuelle requise",
  skipped: "Annulé",
};

const TransactionsPage = ({ onBack }: { onBack: () => void }) => {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [inEur, setInEur] = useState(0);
  const [outEur, setOutEur] = useState(0);
  const [payRow, setPayRow] = useState<any | null>(null);
  const [payOptions, setPayOptions] = useState<any[] | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payLoading, setPayLoading] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const payLock = useRef(false);
  const [expandedTx, setExpandedTx] = useState<string | null>(null);

  const load = async () => {
    try {
      const d = await getAdminResellerTransactions({ data: { sessionToken: getSessionToken() } });
      setRows(d.transactions || []);
      setInEur(d.total_in_eur || 0);
      setOutEur(d.total_out_eur || 0);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openPay = async (t: any) => {
    if (!t.order_id || !t.source_id) {
      toast.error("Fournisseur ou commande introuvable pour ce paiement");
      return;
    }
    setPayRow(t);
    setPayOptions(null);
    setPayLoading(true);
    try {
      const d = await callPayout("payout_options", { order_id: t.order_id, source_id: t.source_id });
      if (d.already_paid) {
        toast.info("Ce fournisseur a déjà été payé pour cette commande");
        setPayRow(null);
        setRows((prev) =>
          prev.map((r) => (r.direction === "out" && r.id === t.id ? { ...r, status: "sent" } : r)),
        );
        return;
      }
      setPayAmount(Number(d.amount_eur) || Number(t.amount_eur) || 0);
      setPayOptions(d.options || []);
    } catch (e: any) {
      toast.error(e.message);
      setPayRow(null);
    } finally {
      setPayLoading(false);
    }
  };

  const confirmPay = async (currency: string) => {
    if (!payRow || payLock.current) return;
    payLock.current = true;
    setPaying(currency);
    try {
      const d = await callPayout("pay_order", {
        order_id: payRow.order_id,
        source_id: payRow.source_id,
        currency,
      });
      const po = d.payout || {};
      setRows((prev) =>
        prev.map((r) =>
          r.direction === "out" && r.id === payRow.id
            ? {
                ...r,
                status: "sent",
                currency: po.currency || currency,
                crypto_amount: po.crypto_amount ?? r.crypto_amount,
                address: po.destination_address ?? r.address,
                fee_eur: po.fee_eur ?? r.fee_eur,
                txid: po.txid || null,
                error: null,
                sent_at: po.sent_at || new Date().toISOString(),
              }
            : r,
        ),
      );
      setOutEur((v) => Math.round((v + (Number(payRow.amount_eur) || 0)) * 100) / 100);
      toast.success(d.message || "Paiement envoyé au revendeur");
      setPayRow(null);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      payLock.current = false;
      setPaying(null);
    }
  };

  return (
    <SectionShell
      title="Transactions"
      icon={ArrowLeftRight}
      onBack={onBack}
      head={
        <div className="flex gap-3">
          <Stat label="Reçu" value={eur(inEur)} />
          <Stat label="Envoyé" value={eur(outEur)} />
        </div>
      }
    >
      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
      ) : rows.length === 0 ? (
        <Empty text="Aucune transaction crypto revendeur enregistrée." />
      ) : (
        <div className="space-y-3">
          {rows.map((t) => {
            const isIn = t.direction === "in";
            const payable = !isIn && t.status !== "sent" && !!t.order_id && !!t.source_id;
            const key = `${t.direction}-${t.id}`;
            const isOpen = expandedTx === key;
            return (
              <div
                key={key}
                className={`rounded-xl bg-card border overflow-hidden transition-colors ${
                  isOpen ? "border-primary/50" : "card-neon-border"
                }`}
              >
                {/* Header compact */}
                <button onClick={() => setExpandedTx(isOpen ? null : key)} className="w-full text-left p-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`shrink-0 rounded-full p-1.5 ${
                        isIn ? "bg-emerald-500/15 text-emerald-400" : "bg-primary/15 text-primary"
                      }`}
                    >
                      {isIn ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}
                    </span>
                    <span className="text-sm font-semibold text-foreground truncate">{t.counterparty}</span>
                    <span
                      className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border border-current/30 shrink-0 ${statusVariant(t.status)}`}
                    >
                      {PAY_STATUS_LABEL[t.status] || t.status}
                    </span>
                  </div>
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1 text-[11px] text-muted-foreground">
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border shrink-0 ${
                        isIn
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                          : "border-primary/40 bg-primary/15 text-primary"
                      }`}
                    >
                      {isIn ? "Reçu" : "Envoyé"}
                    </span>
                    {t.fee_eur != null && <span className="truncate">Frais {eur(t.fee_eur)}</span>}
                    <span className="truncate">{dt(t.at)}</span>
                    <span className="ml-auto text-right leading-tight">
                      <span className={`block text-sm font-bold ${isIn ? "text-emerald-400" : "text-primary"}`}>
                        {isIn ? "+" : "−"}
                        {eur(t.amount_eur)}
                      </span>
                      {t.currency && (
                        <span className="block text-[10px] text-muted-foreground uppercase">
                          {Number(t.crypto_amount || 0).toFixed(6)} {t.currency}
                        </span>
                      )}
                    </span>
                  </div>
                </button>

                {/* Actions rapides */}
                <div className="px-3 pb-2 flex items-center gap-1">
                  {payable ? (
                    <button
                      onClick={() => openPay(t)}
                      disabled={payLoading && payRow?.id === t.id}
                      className="flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-60"
                    >
                      {payLoading && payRow?.id === t.id ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : t.status === "failed" ? (
                        <RefreshCw size={12} />
                      ) : (
                        <Wallet size={12} />
                      )}
                      {t.status === "failed" ? "Relancer" : "Payer"} {eur(t.amount_eur)}
                    </button>
                  ) : (
                    <span
                      className={`flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium border ${
                        t.status === "sent" || isIn
                          ? "text-accent border-accent/40 bg-accent/10"
                          : "text-muted-foreground border-border/40"
                      }`}
                    >
                      {t.txid ? <CheckCircle2 size={12} /> : <Wallet size={12} />}
                      {isIn ? "Encaissé" : PAY_STATUS_LABEL[t.status] || t.status}
                    </span>
                  )}
                  <button
                    onClick={() => setExpandedTx(isOpen ? null : key)}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-muted-foreground border border-border/40 hover:bg-secondary/60"
                    title={isOpen ? "Réduire" : "Détails"}
                  >
                    {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                </div>

                {/* Détails */}
                {isOpen && (
                  <div className="px-3 pb-3 border-t border-border pt-2.5 space-y-2">
                    {/* Détails du paiement sortant : wallet, adresse, tentatives, erreur */}
                    {!isIn && (
                      <div className="rounded-lg border border-border/60 bg-muted/20 p-2.5 space-y-1 text-[11px]">
                        <p className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Wallet crypto</span>
                          <span className="font-medium uppercase">
                            {t.currency ? (CURRENCY_LABEL[t.currency] || t.currency) : "Non sélectionné"}
                          </span>
                        </p>
                        {t.crypto_amount != null && (
                          <p className="flex justify-between gap-2">
                            <span className="text-muted-foreground">Montant crypto</span>
                            <span className="font-medium">
                              {Number(t.crypto_amount).toFixed(8)} {String(t.currency || "").toUpperCase()}
                            </span>
                          </p>
                        )}
                        <p className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Créé le</span>
                          <span>{dt(t.created_at || t.at)}</span>
                        </p>
                        <p className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Envoyé le</span>
                          <span>{t.sent_at ? dt(t.sent_at) : "—"}</span>
                        </p>
                        {t.attempts != null && (
                          <p className="flex justify-between gap-2">
                            <span className="text-muted-foreground">Tentatives</span>
                            <span>{t.attempts}</span>
                          </p>
                        )}
                        {t.address && (
                          <p className="text-muted-foreground break-all">
                            Adresse : <span className="text-foreground">{t.address}</span>
                          </p>
                        )}
                        {t.error && <p className="text-destructive break-words">Erreur : {t.error}</p>}
                      </div>
                    )}

                    {isIn && t.address && (
                      <p className="text-[11px] text-muted-foreground break-all">{t.address}</p>
                    )}
                    <TxLink currency={t.currency} txid={t.txid} />

                    {payable && (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="w-full gap-2"
                        disabled={payLoading && payRow?.id === t.id}
                        onClick={() => openPay(t)}
                      >
                        {payLoading && payRow?.id === t.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : t.status === "failed" ? (
                          <RefreshCw size={14} />
                        ) : (
                          <Wallet size={14} />
                        )}
                        {t.status === "failed" ? "Relancer le paiement" : "Envoyer le paiement"} ({eur(t.amount_eur)})
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

        </div>
      )}

      <Dialog open={!!payRow} onOpenChange={(o) => { if (!o && !paying) setPayRow(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">
              Payer {payRow?.counterparty || "le revendeur"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Montant à régler : <span className="font-semibold text-primary">{eur(payAmount)}</span>
          </p>
          {payLoading || !payOptions ? (
            <div className="flex justify-center py-6"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-2">
              {payOptions.map((o: any) => (
                <Button
                  key={o.currency}
                  variant={o.available ? "outline" : "ghost"}
                  className="w-full h-auto py-3 flex-col items-start gap-1"
                  disabled={!o.available || !!paying}
                  onClick={() => confirmPay(o.currency)}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="font-semibold">{CURRENCY_LABEL[o.currency] || o.currency}</span>
                    {paying === o.currency && <Loader2 size={14} className="animate-spin" />}
                  </span>
                  <span className="text-[11px] text-muted-foreground font-normal">
                    {o.available
                      ? `≈ ${Number(o.crypto_amount).toFixed(8)} ${o.currency.toUpperCase()} • frais ~${eur(o.fee_eur)}`
                      : o.reason || "Indisponible"}
                  </span>
                </Button>
              ))}
              {payOptions.every((o: any) => !o.available) && (
                <p className="text-[11px] text-destructive text-center">
                  Aucun wallet commun disponible avec un solde suffisant.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </SectionShell>
  );
};

/* -------------------------------------------------------------------- hub */

const AdminResellerActivity = ({ onBack }: { onBack: () => void }) => {
  const [section, setSection] = useState<Section>("home");

  const go = (s: Section) => {
    setSection(s);
    scrollToPageTop();
  };
  const home = () => go("home");

  if (section === "sales") return <SalesPage onBack={home} />;
  if (section === "purchases") return <PurchasesPage onBack={home} />;
  if (section === "transactions") return <TransactionsPage onBack={home} />;

  const widgets: WidgetItem[] = [
    {
      id: "sales",
      label: "Ventes",
      description: "Produits vendus à mes revendeurs via mes clés API",
      icon: TrendingUp,
      onClick: () => go("sales"),
    },
    {
      id: "purchases",
      label: "Achats",
      description: "Ventes de produits importés d'un revendeur",
      icon: ShoppingBag,
      onClick: () => go("purchases"),
    },
    {
      id: "transactions",
      label: "Transactions",
      description: "Paiements crypto reçus et envoyés",
      icon: ArrowLeftRight,
      onClick: () => go("transactions"),
    },
  ];

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Store className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Reseller</h2>
      </div>
      <DraggableWidgetGrid items={widgets} storageKey="admin_reseller_activity_order" />
    </div>
  );
};

export default AdminResellerActivity;
