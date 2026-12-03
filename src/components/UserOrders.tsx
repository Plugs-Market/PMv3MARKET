import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { cartInvoke } from "@/lib/cart/cart-client";
import { ArrowLeft, Package, ChevronDown, ChevronUp, MessageCircle, Wallet, Gift, Copy, Loader2, Truck, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import UserTicketChat from "@/components/UserTicketChat";
import CartCryptoPaymentDialog from "@/components/CartCryptoPaymentDialog";
import PayPalFFPaymentDialog from "@/components/PayPalFFPaymentDialog";
import ShippingInfoDialog from "@/components/ShippingInfoDialog";
import { toast } from "sonner";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { useServerFn } from "@tanstack/react-start";
import { resumeBtcpayOrderPayment } from "@/lib/btcpay/btcpay.functions";

interface BitrefillDelivery {
  code?: string;
  pin?: string;
  link?: string;
  instructions?: string;
}

interface OrderItem {
  id: string;
  product_name: string;
  variant_label: string | null;
  quantity: number;
  price: number;
  bitrefill_status?: string | null;
  bitrefill_delivery?: BitrefillDelivery | null;
  stored_keys?: string[];

}

interface TicketInfo {
  id: string;
  status: string;
}

interface Order {
  id: string;
  total: number;
  status: string;
  created_at: string;
  payment_method?: string | null;
  items: OrderItem[];
  ticket: TicketInfo | null;
  shared?: boolean;
}

const STATUS_MAP: Record<string, { label: string; color: string; accent: string; dot: string }> = {
  en_attente: { label: "En attente", color: "bg-yellow-500/15 text-yellow-400 border border-yellow-500/30", accent: "from-yellow-500/60 to-yellow-500/0", dot: "bg-yellow-400" },
  payee: { label: "Payée", color: "bg-blue-500/15 text-blue-400 border border-blue-500/30", accent: "from-blue-500/60 to-blue-500/0", dot: "bg-blue-400" },
  livree: { label: "Livrée", color: "bg-green-500/15 text-green-400 border border-green-500/30", accent: "from-green-500/60 to-green-500/0", dot: "bg-green-400" },
  annulee: { label: "Annulée", color: "bg-destructive/15 text-destructive border border-destructive/30", accent: "from-destructive/60 to-destructive/0", dot: "bg-destructive" },
  completed: { label: "Complétée", color: "bg-primary/15 text-primary border border-primary/30", accent: "from-primary/60 to-primary/0", dot: "bg-primary" },
};

const TICKET_STATUS_MAP: Record<string, { label: string; color: string }> = {
  open: { label: "Ouvert", color: "bg-yellow-500/15 text-yellow-400 border border-yellow-500/30" },
  closed: { label: "Fermé", color: "bg-muted/40 text-muted-foreground border border-border" },
  resolved: { label: "Résolu", color: "bg-green-500/15 text-green-400 border border-green-500/30" },
};

function BitrefillRedemption({ item }: { item: OrderItem }) {
  const status = item.bitrefill_status;
  const d = item.bitrefill_delivery;
  if (!status && !d) return null;

  const copy = (v?: string) => {
    if (!v) return;
    navigator.clipboard.writeText(v).then(() => toast.success("Copié"));
  };

  if (!d || (!d.code && !d.link && !d.pin)) {
    if (status === "failed") {
      return (
        <div className="px-3 py-2 rounded-xl bg-destructive/10 border border-destructive/30 text-[11px] text-destructive flex items-center gap-2">
          <Gift size={12} /> Livraison gift card échouée — contacte le support.
        </div>
      );
    }
    return (
      <div className="px-3 py-2 rounded-xl bg-primary/5 border border-primary/20 text-[11px] text-muted-foreground flex items-center gap-2">
        <Loader2 size={12} className="animate-spin text-primary" /> Préparation de ton code gift card…
      </div>
    );
  }

  return (
    <div className="px-3 py-2.5 rounded-xl bg-gradient-to-br from-primary/15 to-accent/10 border border-primary/30 space-y-1.5">
      <p className="text-[10px] uppercase tracking-wider text-primary font-bold flex items-center gap-1.5">
        <Gift size={11} /> Code gift card
      </p>
      {d.code && (
        <div className="flex items-center gap-2">
          <code className="flex-1 text-xs font-mono bg-background/60 px-2 py-1.5 rounded-sm break-all">{d.code}</code>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => copy(d.code)}><Copy size={12} /></Button>
        </div>
      )}
      {d.pin && (
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground w-10">PIN</span>
          <code className="flex-1 text-xs font-mono bg-background/60 px-2 py-1.5 rounded-sm break-all">{d.pin}</code>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => copy(d.pin)}><Copy size={12} /></Button>
        </div>
      )}
      {d.link && (
        <a href={d.link} target="_blank" rel="noopener noreferrer" className="text-[11px] text-primary underline break-all">
          {d.link}
        </a>
      )}
      {d.instructions && (
        <p className="text-[10px] text-muted-foreground italic">{d.instructions}</p>
      )}
      <p className="text-[10px] text-muted-foreground/70">Non remboursable une fois révélé.</p>
    </div>
  );
}

