import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Send, RefreshCw, Loader2, Search, Archive, ArchiveRestore,
  Ban, Trash2, MoreVertical, MessageSquare, CheckCheck, User, Bot, UserCog,
  Reply, CornerUpLeft, X, Paperclip, Download, FileText, Info, Copy, AtSign, Hash, Clock,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useArchiveConfirm } from "@/hooks/useArchiveConfirm";
import AdminTelegramSecretaryProfiles from "@/components/AdminTelegramSecretaryProfiles";
import ImageLightbox from "@/components/ImageLightbox";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { telegramInvoke } from "@/lib/telegram-admin/telegram-admin-client";
import { useListScrollRestore } from "@/hooks/useListScrollRestore";

interface Conversation {
  id: string;
  profile_id: string | null;
  profile_name: string | null;
  contact_telegram_id: number;
  contact_username: string | null;
  contact_name: string | null;
  chat_type: string;
  last_message_at: string;
  last_message_preview: string | null;
  unread_count: number;
  is_archived: boolean;
  is_blocked: boolean;
}

interface Message {
  id: string;
  telegram_message_id: number | null;
  direction: "in" | "out";
  body: string | null;
  media_type: string | null;
  media_url?: string | null;
  media_mime?: string | null;
  has_media_file?: boolean;
  is_read: boolean;
  edited_at: string | null;
  created_at: string;
  reply_to_message_id?: number | null;
  reply_to_text?: string | null;
  reply_to_author?: string | null;
}

const mediaLabel: Record<string, string> = {
  photo: "📷 Photo", video: "🎬 Vidéo", voice: "🎤 Message vocal", audio: "🎵 Audio",
  document: "📎 Document", sticker: "🩶 Sticker", animation: "🎞️ GIF",
  location: "📍 Localisation", contact: "👤 Contact",
};

// On ne récupère que les photos : les vidéos/fichiers restent affichés en simple mention
const VIEWABLE = new Set(["photo", "sticker"]);

const isImageMedia = (t: string | null | undefined, mime?: string | null) =>
  t === "photo" || t === "sticker" || (!!mime && mime.startsWith("image/"));
const isVideoMedia = (t: string | null | undefined, mime?: string | null) =>
  t === "video" || t === "animation" || (!!mime && mime.startsWith("video/"));
const isAudioMedia = (t: string | null | undefined, mime?: string | null) =>
  t === "voice" || t === "audio" || (!!mime && mime.startsWith("audio/"));


