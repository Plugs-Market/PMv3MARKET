import { useState, useEffect, useRef, useCallback } from "react";
import { ArrowLeft, Send, Shield, Loader2, ImagePlus, X, Lock, Trash2, Pencil, Reply } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import AuthModal from "@/components/AuthModal";
import ImageLightbox from "@/components/ImageLightbox";

interface ChatMessage {
  id: string;
  user_id: string;
  username: string;
  content: string;
  message_type: string;
  created_at: string;
  reply_to_id?: string | null;
  reply_to_username?: string | null;
  reply_to_content?: string | null;
}

const CACHE_KEY = "site_settings_cache";

const GroupChatPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [userBanned, setUserBanned] = useState(false);
  const [siteIcon] = useState<string | null>(() => {
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || ""); return c.pwa_icon_url || null; } catch { return null; }
  });

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{ msgId: string; x: number; y: number } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; content: string } | null>(null);
  const [editInput, setEditInput] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; username: string; content: string } | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToBottom = useCallback(() => {
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }, []);

  // Close context menu on outside click
  useEffect(() => {
    const handler = () => setContextMenu(null);
    if (contextMenu) {
      document.addEventListener("click", handler);
      document.addEventListener("touchstart", handler);
      return () => { document.removeEventListener("click", handler); document.removeEventListener("touchstart", handler); };
    }
  }, [contextMenu]);

  useEffect(() => {
    const load = async () => {
      const token = localStorage.getItem("plugs_market_token");
      const [msgRes, statusRes] = await Promise.all([
        token
          ? supabase.functions.invoke("group-chat", { body: { action: "get_messages", session_token: token, limit: 100 } })
          : Promise.resolve({ data: { success: true, messages: [] } }),
        supabase.functions.invoke("group-chat", { body: { action: "get_chat_status" } }),
      ]);
      if (msgRes.data?.success) setMessages(msgRes.data.messages);
      if (statusRes.data?.success) setChatEnabled(statusRes.data.chat_enabled);
      setLoading(false);
      scrollToBottom();
    };
    load();
  }, [scrollToBottom, user?.id]);

  useEffect(() => {
    const channel = supabase
      .channel("group-chat-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "group_messages" },
        async () => {
          const token = localStorage.getItem("plugs_market_token");
          if (!token) return;
          const { data } = await supabase.functions.invoke("group-chat", {
            body: { action: "get_messages", session_token: token, limit: 1 },
          });
          if (data?.success && data.messages.length) {
            const newMsg = data.messages[data.messages.length - 1];
            setMessages((prev) => {
              if (prev.some((m) => m.id === newMsg.id)) return prev;
              return [...prev, newMsg];
            });
            scrollToBottom();
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "group_messages" },
        (payload) => {
          setMessages((prev) => prev.filter((m) => m.id !== payload.old.id));
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [scrollToBottom]);

  // Long press handlers
  const handleLongPressStart = (msg: ChatMessage, e: React.TouchEvent | React.MouseEvent) => {
    if (!user) return;
    e.preventDefault();
    const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;
    longPressTimer.current = setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(30);
      setContextMenu({ msgId: msg.id, x: clientX, y: clientY });
    }, 500);
  };

  const handleLongPressEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleDeleteOwn = async (messageId: string) => {
    setContextMenu(null);
    const token = localStorage.getItem("plugs_market_token");
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    await supabase.functions.invoke("group-chat", {
      body: { action: "delete_own_message", session_token: token, message_id: messageId },
    });
  };

  const handleAdminDelete = async (messageId: string) => {
    setContextMenu(null);
    const token = localStorage.getItem("plugs_market_token");
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    await supabase.functions.invoke("group-chat", {
      body: { action: "delete_message", session_token: token, message_id: messageId },
    });
  };

  const handleAdminBan = async (msg: ChatMessage) => {
    setContextMenu(null);
    const reason = prompt("Raison du bannissement (optionnel) :");
    if (reason === null) return;
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("group-chat", {
      body: { action: "ban_user", session_token: token, username: msg.username, reason: reason || "" },
    });
    if (data?.success) {
      alert(`${msg.username} a été banni du tchat.`);
    } else {
      alert(data?.error || "Erreur lors du bannissement");
    }
  };

  const handleEditStart = (msg: ChatMessage) => {
    setContextMenu(null);
    if (msg.message_type !== "text") return;
    setEditingMsg({ id: msg.id, content: msg.content });
    setEditInput(msg.content);
  };

  const handleEditConfirm = async () => {
    if (!editingMsg) return;
    const text = editInput.trim();
    if (!text || text.length > 2000) return;
    const token = localStorage.getItem("plugs_market_token");

    // Optimistic update
    setMessages((prev) => prev.map((m) => m.id === editingMsg.id ? { ...m, content: text } : m));
    setEditingMsg(null);
    setEditInput("");

    const { data } = await supabase.functions.invoke("group-chat", {
      body: { action: "edit_message", session_token: token, message_id: editingMsg.id, content: text },
    });
    if (!data?.success) {
      // Revert
      setMessages((prev) => prev.map((m) => m.id === editingMsg.id ? { ...m, content: editingMsg.content } : m));
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(file.type)) { alert("Format non supporté. Utilisez JPG, PNG, WebP ou GIF."); return; }
    if (file.size > 5 * 1024 * 1024) { alert("Image trop volumineuse (max 5 Mo)."); return; }
    setImageFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => setImagePreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const clearImage = () => { setImageFile(null); setImagePreview(null); };

  const handleSendImage = async () => {
    if (!user || !imageFile || uploadingImage) return;
    setUploadingImage(true);
    const token = localStorage.getItem("plugs_market_token");

    const formData = new FormData();
    formData.append("session_token", token || "");
    formData.append("image", imageFile);

    const optimistic: ChatMessage = {
      id: "temp-img-" + Date.now(), user_id: user.id, username: user.username,
      content: imagePreview || "", message_type: "image", created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    clearImage();
    scrollToBottom();

    try {
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/group-chat`;
      const res = await fetch(url, {
        method: "POST",
        headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
        body: formData,
      });
      const data = await res.json();
      if (data?.success) {
        setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? data.message : m)));
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      }
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
    }
    setUploadingImage(false);
  };

  const handleSend = async () => {
    if (!user) { setShowAuth(true); return; }
    if (imageFile) { await handleSendImage(); return; }
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setInput("");

    const optimistic: ChatMessage = {
      id: "temp-" + Date.now(), user_id: user.id, username: user.username,
      content: text, message_type: "text", created_at: new Date().toISOString(),
      reply_to_id: replyTo?.id || null,
      reply_to_username: replyTo?.username || null,
      reply_to_content: replyTo?.content || null,
    };
    setMessages((prev) => [...prev, optimistic]);
    scrollToBottom();

    const currentReply = replyTo;
    setReplyTo(null);

    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("group-chat", {
      body: { action: "send_message", session_token: token, content: text, reply_to_id: currentReply?.id || undefined },
    });

    if (data?.success) {
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? data.message : m)));
    } else {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      if (data?.error?.includes("banni")) setUserBanned(true);
      if (data?.error?.includes("fermé")) setChatEnabled(false);
    }
    setSending(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  const formatDateSeparator = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return "Aujourd'hui";
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return "Hier";
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  };

  const groupedMessages: { date: string; messages: ChatMessage[] }[] = [];
  messages.forEach((msg) => {
    const dateKey = new Date(msg.created_at).toDateString();
    const last = groupedMessages[groupedMessages.length - 1];
    if (last && last.date === dateKey) { last.messages.push(msg); }
    else { groupedMessages.push({ date: dateKey, messages: [msg] }); }
  });

  return (
    <div className="flex flex-col h-screen bg-background">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 bg-card/80 backdrop-blur-xl border-b border-border/50 z-10">
        <Button variant="ghost" size="icon" onClick={() => navigate("/")} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-lg font-bold neon-text truncate">Tchat Groupe</h1>
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <Shield size={10} className="text-green-400" />
            Chiffrement AES-256-GCM
          </p>
        </div>
        <div className="h-9 w-9 rounded-full bg-primary/20 flex items-center justify-center overflow-hidden">
          {siteIcon ? (
            <img src={siteIcon} alt="Logo" className="h-full w-full object-cover" />
          ) : (
            <span className="text-sm font-bold text-primary">{messages.length}</span>
          )}
        </div>
      </div>

      {/* Messages area */}
      <ScrollArea className="flex-1 px-3">
        <div className="py-4 space-y-1">
          {loading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="animate-spin text-primary" size={32} />
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground">
              <Shield size={48} className="mx-auto mb-4 text-primary/40" />
              <p className="font-display text-lg">Tchat chiffré</p>
              <p className="text-sm mt-1">Soyez le premier à envoyer un message !</p>
            </div>
          ) : (
            groupedMessages.map((group) => (
              <div key={group.date}>
                <div className="flex justify-center my-3">
                  <span className="text-[11px] text-muted-foreground bg-card/60 backdrop-blur-sm px-3 py-1 rounded-full border border-border/30">
                    {formatDateSeparator(group.messages[0].created_at)}
                  </span>
                </div>
                {group.messages.map((msg, i) => {
                  const isMe = user?.id === msg.user_id;
                  const showUsername = !isMe && (i === 0 || group.messages[i - 1].user_id !== msg.user_id);

                  return (
                    <div key={msg.id} className={`flex mb-1 ${isMe ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`max-w-[80%] px-3 py-2 rounded-2xl relative select-none ${
                          isMe
                            ? "bg-primary/90 text-primary-foreground rounded-br-md"
                            : "bg-card border border-border/50 rounded-bl-md"
                        } ${isMe && contextMenu?.msgId === msg.id ? "ring-2 ring-primary/50" : ""}`}
                        onTouchStart={(e) => handleLongPressStart(msg, e)}
                        onTouchEnd={handleLongPressEnd}
                        onTouchCancel={handleLongPressEnd}
                        onContextMenu={(e) => {
                          if (user) {
                            e.preventDefault();
                            setContextMenu({ msgId: msg.id, x: e.clientX, y: e.clientY });
                          }
                        }}
                      >
                        {showUsername && (
                          <p className="text-[11px] font-semibold text-primary mb-0.5 truncate">{msg.username}</p>
                        )}
                        {msg.reply_to_id && (
                          <div className={`mb-1.5 px-2 py-1 rounded-lg border-l-2 border-primary/60 ${isMe ? "bg-white/10" : "bg-primary/5"}`}>
                            <p className="text-[10px] font-semibold text-primary truncate">{msg.reply_to_username}</p>
                            <p className={`text-[11px] truncate ${isMe ? "text-primary-foreground/70" : "text-muted-foreground"}`}>{msg.reply_to_content}</p>
                          </div>
                        )}
                        {msg.message_type === "image" ? (
                          <img src={msg.content} alt="Image partagée"
                            className="rounded-lg max-w-full max-h-60 object-cover cursor-pointer" loading="lazy"
                            onClick={() => setLightboxUrl(msg.content)} />
                        ) : (
                          <p className="text-sm whitespace-pre-wrap break-words">{msg.content}</p>
                        )}
                        <p className={`text-[10px] mt-1 text-right ${isMe ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                          {formatTime(msg.created_at)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {/* Context menu overlay */}
      {contextMenu && (() => {
        const msg = messages.find((m) => m.id === contextMenu.msgId);
        if (!msg) return null;
        const isOwn = msg.user_id === user?.id;
        const isAdmin = user?.grade === "Admin";
        const menuW = 180;
        let itemCount = 1; // Reply always
        if (isOwn && msg.message_type === "text") itemCount++; // Edit
        if (isOwn) itemCount++; // Delete own
        if (!isOwn && isAdmin) itemCount += 2; // Admin delete + ban
        const menuH = itemCount * 48;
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
              <button
                className="flex items-center gap-3 w-full px-4 py-3 text-sm text-foreground hover:bg-accent/50 active:bg-accent transition-colors"
                onClick={() => {
                  setContextMenu(null);
                  const preview = msg.message_type === "image" ? "📷 Image" : msg.content.substring(0, 100);
                  setReplyTo({ id: msg.id, username: msg.username, content: preview });
                }}
              >
                <Reply size={16} className="text-primary" />
                Répondre
              </button>
              {isOwn && msg.message_type === "text" && (
                <button
                  className="flex items-center gap-3 w-full px-4 py-3 text-sm text-foreground hover:bg-accent/50 active:bg-accent transition-colors"
                  onClick={() => handleEditStart(msg)}
                >
                  <Pencil size={16} className="text-primary" />
                  Modifier
                </button>
              )}
              {isOwn && (
                <button
                  className="flex items-center gap-3 w-full px-4 py-3 text-sm text-destructive hover:bg-destructive/10 active:bg-destructive/20 transition-colors"
                  onClick={() => handleDeleteOwn(msg.id)}
                >
                  <Trash2 size={16} />
                  Supprimer
                </button>
              )}
              {!isOwn && isAdmin && (
                <>
                  <button
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-destructive hover:bg-destructive/10 active:bg-destructive/20 transition-colors"
                    onClick={() => handleAdminDelete(msg.id)}
                  >
                    <Trash2 size={16} />
                    Supprimer (Admin)
                  </button>
                  <button
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-destructive hover:bg-destructive/10 active:bg-destructive/20 transition-colors"
                    onClick={() => handleAdminBan(msg)}
                  >
                    <Shield size={16} />
                    Bannir l'utilisateur
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Edit modal */}
      {editingMsg && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4" onClick={() => setEditingMsg(null)}>
          <div className="bg-card border border-border/60 rounded-2xl p-4 w-full max-w-sm shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold text-foreground mb-3">Modifier le message</h3>
            <textarea
              value={editInput}
              onChange={(e) => setEditInput(e.target.value.slice(0, 2000))}
              maxLength={2000}
              rows={3}
              className="w-full resize-none bg-background/60 border border-border/50 rounded-xl px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 [font-size:16px_!important]"
              autoFocus
            />
            <div className="flex gap-2 mt-3 justify-end">
              <Button variant="ghost" size="sm" onClick={() => setEditingMsg(null)} className="rounded-full">
                Annuler
              </Button>
              <Button size="sm" onClick={handleEditConfirm} disabled={!editInput.trim()} className="rounded-full">
                Enregistrer
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Image preview */}
      {imagePreview && (
        <div className="px-3 pt-2 bg-card/80 backdrop-blur-xl border-t border-border/50">
          <div className="relative inline-block">
            <img src={imagePreview} alt="Aperçu" className="h-20 rounded-lg object-cover" />
            <button onClick={clearImage}
              className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center">
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Reply bar */}
      {replyTo && (
        <div className="px-3 pt-2 bg-card/80 backdrop-blur-xl border-t border-border/50">
          <div className="flex items-center gap-2 bg-primary/10 rounded-xl px-3 py-2 border-l-2 border-primary">
            <Reply size={14} className="text-primary shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold text-primary truncate">{replyTo.username}</p>
              <p className="text-[11px] text-muted-foreground truncate">{replyTo.content}</p>
            </div>
            <button onClick={() => setReplyTo(null)} className="shrink-0 text-muted-foreground hover:text-foreground">
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Input bar */}
      <div className="px-3 py-3 bg-card/80 backdrop-blur-xl border-t border-border/50">
        {!chatEnabled && !userBanned ? (
          <div className="text-center py-2">
            <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
              <Lock size={14} /> Le tchat est temporairement fermé
            </p>
          </div>
        ) : userBanned ? (
          <div className="text-center py-2">
            <p className="text-sm text-destructive flex items-center justify-center gap-2">
              <Shield size={14} /> Vous êtes banni du tchat
            </p>
          </div>
        ) : user ? (
          <div className="flex items-end gap-2 max-w-2xl mx-auto">
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={handleImageSelect} />
            <Button variant="ghost" size="icon" className="shrink-0 rounded-full h-[42px] w-[42px]"
              onClick={() => fileInputRef.current?.click()} disabled={uploadingImage}>
              <ImagePlus size={20} />
            </Button>
            <div className="flex-1 relative">
              <textarea value={input} onChange={(e) => setInput(e.target.value.slice(0, 2000))} onKeyDown={handleKeyDown}
                placeholder="Message chiffré..." maxLength={2000} rows={1}
                className="w-full resize-none bg-background/60 border border-border/50 rounded-2xl px-4 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 max-h-32 [font-size:16px_!important]"
                style={{ minHeight: 42 }}
                onInput={(e) => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 128) + "px"; }} />
            </div>
            <Button size="icon" className="rounded-full h-[42px] w-[42px] shrink-0" onClick={handleSend}
              disabled={(!input.trim() && !imageFile) || sending || uploadingImage}>
              {uploadingImage ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
            </Button>
          </div>
        ) : (
          <Button className="w-full rounded-full" onClick={() => setShowAuth(true)}>
            Connectez-vous pour discuter
          </Button>
        )}
      </div>

      <AuthModal open={showAuth} onOpenChange={setShowAuth} />
      {lightboxUrl && <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
    </div>
  );
};

export default GroupChatPage;