/** Clés de licence attribuées à cette ligne de commande. */
function StoredKeysBlock({ item }: { item: OrderItem }) {
  const keys = item.stored_keys || [];
  if (keys.length === 0) return null;
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast.success("Copié"));
  return (
    <div className="px-3 py-2.5 rounded-xl bg-gradient-to-br from-accent/15 to-primary/10 border border-accent/30 space-y-1.5">
      <p className="text-[10px] uppercase tracking-wider text-accent font-bold flex items-center gap-1.5">
        <KeyRound size={11} /> {keys.length > 1 ? `${keys.length} clés` : "Ta clé"}
      </p>
      {keys.map((k, i) => (
        <div key={i} className="flex items-center gap-2">
          <code className="flex-1 text-xs font-mono bg-background/60 px-2 py-1.5 rounded-sm break-all">{k}</code>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => copy(k)}><Copy size={12} /></Button>
        </div>
      ))}
      <p className="text-[10px] text-muted-foreground/70">Non remboursable une fois révélée.</p>
    </div>
  );
}




const UserOrders = ({ onBack, initialTicketOrderId, onTicketShown }: { onBack: () => void; initialTicketOrderId?: string | null; onTicketShown?: () => void }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [ticketOrderId, setTicketOrderId] = useState<string | null>(initialTicketOrderId || null);
  const [resumePay, setResumePay] = useState<{ orderId: string; amount: number; method: "btc" | "ltc" | "eth" | "ton" } | null>(null);
  const [resumePaypal, setResumePaypal] = useState<{ orderId: string; amount: number; email: string; instructions?: string | null; isRecharge: boolean } | null>(null);
  const [loadingResumePaypal, setLoadingResumePaypal] = useState<string | null>(null);
  const [shippingDialog, setShippingDialog] = useState<{ orderId: string; status: string } | null>(null);

  const resumeBtcpay = useServerFn(resumeBtcpayOrderPayment);
  const [loadingResumeBtcpay, setLoadingResumeBtcpay] = useState<string | null>(null);
  const handleResumeBtcpay = async (order: Order) => {
    const token = localStorage.getItem("plugs_market_token");
    if (!token) { toast.error("Session expirée"); return; }
    setLoadingResumeBtcpay(order.id);
    try {
      const res = await resumeBtcpay({ data: { session_token: token, order_id: order.id } });
      if (res.success) window.location.href = res.checkout_link;
      else toast.error(res.error);
    } catch { toast.error("Impossible de reprendre le paiement"); }
    finally { setLoadingResumeBtcpay(null); }
  };

  const handleResumePaypal = async (order: Order) => {
    setLoadingResumePaypal(order.id);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await cartInvoke({
        body: { action: "get_paypal_ff_info", token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Impossible de reprendre le paiement");
        return;
      }
      const isRecharge = order.items.some((it) => /^Rechargement/i.test(it.product_name || ""));
      setResumePaypal({
        orderId: order.id,
        amount: Number(order.total),
        email: data.paypal_ff_email,
        instructions: data.instructions,
        isRecharge,
      });
    } finally {
      setLoadingResumePaypal(null);
    }
  };

  useEffect(() => {
    if (initialTicketOrderId) {
      setTicketOrderId(initialTicketOrderId);
      onTicketShown?.();
    }
  }, [initialTicketOrderId]);

  useEffect(() => {
    const fetchOrders = async () => {
      const token = localStorage.getItem("plugs_market_token");
      if (!token) return;
      try {
        const { data, error } = await cartInvoke({
          body: { action: "my_orders", token },
        });
        if (!error && data?.success) {
          setOrders(data.orders || []);
        }
      } catch {} finally {
        setLoading(false);
      }
    };
    fetchOrders();
  }, []);

  if (ticketOrderId) {
    return <UserTicketChat orderId={ticketOrderId} onBack={() => setTicketOrderId(null)} />;
  }

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <ScrollToTopButton />
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}>
          <ArrowLeft size={20} />
        </Button>
        <div className="flex-1 min-w-0">
          <h2 className="font-display text-2xl font-bold neon-text leading-tight">Mes Commandes</h2>
          {!loading && orders.length > 0 && (
            <p className="text-[11px] text-muted-foreground mt-0.5">{orders.length} commande{orders.length > 1 ? "s" : ""}</p>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <div className="w-16 h-16 rounded-full bg-secondary/40 border border-border flex items-center justify-center">
            <Package size={28} className="text-muted-foreground" />
          </div>
          <p className="text-muted-foreground text-sm">Aucune commande pour l'instant</p>
        </div>

      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const realItems = order.items.filter(
              (it) => !/^(Livraison:|Coupon:|Rechargement)/i.test(it.product_name || "")
            );
            const displayItems = realItems.length > 0 ? realItems : order.items;
            const first = displayItems[0];
            const totalQty = displayItems.reduce((s, it) => s + (it.quantity || 0), 0);
            const extraCount = displayItems.length - 1;
            const title = first ? first.product_name : "Commande";

            const st = STATUS_MAP[order.status] || { label: order.status, color: "bg-primary/15 text-primary border border-primary/30", accent: "from-primary/60 to-primary/0", dot: "bg-primary" };
            const isOpen = expandedOrder === order.id;
            const dateLabel = new Date(order.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "2-digit" });
            const timeLabel = new Date(order.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
            return (
            <div
              key={order.id}
              className={`relative rounded-2xl bg-card/80 backdrop-blur-xs border transition-all overflow-hidden ${isOpen ? "border-primary/40 shadow-[0_0_30px_-10px_hsl(var(--primary)/0.4)]" : "border-border hover:border-primary/30"}`}
            >
              {/* Status accent bar */}
              <div className={`absolute left-0 top-0 bottom-0 w-1 bg-gradient-to-b ${st.accent}`} />

              <button
                onClick={() => setExpandedOrder(isOpen ? null : order.id)}
                className="w-full px-4 py-3.5 text-left active:scale-[0.99] transition-transform"
              >
                <div className="flex items-center gap-3">
                  {/* Icon thumbnail */}
                  <div className="shrink-0 w-11 h-11 rounded-xl bg-secondary/60 border border-border flex items-center justify-center">
                    <Package size={18} className="text-primary" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <p className="text-sm font-semibold text-foreground truncate flex-1">{title}</p>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className={`inline-block w-1.5 h-1.5 rounded-full ${st.dot}`} />
                      <span className="font-medium text-foreground/80">{st.label}</span>
                      <span className="opacity-50">·</span>
                      <span>{totalQty} art.</span>
                      {extraCount > 0 && (
                        <>
                          <span className="opacity-50">·</span>
                          <span>+{extraCount}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 flex flex-col items-end gap-0.5">
                    <p className="text-base font-bold text-primary leading-none">{Number(order.total).toFixed(2)}<span className="text-xs ml-0.5">€</span></p>
                    <p className="text-[10px] text-muted-foreground">{dateLabel}</p>
                  </div>
                </div>

                {/* Footer row: ticket + chevron hint */}
                <div className="flex items-center justify-between mt-2 pt-2 border-t border-border/40">
                  <div className="flex items-center gap-1.5">
                    {order.shared && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-accent/15 text-accent border border-accent/30">
                        Support
                      </span>
                    )}
                    {order.ticket && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase flex items-center gap-1 ${TICKET_STATUS_MAP[order.ticket.status]?.color || "bg-muted/40 text-muted-foreground border border-border"}`}>
                        <MessageCircle size={10} />
                        {TICKET_STATUS_MAP[order.ticket.status]?.label || order.ticket.status}
                      </span>
                    )}
                    {order.status === "en_attente" && order.payment_method && ["btc", "ltc", "eth"].includes(order.payment_method) && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-yellow-500/15 text-yellow-400 border border-yellow-500/30 flex items-center gap-1">
                        <Wallet size={10} /> {order.payment_method.toUpperCase()}
                      </span>
                    )}
                    <span className="text-[10px] text-muted-foreground">{timeLabel}</span>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <span>{isOpen ? "Masquer" : "Détails"}</span>
                    {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </div>
                </div>
              </button>

              {isOpen && (
                <div className="px-4 pb-4 pt-1 space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold pt-1">Articles</p>
                  {order.items.map((item) => (
                    <div key={item.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-xl bg-secondary/40 border border-border/60">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-foreground truncate font-medium">{item.product_name}</p>
                          {item.variant_label && (
                            <p className="text-[11px] text-muted-foreground truncate">{item.variant_label}</p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[11px] text-muted-foreground">×{item.quantity}</p>
                          <p className="text-sm font-semibold text-primary">{(item.price * item.quantity).toFixed(2)} €</p>
                        </div>
                      </div>
                      <BitrefillRedemption item={item} />
                      <StoredKeysBlock item={item} />

                    </div>
                  ))}

                  <div className="flex items-center justify-between px-3 pt-1">
                    <span className="text-xs text-muted-foreground">Total</span>
                    <span className="text-base font-bold text-primary">{Number(order.total).toFixed(2)} €</span>
                  </div>

                  <div className="grid grid-cols-1 gap-2 pt-2">
                    {order.status === "en_attente" && order.payment_method && ["btc", "ltc", "eth", "ton"].includes(order.payment_method) && (
                      <Button
                        size="sm"
                        className="w-full gap-2"
                        onClick={() => setResumePay({ orderId: order.id, amount: Number(order.total), method: order.payment_method as "btc" | "ltc" | "eth" | "ton" })}
                      >
                        <Wallet size={16} />
                        Reprendre le paiement ({order.payment_method.toUpperCase()})
                      </Button>
                    )}
                    {order.status === "en_attente" && order.payment_method === "btcpay" && (
                      <Button
                        size="sm"
                        className="w-full gap-2"
                        disabled={loadingResumeBtcpay === order.id}
                        onClick={() => handleResumeBtcpay(order)}
                      >
                        {loadingResumeBtcpay === order.id ? <Loader2 size={16} className="animate-spin" /> : <Wallet size={16} />}
                        Reprendre le paiement (v2 PAY)
                      </Button>
                    )}
                    {order.status === "en_attente" && order.payment_method === "paypal_ff" && (
                      <Button
                        size="sm"
                        className="w-full gap-2"
                        disabled={loadingResumePaypal === order.id}
                        onClick={() => handleResumePaypal(order)}
                      >
                        {loadingResumePaypal === order.id ? <Loader2 size={16} className="animate-spin" /> : <Wallet size={16} />}
                        Reprendre le paiement (PayPal F&F)
                      </Button>
                    )}
                    {/* Ticket: caché tant que la commande n'est pas payée, et pas de création si annulée (sauf ticket existant) */}
                    {(order.ticket || (order.status !== "en_attente" && order.status !== "annulee")) && (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 gap-2"
                          onClick={() => setTicketOrderId(order.id)}
                        >
                          <MessageCircle size={16} />
                          {order.ticket ? "Voir le ticket" : "Ouvrir un ticket"}
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-9 w-9 shrink-0"
                          title="Infos de livraison"
                          onClick={() => setShippingDialog({ orderId: order.id, status: order.status })}
                        >
                          <Truck size={16} />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            );
          })}

        </div>
      )}

      {resumePay && (
        <CartCryptoPaymentDialog
          open={!!resumePay}
          onOpenChange={(v) => { if (!v) setResumePay(null); }}
          method={resumePay.method}
          orderId={resumePay.orderId}
          amountEur={resumePay.amount}
        />
      )}
      {resumePaypal && (
        <PayPalFFPaymentDialog
          open={!!resumePaypal}
          onOpenChange={(v) => { if (!v) setResumePaypal(null); }}
          orderId={resumePaypal.orderId}
          amount={resumePaypal.amount}
          paypalEmail={resumePaypal.email}
          instructions={resumePaypal.instructions}
          isRecharge={resumePaypal.isRecharge}
        />
      )}
      {shippingDialog && (
        <ShippingInfoDialog
          open={!!shippingDialog}
          onOpenChange={(v) => { if (!v) setShippingDialog(null); }}
          orderId={shippingDialog.orderId}
          orderStatus={shippingDialog.status}
        />
      )}
    </div>
  );
};

export default UserOrders;