const AdminTelegramSupportChats = ({ onBack }: { onBack: () => void }) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const { confirmArchive, archiveDialog } = useArchiveConfirm();
  useBodyScrollLock();
  const [loading, setLoading] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const listScrollRef = useListScrollRestore<HTMLDivElement>(openId);
  const [messages, setMessages] = useState<Message[]>([]);
  const [replyWindow, setReplyWindow] = useState<{ last_incoming_at: string | null; expires_at: string | null; expired: boolean } | null>(null);
  const [msgLoading, setMsgLoading] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [showProfiles, setShowProfiles] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [profiles, setProfiles] = useState<{ id: string; display_name: string; bot_username: string | null }[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [mediaLoading, setMediaLoading] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fetchedRef = useRef<Set<string>>(new Set());
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoLoading, setInfoLoading] = useState(false);
  const [contactInfo, setContactInfo] = useState<any>(null);


  const call = async (action: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await telegramInvoke({
      body: { action, session_token: sessionToken, ...extra },
    });
    if (error) throw new Error(error.message);
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  };

  const fetchMedia = async (m: Message) => {
    if (mediaUrls[m.id] || fetchedRef.current.has(m.id)) return;
    // Seules les photos sont récupérées ; le reste garde une simple mention
    if (!m.media_type || !VIEWABLE.has(m.media_type)) return;
    fetchedRef.current.add(m.id);
    setMediaLoading((p) => ({ ...p, [m.id]: true }));
    try {
      const data = await call("support_chat_media", { message_id: m.id });
      if (data?.url) setMediaUrls((p) => ({ ...p, [m.id]: data.url }));
    } catch {
      /* silencieux : média non récupérable */
    } finally {
      setMediaLoading((p) => ({ ...p, [m.id]: false }));
    }

  };



  const loadList = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await call("support_chat_list", { include_archived: showArchived });
      setConversations(data.conversations || []);
      setProfiles(data.profiles || []);
    } catch (e: any) {
      toast.error(e.message || "Chargement impossible");
    } finally {
      setLoading(false);
    }
  };

  const activeConvRef = useRef<string | null>(null);

  const loadMessages = async (id: string, silent = false) => {
    if (!silent) setMsgLoading(true);
    try {
      const data = await call("support_chat_messages", { conversation_id: id });
      // Ignore les réponses d'une conversation qui n'est plus ouverte
      if (activeConvRef.current !== id) return;
      const list: Message[] = data.messages || [];
      setReplyWindow(data.reply_window ?? null);
      setMessages(list);
      setMediaUrls((prev) => {
        const next = { ...prev };
        list.forEach((m) => { if (m.media_url) next[m.id] = m.media_url; });
        return next;
      });
      list
        .filter((m) => !m.media_url && m.has_media_file && m.media_type && VIEWABLE.has(m.media_type))
        .slice(-25)
        .forEach((m) => { void fetchMedia(m); });
      setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
    } catch (e: any) {
      if (activeConvRef.current === id) toast.error(e.message || "Chargement impossible");
    } finally {
      if (activeConvRef.current === id) setMsgLoading(false);
    }
  };

  useEffect(() => { loadList(); /* eslint-disable-next-line */ }, [showArchived]);
  useEffect(() => {
    activeConvRef.current = openId ?? null;
    // Purge immédiate pour éviter d'afficher l'ancienne conversation
    setMessages([]);
    setReplyWindow(null);
    if (!openId) return;
    setMsgLoading(true);
    loadMessages(openId);
    const t = setInterval(() => loadMessages(openId, true), 15000);
    return () => clearInterval(t);
    /* eslint-disable-next-line */
  }, [openId]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages.length]);

  const current = useMemo(() => conversations.find((c) => c.id === openId) || null, [conversations, openId]);

  const filtered = conversations.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (c.contact_name || "").toLowerCase().includes(q)
      || (c.contact_username || "").toLowerCase().includes(q)
      || (c.profile_name || "").toLowerCase().includes(q)
      || String(c.contact_telegram_id).includes(q);
  });

  const totals = {
    total: conversations.length,
    unread: conversations.filter((c) => c.unread_count > 0).length,
    blocked: conversations.filter((c) => c.is_blocked).length,
  };

  const send = async () => {
    if (!openId || !reply.trim()) return;
    setSending(true);
    try {
      await call("support_chat_send", {
        conversation_id: openId,
        text: reply.trim(),
        ...(replyTo?.telegram_message_id
          ? {
              reply_to_message_id: replyTo.telegram_message_id,
              reply_to_text: (replyTo.body || (replyTo.media_type ? mediaLabel[replyTo.media_type] || replyTo.media_type : "")).slice(0, 300),
              reply_to_author: replyTo.direction === "out" ? "Vous (Admin)" : (current ? label(current) : ""),
            }
          : {}),
      });
      setReply("");
      setReplyTo(null);
      await loadMessages(openId, true);
      await loadList(true);
    } catch (e: any) {
      toast.error(e.message || "Envoi impossible");
    } finally {
      setSending(false);
    }
  };

  const sendFile = async (file: File) => {
    if (!openId) return;
    if (file.size > 45 * 1024 * 1024) { toast.error("Fichier trop volumineux (45 Mo max)"); return; }
    const kind = file.type.startsWith("image/") && file.type !== "image/gif"
      ? "photo"
      : file.type.startsWith("video/")
        ? "video"
        : "document";
    setSending(true);
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error("Lecture du fichier impossible"));
        r.readAsDataURL(file);
      });
      await call("support_chat_send_media", {
        conversation_id: openId,
        kind,
        mime: file.type || undefined,
        file_name: file.name,
        file_base64: base64,
        caption: reply.trim() || undefined,
        ...(replyTo?.telegram_message_id ? { reply_to_message_id: replyTo.telegram_message_id } : {}),
      });
      setReply("");
      setReplyTo(null);
      await loadMessages(openId, true);
      await loadList(true);
      toast.success("Média envoyé");
    } catch (e: any) {
      toast.error(e.message || "Envoi impossible");
    } finally {
      setSending(false);
    }
  };


  const jumpToMessage = (telegramId: number) => {
    const target = messages.find((m) => m.telegram_message_id === telegramId);
    if (!target) return;
    msgRefs.current[target.id]?.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(target.id);
    setTimeout(() => setHighlightId((v) => (v === target.id ? null : v)), 1600);
  };

  const setFlag = async (id: string, field: "is_archived" | "is_blocked", value: boolean) => {
    try {
      await call("support_chat_set_flag", { conversation_id: id, field, value });
      toast.success("Mis à jour");
      setActionsOpen(false);
      await loadList(true);
      if (field === "is_archived" && value && openId === id) setOpenId(null);
    } catch (e: any) { toast.error(e.message); }
  };

  const assignProfile = async (id: string, profileId: string) => {
    try {
      await call("support_chat_assign", { conversation_id: id, profile_id: profileId });
      toast.success("Profil assigné");
      setAssignOpen(false);
      await loadList(true);
    } catch (e: any) { toast.error(e.message); }
  };

  const deleteConversation = async (id: string) => {
    try {
      await call("support_chat_delete_conversation", { conversation_id: id });
      toast.success("Conversation supprimée");
      setActionsOpen(false);
      setOpenId(null);
      await loadList(true);
    } catch (e: any) { toast.error(e.message); }
  };

  const deleteMessage = async (messageId: string) => {
    try {
      await call("support_chat_delete_message", { message_id: messageId });
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch (e: any) { toast.error(e.message); }
  };

  const openContactInfo = async () => {
    if (!openId) return;
    setInfoOpen(true);
    setInfoLoading(true);
    try {
      const data = await call("support_chat_contact_info", { conversation_id: openId });
      setContactInfo(data);
    } catch (e: any) {
      toast.error(e.message || "Infos indisponibles");
    } finally {
      setInfoLoading(false);
    }
  };

  const copyValue = (v: string, l: string) => {
    navigator.clipboard.writeText(v).then(() => toast.success(`${l} copié`));
  };

  const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString("fr-FR") : "—");

  const label = (c: Conversation) =>
    c.contact_name || (c.contact_username ? `@${c.contact_username}` : `ID ${c.contact_telegram_id}`);


  if (showProfiles) {
    return <AdminTelegramSecretaryProfiles onBack={() => { setShowProfiles(false); loadList(true); }} />;
  }

  // ---------- Vue conversation ----------
  if (openId && current) {
    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-background">
        {archiveDialog}
        <div className="sticky top-0 z-10 bg-background app-safe-top flex items-center gap-2 px-2 py-3 border-b border-border">
          <Button variant="ghost" size="icon" onClick={() => setOpenId(null)} className="shrink-0"><ArrowLeft size={18} /></Button>
          <button type="button" onClick={openContactInfo} className="flex-1 min-w-0 text-left">
            <p className="text-sm font-semibold truncate flex items-center gap-1.5">
              {current.contact_name || `ID ${current.contact_telegram_id}`}
              {current.is_blocked && <Ban size={13} className="text-destructive" />}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              {current.contact_username ? `@${current.contact_username} · ` : ""}#{current.contact_telegram_id}
              {current.profile_name ? ` · ${current.profile_name}` : ""}
            </p>
          </button>
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={openContactInfo} title="Fiche contact">
            <Info size={16} />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => loadMessages(openId, true)}>
            <RefreshCw size={16} className={msgLoading ? "animate-spin" : ""} />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setActionsOpen(true)}>
            <MoreVertical size={18} />
          </Button>
        </div>


        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
          {msgLoading && messages.length === 0 && (
            <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
          )}
          {!msgLoading && messages.length === 0 && (
            <p className="text-center text-sm text-muted-foreground py-10">Aucun message.</p>
          )}
          {messages.map((m) => {
            const isOut = m.direction === "out";
            const dateStr = new Date(m.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
            const timeStr = new Date(m.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
            const quoted = m.reply_to_message_id
              ? messages.find((x) => x.telegram_message_id === m.reply_to_message_id)
              : null;
            const quotedAuthor = m.reply_to_author
              || (quoted ? (quoted.direction === "out" ? "Vous (Admin)" : label(current)) : null);
            const quotedText = m.reply_to_text
              || quoted?.body
              || (quoted?.media_type ? mediaLabel[quoted.media_type] || quoted.media_type : "");
            return (
              <div
                key={m.id}
                ref={(el) => { msgRefs.current[m.id] = el; }}
                className={`flex ${isOut ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 transition-shadow ${
                    isOut
                      ? "bg-primary text-primary-foreground rounded-br-md"
                      : "bg-accent/30 border border-accent rounded-bl-md"
                  } ${highlightId === m.id ? "ring-2 ring-primary" : ""}`}
                >
                  <p className={`text-xs font-semibold mb-1 flex items-center gap-1 ${isOut ? "text-primary-foreground/80" : "text-accent-foreground"}`}>
                    {isOut ? "🛡️ Vous (Admin)" : <><User size={11} /> {label(current)}</>}
                  </p>
                  {m.reply_to_message_id && (
                    <button
                      type="button"
                      onClick={() => jumpToMessage(m.reply_to_message_id!)}
                      className={`w-full text-left mb-1.5 rounded-lg border-l-2 px-2 py-1 ${
                        isOut
                          ? "border-primary-foreground/60 bg-primary-foreground/10"
                          : "border-primary bg-primary/10"
                      }`}
                    >
                      <span className={`block text-[10px] font-semibold flex items-center gap-1 ${isOut ? "text-primary-foreground/80" : "text-primary"}`}>
                        <CornerUpLeft size={10} /> {quotedAuthor || "Message"}
                      </span>
                      <span className={`block text-[11px] truncate ${isOut ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                        {quotedText || "Message cité"}
                      </span>
                    </button>
                  )}
                  {m.body && <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>}
                  {m.media_type && (() => {
                    const url = mediaUrls[m.id] || m.media_url || null;
                    const mime = m.media_mime;
                    if (url && isImageMedia(m.media_type, mime)) {
                      return (
                        <button type="button" onClick={() => setLightbox(url)} className="block mt-1 rounded-xl overflow-hidden">
                          <img src={url} alt={mediaLabel[m.media_type] || "Média"} loading="lazy" className="max-h-64 w-auto rounded-xl object-cover" />
                        </button>
                      );
                    }
                    if (url && isVideoMedia(m.media_type, mime)) {
                      return <video src={url} controls playsInline className="mt-1 max-h-64 w-full rounded-xl" />;
                    }
                    if (url && isAudioMedia(m.media_type, mime)) {
                      return <audio src={url} controls className="mt-1 w-full" />;
                    }
                    if (url) {
                      return (
                        <a href={url} target="_blank" rel="noreferrer" className={`mt-1 flex items-center gap-1.5 text-xs underline ${isOut ? "text-primary-foreground/90" : "text-primary"}`}>
                          <FileText size={12} /> Ouvrir le fichier
                        </a>
                      );
                    }
                    const canFetch = VIEWABLE.has(m.media_type);
                    if (!canFetch) {
                      return (
                        <span className={`mt-1 flex items-center gap-1.5 text-xs italic ${isOut ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                          <FileText size={12} />
                          {mediaLabel[m.media_type] || m.media_type}
                        </span>
                      );
                    }
                    return (
                      <button
                        type="button"
                        onClick={() => fetchMedia(m)}
                        disabled={!!mediaLoading[m.id]}
                        className={`mt-1 flex items-center gap-1.5 text-xs italic ${isOut ? "text-primary-foreground/70" : "text-muted-foreground"}`}
                      >
                        {mediaLoading[m.id] ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                        {mediaLabel[m.media_type] || m.media_type}
                      </button>
                    );

                  })()}

                  <div className="flex items-center gap-2 mt-1">
                    <span className={`text-[10px] ${isOut ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                      {dateStr} · {timeStr}{m.edited_at ? " · modifié" : ""}
                    </span>
                    {m.telegram_message_id && (
                      <button
                        onClick={() => setReplyTo(m)}
                        title="Répondre à ce message"
                        className={`transition hover:text-primary ${isOut ? "text-primary-foreground/60" : "text-muted-foreground"}`}
                      >
                        <Reply size={12} />
                      </button>
                    )}
                    <button
                      onClick={() => deleteMessage(m.id)}
                      className={`transition hover:text-destructive ${isOut ? "text-primary-foreground/60" : "text-muted-foreground"}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        <div className="sticky bottom-0 z-10 border-t border-border bg-background px-3 py-3 pb-[100px]">
          {replyTo && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border-l-2 border-primary bg-primary/10 px-3 py-2">
              <CornerUpLeft size={14} className="text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-primary truncate">
                  Réponse à {replyTo.direction === "out" ? "vous (Admin)" : label(current)}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {replyTo.body || (replyTo.media_type ? mediaLabel[replyTo.media_type] || replyTo.media_type : "Message")}
                </p>
              </div>
              <button onClick={() => setReplyTo(null)} className="text-muted-foreground hover:text-destructive shrink-0">
                <X size={14} />
              </button>
            </div>
          )}
          {replyWindow?.expired && (
            <div className="mb-2 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-600 dark:text-amber-400">
              <Clock size={14} className="mt-[1px] shrink-0" />
              <span>
                Réponse impossible : Telegram n'autorise le bot à écrire que pendant 24h après le dernier message du client
                {replyWindow.last_incoming_at
                  ? ` (reçu le ${new Date(replyWindow.last_incoming_at).toLocaleString("fr-FR")})`
                  : ""}
                . Attendez qu'il envoie un nouveau message pour rouvrir la conversation.
              </span>
            </div>
          )}
          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void sendFile(f);
              }}
            />
            <Button
              size="icon"
              variant="outline"
              className="rounded-xl shrink-0"
              disabled={sending || current.is_blocked || !!replyWindow?.expired}
              onClick={() => fileInputRef.current?.click()}
              title="Envoyer une image ou une vidéo"
            >
              <Paperclip size={16} />
            </Button>
            <Textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder={current.is_blocked ? "Contact bloqué" : replyWindow?.expired ? "Fenêtre de 24h expirée" : "Répondre…"}
              disabled={current.is_blocked || sending || !!replyWindow?.expired}
              rows={1}
              className="min-h-[42px] max-h-32 resize-none rounded-xl"
            />
            <Button size="icon" onClick={send} disabled={sending || !reply.trim() || current.is_blocked || !!replyWindow?.expired} className="rounded-xl shrink-0">
              {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            </Button>
          </div>
        </div>

        {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}

        <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
          <DialogContent className="rounded-2xl max-w-sm max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle className="flex items-center gap-2 text-sm"><Info size={15} className="text-primary" /> Fiche contact</DialogTitle></DialogHeader>
            {infoLoading && <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>}
            {!infoLoading && contactInfo && (() => {
              const c = contactInfo.contact || {};
              const t = contactInfo.telegram || {};
              const s = contactInfo.stats || {};
              const rows: { icon: any; label: string; value: string | null; copy?: string }[] = [
                { icon: User, label: "Prénom", value: c.first_name },
                { icon: User, label: "Nom", value: c.last_name },
                { icon: User, label: "Nom complet", value: c.full_name },
                { icon: AtSign, label: "Username", value: c.username ? `@${c.username}` : null, copy: c.username || undefined },
                { icon: Hash, label: "ID Telegram", value: String(c.telegram_id), copy: String(c.telegram_id) },
                { icon: MessageSquare, label: "Type de chat", value: c.chat_type },
                { icon: FileText, label: "Bio", value: t.bio || t.description || null },
                { icon: Bot, label: "Telegram Premium", value: t.is_premium ? "Oui" : "Non" },
                { icon: Bot, label: "Compte vérifié", value: t.is_verified ? "Oui" : "Non" },
                { icon: Bot, label: "Signalé (scam/fake)", value: t.is_scam || t.is_fake ? "Oui" : "Non" },
                { icon: Bot, label: "Transferts privés masqués", value: t.has_private_forwards ? "Oui" : "Non" },
                { icon: Clock, label: "Premier contact", value: fmt(s.first_message_at || c.created_at) },
                { icon: Clock, label: "Dernière activité (reçu)", value: fmt(s.last_incoming_at) },
                { icon: Clock, label: "Dernière réponse (envoyé)", value: fmt(s.last_outgoing_at) },
              ];
              return (
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    {c.photo_url
                      ? <img src={c.photo_url} alt={c.full_name || "Contact"} className="h-14 w-14 rounded-full object-cover border border-border" />
                      : <div className="h-14 w-14 rounded-full bg-secondary flex items-center justify-center"><User size={20} className="text-muted-foreground" /></div>}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{c.full_name || `ID ${c.telegram_id}`}</p>
                      <p className="text-xs text-muted-foreground truncate">{c.username ? `@${c.username}` : "Sans username"}</p>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {c.is_blocked && <Badge variant="destructive" className="text-[10px]">Bloqué</Badge>}
                        {c.is_archived && <Badge variant="secondary" className="text-[10px]">Archivé</Badge>}
                        {c.business_connection_id && <Badge className="text-[10px]">Business</Badge>}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { l: "MESSAGES", v: s.total ?? 0 },
                      { l: "REÇUS", v: s.incoming ?? 0 },
                      { l: "ENVOYÉS", v: s.outgoing ?? 0 },
                    ].map((k) => (
                      <div key={k.l} className="rounded-xl bg-secondary/40 border border-border p-2 text-center">
                        <p className="text-[9px] text-muted-foreground">{k.l}</p>
                        <p className="text-sm font-bold text-primary">{k.v}</p>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    {rows.filter((r) => r.value).map((r) => (
                      <div key={r.label} className="flex items-start gap-2 text-xs rounded-lg bg-secondary/30 px-2.5 py-1.5">
                        <r.icon size={12} className="text-primary shrink-0 mt-0.5" />
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground shrink-0 w-[104px]">{r.label}</span>
                        <span className="flex-1 break-words">{r.value}</span>
                        {r.copy && (
                          <button onClick={() => copyValue(r.copy!, r.label)} className="text-muted-foreground hover:text-primary shrink-0">
                            <Copy size={11} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {contactInfo.telegram_error && (
                    <p className="text-[11px] text-amber-400">{contactInfo.telegram_error}</p>
                  )}
                  {c.username && (
                    <a href={`https://t.me/${c.username}`} target="_blank" rel="noreferrer" className="block text-center text-xs text-primary underline">
                      Ouvrir le profil sur Telegram
                    </a>
                  )}
                </div>
              );
            })()}
          </DialogContent>
        </Dialog>


        <Dialog open={actionsOpen} onOpenChange={setActionsOpen}>
          <DialogContent className="rounded-2xl max-w-xs">
            <DialogHeader><DialogTitle>Actions</DialogTitle></DialogHeader>
            <div className="space-y-2">
              <Button variant="outline" className="w-full rounded-xl" onClick={() => call("support_chat_mark_read", { conversation_id: current.id }).then(() => { toast.success("Marqué comme lu"); setActionsOpen(false); loadList(true); })}>
                <CheckCheck size={16} className="mr-2" /> Marquer comme lu
              </Button>
              <Button variant="outline" className="w-full rounded-xl" onClick={() => { setActionsOpen(false); setAssignOpen(true); }}>
                <UserCog size={16} className="mr-2" /> Changer de profil secrétariat
              </Button>
              <Button variant="outline" className="w-full rounded-xl" onClick={() => setFlag(current.id, "is_blocked", !current.is_blocked)}>
                <Ban size={16} className="mr-2" /> {current.is_blocked ? "Débloquer" : "Bloquer le contact"}
              </Button>
              <Button
                variant="outline"
                className="w-full rounded-xl"
                onClick={() => {
                  // On ferme d'abord le menu Actions : deux dialogs superposés bloquent la confirmation
                  setActionsOpen(false);
                  const willArchive = !current.is_archived;
                  setTimeout(() => {
                    confirmArchive(() => setFlag(current.id, "is_archived", willArchive), { unarchive: !willArchive });
                  }, 180);
                }}
              >
                {current.is_archived ? <ArchiveRestore size={16} className="mr-2" /> : <Archive size={16} className="mr-2" />}
                {current.is_archived ? "Désarchiver" : "Archiver"}
              </Button>

              <Button variant="destructive" className="w-full rounded-xl" onClick={() => deleteConversation(current.id)}>
                <Trash2 size={16} className="mr-2" /> Supprimer la conversation
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
          <DialogContent className="rounded-2xl max-w-xs">
            <DialogHeader><DialogTitle>Profil secrétariat</DialogTitle></DialogHeader>
            <p className="text-xs text-muted-foreground">
              Vos réponses partiront du compte Telegram relié au profil sélectionné.
            </p>
            <div className="space-y-2">
              {profiles.map((p) => (
                <Button
                  key={p.id}
                  variant={current.profile_id === p.id ? "default" : "outline"}
                  className="w-full rounded-xl justify-start"
                  onClick={() => assignProfile(current.id, p.id)}
                >
                  <Bot size={15} className="mr-2" />
                  <span className="truncate">{p.display_name}{p.bot_username ? ` · @${p.bot_username}` : ""}</span>
                </Button>
              ))}
              {profiles.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-2">Aucun profil configuré.</p>
              )}
              <Button variant="ghost" className="w-full rounded-xl" onClick={() => { setAssignOpen(false); setShowProfiles(true); }}>
                Gérer les profils
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // ---------- Liste ----------
  return (
    <div className="px-4 pt-4 max-w-2xl mx-auto admin-scroll-page">
      {archiveDialog}
      <div className="admin-sticky-head mb-3">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <MessageSquare className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Telegram</h2>
        <Button variant="ghost" size="icon" onClick={() => setShowProfiles(true)}><Bot size={18} /></Button>
        <Button variant="ghost" size="icon" onClick={() => loadList()} disabled={loading}>
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3">
        {[
          { label: "TOTAL", value: totals.total, cls: "text-primary" },
          { label: "NON LUS", value: totals.unread, cls: "text-amber-400" },
          { label: "BLOQUÉS", value: totals.blocked, cls: "text-destructive" },
        ].map((s) => (
          <Card key={s.label} className="bg-card card-neon-border">
            <CardContent className="p-3 text-center">
              <p className="text-[10px] text-muted-foreground">{s.label}</p>
              <p className={`text-lg font-bold ${s.cls}`}>{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9 rounded-xl" placeholder="Rechercher un contact, un profil…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Button variant={showArchived ? "default" : "outline"} size="icon" className="rounded-xl shrink-0" onClick={() => setShowArchived((v) => !v)}>
          <Archive size={16} />
        </Button>
      </div>
      </div>

      <div ref={listScrollRef} className="admin-scroll-body">
      {loading && <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>}
      {!loading && filtered.length === 0 && (
        <Card className="bg-card card-neon-border"><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Aucune conversation reçue par le bot support pour l'instant.
        </CardContent></Card>
      )}

      <div className="space-y-2.5">
        {filtered.map((c) => (
          <Card
            key={c.id}
            data-list-item-id={c.id}
            className="bg-card card-neon-border cursor-pointer hover:border-primary/60 transition"
            onClick={() => setOpenId(c.id)}
          >
            <CardContent className="p-3">
              <div className="flex items-center gap-2 mb-0.5">
                <p className="text-sm font-semibold flex-1 truncate">{c.contact_name || `ID ${c.contact_telegram_id}`}</p>
                {c.is_blocked && <Badge variant="destructive" className="text-[10px]">Bloqué</Badge>}
                {c.is_archived && <Badge variant="secondary" className="text-[10px]">Archivé</Badge>}
                {c.unread_count > 0 && <Badge className="text-[10px]">{c.unread_count}</Badge>}
              </div>
              <p className="text-[11px] text-primary/80 truncate mb-1">
                {c.contact_username ? `@${c.contact_username}` : "sans username"} · #{c.contact_telegram_id}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {c.last_message_preview || "—"}
              </p>
              <p className="text-[11px] text-muted-foreground mt-1">
                {c.profile_name ? `${c.profile_name} · ` : ""}{new Date(c.last_message_at).toLocaleString("fr-FR")}
              </p>
            </CardContent>

          </Card>
        ))}
      </div>
      </div>
    </div>
  );
};

export default AdminTelegramSupportChats;
