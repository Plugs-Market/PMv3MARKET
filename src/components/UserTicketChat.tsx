import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import ImageLightbox from "@/components/ImageLightbox";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { ArrowLeft, Send, MessageCircle, ImagePlus, Loader2, AlertTriangle, ShieldCheck, Package, Truck, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { renderTicketContent, CopyButton } from "@/lib/ticketMessage";
import ShippingFieldsEditor from "@/components/ShippingFieldsEditor";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { invokeSupportTickets, uploadTicketImage as uploadTicketImageApi } from "@/lib/tickets/support-tickets-client";
import { useTelegram } from "@/hooks/useTelegram";
import { telegramShowBackButton, telegramHideBackButton } from "@/lib/telegram";

interface Message {
  id: string;
  sender_id: string;
  sender_type: string;
  sender_role?: "admin" | "buyer" | "support" | string;
  sender_label?: string;
  is_me?: boolean;
  content: string;
  created_at: string;
}


interface OrderItem {
  id: string;
  product_name: string;
  variant_label: string | null;
  quantity: number;
  price: number;
}

interface ShippingField {
  label: string;
  value: string;
}

interface OrderDetails {
  id: string;
  total: number;
  status: string;
  created_at: string;
  payment_method?: string | null;
  order_type?: string;
  items: OrderItem[];
  shipping: ShippingField[];
}

interface UserTicketChatProps {
  orderId: string;
  onBack: () => void;
}

const UserTicketChat = ({ orderId, onBack }: UserTicketChatProps) => {
  const { user } = useAuth();
  const { isTelegram } = useTelegram();
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [ticketStatus, setTicketStatus] = useState<string>("open");
  const [hasMeetup, setHasMeetup] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [orderDetails, setOrderDetails] = useState<OrderDetails | null>(null);
  const [showOrderDetails, setShowOrderDetails] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const didInitialScrollRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ticketPushedRef = useRef(false);
  const poppedRef = useRef(false);

  const token = localStorage.getItem("plugs_market_token");

  // Mini App Telegram : la flèche interne est masquée et le bouton natif
  // « Fermer » est transformé en « Retour » vers la page profil/commandes.
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  useEffect(() => {
    if (!isTelegram) return;

    // Pousser un état d'historique pour que Telegram affiche « Retour »
    // au lieu de « Fermer », et que le retour natif ramène à la page
    // profil / commandes sous-jacente.
    try {
      window.history.pushState({ userTicketChat: orderId }, "", window.location.href);
      ticketPushedRef.current = true;
    } catch {
      ticketPushedRef.current = false;
    }

    (window as any).__tgBackButtonOverride = () => {
      if (ticketPushedRef.current && !poppedRef.current) {
        window.history.back();
      } else {
        onBackRef.current();
      }
    };
    telegramShowBackButton();

    const onPop = (e: PopStateEvent) => {
      if ((e.state as any)?.userTicketChat === orderId) {
        poppedRef.current = true;
        onBackRef.current();
      }
    };
    window.addEventListener("popstate", onPop);

    return () => {
      window.removeEventListener("popstate", onPop);
      delete (window as any).__tgBackButtonOverride;
      // Nettoie l'état poussé si le ticket a été fermé sans utiliser le
      // retour natif (évite de laisser une entrée fantôme dans l'historique).
      if (ticketPushedRef.current && !poppedRef.current) {
        try {
          window.history.replaceState(
            { ...(window.history.state || {}), userTicketChat: undefined },
            "",
            window.location.href,
          );
        } catch {
          /* ignore */
        }
      }
      // Restaure l'état natif selon la page sous-jacente.
      const p = window.location.pathname;
      if (p === "/" || p === "/index") {
        telegramHideBackButton();
      } else {
        telegramShowBackButton();
      }
    };
  }, [isTelegram, orderId]);

  const [showJumpDown, setShowJumpDown] = useState(false);
  const handleScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = dist < 120;
    setShowJumpDown(dist > 240);
  };

  // Cache la barre de menu du thème Bulles tant que le ticket est ouvert.
  useEffect(() => {
    document.body.classList.add("ticket-chat-open");
    const bubbles = !!document.querySelector(".hs-root");
    if (bubbles) document.body.classList.add("ticket-chat-bubbles");
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.classList.remove("ticket-chat-open", "ticket-chat-bubbles"); document.body.style.overflow = prev; };
  }, []);

  // Create or get ticket
  useEffect(() => {
    setTicketId(null);
    setMessages([]);
    setOrderDetails(null);
    setLoading(true);
    const init = async () => {
      try {
        const { data: getRes } = await invokeSupportTickets({
          body: { action: "get_ticket", token, order_id: orderId },
        });

        if (getRes?.access_denied) {
          toast.error("Vous n'avez pas accès à ce ticket support");
          setLoading(false);
          onBack();
          return;
        }

        if (getRes?.success && getRes.ticket) {
          setTicketId(getRes.ticket.id);
          setTicketStatus(getRes.ticket.status);
        } else {
          const { data: createRes } = await invokeSupportTickets({
            body: { action: "create_ticket", token, order_id: orderId },
          });
          if (createRes?.success) {
            setTicketId(createRes.ticket_id);
          } else {
            toast.error(createRes?.error || "Erreur");
          }
        }
        setHasMeetup(!!getRes?.has_meetup);
        setIsVerified(!!getRes?.is_verified);

        // Fetch order details
        const { data: orderRes } = await invokeSupportTickets({
          body: { action: "get_order_details", token, order_id: orderId },
        });
        if (orderRes?.success) setOrderDetails(orderRes.order);
      } catch {
        toast.error("Erreur de connexion");
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [orderId]);

  // Fetch messages
  useEffect(() => {
    // Purge immédiate: ne jamais afficher les messages du ticket précédent
    setMessages([]);
    if (!ticketId) return;
    let cancelled = false;
    const fetchMessages = async () => {
      const { data } = await invokeSupportTickets({
        body: { action: "get_messages", token, ticket_id: ticketId },
      });
      if (cancelled) return;
      if (data?.success) {
        setMessages(data.messages || []);
      }
    };
    fetchMessages();
    const interval = setInterval(fetchMessages, 5000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [ticketId]);

  useEffect(() => {
    if (messages.length === 0) return;
    if (!didInitialScrollRef.current) {
      didInitialScrollRef.current = true;
      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }
    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  const handleSend = async () => {
    if (!newMessage.trim() || !ticketId || sending) return;
    setSending(true);
    try {
      const { data } = await invokeSupportTickets({
        body: { action: "send_message", token, ticket_id: ticketId, content: newMessage.trim() },
      });
      if (data?.success) {
        setNewMessage("");
        const { data: msgData } = await invokeSupportTickets({
          body: { action: "get_messages", token, ticket_id: ticketId },
        });
        if (msgData?.success) setMessages(msgData.messages || []);
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setSending(false);
    }
  };

  const handleImageUpload = async (file: File) => {
    if (!ticketId) return;
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Format non supporté (JPG, PNG, WebP)");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Fichier trop volumineux (max 10 Mo)");
      return;
    }

    setUploading(true);
    try {
      const data = await uploadTicketImageApi(token || "", ticketId, file);
      if (data.success) {
        toast.success("Image envoyée");
        // Refresh messages
        const { data: msgData } = await invokeSupportTickets({
          body: { action: "get_messages", token, ticket_id: ticketId },
        });
        if (msgData?.success) setMessages(msgData.messages || []);
      } else {
        toast.error(data.error || "Erreur d'upload");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setUploading(false);
    }
  };

  const renderMessageContent = (content: string) => {
    if (content.startsWith("[IMAGE]")) {
      const url = content.slice(7);
      return (
        <button onClick={() => setLightboxUrl(url)} className="block">
          <img
            src={url}
            alt="Pièce jointe"
            className="rounded-lg max-w-full max-h-48 object-cover border border-border/30 mt-1"
          />
        </button>
      );
    }
    return renderTicketContent(content);
  };

  if (loading) {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      </div>
    );
  }




  const chatUi = (
    <div className="fixed inset-0 z-40 flex flex-col bg-background max-w-2xl mx-auto overscroll-contain">
      {lightboxUrl && <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
      {/* Header */}
      {isTelegram ? (
        /* Mini App Telegram : en-tête compact remonté dans la bande des contrôles
           natifs (même comportement que le tchat groupe). La flèche interne est
           masquée : le bouton natif « Retour » de Telegram ferme le ticket et
           ramène à la liste des commandes (voir __tgBackButtonOverride). */
        <div
          className="shrink-0 app-top-bar border-b border-border flex items-center gap-2"
          style={{
            height: "var(--tg-inset-top, 88px)",
            paddingTop: "var(--tg-safe-top, 0px)",
            paddingLeft: 110,
            paddingRight: 96,
          }}
        >
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-base font-bold neon-text truncate">Support</h2>
            <p className="text-[11px] text-muted-foreground truncate">Commande #{orderId.slice(0, 8)}</p>
          </div>
          <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
            ticketStatus === "open" ? "bg-yellow-500/20 text-yellow-400" :
            ticketStatus === "replied" ? "bg-green-500/20 text-green-400" :
            "bg-muted text-muted-foreground"
          }`}>
            {ticketStatus === "open" ? "Ouvert" : ticketStatus === "replied" ? "Répondu" : "Fermé"}
          </span>
          {orderDetails && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              title="Détails de la commande"
              onClick={() => setShowOrderDetails(true)}
            >
              <Package size={18} />
            </Button>
          )}
        </div>
      ) : (
        <div className="sticky top-0 z-10 bg-background app-safe-top flex items-center gap-3 px-4 py-3 border-b border-border">
          <Button variant="ghost" size="icon" onClick={onBack}>
            <ArrowLeft size={20} />
          </Button>
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-lg font-bold neon-text">Support</h2>
            <p className="text-xs text-muted-foreground truncate">Commande #{orderId.slice(0, 8)}</p>
          </div>
          <span className={`px-2 py-0.5 rounded-full text-xs font-bold uppercase ${
            ticketStatus === "open" ? "bg-yellow-500/20 text-yellow-400" :
            ticketStatus === "replied" ? "bg-green-500/20 text-green-400" :
            "bg-muted text-muted-foreground"
          }`}>
            {ticketStatus === "open" ? "Ouvert" : ticketStatus === "replied" ? "Répondu" : "Fermé"}
          </span>
          {orderDetails && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              title="Détails de la commande"
              onClick={() => setShowOrderDetails(true)}
            >
              <Package size={18} />
            </Button>
          )}
        </div>
      )}


      {/* MEET-UP warning banner — hidden if user is already verified */}
      {hasMeetup && !isVerified && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-yellow-500/10 border border-yellow-500/30 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle size={18} className="text-yellow-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-yellow-400">Vérification d'identité requise</p>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                Cette commande contient un produit de type <span className="font-bold text-foreground">MEET-UP</span>. 
                Pour finaliser votre commande, veuillez envoyer :
              </p>
              <ul className="text-xs text-muted-foreground mt-1.5 space-y-1 list-disc list-inside">
                <li>📸 Une photo de votre <span className="font-bold text-foreground">carte d'identité recto</span>, visible et <span className="text-destructive font-bold">sans floutage</span></li>
                <li>🤳 Une photo de <span className="font-bold text-foreground">votre visage avec la CNI</span> correspondante à côté</li>
              </ul>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 gap-2 border-yellow-500/30 text-yellow-400 hover:bg-yellow-500/10"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || ticketStatus === "closed"}
              >
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                Envoyer une photo
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Verified banner */}
      {hasMeetup && isVerified && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-green-500/10 border border-green-500/30 flex items-center gap-2">
          <ShieldCheck size={18} className="text-green-400 shrink-0" />
          <p className="text-sm text-green-400 font-semibold">Identité vérifiée ✓</p>
        </div>
      )}

      {/* Order details popup */}
      {orderDetails && (
        <Dialog open={showOrderDetails} onOpenChange={setShowOrderDetails}>
          <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Package size={16} className="text-primary" />
                Détails de la commande
                <span className="text-xs font-normal text-muted-foreground">({orderDetails.items.length} article{orderDetails.items.length > 1 ? "s" : ""})</span>
              </DialogTitle>
            </DialogHeader>
            <div className="p-3 rounded-xl bg-card/50 border border-border space-y-3">
              {/* Header info */}
              <div className="grid grid-cols-2 gap-2 text-xs pb-2 border-b border-border">
                <div className="flex flex-col">
                  <span className="text-muted-foreground">Type</span>
                  <span className="text-foreground font-medium">{orderDetails.order_type || "Commande"}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-muted-foreground">Passée le</span>
                  <span className="text-foreground font-medium">
                    {new Date(orderDetails.created_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
                {orderDetails.payment_method && (
                  <div className="flex flex-col col-span-2">
                    <span className="text-muted-foreground">Paiement</span>
                    <span className="text-foreground font-medium uppercase">{orderDetails.payment_method}</span>
                  </div>
                )}
              </div>
              {/* Items */}
              <div className="space-y-1.5">
                {orderDetails.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="text-foreground font-medium truncate">{item.product_name}</span>
                      {item.variant_label && <span className="text-muted-foreground">({item.variant_label})</span>}
                      <span className="text-muted-foreground">×{item.quantity}</span>
                    </div>
                    <span className="text-primary font-bold shrink-0 ml-2">{(item.price * item.quantity).toFixed(2)} €</span>
                  </div>
                ))}
                <div className="flex items-center justify-between text-xs border-t border-border pt-1.5">
                  <span className="text-muted-foreground font-medium">Total</span>
                  <span className="text-primary font-bold">{Number(orderDetails.total).toFixed(2)} €</span>
                </div>
              </div>
              {/* Shipping info (editable) */}
              {orderDetails.shipping.length > 0 && (
                <div className="border-t border-border pt-2">
                  <ShippingFieldsEditor
                    orderId={orderDetails.id}
                    fields={orderDetails.shipping}
                    canEdit={orderDetails.status !== "livree" && orderDetails.status !== "annulee"}
                    onUpdated={(shipping) =>
                      setOrderDetails((d) => (d ? { ...d, shipping } : d))
                    }
                  />
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}


      {/* Messages */}
      <div ref={messagesContainerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <MessageCircle size={36} className="text-muted-foreground" />
            <p className="text-muted-foreground text-sm text-center">
              Décrivez votre problème, un administrateur vous répondra.
            </p>
          </div>
        )}
        {messages.map((msg) => {
          const isMe = msg.is_me ?? msg.sender_type === "user";
          const role = msg.sender_role ?? (msg.sender_type === "admin" ? "admin" : "buyer");
          const label = isMe
            ? "Vous"
            : role === "admin"
              ? "🛡️ Admin"
              : role === "support"
                ? "🎧 Utilisateur support"
                : `👤 ${msg.sender_label || "Acheteur"}`;
          const dateStr = new Date(msg.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
          const timeStr = new Date(msg.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
          return (
            <div key={msg.id} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                isMe
                  ? "bg-primary text-primary-foreground rounded-br-md"
                  : "bg-accent/30 border border-accent rounded-bl-md"
              }`}>
                <p className={`text-xs font-semibold mb-1 ${isMe ? "text-primary-foreground/80" : "text-accent-foreground"}`}>
                  {label}
                </p>

                {renderMessageContent(msg.content)}
                <p className={`text-[10px] mt-1 ${isMe ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                  {dateStr} · {timeStr}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>
      <div className="relative">
        <button
          type="button"
          aria-label="Aller aux derniers messages"
          onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })}
          className={`absolute right-4 -top-14 z-20 h-10 w-10 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center transition-all duration-200 ${showJumpDown ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2 pointer-events-none"}`}
        >
          <ChevronDown size={20} />
        </button>
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleImageUpload(file);
          e.target.value = "";
        }}
      />

      {/* Input */}
      {ticketStatus !== "closed" ? (
        <div className="ticket-chat-input sticky bottom-0 z-10 bg-background px-4 py-3 pb-[100px] border-t border-border flex gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} />}
          </Button>
          <Input
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder="Votre message..."
            className="flex-1"
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSend()}
            disabled={sending}
          />
          <Button size="icon" onClick={handleSend} disabled={sending || !newMessage.trim()}>
            <Send size={18} />
          </Button>
        </div>
      ) : (
        <div className="ticket-chat-input sticky bottom-0 z-10 bg-background px-4 py-3 pb-[100px] border-t border-border text-center">
          <p className="text-sm text-muted-foreground">Ce ticket est fermé</p>
        </div>
      )}
    </div>
  );
  return typeof document !== "undefined" ? createPortal(chatUi, document.body) : chatUi;
};

export default UserTicketChat;
