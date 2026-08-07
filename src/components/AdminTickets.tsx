import { useState, useEffect, useRef, useMemo } from "react";
import ImageLightbox from "@/components/ImageLightbox";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { RefreshCw, MessageCircle, ArrowLeft, Send, ShieldCheck, ShieldOff, Package, Truck, ChevronDown, ChevronUp, RotateCw, Archive, ArchiveRestore, ImagePlus, Loader2, Pencil, Trash2, SlidersHorizontal, CheckSquare, X, MoreVertical, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { renderTicketContent, CopyButton } from "@/lib/ticketMessage";
import UserInfoDialog from "@/components/UserInfoDialog";
import { useArchiveConfirm } from "@/hooks/useArchiveConfirm";
import AdminTicketParticipants from "@/components/AdminTicketParticipants";
import { useAuth } from "@/hooks/useAuth";

interface Ticket {
  id: string;
  order_id: string;
  user_id: string;
  username: string;
  status: string;
  is_verified: boolean;
  message_count: number;
  created_at: string;
  updated_at: string;
}

interface Message {
  id: string;
  sender_id: string;
  sender_type: string;
  sender_role?: "admin" | "buyer" | "support" | string;
  sender_label?: string;
  is_me?: boolean;
  content: string;
  created_at: string;
  edited_at?: string | null;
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
  has_bitrefill_items?: boolean;
  has_bitrefill_delivery?: boolean;
  has_bitrefill_failed?: boolean;
  has_kinguin_items?: boolean;
  has_kinguin_delivery?: boolean;
  has_kinguin_failed?: boolean;
}


const TICKET_STATUS: Record<string, { label: string; color: string }> = {
  open: { label: "Ouvert", color: "bg-yellow-500/20 text-yellow-400" },
  replied: { label: "Répondu", color: "bg-green-500/20 text-green-400" },
  closed: { label: "Fermé", color: "bg-muted text-muted-foreground" },
};

interface AdminTicketsProps {
  initialOrderId?: string | null;
  onBack?: () => void;
  onFullScreenChange?: (full: boolean) => void;
  archivedView?: boolean;
}

const AdminTickets = ({ initialOrderId, onBack, onFullScreenChange, archivedView: archivedViewProp = false }: AdminTicketsProps = {}) => {
  const [archivedView, setArchivedView] = useState(archivedViewProp);
  const { confirmArchive, archiveDialog } = useArchiveConfirm();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [infoUser, setInfoUser] = useState<{ id: string; username: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterTicketStatus, setFilterTicketStatus] = useState("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest" | "msg_desc" | "msg_asc">("newest");
  const [filterPeriod, setFilterPeriod] = useState<"all" | "today" | "7d" | "30d">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [statsTickets, setStatsTickets] = useState<Ticket[]>([]);
  // Selection
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  // Status change confirm
  const [statusChange, setStatusChange] = useState<{ ticket: Ticket; newStatus: string } | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [orderDetails, setOrderDetails] = useState<OrderDetails | null>(null);
  const [showOrderDetails, setShowOrderDetails] = useState(false);
  const [redelivering, setRedelivering] = useState(false);
  const [redeliveringKinguin, setRedeliveringKinguin] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ msgId: string; x: number; y: number } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; content: string } | null>(null);
  const [editInput, setEditInput] = useState("");
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const { user: currentUser } = useAuth();
  // SECURITY: le menu d'actions (statut, vérification, participants, archivage)
  // est strictement réservé aux administrateurs. Le backend refuse déjà ces
  // actions aux non-admins (403), on masque aussi l'UI pour éviter tout appel.
  const canManageTicket = currentUser?.grade === "Admin";

  const autoSelectedRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const didInitialScrollRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const token = localStorage.getItem("plugs_market_token");

  const fetchTickets = async () => {
    setLoading(true);
    try {
      const [mainRes, otherRes] = await Promise.all([
        supabase.functions.invoke("support-tickets", {
          body: { action: "list_tickets", session_token: token, archived: archivedView },
        }),
        supabase.functions.invoke("support-tickets", {
          body: { action: "list_tickets", session_token: token, archived: !archivedView },
        }),
      ]);
      const { data } = mainRes;
      if (data?.success) {
        const main = data.tickets || [];
        setTickets(main);
        const other = (otherRes?.data?.tickets || []) as Ticket[];
        setStatsTickets([...main, ...other]);
      } else toast.error(data?.error || "Erreur");
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  const doArchiveTicket = async (ticketId: string) => {
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: archivedView ? "unarchive_ticket" : "archive_ticket", session_token: token, ticket_id: ticketId },
      });
      if (data?.success) {
        toast.success(archivedView ? "Ticket désarchivé" : "Ticket archivé");
        setTickets((prev) => prev.filter((t) => t.id !== ticketId));
        if (selectedTicket?.id === ticketId) setSelectedTicket(null);
      } else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur"); }
  };

  const archiveTicket = (ticketId: string) =>
    confirmArchive(() => doArchiveTicket(ticketId), {
      unarchive: archivedView,
      description: archivedView
        ? "Ce ticket sera de nouveau visible dans la liste active."
        : "Ce ticket sera déplacé dans les archives. Vous pourrez le restaurer à tout moment.",
    });



  const activeTicketRef = useRef<string | null>(null);

  const fetchMessages = async (ticketId: string) => {
    const { data } = await supabase.functions.invoke("support-tickets", {
      body: { action: "get_messages", session_token: token, ticket_id: ticketId },
    });
    // Ignore les réponses appartenant à un ticket qui n'est plus affiché
    if (activeTicketRef.current !== ticketId) return;
    if (data?.success) setMessages(data.messages || []);
  };

  useEffect(() => { fetchTickets(); /* eslint-disable-next-line */ }, [archivedView]);

  // Auto-open a specific ticket when navigated with an orderId (from AdminOrders)
  useEffect(() => {
    if (!initialOrderId || autoSelectedRef.current || tickets.length === 0) return;
    const t = tickets.find((x) => x.order_id === initialOrderId);
    if (t) {
      autoSelectedRef.current = true;
      setSelectedTicket(t);
    }
  }, [initialOrderId, tickets]);

  // Notify parent when entering/leaving the full-screen chat view
  useEffect(() => {
    onFullScreenChange?.(!!selectedTicket);
  }, [selectedTicket, onFullScreenChange]);

  useEffect(() => {
    activeTicketRef.current = selectedTicket?.id ?? null;
    // Purge immédiate pour ne jamais afficher les messages du ticket précédent
    setMessages([]);
    if (!selectedTicket) {
      setOrderDetails(null);
      return;
    }
    setOrderDetails(null);
    const ticketId = selectedTicket.id;
    fetchMessages(ticketId);
    // Fetch order details
    const fetchOrder = async () => {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "get_order_details", session_token: token, order_id: selectedTicket.order_id },
      });
      if (activeTicketRef.current !== ticketId) return;
      if (data?.success) setOrderDetails(data.order);
    };
    fetchOrder();
    const interval = setInterval(() => fetchMessages(ticketId), 5000);
    return () => clearInterval(interval);
  }, [selectedTicket?.id]);

  // Reset initial scroll flag when switching ticket
  useEffect(() => { didInitialScrollRef.current = false; isNearBottomRef.current = true; }, [selectedTicket?.id]);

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
    if (!newMessage.trim() || !selectedTicket || sending) return;
    setSending(true);
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "send_message", session_token: token, ticket_id: selectedTicket.id, content: newMessage.trim() },
      });
      if (data?.success) {
        setNewMessage("");
        await fetchMessages(selectedTicket.id);
      } else toast.error(data?.error || "Erreur");
    } catch {
      toast.error("Erreur");
    } finally {
      setSending(false);
    }
  };

  const handleImageUpload = async (file: File) => {
    if (!selectedTicket) return;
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
      const formData = new FormData();
      formData.append("action", "upload_image");
      formData.append("session_token", token || "");
      formData.append("ticket_id", selectedTicket.id);
      formData.append("file", file);

      const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
      const res = await fetch(
        `https://${projectId}.supabase.co/functions/v1/support-tickets`,
        {
          method: "POST",
          body: formData,
          headers: {
            Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
          },
        }
      );
      const data = await res.json();
      if (data.success) {
        toast.success("Image envoyée");
        await fetchMessages(selectedTicket.id);
      } else {
        toast.error(data.error || "Erreur d'upload");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setUploading(false);
    }
  };

  // Close context menu on outside interaction
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  const handleMsgLongPressStart = (msg: Message, e: React.TouchEvent | React.MouseEvent) => {
    if (msg.sender_type !== "admin") return;
    const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;
    longPressTimer.current = setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(30);
      setContextMenu({ msgId: msg.id, x: clientX, y: clientY });
    }, 500);
  };
  const handleMsgLongPressEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleEditStart = (msg: Message) => {
    setContextMenu(null);
    if (msg.content.startsWith("[IMAGE]")) {
      toast.error("Les images ne peuvent pas être modifiées");
      return;
    }
    setEditingMsg({ id: msg.id, content: msg.content });
    setEditInput(msg.content);
  };

  const handleEditConfirm = async () => {
    if (!editingMsg) return;
    const text = editInput.trim();
    if (!text) return;
    const prev = editingMsg.content;
    setMessages((prevMsgs) => prevMsgs.map((m) => m.id === editingMsg.id ? { ...m, content: text, edited_at: new Date().toISOString() } : m));
    const id = editingMsg.id;
    setEditingMsg(null);
    setEditInput("");
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "edit_ticket_message", session_token: token, message_id: id, content: text },
      });
      if (!data?.success) {
        toast.error(data?.error || "Erreur");
        setMessages((prevMsgs) => prevMsgs.map((m) => m.id === id ? { ...m, content: prev } : m));
      }
    } catch {
      toast.error("Erreur réseau");
      setMessages((prevMsgs) => prevMsgs.map((m) => m.id === id ? { ...m, content: prev } : m));
    }
  };

  const handleDeleteMsg = async (msg: Message) => {
    setContextMenu(null);
    if (!confirm("Supprimer ce message ?")) return;
    const snapshot = messages;
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "delete_ticket_message", session_token: token, message_id: msg.id },
      });
      if (!data?.success) {
        toast.error(data?.error || "Erreur");
        setMessages(snapshot);
      }
    } catch {
      toast.error("Erreur réseau");
      setMessages(snapshot);
    }
  };


  const handleRedeliver = async () => {
    if (!selectedTicket || redelivering) return;
    setRedelivering(true);
    try {
      const { data } = await supabase.functions.invoke("admin-bitrefill", {
        body: { action: "fulfill_order", session_token: token, order_id: selectedTicket.order_id, repost_delivered: true },
      });
      if (data?.success) {
        const delivered = (data.results || []).filter((r: any) => r.delivered).length;
        const reposted = (data.results || []).filter((r: any) => r.reposted).length;
        const failed = (data.results || []).filter((r: any) => r.status === "failed").length;
        if (reposted > 0) toast.success(`Informations repostées (${reposted})`);
        else if (delivered > 0) toast.success(`Relivraison OK (${delivered})`);
        else if (failed > 0) toast.error(`Échec relivraison (${failed}). Vérifiez le solde Bitrefill.`);
        else toast.info("Relivraison déclenchée");
        // Refresh order details + messages
        const { data: od } = await supabase.functions.invoke("support-tickets", {
          body: { action: "get_order_details", session_token: token, order_id: selectedTicket.order_id },
        });
        if (od?.success) setOrderDetails(od.order);
        await fetchMessages(selectedTicket.id);
      } else {
        toast.error(data?.error || "Erreur relivraison");
      }
    } catch {
      toast.error("Erreur relivraison");
    } finally {
      setRedelivering(false);
    }
  };

  const handleRedeliverKinguin = async () => {
    if (!selectedTicket || redeliveringKinguin) return;
    setRedeliveringKinguin(true);
    try {
      const { data } = await supabase.functions.invoke("admin-kinguin", {
        body: { action: "fulfill_order", session_token: token, order_id: selectedTicket.order_id, repost_delivered: true },
      });
      if (data?.success) {
        const delivered = (data.results || []).filter((r: any) => r.delivered).length;
        const reposted = (data.results || []).filter((r: any) => r.reposted).length;
        const failed = (data.results || []).filter((r: any) => r.status === "failed").length;
        if (reposted > 0) toast.success(`Clés repostées (${reposted})`);
        else if (delivered > 0) toast.success(`Relivraison OK (${delivered})`);
        else if (failed > 0) toast.error(`Échec relivraison (${failed}). Vérifiez le solde Kinguin.`);
        else toast.info("Relivraison déclenchée");
        const { data: od } = await supabase.functions.invoke("support-tickets", {
          body: { action: "get_order_details", session_token: token, order_id: selectedTicket.order_id },
        });
        if (od?.success) setOrderDetails(od.order);
        await fetchMessages(selectedTicket.id);
      } else {
        toast.error(data?.error || "Erreur relivraison");
      }
    } catch {
      toast.error("Erreur relivraison");
    } finally {
      setRedeliveringKinguin(false);
    }
  };




  const updateTicketStatus = async (ticketId: string, status: string) => {
    setUpdatingStatus(true);
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "update_ticket_status", session_token: token, ticket_id: ticketId, status },
      });
      if (data?.success) {
        toast.success("Statut mis à jour");
        setTickets((prev) => prev.map((t) => t.id === ticketId ? { ...t, status } : t));
        if (selectedTicket?.id === ticketId) setSelectedTicket({ ...selectedTicket, status });
      } else toast.error(data?.error || "Erreur");
    } catch {
      toast.error("Erreur");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const toggleVerified = async (userId: string, currentVerified: boolean) => {
    try {
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "toggle_verified", session_token: token, user_id: userId, verified: !currentVerified },
      });
      if (data?.success) {
        toast.success(!currentVerified ? "Client vérifié ✅" : "Vérification retirée");
        setTickets((prev) => prev.map((t) => t.user_id === userId ? { ...t, is_verified: !currentVerified } : t));
        if (selectedTicket?.user_id === userId) setSelectedTicket({ ...selectedTicket, is_verified: !currentVerified });
      } else toast.error(data?.error || "Erreur");
    } catch {
      toast.error("Erreur");
    }
  };

  const stats = useMemo(() => {
    const source = statsTickets.length ? statsTickets : tickets;
    const byStatus: Record<string, number> = {};
    for (const t of source) byStatus[t.status] = (byStatus[t.status] || 0) + 1;
    return { count: tickets.length, total: source.length, byStatus };
  }, [tickets, statsTickets]);

  const filteredTickets = useMemo(() => {
    let result = [...tickets];
    if (filterTicketStatus !== "all") result = result.filter((t) => t.status === filterTicketStatus);

    if (filterPeriod !== "all") {
      const ranges: Record<string, number> = { today: 24, "7d": 24 * 7, "30d": 24 * 30 };
      const cutoff = Date.now() - ranges[filterPeriod] * 3600 * 1000;
      result = result.filter((t) => new Date(t.updated_at).getTime() >= cutoff);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((t) =>
        t.username.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.order_id.toLowerCase().includes(q)
      );
    }

    result.sort((a, b) => {
      switch (sortOrder) {
        case "msg_desc": return b.message_count - a.message_count;
        case "msg_asc": return a.message_count - b.message_count;
        case "oldest": return new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
        case "newest":
        default: return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      }
    });
    return result;
  }, [tickets, filterTicketStatus, sortOrder, filterPeriod, searchQuery]);

  const activeFilterCount =
    (filterTicketStatus !== "all" ? 1 : 0) +
    (filterPeriod !== "all" ? 1 : 0);

  const resetFilters = () => {
    setFilterTicketStatus("all"); setFilterPeriod("all"); setSortOrder("newest");
  };

  // ---- Selection helpers
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const selectAllVisible = () => setSelected(new Set(filteredTickets.map((t) => t.id)));
  const clearSelection = () => setSelected(new Set());
  const exitSelectionMode = () => { setSelectionMode(false); setSelected(new Set()); };

  const bulkUpdateStatus = async (newStatus: string) => {
    if (selected.size === 0) return;
    setBulkLoading(true);
    let ok = 0, fail = 0;
    for (const id of selected) {
      try {
        const { data } = await supabase.functions.invoke("support-tickets", {
          body: { action: "update_ticket_status", session_token: token, ticket_id: id, status: newStatus },
        });
        if (data?.success) ok++; else fail++;
      } catch { fail++; }
    }
    setTickets((prev) => prev.map((t) => selected.has(t.id) ? { ...t, status: newStatus } : t));
    setBulkLoading(false); setBulkStatusOpen(false); exitSelectionMode();
    toast[fail ? "warning" : "success"](`Statut: ${ok} OK${fail ? ` · ${fail} échec` : ""}`);
  };

  const doBulkArchive = async () => {
    if (selected.size === 0) return;
    setBulkLoading(true);
    let ok = 0, fail = 0;
    for (const id of selected) {
      try {
        const { data } = await supabase.functions.invoke("support-tickets", {
          body: { action: archivedView ? "unarchive_ticket" : "archive_ticket", session_token: token, ticket_id: id },
        });
        if (data?.success) ok++; else fail++;
      } catch { fail++; }
    }
    setTickets((prev) => prev.filter((t) => !selected.has(t.id)));
    setBulkLoading(false); exitSelectionMode();
    toast[fail ? "warning" : "success"](`${archivedView ? "Désarchivage" : "Archivage"}: ${ok} OK${fail ? ` · ${fail} échec` : ""}`);
  };

  const bulkArchive = () => {
    if (selected.size === 0) return;
    confirmArchive(() => doBulkArchive(), {
      unarchive: archivedView,
      title: archivedView ? "Désarchiver la sélection ?" : "Archiver la sélection ?",
      description: `${selected.size} ticket(s) seront ${archivedView ? "restaurés" : "archivés"}.`,
    });
  };

  // Chat view
  if (selectedTicket) {
    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-background">
        {lightboxUrl && <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
        {canManageTicket && (
          <AdminTicketParticipants ticketId={selectedTicket.id} open={participantsOpen} onOpenChange={setParticipantsOpen} />
        )}
        <div className="sticky top-0 z-10 bg-background flex items-center gap-3 px-2 py-3 border-b border-border">
          <Button variant="ghost" size="icon" onClick={() => {
            setSelectedTicket(null);
            if (initialOrderId && onBack) onBack();
          }}>
            <ArrowLeft size={18} />
          </Button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setInfoUser({ id: selectedTicket.user_id, username: selectedTicket.username })}
                className="text-sm font-semibold text-foreground truncate hover:text-primary transition-colors text-left"
              >
                {selectedTicket.username}
              </button>
              {selectedTicket.is_verified ? (
                <ShieldCheck size={14} className="text-green-400 shrink-0" aria-label="Client vérifié" />
              ) : (
                <ShieldOff size={14} className="text-muted-foreground shrink-0" aria-label="Client non vérifié" />
              )}
            </div>
            <p className="text-xs text-muted-foreground">Commande #{selectedTicket.order_id.slice(0, 8)}</p>
          </div>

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

          {canManageTicket && (
          <Popover>

            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" title="Actions du ticket">
                <MoreVertical size={18} />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-3 space-y-3">
              <div className="space-y-1.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Statut</p>
                <Select
                  value={selectedTicket.status}
                  onValueChange={(val) => updateTicketStatus(selectedTicket.id, val)}
                  disabled={updatingStatus}
                >
                  <SelectTrigger className="h-8 text-xs w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Ouvert</SelectItem>
                    <SelectItem value="replied">Répondu</SelectItem>
                    <SelectItem value="closed">Fermé</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Button
                variant="outline"
                size="sm"
                className={`w-full h-8 text-xs gap-1.5 ${selectedTicket.is_verified ? "border-destructive/30 text-destructive hover:bg-destructive/10" : "border-green-500/30 text-green-400 hover:bg-green-500/10"}`}
                onClick={() => toggleVerified(selectedTicket.user_id, selectedTicket.is_verified)}
              >
                {selectedTicket.is_verified ? <><ShieldOff size={13} /> Retirer la vérification</> : <><ShieldCheck size={13} /> Client vérifié</>}
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="w-full h-8 text-xs gap-1.5"
                onClick={() => setParticipantsOpen(true)}
              >
                <Users size={13} /> Participants
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="w-full h-8 text-xs gap-1.5"
                onClick={() => archiveTicket(selectedTicket.id)}
              >
                {archivedView ? <><ArchiveRestore size={13} /> Désarchiver</> : <><Archive size={13} /> Archiver</>}
              </Button>

            </PopoverContent>
          </Popover>
          )}
        </div>


        {/* Order details popup */}
        {orderDetails && (
          <Dialog open={showOrderDetails} onOpenChange={setShowOrderDetails}>
            <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <Package size={16} className="text-primary" />
                  Détails commande
                  <span className="text-[10px] font-normal text-muted-foreground">({orderDetails.items.length} article{orderDetails.items.length > 1 ? "s" : ""})</span>
                </DialogTitle>
              </DialogHeader>
              <div className="p-2.5 rounded-xl bg-card/50 border border-border space-y-2">

                <div className="grid grid-cols-2 gap-2 text-[11px] pb-2 border-b border-border">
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
                <div className="space-y-1">
                  {orderDetails.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1 min-w-0 flex-1">
                        <span className="text-foreground font-medium truncate">{item.product_name}</span>
                        {item.variant_label && <span className="text-muted-foreground">({item.variant_label})</span>}
                        <span className="text-muted-foreground">×{item.quantity}</span>
                      </div>
                      <span className="text-primary font-bold shrink-0 ml-2">{(item.price * item.quantity).toFixed(2)} €</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between text-xs border-t border-border pt-1">
                    <span className="text-muted-foreground font-medium">Total</span>
                    <span className="text-primary font-bold">{Number(orderDetails.total).toFixed(2)} €</span>
                  </div>
                </div>
                {orderDetails.shipping.length > 0 && (
                  <div className="border-t border-border pt-2 space-y-1">
                    <div className="flex items-center gap-1.5 mb-1">
                      <Truck size={12} className="text-primary" />
                      <span className="text-xs font-semibold text-foreground">Livraison</span>
                    </div>
                    {orderDetails.shipping.map((f, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs">
                        <span className="text-muted-foreground shrink-0">{f.label} :</span>
                        <span className="text-foreground break-all flex-1">{f.value}</span>
                        <CopyButton value={f.value} />
                      </div>
                    ))}
                  </div>
                )}
                {orderDetails.has_bitrefill_items && (orderDetails.has_bitrefill_failed || orderDetails.has_bitrefill_delivery) && (
                  <div className="border-t border-border pt-2">
                    <div className={`flex items-center justify-between gap-2 p-2 rounded-lg border ${orderDetails.has_bitrefill_failed ? "bg-destructive/10 border-destructive/30" : "bg-primary/10 border-primary/30"}`}>
                      <div className={`flex items-center gap-1.5 text-xs font-medium ${orderDetails.has_bitrefill_failed ? "text-destructive" : "text-primary"}`}>
                        <Package size={12} />
                        {orderDetails.has_bitrefill_failed ? "Livraison Bitrefill échouée" : "Livraison Bitrefill disponible"}
                      </div>
                      <Button
                        size="sm"
                        className="h-7 text-xs gap-1"
                        onClick={handleRedeliver}
                        disabled={redelivering}
                      >
                        <RotateCw size={12} className={redelivering ? "animate-spin" : ""} />
                        {redelivering ? "..." : orderDetails.has_bitrefill_failed ? "Relivrer" : "Reposter"}
                      </Button>
                    </div>
                  </div>
                )}
                {orderDetails.has_kinguin_items && (orderDetails.has_kinguin_failed || orderDetails.has_kinguin_delivery) && (
                  <div className="border-t border-border pt-2">
                    <div className={`flex items-center justify-between gap-2 p-2 rounded-lg border ${orderDetails.has_kinguin_failed ? "bg-destructive/10 border-destructive/30" : "bg-primary/10 border-primary/30"}`}>
                      <div className={`flex items-center gap-1.5 text-xs font-medium ${orderDetails.has_kinguin_failed ? "text-destructive" : "text-primary"}`}>
                        <Package size={12} />
                        {orderDetails.has_kinguin_failed ? "Livraison Kinguin échouée" : "Livraison Kinguin disponible"}
                      </div>
                      <Button
                        size="sm"
                        className="h-7 text-xs gap-1"
                        onClick={handleRedeliverKinguin}
                        disabled={redeliveringKinguin}
                      >
                        <RotateCw size={12} className={redeliveringKinguin ? "animate-spin" : ""} />
                        {redeliveringKinguin ? "..." : orderDetails.has_kinguin_failed ? "Relivrer" : "Reposter"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}


        {/* Messages */}
        <div ref={messagesContainerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
          {messages.length === 0 && (
            <p className="text-muted-foreground text-sm text-center py-8">Aucun message</p>
          )}
          {messages.map((msg) => {
            const isAdmin = msg.sender_type === "admin";
            const role = msg.sender_role ?? (isAdmin ? "admin" : "buyer");
            const label = isAdmin
              ? (msg.is_me ? "🛡️ Vous (Admin)" : "🛡️ Admin")
              : role === "support"
                ? `🎧 ${msg.sender_label || "Utilisateur support"}`
                : `👤 ${msg.sender_label || selectedTicket.username}`;
            const dateStr = new Date(msg.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
            const timeStr = new Date(msg.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
            return (
              <div key={msg.id} className={`flex ${isAdmin ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 select-none ${
                    isAdmin
                      ? "bg-primary text-primary-foreground rounded-br-md"
                      : "bg-accent/30 border border-accent rounded-bl-md"
                  } ${isAdmin && contextMenu?.msgId === msg.id ? "ring-2 ring-primary-foreground/40" : ""}`}
                  onTouchStart={(e) => handleMsgLongPressStart(msg, e)}
                  onTouchEnd={handleMsgLongPressEnd}
                  onTouchCancel={handleMsgLongPressEnd}
                  onContextMenu={(e) => {
                    if (msg.sender_type !== "admin") return;
                    e.preventDefault();
                    setContextMenu({ msgId: msg.id, x: e.clientX, y: e.clientY });
                  }}
                >
                  <p className={`text-xs font-semibold mb-1 ${isAdmin ? "text-primary-foreground/80" : "text-accent-foreground"}`}>
                    {label}
                  </p>

                  {msg.content.startsWith("[IMAGE]") ? (
                    <button onClick={() => setLightboxUrl(msg.content.slice(7))} className="block">
                      <img
                        src={msg.content.slice(7)}
                        alt="Pièce jointe"
                        className="rounded-lg max-w-full max-h-48 object-cover border border-border/30 mt-1"
                      />
                    </button>
                  ) : (
                    renderTicketContent(msg.content)
                  )}
                  <p className={`text-[10px] mt-1 ${isAdmin ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                    {dateStr} · {timeStr}{msg.edited_at ? " · modifié" : ""}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        {!false && selectedTicket.status !== "closed" ? (
          <div className="sticky bottom-0 z-10 bg-background px-3 py-3 pb-[100px] border-t border-border flex gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageUpload(file);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            />
            <Button
              size="icon"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || sending}
              title="Envoyer une image"
            >
              {uploading ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} />}
            </Button>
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
        ) : selectedTicket.status === "closed" ? (
          <div className="sticky bottom-0 z-10 bg-background px-3 py-3 pb-[100px] border-t border-border text-center">
            <p className="text-sm text-muted-foreground">Ticket fermé</p>
          </div>
        ) : null}

        {/* Context menu (admin own messages) */}
        {contextMenu && (() => {
          const msg = messages.find((m) => m.id === contextMenu.msgId);
          if (!msg || msg.sender_type !== "admin") return null;
          const isImage = msg.content.startsWith("[IMAGE]");
          const menuW = 200;
          const itemCount = isImage ? 1 : 2;
          const menuH = itemCount * 44 + 8;
          const x = Math.min(contextMenu.x, window.innerWidth - menuW - 8);
          const y = Math.min(contextMenu.y, window.innerHeight - menuH - 8);
          return (
            <div className="fixed inset-0 z-50" onClick={() => setContextMenu(null)} onTouchStart={() => setContextMenu(null)}>
              <div
                className="absolute bg-card border border-border/60 rounded-xl shadow-xl overflow-hidden backdrop-blur-xl"
                style={{ left: x, top: y, width: menuW }}
                onClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
              >
                {!isImage && (
                  <button
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-foreground hover:bg-accent/50 active:bg-accent transition-colors"
                    onClick={() => handleEditStart(msg)}
                  >
                    <Pencil size={16} className="text-primary" />
                    Modifier
                  </button>
                )}
                <button
                  className="flex items-center gap-3 w-full px-4 py-3 text-sm text-destructive hover:bg-destructive/10 active:bg-destructive/20 transition-colors"
                  onClick={() => handleDeleteMsg(msg)}
                >
                  <Trash2 size={16} />
                  Supprimer
                </button>
              </div>
            </div>
          );
        })()}

        {/* Edit modal */}
        {editingMsg && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4" onClick={() => { setEditingMsg(null); setEditInput(""); }}>
            <div className="bg-card border border-border/60 rounded-2xl w-full max-w-sm shadow-xl p-4" onClick={(e) => e.stopPropagation()}>
              <p className="text-sm font-semibold mb-2">Modifier le message</p>
              <Input
                value={editInput}
                onChange={(e) => setEditInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleEditConfirm()}
                autoFocus
              />
              <div className="flex justify-end gap-2 mt-3">
                <Button variant="outline" size="sm" onClick={() => { setEditingMsg(null); setEditInput(""); }}>Annuler</Button>
                <Button size="sm" onClick={handleEditConfirm} disabled={!editInput.trim()}>Enregistrer</Button>
              </div>
            </div>
          </div>
        )}
        {archiveDialog}
      </div>
    );
  }

  // When opened from AdminOrders for a specific order, never show the global list.
  if (initialOrderId) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-background">
        <p className="text-sm text-muted-foreground">
          {loading ? "Chargement du ticket…" : "Ticket introuvable pour cette commande."}
        </p>
      </div>
    );
  }

  // Ticket list
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="admin-sticky-head space-y-3 pb-3">

      {/* Stats banner */}
      <div className="grid grid-cols-4 gap-2">

        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total</p>
          <p className="text-sm font-bold text-primary mt-0.5">{stats.total}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Ouverts</p>
          <p className="text-sm font-bold text-yellow-400 mt-0.5">{stats.byStatus.open || 0}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Répondus</p>
          <p className="text-sm font-bold text-green-400 mt-0.5">{stats.byStatus.replied || 0}</p>
        </div>
        <div className="rounded-xl bg-card/60 border border-border/60 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Fermés</p>
          <p className="text-sm font-bold text-muted-foreground mt-0.5">{stats.byStatus.closed || 0}</p>
        </div>
      </div>

      {/* Header toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-primary font-medium">
          {filteredTickets.length} / {stats.count} ticket{stats.count > 1 ? "s" : ""}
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
            title={archivedView ? "Voir les tickets actifs" : "Voir les tickets archivés"}
          >
            {archivedView ? <ArchiveRestore size={15} className="text-primary" /> : <Archive size={15} />}
          </Button>
          <Button variant="ghost" size="icon" onClick={fetchTickets} className="shrink-0 h-8 w-8" title="Rafraîchir">
            <RefreshCw size={15} />
          </Button>
        </div>
      </div>

      <Input
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="🔍 Rechercher par nom, ID ticket ou commande..."
        className="w-full h-9 text-sm"
      />

      {/* Filtres avancés */}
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
              value={filterTicketStatus}
              onChange={(e) => setFilterTicketStatus(e.target.value)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="all">📋 Tous statuts</option>
              <option value="open">🟡 Ouvert</option>
              <option value="replied">🟢 Répondu</option>
              <option value="closed">⚫ Fermé</option>
            </select>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as typeof sortOrder)}
              className="h-8 rounded-lg bg-background border border-border/50 px-2 text-xs text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 [font-size:16px]"
            >
              <option value="newest">🕐 Récents</option>
              <option value="oldest">🕐 Anciens</option>
              <option value="msg_desc">💬 Messages ↓</option>
              <option value="msg_asc">💬 Messages ↑</option>
            </select>
          </div>
        </div>
      )}
      </div>

      <div className="admin-scroll-body space-y-3">

      {/* Sélection — barre d'actions groupées */}
      {selectionMode && (
        <div className="sticky top-0 z-20 rounded-xl border border-primary/40 bg-card/95 backdrop-blur-sm p-2 flex items-center gap-2">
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

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="animate-spin text-primary" />
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <MessageCircle size={40} className="text-muted-foreground" />
          <p className="text-muted-foreground text-sm">Aucun ticket</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTickets.map((ticket) => {
            const st = TICKET_STATUS[ticket.status] || TICKET_STATUS.open;
            const isSelected = selected.has(ticket.id);
            return (
              <div
                key={ticket.id}
                className={`relative w-full p-4 rounded-xl bg-card card-neon-border text-left hover:neon-glow transition-shadow-sm ${isSelected ? "ring-2 ring-primary/60" : ""}`}
              >
                <button
                  onClick={() => {
                    if (selectionMode) toggleSelect(ticket.id);
                    else setSelectedTicket(ticket);
                  }}
                  className="absolute inset-0"
                  aria-label="Ouvrir le ticket"
                />
                <div className="flex items-center justify-between mb-1 relative pointer-events-none">
                  <div className="flex items-center gap-2 min-w-0">
                    {selectionMode && (
                      <span className={`h-4 w-4 rounded-sm border flex items-center justify-center shrink-0 ${isSelected ? "bg-primary border-primary" : "border-border"}`}>
                        {isSelected && <span className="h-2 w-2 rounded-xs bg-primary-foreground" />}
                      </span>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); setInfoUser({ id: ticket.user_id, username: ticket.username }); }}
                      className="text-sm font-semibold text-foreground truncate hover:text-primary transition-colors text-left relative z-10 pointer-events-auto"
                    >
                      {ticket.username}
                    </button>
                    {ticket.is_verified && (
                      <ShieldCheck size={14} className="text-green-400 shrink-0" />
                    )}
                  </div>
                  <div className="shrink-0 pointer-events-auto relative z-10" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => setStatusChange({ ticket, newStatus: ticket.status })}
                      disabled={updatingStatus}
                      className={`h-6 text-[10px] font-bold uppercase px-2 py-0 rounded-full inline-flex items-center gap-1 ${st.color}`}
                    >
                      {st.label}
                      <ChevronDown size={10} />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between relative pointer-events-none">
                  <span className="text-xs text-muted-foreground">
                    #{ticket.order_id.slice(0, 8)} · {ticket.message_count} msg
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {new Date(ticket.updated_at).toLocaleDateString("fr-FR", {
                        day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
                      })}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 pointer-events-auto relative z-10"
                      onClick={(e) => { e.stopPropagation(); archiveTicket(ticket.id); }}
                      title={archivedView ? "Désarchiver" : "Archiver"}
                    >
                      {archivedView ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>



      {/* Status change confirm dialog */}
      <Dialog open={!!statusChange} onOpenChange={(o) => !o && setStatusChange(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Changer le statut</DialogTitle>
            <DialogDescription>
              Ticket #{statusChange?.ticket.id.slice(0, 8)} · {statusChange?.ticket.username}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-2 py-2">
            {(["open", "replied", "closed"] as const).map((s) => {
              const meta = TICKET_STATUS[s];
              const selectedSt = statusChange?.newStatus === s;
              return (
                <button
                  key={s}
                  onClick={() => statusChange && setStatusChange({ ...statusChange, newStatus: s })}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg border text-sm transition-colors ${selectedSt ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-card/80"}`}
                >
                  <span className="font-medium">{meta.label}</span>
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${meta.color}`}>{meta.label}</span>
                </button>
              );
            })}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setStatusChange(null)}>Annuler</Button>
            <Button
              disabled={updatingStatus || !statusChange || statusChange.newStatus === statusChange.ticket.status}
              onClick={async () => {
                if (!statusChange) return;
                await updateTicketStatus(statusChange.ticket.id, statusChange.newStatus);
                setStatusChange(null);
              }}
            >
              Confirmer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk status dialog */}
      <Dialog open={bulkStatusOpen} onOpenChange={setBulkStatusOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Changer le statut</DialogTitle>
            <DialogDescription>
              {selected.size} ticket{selected.size > 1 ? "s" : ""} sélectionné{selected.size > 1 ? "s" : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-2 py-2">
            {(["open", "replied", "closed"] as const).map((s) => {
              const meta = TICKET_STATUS[s];
              return (
                <button
                  key={s}
                  onClick={() => bulkUpdateStatus(s)}
                  disabled={bulkLoading}
                  className="flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-card hover:bg-card/80 text-sm"
                >
                  <span className="font-medium">{meta.label}</span>
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${meta.color}`}>{meta.label}</span>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
      <UserInfoDialog
        userId={infoUser?.id || null}
        onClose={() => setInfoUser(null)}
      />
      {archiveDialog}
    </div>
  );
};

export default AdminTickets;
