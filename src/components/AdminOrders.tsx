import { useState, useEffect, useRef, useMemo } from "react";
import ImageLightbox from "@/components/ImageLightbox";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RefreshCw, Package, ChevronDown, ChevronUp, MessageCircle, ArrowLeft, Send, ShieldCheck, ShieldOff, Plus, Minus, Wallet } from "lucide-react";
import { toast } from "sonner";
import AdminTickets from "@/components/AdminTickets";

interface OrderItem {
  id: string;
  product_id?: string;
  product_name: string;
  variant_label: string | null;
  quantity: number;
  price: number;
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
  items: OrderItem[];
  ticket: TicketInfo | null;
  is_verified: boolean;
  has_meetup: boolean;
}

interface Message {
  id: string;
  sender_id: string;
  sender_type: string;
  content: string;
  created_at: string;
}

const STATUS_OPTIONS = [
  { value: "en_attente", label: "En attente", color: "bg-yellow-500/20 text-yellow-400" },
  { value: "payee", label: "Payée", color: "bg-blue-500/20 text-blue-400" },
  { value: "livree", label: "Livrée", color: "bg-green-500/20 text-green-400" },
  { value: "annulee", label: "Annulée", color: "bg-destructive/20 text-destructive" },
  { value: "completed", label: "Complétée", color: "bg-primary/20 text-primary" },
];

const TICKET_STATUS: Record<string, { label: string; color: string }> = {
  open: { label: "Ouvert", color: "bg-yellow-500/20 text-yellow-400" },
  replied: { label: "Répondu", color: "bg-green-500/20 text-green-400" },
  closed: { label: "Fermé", color: "bg-muted text-muted-foreground" },
};

const getStatusStyle = (status: string) =>
  STATUS_OPTIONS.find((s) => s.value === status)?.color || "bg-primary/20 text-primary";
const getStatusLabel = (status: string) =>
  STATUS_OPTIONS.find((s) => s.value === status)?.label || status;

const maskText = (text: string) => {
  if (text.length <= 2) return "••••";
  return text[0] + "•".repeat(Math.min(text.length - 2, 6)) + text[text.length - 1];
};
const maskId = (id: string) => id.slice(0, 3) + "••••";

