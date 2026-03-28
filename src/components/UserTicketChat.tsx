import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { ArrowLeft, Send, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

interface Message {
  id: string;
  sender_id: string;
  sender_type: string;
  content: string;
  created_at: string;
}

interface UserTicketChatProps {
  orderId: string;
  onBack: () => void;
}

const UserTicketChat = ({ orderId, onBack }: UserTicketChatProps) => {
  const { user } = useAuth();
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [ticketStatus, setTicketStatus] = useState<string>("open");
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const token = localStorage.getItem("plugs_market_token");

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // Create or get ticket
  useEffect(() => {
    const init = async () => {
      try {
        // Try get existing ticket
        const { data: getRes } = await supabase.functions.invoke("support-tickets", {
          body: { action: "get_ticket", token, order_id: orderId },
        });

        if (getRes?.success && getRes.ticket) {
          setTicketId(getRes.ticket.id);
          setTicketStatus(getRes.ticket.status);
        } else {
          // Create ticket
          const { data: createRes } = await supabase.functions.invoke("support-tickets", {
            body: { action: "create_ticket", token, order_id: orderId },
          });
          if (createRes?.success) {
            setTicketId(createRes.ticket_id);
          } else {
            toast.error(createRes?.error || "Erreur");
          }
        }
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
    if (!ticketId) return;
    const fetchMessages = async () => {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "get_messages", token, ticket_id: ticketId },
      });
      if (data?.success) {
        setMessages(data.messages || []);
      }
    };
    fetchMessages();
    const interval = setInterval(fetchMessages, 5000);
    return () => clearInterval(interval);
  }, [ticketId]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async () => {
    if (!newMessage.trim() || !ticketId || sending) return;
    setSending(true);
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "send_message", token, ticket_id: ticketId, content: newMessage.trim() },
      });
      if (data?.success) {
        setNewMessage("");
        // Refresh messages
        const { data: msgData } = await supabase.functions.invoke("support-tickets", {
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

  if (loading) {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-80px)] max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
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
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <MessageCircle size={36} className="text-muted-foreground" />
            <p className="text-muted-foreground text-sm text-center">
              Décrivez votre problème, un administrateur vous répondra.
            </p>
          </div>
        )}
        {messages.map((msg) => {
          const isMe = msg.sender_id === user?.id;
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
                  {isMe ? "Vous" : "🛡️ Admin"}
                </p>
                <p className="text-sm whitespace-pre-wrap break-words">{msg.content}</p>
                <p className={`text-[10px] mt-1 ${isMe ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                  {dateStr} · {timeStr}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      {ticketStatus !== "closed" ? (
        <div className="px-4 py-3 border-t border-border flex gap-2">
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
        <div className="px-4 py-3 border-t border-border text-center">
          <p className="text-sm text-muted-foreground">Ce ticket est fermé</p>
        </div>
      )}
    </div>
  );
};

export default UserTicketChat;
