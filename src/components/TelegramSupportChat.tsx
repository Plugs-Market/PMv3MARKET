import { useSupportLive } from "@/lib/telegram-support-live/useSupportLive";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ArrowDown, ArrowLeft, ImagePlus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { tgSupportMedia, tgSupportMessages, tgSupportSend, tgSupportSendMedia } from "@/lib/telegram-support-participant/participant.functions";
import { Button } from "@/components/ui/button";
import MediaViewer, { type ViewerItem } from "@/components/MediaViewer";
import { useTelegram } from "@/hooks/useTelegram";

const getToken = () => (typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") || "" : "");

function MediaImg({ conversationId, m, onOpen }: { conversationId: string; m: any; onOpen: (url: string, type: "image" | "video") => void }) {
  const [url, setUrl] = useState<string | null>(m.media_url || null);
  useEffect(() => {
    if (url || !m.has_media_file) return;
    tgSupportMedia({ data: { token: getToken(), conversation_id: conversationId, message_id: m.id } })
      .then((r: any) => r?.url && setUrl(r.url))
      .catch(() => {});
  }, [m.id]);
  const isVideo = m.media_type === "video";
  if (!url) return <div className="text-xs opacity-70">{isVideo ? "🎬 Vidéo" : "📷 Photo"}</div>;
  const guard = { WebkitTouchCallout: "none", userSelect: "none" } as React.CSSProperties;
  return (
    <button type="button" onClick={() => onOpen(url, isVideo ? "video" : "image")} onContextMenu={(e) => e.preventDefault()} className="block relative" style={guard}>
      {isVideo ? (
        <>
          <video src={url} muted playsInline preload="metadata" className="rounded-lg max-h-64 object-cover pointer-events-none" />
          <span className="absolute inset-0 flex items-center justify-center text-3xl">▶️</span>
        </>
      ) : (
        <img src={url} alt="" draggable={false} className="rounded-lg max-h-64 object-cover pointer-events-none" loading="lazy" />
      )}
    </button>
  );
}

export default function TelegramSupportChat({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  const { isTelegram } = useTelegram();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<any>(null);
  const [now, setNow] = useState(Date.now());
  const [viewer, setViewer] = useState<ViewerItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const didInitialScrollRef = useRef(false);
  const [showJumpDown, setShowJumpDown] = useState(false);
  const key = ["tg-support-chat", conversationId];
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => tgSupportMessages({ data: { token: getToken(), conversation_id: conversationId } }),
    enabled: typeof window !== "undefined",
  });
  useSupportLive(`tg-support:${conversationId}`, () => qc.invalidateQueries({ queryKey: key }));
  const d: any = data || {};
  const msgs: any[] = d.messages || [];

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = dist < 120;
    setShowJumpDown(dist > 240);
  };

  useEffect(() => {
    if (msgs.length === 0) return;
    if (!didInitialScrollRef.current) {
      didInitialScrollRef.current = true;
      endRef.current?.scrollIntoView({ block: "end" });
      return;
    }
    if (isNearBottomRef.current) {
      endRef.current?.scrollIntoView({ block: "end" });
    }
  }, [msgs.length]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);

  const exp = d.reply_window?.expires_at ? new Date(d.reply_window.expires_at).getTime() : null;
  const expired = !!d.reply_window?.expired || (exp !== null && now > exp);
  const left = exp ? Math.max(0, exp - now) : 0;
  const blocked = !!d.conversation?.is_blocked;
  const name = d.conversation?.title || "Conversation";

  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ["tg-support-inbox"] }); };

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    const r: any = await tgSupportSend({ data: {
      token: getToken(), conversation_id: conversationId, text: t,
      reply_to_message_id: replyTo?.telegram_message_id ?? null,
      reply_to_text: replyTo?.body || "", reply_to_author: replyTo ? (replyTo.direction === "in" ? name : "Support") : "",
    } }).catch((e) => ({ success: false, error: e.message }));
    setSending(false);
    if (r?.success === false) { toast.error(r.error || "Envoi échoué"); return; }
    setText(""); setReplyTo(null); refresh();
  };

  const sendFile = async (f: File) => {
    if (f.size > 20 * 1024 * 1024) { toast.error("Fichier trop volumineux (20 Mo max)"); return; }
    setSending(true);
    const b64 = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(f); });
    const r: any = await tgSupportSendMedia({ data: {
      token: getToken(), conversation_id: conversationId, file_base64: b64, mime: f.type, file_name: f.name,
      kind: f.type.startsWith("video/") ? "video" : "photo", caption: text.trim(),
    } }).catch((e) => ({ success: false, error: e.message }));
    setSending(false);
    if (r?.success === false) { toast.error(r.error || "Envoi échoué"); return; }
    setText(""); refresh();
  };

  if (d.success === false) {
    return (
      <div className="min-h-screen bg-background p-4 max-w-[480px] mx-auto">
        <button onClick={() => router.history.back()} className="mb-4 text-primary">← Retour</button>
        <p className="text-destructive text-sm">{d.error}</p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 bg-background app-chat-viewport flex flex-col max-w-[480px] mx-auto">
      <div className="shrink-0 flex items-center gap-3 p-3 border-b border-border app-top-bar">
        {!isTelegram && <Button variant="outline" size="icon" onClick={() => router.history.back()} className="shrink-0 rounded-full" aria-label="Retour">
          <ArrowLeft size={18} className="text-foreground" />
        </Button>}
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-foreground truncate">{name}</div>
          <div className="text-xs text-muted-foreground">
            {blocked ? "Contact bloqué" : expired ? "Fenêtre de réponse expirée" : exp ? `Réponse possible encore ${Math.floor(left / 3600000)} h ${Math.floor((left % 3600000) / 60000)} min` : ""}
          </div>
        </div>
      </div>
      <div className="relative flex-1 min-h-0">
        <div ref={scrollRef} onScroll={handleScroll} className="absolute inset-0 overflow-y-auto overscroll-contain p-3 space-y-2">
        {msgs.map((m) => {
          const out = m.direction === "out";
          return (
            <div key={m.id} className={`flex ${out ? "justify-end" : "justify-start"}`}>
              <div
                onDoubleClick={() => setReplyTo(m)}
                className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${out ? "bg-primary text-primary-foreground" : "bg-card text-foreground card-neon-border"}`}
              >
                {m.reply_to_text && (
                  <div className="border-l-2 border-current/50 pl-2 mb-1 text-xs opacity-75 line-clamp-2">
                    {m.reply_to_author ? <b>{m.reply_to_author} : </b> : null}{m.reply_to_text}
                  </div>
                )}
                {["photo", "sticker", "video"].includes(m.media_type) && <MediaImg conversationId={conversationId} m={m} onOpen={(url, type) => setViewer({ url, type })} />}
                {m.media_type && !["photo", "sticker", "video"].includes(m.media_type) && (
                  <div className="text-xs opacity-75">{ m.media_type === "voice" || m.media_type === "audio" ? "🎤 Audio" : "📎 Document"}</div>
                )}
                {m.body && <div>{m.body}</div>}
                <div className="text-[10px] opacity-60 mt-1 text-right">
                  {out && m.sent_by_username ? `${m.sent_by_username} · ` : ""}
                  {new Date(m.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                  {!out && <button className="ml-2 underline" onClick={() => setReplyTo(m)}>Répondre</button>}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
        </div>
        <button
          type="button"
          aria-label="Revenir en bas de la conversation"
          onClick={() => { isNearBottomRef.current = true; setShowJumpDown(false); endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }}
          className={`absolute right-4 bottom-4 z-20 h-10 w-10 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center transition-all duration-200 ${showJumpDown ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2 pointer-events-none"}`}
        >
          <ArrowDown size={18} />
        </button>
      </div>
      {replyTo && (
        <div className="flex items-center gap-2 px-3 py-2 border-t border-border text-xs text-muted-foreground">
          <span className="flex-1 truncate">Réponse à : {replyTo.body || "média"}</span>
          <button onClick={() => setReplyTo(null)} aria-label="Annuler"><X size={14} /></button>
        </div>
      )}
      <div className="shrink-0 p-3 app-safe-bottom border-t border-border flex items-end gap-2">
        <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void sendFile(f); }} />
        <Button variant="outline" size="icon" disabled={expired || blocked || sending} onClick={() => fileRef.current?.click()} className="shrink-0 rounded-full" aria-label="Envoyer une image">
          <ImagePlus size={18} className="text-primary" />
        </Button>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={expired || blocked}
          rows={1}
          placeholder={expired ? "Le client doit réécrire pour rouvrir la conversation" : "Écrire un message…"}
          className="flex-1 min-w-0 resize-none rounded-2xl bg-card border border-border px-3 py-2 text-base text-foreground max-h-32"
        />
        <Button size="icon" disabled={!text.trim() || expired || blocked || sending} onClick={send} className="shrink-0 rounded-full" aria-label="Envoyer">
          <Send size={18} />
        </Button>
      </div>
      {viewer && <MediaViewer items={[viewer]} onClose={() => setViewer(null)} />}
    </div>
  );
}