const AdminOrders = ({ onFullScreenChange }: { onFullScreenChange?: (fs: boolean) => void }) => {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterTicketStatus, setFilterTicketStatus] = useState("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  // Wallet action state
  const [walletUserId, setWalletUserId] = useState<string | null>(null);
  const [walletAmount, setWalletAmount] = useState("");
  const [walletLoading, setWalletLoading] = useState(false);

  // Ticket chat state
  const [chatOrder, setChatOrder] = useState<Order | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [updatingTicketStatus, setUpdatingTicketStatus] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const token = localStorage.getItem("plugs_market_token");

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-shop", {
        body: { action: "list_orders", session_token: token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setOrders(
        (data.orders || []).map((order: any) => ({
          ...order,
          is_verified: !!order.is_verified,
          has_meetup: !!order.has_meetup,
        }))
      );
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  const updateStatus = async (orderId: string, newStatus: string) => {
    setUpdatingId(orderId);
    try {
      const { data, error } = await supabase.functions.invoke("admin-shop", {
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

  // Ticket chat functions
  const fetchMessages = async (ticketId: string) => {
    const { data } = await supabase.functions.invoke("support-tickets", {
      body: { action: "get_messages", session_token: token, ticket_id: ticketId },
    });
    if (data?.success) setMessages(data.messages || []);
  };

  const handleSend = async () => {
    if (!newMessage.trim() || !chatOrder?.ticket || sending) return;
    setSending(true);
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "send_message", session_token: token, ticket_id: chatOrder.ticket.id, content: newMessage.trim() },
      });
      if (data?.success) {
        setNewMessage("");
        await fetchMessages(chatOrder.ticket.id);
      } else toast.error(data?.error || "Erreur");
    } catch {
      toast.error("Erreur");
    } finally {
      setSending(false);
    }
  };

  const updateTicketStatus = async (ticketId: string, status: string) => {
    setUpdatingTicketStatus(true);
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "update_ticket_status", session_token: token, ticket_id: ticketId, status },
      });
      if (data?.success) {
        toast.success("Statut du ticket mis à jour");
        setOrders((prev) =>
          prev.map((o) =>
            o.ticket?.id === ticketId ? { ...o, ticket: { ...o.ticket, status } } : o
          )
        );
        if (chatOrder?.ticket?.id === ticketId) {
          setChatOrder({ ...chatOrder, ticket: { ...chatOrder.ticket, status } });
        }
      } else toast.error(data?.error || "Erreur");
    } catch {
      toast.error("Erreur");
    } finally {
      setUpdatingTicketStatus(false);
    }
  };

  const toggleVerified = async (userId: string, currentVerified: boolean) => {
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "toggle_verified", session_token: token, user_id: userId, verified: !currentVerified },
      });

      if (data?.success) {
        toast.success(!currentVerified ? "Client vérifié ✅" : "Vérification retirée");
        setOrders((prev) => prev.map((o) => (o.user_id === userId ? { ...o, is_verified: !currentVerified } : o)));
        setChatOrder((prev) => (prev && prev.user_id === userId ? { ...prev, is_verified: !currentVerified } : prev));
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur");
    }
  };

  const adjustWallet = async (userId: string, amount: number) => {
    if (!amount || amount === 0) return;
    setWalletLoading(true);
    try {
      // First get current balance
      const { data: listData } = await supabase.functions.invoke("admin-users", {
        body: { action: "list_users", session_token: token },
      });
      const targetUser = listData?.users?.find((u: any) => u.id === userId);
      if (!targetUser) { toast.error("Utilisateur introuvable"); return; }

      const newBalance = Math.max(0, Number(targetUser.balance_eur) + amount);
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "update_balance", session_token: token, target_user_id: userId, new_balance: newBalance },
      });
      if (error || !data?.success) {
        toast.error("Erreur lors de la mise à jour du solde");
        return;
      }
      toast.success(`Solde mis à jour : ${amount > 0 ? "+" : ""}${amount.toFixed(2)}€ → ${newBalance.toFixed(2)}€`);
      setWalletAmount("");
      setWalletUserId(null);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setWalletLoading(false);
    }
  };

  useEffect(() => { fetchOrders(); }, []);

  useEffect(() => {
    onFullScreenChange?.(!!chatOrder?.ticket);
  }, [chatOrder?.ticket?.id]);

  useEffect(() => {
    if (!chatOrder?.ticket) return;
    fetchMessages(chatOrder.ticket.id);
    const interval = setInterval(() => fetchMessages(chatOrder.ticket!.id), 5000);
    return () => clearInterval(interval);
  }, [chatOrder?.ticket?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const filteredOrders = useMemo(() => {
    let result = [...orders];

    // Status filter
    if (filterStatus !== "all") {
      result = result.filter((o) => o.status === filterStatus);
    }

    // Ticket status filter
    if (filterTicketStatus !== "all") {
      if (filterTicketStatus === "none") {
        result = result.filter((o) => !o.ticket);
      } else {
        result = result.filter((o) => o.ticket?.status === filterTicketStatus);
      }
    }

    // Search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((o) =>
        o.username.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q) ||
        o.items.some((item) => item.product_name.toLowerCase().includes(q))
      );
    }

    // Sort
    result.sort((a, b) => {
      const da = new Date(a.created_at).getTime();
      const db = new Date(b.created_at).getTime();
      return sortOrder === "newest" ? db - da : da - db;
    });

    return result;
  }, [orders, searchQuery, filterStatus, filterTicketStatus, sortOrder]);

  // Ticket chat view
  if (chatOrder?.ticket) {
    const ticket = chatOrder.ticket;
    const isMeetupTicket = !!chatOrder.has_meetup;

    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-background">
        {lightboxUrl && <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
        <div className="sticky top-0 z-10 bg-background flex items-center gap-3 px-2 py-3 border-b border-border">
          <Button variant="ghost" size="icon" onClick={() => { setChatOrder(null); setMessages([]); onFullScreenChange?.(false); setLightboxUrl(null); }}>
            <ArrowLeft size={18} />
          </Button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-foreground truncate">{false ? maskText(chatOrder.username) : chatOrder.username}</p>
              {isMeetupTicket && chatOrder.is_verified && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-green-500/20 text-green-400 border border-green-500/30">
                  Vérifié
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Commande #{false ? maskId(chatOrder.id) : chatOrder.id.slice(0, 8)}</p>
          </div>
                      <Select
              value={ticket.status}
              onValueChange={(val) => updateTicketStatus(ticket.id, val)}
              disabled={updatingTicketStatus}
            >
              <SelectTrigger className="h-7 text-xs w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="open">Ouvert</SelectItem>
                <SelectItem value="replied">Répondu</SelectItem>
                <SelectItem value="closed">Fermé</SelectItem>
              </SelectContent>
            </Select>
        </div>

        {isMeetupTicket && (
          <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs min-w-0">
              {chatOrder.is_verified ? (
                <ShieldCheck size={14} className="text-green-400 shrink-0" />
              ) : (
                <ShieldOff size={14} className="text-muted-foreground shrink-0" />
              )}
              <span className={chatOrder.is_verified ? "text-green-400 font-semibold truncate" : "text-muted-foreground truncate"}>
                {chatOrder.is_verified ? "Client vérifié" : "Client non vérifié"}
              </span>
            </div>

                          <Button
                variant="outline"
                size="sm"
                className={`h-7 text-xs gap-1 ${chatOrder.is_verified ? "border-destructive/30 text-destructive hover:bg-destructive/10" : "border-green-500/30 text-green-400 hover:bg-green-500/10"}`}
                onClick={() => toggleVerified(chatOrder.user_id, chatOrder.is_verified)}
               
              >
                {chatOrder.is_verified ? <><ShieldOff size={12} /> Retirer</> : <><ShieldCheck size={12} /> Vérifier</>}
              </Button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
          {messages.length === 0 && (
            <p className="text-muted-foreground text-sm text-center py-8">Aucun message</p>
          )}
          {messages.map((msg) => {
            const isAdmin = msg.sender_type === "admin";
            const dateStr = new Date(msg.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
            const timeStr = new Date(msg.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
            return (
              <div key={msg.id} className={`flex ${isAdmin ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                  isAdmin
                    ? "bg-primary text-primary-foreground rounded-br-md"
                    : "bg-accent/30 border border-accent rounded-bl-md"
                }`}>
                  <p className={`text-xs font-semibold mb-1 ${isAdmin ? "text-primary-foreground/80" : "text-accent-foreground"}`}>
                    {isAdmin ? "🛡️ Vous (Admin)" : `👤 ${chatOrder.username}`}
                  </p>
                  {msg.content.startsWith("[IMAGE]") ? (
                    <button onClick={() => setLightboxUrl(msg.content.slice(7))} className="block">
                      <img src={msg.content.slice(7)} alt="Pièce jointe" className="rounded-lg max-w-full max-h-48 object-cover border border-border/30 mt-1" />
                    </button>
                  ) : (
                    <p className="text-sm whitespace-pre-wrap break-words">{msg.content}</p>
                  )}
                  <p className={`text-[10px] mt-1 ${isAdmin ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                    {dateStr} · {timeStr}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {!false && ticket.status !== "closed" ? (
          <div className="sticky bottom-0 z-10 bg-background px-3 py-3 pb-[100px] border-t border-border flex gap-2">
            <Input
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              placeholder="Répondre..."
              className="flex-1"
              onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSend()}
              disabled={sending}
            />
            <Button size="icon" onClick={handleSend} disabled={sending || !newMessage.trim()}>
              <Send size={18} />
            </Button>
          </div>
        ) : ticket.status === "closed" ? (
          <div className="sticky bottom-0 z-10 bg-background px-3 py-3 pb-[100px] border-t border-border text-center">
            <p className="text-sm text-muted-foreground">Ticket fermé</p>
          </div>
        ) : null}
      </div>
    );
  }


  // Orders list
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-primary font-medium">{filteredOrders.length} commande{filteredOrders.length > 1 ? "s" : ""}</p>
        <Button variant="ghost" size="icon" onClick={fetchOrders} className="shrink-0">
          <RefreshCw size={16} />
        </Button>
      </div>
      <Input
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="🔍 Rechercher par nom, ID ou produit..."
        className="w-full"
      />

      {/* Filters row */}
      <div className="grid grid-cols-3 gap-2">
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="h-9 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/30 [font-size:16px]"
        >
          <option value="all">📦 Tous statuts</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>

        <select
          value={filterTicketStatus}
          onChange={(e) => setFilterTicketStatus(e.target.value)}
          className="h-9 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/30 [font-size:16px]"
        >
          <option value="all">🎫 Tous tickets</option>
          <option value="open">Ouvert</option>
          <option value="replied">Répondu</option>
          <option value="closed">Fermé</option>
          <option value="none">Sans ticket</option>
        </select>

        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")}
          className="h-9 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/30 [font-size:16px]"
        >
          <option value="newest">🕐 Récents</option>
          <option value="oldest">🕐 Anciens</option>
        </select>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <Package size={40} className="text-muted-foreground" />
          <p className="text-muted-foreground text-sm">Aucune commande</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const ticketSt = order.ticket ? (TICKET_STATUS[order.ticket.status] || TICKET_STATUS.open) : null;
            return (
              <div key={order.id} className="rounded-xl bg-card card-neon-border overflow-hidden">
                <button
                  onClick={() => setExpandedOrder(expandedOrder === order.id ? null : order.id)}
                  className="w-full p-4 text-left"
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="text-sm font-semibold text-foreground truncate cursor-pointer hover:text-primary transition-colors underline decoration-dotted underline-offset-2"
                        onClick={(e) => { e.stopPropagation(); setWalletUserId(order.user_id); setWalletAmount(""); }}
                      >
                        {order.username}
                      </span>
                      <Dialog open={walletUserId === order.user_id} onOpenChange={(open) => { if (!open) { setWalletUserId(null); setWalletAmount(""); } }}>
                        <DialogContent className="w-[90vw] max-w-xs p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
                          <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 text-sm">
                              <Wallet size={14} className="text-primary" />
                              Solde de {order.username}
                            </DialogTitle>
                          </DialogHeader>
                          <div className="flex gap-2">
                            <Input
                              type="number"
                              step="0.01"
                              placeholder="Montant (€)"
                              value={walletAmount}
                              onChange={(e) => setWalletAmount(e.target.value)}
                              className="flex-1 text-xs h-8"
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1 gap-1 text-xs h-8 border-green-500/30 text-green-400 hover:bg-green-500/10"
                              disabled={!walletAmount || walletLoading}
                              onClick={(e) => { e.stopPropagation(); const v = parseFloat(walletAmount); if (v > 0) adjustWallet(order.user_id, v); else toast.error("Montant positif requis"); }}
                            >
                              <Plus size={12} /> Ajouter
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1 gap-1 text-xs h-8 border-destructive/30 text-destructive hover:bg-destructive/10"
                              disabled={!walletAmount || walletLoading}
                              onClick={(e) => { e.stopPropagation(); const v = parseFloat(walletAmount); if (v > 0) adjustWallet(order.user_id, -v); else toast.error("Montant positif requis"); }}
                            >
                              <Minus size={12} /> Retirer
                            </Button>
                          </div>
                        </DialogContent>
                      </Dialog>
                      {order.has_meetup && order.is_verified && <ShieldCheck size={14} className="text-green-400 shrink-0" />}
                    </div>
                    <span className="text-sm font-bold text-primary">{Number(order.total).toFixed(2)} €</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {new Date(order.created_at).toLocaleDateString("fr-FR", {
                        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
                      })}
                    </span>
                    <div className="flex items-center gap-2">
                      {ticketSt && (
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase flex items-center gap-1 ${ticketSt.color}`}>
                          <MessageCircle size={10} />
                          {ticketSt.label}
                          {order.ticket!.message_count > 0 && (
                            <span className="text-[9px]">({order.ticket!.message_count})</span>
                          )}
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded-full text-xs font-bold uppercase ${getStatusStyle(order.status)}`}>
                        {getStatusLabel(order.status)}
                      </span>
                      {expandedOrder === order.id ? <ChevronUp size={14} className="text-muted-foreground" /> : <ChevronDown size={14} className="text-muted-foreground" />}
                    </div>
                  </div>
                </button>

                {expandedOrder === order.id && (
                  <div className="px-4 pb-4 border-t border-border pt-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">ID: {false ? maskId(order.id) : order.id.slice(0, 8)}...</p>
                    </div>

                                          <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground shrink-0">Statut :</span>
                        <Select
                          value={order.status}
                          onValueChange={(val) => updateStatus(order.id, val)}
                          disabled={updatingId === order.id}
                        >
                          <SelectTrigger className="h-8 text-xs flex-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="en_attente">En attente</SelectItem>
                            <SelectItem value="payee">Payée</SelectItem>
                            <SelectItem value="livree">Livrée</SelectItem>
                            <SelectItem value="annulee">Annulée</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                    <div className="space-y-2">
                      {order.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-secondary/50">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-foreground truncate">{item.product_name}</p>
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

                    {order.ticket && !false && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full gap-2"
                        onClick={() => setChatOrder(order)}
                      >
                        <MessageCircle size={16} />
                        Voir le ticket ({order.ticket.message_count} msg)
                      </Button>
                    )}
                    {order.ticket && false && (
                      <div className="text-xs text-muted-foreground text-center py-2 px-3 rounded-lg bg-secondary/50">
                        🔒 Ticket support ({order.ticket.message_count} msg) — accès restreint
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminOrders;
