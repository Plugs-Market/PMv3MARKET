import { useChatBubbles } from "@/themes/bubbles/useChatBubbles";
import { invokeGroupChat, uploadChatMedia } from "@/lib/chat/group-chat-client";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Send, Shield, Users, Loader2, ImagePlus, X, Lock, Trash2, Pencil, Reply, Mic, Play, Pause, Smile, AtSign, ChevronDown, Circle } from "lucide-react";
import { useNavigate, useLocation } from "@/lib/router-compat";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useTelegram } from "@/hooks/useTelegram";
import { getTelegramInitData } from "@/lib/telegram";
import { supabase } from "@/integrations/supabase/client";
import AuthModal from "@/components/AuthModal";
import ImageLightbox from "@/components/ImageLightbox";
import ChatComposerPicker from "@/components/chat/ChatComposerPicker";
import { compressImage } from "@/lib/imageCompression";
import ChatVideoPlayer from "@/components/chat/ChatVideoPlayer";
import { prewarmUpload, uploadFile, uploadVideoPoster, commitUploads } from "@/lib/chatUploadManager";
import { createVideoPosterFile } from "@/lib/videoPoster";

interface MessageReaction {
  emoji: string;
  count: number;
  users: string[];
  mine: boolean;
}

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
  avatar_url?: string | null;
  media_group_id?: string | null;
  poster_url?: string | null;
  uploading?: boolean;
  uploadProgress?: number;
  reactions?: MessageReaction[];
  is_admin?: boolean;
}

interface PreparedUpload {
  path: string;
  token: string;
}

const CACHE_KEY = "site_settings_cache";
const CHAT_LAST_SEEN_KEY = "plugs_market_chat_last_seen";
const CHAT_MESSAGES_CACHE_KEY = "plugs_market_chat_messages_cache";
const CHAT_MENTIONS_SEEN_KEY = "plugs_market_chat_mentions_seen";
const INITIAL_LIMIT = 40;
const PAGE_SIZE = 40;
const CHAT_POLL_INTERVAL = 1_000;
const POLL_LIMIT = 15;
const INITIAL_VISIBLE_MESSAGES = 34;
const INITIAL_STAGE_BATCH = 16;
const INITIAL_STAGE_DELAY = 80;

const markMessagesAsSeen = (messages: ChatMessage[]) => {
  const latestSeenAt = messages.reduce((latest, message) => {
    const timestamp = new Date(message.created_at).getTime();
    return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
  }, Date.now());

  const currentSeenAt = parseInt(localStorage.getItem(CHAT_LAST_SEEN_KEY) || "0", 10) || 0;
  localStorage.setItem(CHAT_LAST_SEEN_KEY, String(Math.max(currentSeenAt, latestSeenAt, Date.now())));
};

// Cache persistant cross-session : localStorage permet d'afficher instantanément
// les derniers messages dès la 2ème visite, sans attendre la réponse réseau.
const readCachedMessages = (): ChatMessage[] => {
  try {
    const raw = localStorage.getItem(CHAT_MESSAGES_CACHE_KEY)
      ?? sessionStorage.getItem(CHAT_MESSAGES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-INITIAL_LIMIT) : [];
  } catch { return []; }
};

const writeCachedMessages = (msgs: ChatMessage[]) => {
  try {
    const payload = JSON.stringify(msgs.slice(-INITIAL_LIMIT));
    localStorage.setItem(CHAT_MESSAGES_CACHE_KEY, payload);
  } catch { /* ignore quota */ }
};


/* ── Voice player component ── */
const VoicePlayer = ({ src, isMe }: { src: string; isMe: boolean }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onMeta = () => setDuration(a.duration || 0);
    const onTime = () => setCurrentTime(a.currentTime);
    const onEnd = () => { setPlaying(false); setCurrentTime(0); };
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("ended", onEnd);
    return () => { a.removeEventListener("loadedmetadata", onMeta); a.removeEventListener("timeupdate", onTime); a.removeEventListener("ended", onEnd); };
  }, []);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); }
    else { a.play(); setPlaying(true); }
  };

  const fmt = (s: number) => {
    if (!s || !isFinite(s)) return "0:00";
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="flex w-full min-w-0 items-center gap-2">
      <audio ref={audioRef} src={src} preload="metadata" />
      <button onClick={toggle} className={`h-8 w-8 rounded-full flex items-center justify-center shrink-0 ${isMe ? "bg-white/20 text-primary-foreground" : "bg-primary/20 text-primary"}`}>
        {playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <div className={`h-1 rounded-full overflow-hidden ${isMe ? "bg-white/20" : "bg-border"}`}>
          <div className={`h-full rounded-full transition-all ${isMe ? "bg-white/70" : "bg-primary/60"}`} style={{ width: `${progress}%` }} />
        </div>
        <p className={`text-[10px] mt-0.5 ${isMe ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
          {playing ? fmt(currentTime) : fmt(duration)}
        </p>
      </div>
    </div>
  );
};

// Whitelist URL helper: returns the URL only if it uses a safe scheme.
// Prevents javascript:, data:, vbscript: and other XSS-prone schemes
// from ending up in href or src attributes.
const safeHttpUrl = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Allow only http(s); reject schemes like javascript:, data:, blob:, file:, vbscript:
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
};

// Pendant l'upload optimiste, on accepte les blob: URLs locales pour aperçu instantané.
const mediaDisplaySrc = (content: unknown, uploading?: boolean): string | null => {
  if (uploading && typeof content === "string" && content.startsWith("blob:")) return content;
  return safeHttpUrl(content);
};

// Petit anneau de progression circulaire style Telegram
const UploadProgressRing = ({ progress, size = 44 }: { progress: number; size?: number }) => {
  const stroke = 3;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, progress));
  const dash = c * clamped;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background/55 backdrop-blur-[1px] rounded-lg">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} stroke="hsl(var(--muted-foreground) / 0.35)" strokeWidth={stroke} fill="none" />
          <circle cx={size / 2} cy={size / 2} r={r} stroke="hsl(var(--primary))" strokeWidth={stroke} fill="none"
            strokeDasharray={`${dash} ${c - dash}`} strokeLinecap="round"
            style={{ transition: "stroke-dasharray 120ms linear" }} />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-foreground tabular-nums">
          {Math.round(clamped * 100)}%
        </span>
      </div>
    </div>
  );
};

// Affichage public: pas de @, pas de "tgXXXXX" (ne jamais exposer l'ID Telegram publiquement)
const displayUsername = (raw: string | null | undefined): string => {
  if (!raw) return "Utilisateur Telegram";
  const cleaned = raw.replace(/^@/, "").trim();
  if (!cleaned) return "Utilisateur Telegram";
  if (/^tg\d+$/i.test(cleaned)) return "Utilisateur Telegram";
  return cleaned;
};

// Couleur déterministe par pseudo (style Telegram) — palette accessible sur fond sombre
const NAME_COLOR_PALETTE = [
  "hsl(200 85% 65%)", // cyan
  "hsl(160 70% 55%)", // green
  "hsl(45 90% 60%)",  // amber
  "hsl(280 75% 70%)", // violet
  "hsl(20 85% 65%)",  // orange
  "hsl(330 75% 68%)", // pink
  "hsl(180 70% 55%)", // teal
  "hsl(95 60% 60%)",  // lime
  "hsl(220 85% 70%)", // blue
  "hsl(50 90% 60%)",  // yellow
];
const colorForName = (raw: string | null | undefined): string => {
  const name = (raw || "").replace(/^@/, "").trim().toLowerCase();
  if (!name) return NAME_COLOR_PALETTE[0];
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return NAME_COLOR_PALETTE[Math.abs(h) % NAME_COLOR_PALETTE.length];
};
const ADMIN_NAME_COLOR = "hsl(0 85% 62%)";

// Hard cap on parsed text length to avoid catastrophic backtracking / DoS.
const MAX_RENDER_LEN = 8000;



const Spoiler = ({ children }: { children: React.ReactNode }) => {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      onClick={(e) => { e.stopPropagation(); setRevealed(true); }}
      className={`cursor-pointer rounded-sm px-1 transition-all ${revealed ? "" : "bg-foreground/30 text-transparent select-none [filter:blur(4px)]"}`}
    >
      {children}
    </span>
  );
};



const GroupChatPage = () => {
  useChatBubbles();
  const { user } = useAuth();
  const { user: tgUser, isTelegram } = useTelegram();
  const navigate = useNavigate();
  const location = useLocation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [imageFiles, setImageFiles] = useState<{ file: File; preview: string; kind: "image" | "video"; posterFile?: File | null; posterPreview?: string | null }[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [lightboxGroup, setLightboxGroup] = useState<string[] | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [chatStats, setChatStats] = useState<{ total: number; online: number }>({ total: 0, online: 0 });
  const [userBanned, setUserBanned] = useState(false);
  const [siteIcon, setSiteIcon] = useState<string | null>(null);
  useEffect(() => {
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || ""); if (c?.pwa_icon_url) setSiteIcon(c.pwa_icon_url); } catch { /* ignore */ }
  }, []);



  const [contextMenu, setContextMenu] = useState<{ msgId: string; x: number; y: number } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; content: string } | null>(null);
  const [editInput, setEditInput] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; username: string; content: string } | null>(null);
  const [reactionListFor, setReactionListFor] = useState<{ msgId: string; emoji: string } | null>(null);
  const reactionLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingReactionsRef = useRef<Set<string>>(new Set());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [emojiMap, setEmojiMap] = useState<Record<string, string>>({});
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mentionState, setMentionState] = useState<{ query: string; start: number } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialHydrating, setInitialHydrating] = useState(false);
  const [visibleMessageCount, setVisibleMessageCount] = useState(INITIAL_VISIBLE_MESSAGES);
  const [bannedTargets, setBannedTargets] = useState<Set<string>>(new Set());
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const contextMenuOpenedAtRef = useRef(0);

  const forceInitialBottomRef = useRef(false);
  const bottomScrollTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const initialBottomSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualScrollLockRef = useRef(false);
  const lastAutoScrollAtRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const pendingFreshMessagesRef = useRef<ChatMessage[]>([]);
  const lastTouchYRef = useRef<number | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const hydrateTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // Détection clavier virtuel (mobile) via visualViewport
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const onResize = () => {
      setKeyboardOpen(window.innerHeight - vv.height > 150);
    };
    onResize();
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  const getViewport = useCallback((): HTMLDivElement | null => scrollViewportRef.current, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Fetch site icon DIRECTEMENT depuis site_settings (sans edge function, sans cache)
  // pour un affichage instantané et toujours à jour avec l'admin.
  useEffect(() => {
    let cancel = false;
    supabase
      .from("site_settings")
      .select("pwa_icon_url")
      .eq("id", 1)
      .maybeSingle()
      .then(({ data }) => {
        if (cancel) return;
        const url = data?.pwa_icon_url as string | null | undefined;
        if (url) {
          // Render storage transform : on réduit à 96px (suffisant pour un 36px @2x) et qualité 70
          // pour un chargement quasi-instantané.
          const optimized = url.includes("/storage/v1/object/public/")
            ? url.replace("/storage/v1/object/public/", "/storage/v1/render/image/public/") + "?width=96&height=96&quality=70&resize=cover"
            : url;
          setSiteIcon(optimized);
        } else {
          setSiteIcon(null);
        }
      });
    return () => { cancel = true; };
  }, []);



  // Load custom emoji shortcode map for inline rendering
  useEffect(() => {
    let cancel = false;
    (async () => {
      const { data } = await supabase
        .from("custom_emojis")
        .select("shortcode, image_url");
      if (cancel || !data) return;
      const map: Record<string, string> = {};
      data.forEach((e: { shortcode: string | null; image_url: string | null }) => { if (e.shortcode && e.image_url) map[e.shortcode.toLowerCase()] = e.image_url; });
      setEmojiMap(map);
    })();
    return () => { cancel = true; };
  }, []);

  const renderWithEmojis = useCallback((text: string) => {
    if (!text) return text;
    const parts = text.split(/(:[a-zA-Z0-9_+-]+:)/g);
    return parts.map((p, i) => {
      const m = p.match(/^:([a-zA-Z0-9_+-]+):$/);
      if (m) {
        const url = emojiMap[m[1].toLowerCase()];
        if (url) return <img key={i} src={url} alt={p} className="inline-block align-text-bottom w-5 h-5 mx-0.5" loading="lazy" />;
      }
      return <span key={i}>{p}</span>;
    });
  }, [emojiMap]);

  const renderMessageContent = useCallback((text: string, isMe: boolean = false) => {
    if (!text) return text;
    // Cap input to avoid ReDoS / huge render trees from malicious or buggy clients.
    const capped = text.length > MAX_RENDER_LEN ? text.slice(0, MAX_RENDER_LEN) + "…" : text;

    // Extract triple-backtick code blocks first so their content is not reformatted.
    const fenceParts = capped.split(/```([\s\S]*?)```/g);
    // Even indexes = normal text, odd indexes = code block content.
    if (fenceParts.length > 1) {
      const out: React.ReactNode[] = [];
      fenceParts.forEach((part, idx) => {
        if (idx % 2 === 1) {
          out.push(
            <pre key={`cb-${idx}`} className="bg-muted/60 border border-border rounded-md p-2 my-1 overflow-x-auto max-w-full">
              <code className="text-xs font-mono whitespace-pre-wrap break-words">{part.replace(/^\n/, "").replace(/\n$/, "")}</code>
            </pre>
          );
        } else if (part) {
          out.push(<span key={`tx-${idx}`}>{renderMessageContent(part, isMe)}</span>);
        }
      });
      return out;
    }

    const safe = capped;

    const renderEmojis = (raw: string, prefix: string): React.ReactNode[] => {
      const parts = raw.split(/(:[a-zA-Z0-9_+-]+:)/g);
      return parts.filter(Boolean).map((ep, i) => {
        const m = ep.match(/^:([a-zA-Z0-9_+-]+):$/);
        if (m) {
          const url = safeHttpUrl(emojiMap[m[1].toLowerCase()]);
          if (url) return <img key={`${prefix}-e-${i}`} src={url} alt={ep} className="inline-block align-text-bottom w-5 h-5 mx-0.5" loading="lazy" referrerPolicy="no-referrer" />;
        }
        return <span key={`${prefix}-t-${i}`}>{ep}</span>;
      });
    };

    const parseFormatting = (raw: string, prefix: string): React.ReactNode[] => {
      // Order matters: longer/double tokens first to avoid greedy single-char matches.
      // Supported: **bold**, __underline__, ~~strike~~, ||spoiler||, `inline code`,
      //           [text](http(s)://…), *italic*, _italic_
      const regex = /(\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\|\|([\s\S]+?)\|\||`([^`\n]+?)`|\[([^\]\n]+?)\]\((https?:\/\/[^\s)]+)\)|\*([^*\n]+?)\*|_([^_\n]+?)_)/g;
      const out: React.ReactNode[] = [];
      let last = 0;
      let i = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(raw)) !== null) {
        if (m.index > last) out.push(...renderEmojis(raw.slice(last, m.index), `${prefix}-${i++}`));
        if (m[2] !== undefined) out.push(<strong key={`${prefix}-b-${i++}`} className="font-bold">{renderEmojis(m[2], `${prefix}-bi${i}`)}</strong>);
        else if (m[3] !== undefined) out.push(<u key={`${prefix}-u-${i++}`} className="underline underline-offset-2">{renderEmojis(m[3], `${prefix}-ui${i}`)}</u>);
        else if (m[4] !== undefined) out.push(<s key={`${prefix}-s-${i++}`} className="line-through opacity-80">{renderEmojis(m[4], `${prefix}-si${i}`)}</s>);
        else if (m[5] !== undefined) out.push(<Spoiler key={`${prefix}-sp-${i++}`}>{renderEmojis(m[5], `${prefix}-spi${i}`)}</Spoiler>);
        else if (m[6] !== undefined) out.push(<code key={`${prefix}-c-${i++}`} className="bg-muted px-1.5 py-0.5 rounded-sm text-xs font-mono">{m[6]}</code>);
        else if (m[7] !== undefined && m[8] !== undefined) {
          const safe = safeHttpUrl(m[8]);
          if (safe) out.push(<a key={`${prefix}-l-${i++}`} href={safe} target="_blank" rel="noopener noreferrer nofollow ugc" className={`underline decoration-dotted underline-offset-2 break-all font-bold ${isMe ? "text-white hover:opacity-80" : "text-primary hover:opacity-80"}`}>{renderEmojis(m[7], `${prefix}-li${i}`)}</a>);
          else out.push(<span key={`${prefix}-lb-${i++}`}>{m[0]}</span>);
        }
        else if (m[9] !== undefined) out.push(<em key={`${prefix}-i1-${i++}`} className="italic">{renderEmojis(m[9], `${prefix}-i1i${i}`)}</em>);
        else if (m[10] !== undefined) out.push(<em key={`${prefix}-i2-${i++}`} className="italic">{renderEmojis(m[10], `${prefix}-i2i${i}`)}</em>);
        last = m.index + m[0].length;
      }
      if (last < raw.length) out.push(...renderEmojis(raw.slice(last), `${prefix}-end`));
      return out;
    };

    const renderWithMentions = (raw: string, prefix: string): React.ReactNode[] => {
      const mentionRegex = /(^|[\s.,;:!?(])@([\p{L}\p{N}_]{1,30})/gu;
      const out: React.ReactNode[] = [];
      let last = 0; let i = 0; let m: RegExpExecArray | null;
      while ((m = mentionRegex.exec(raw)) !== null) {
        const mStart = m.index + m[1].length;
        if (mStart > last) out.push(...parseFormatting(raw.slice(last, mStart), `${prefix}-pre-${i}`));
        out.push(
          <span key={`${prefix}-mn-${i++}`} className={`font-semibold ${isMe ? "text-white underline decoration-white/40 underline-offset-2" : "text-primary underline decoration-primary/40 underline-offset-2"}`}>
            @{m[2]}
          </span>
        );
        last = mStart + 1 + m[2].length;
      }
      if (last < raw.length) out.push(...parseFormatting(raw.slice(last), `${prefix}-end`));
      return out;
    };

    const urlRegex = /(https?:\/\/[^\s<>"']+)/gi;
    const parts = safe.split(urlRegex);
    const nodes: React.ReactNode[] = [];
    let idx = 0;
    for (const part of parts) {
      if (!part) continue;
      if (/^https?:\/\//i.test(part)) {
        // Strip common trailing punctuation that shouldn't be part of the link
        const trailMatch = part.match(/[).,!?;:]+$/);
        const trail = trailMatch ? trailMatch[0] : "";
        const urlPart = trail ? part.slice(0, -trail.length) : part;
        const validated = safeHttpUrl(urlPart);
        if (validated) {
          nodes.push(
            <a key={`u-${idx++}`} href={validated} target="_blank" rel="noopener noreferrer nofollow ugc" className={`underline decoration-dotted underline-offset-2 break-all font-bold ${isMe ? "text-white hover:opacity-80" : "text-primary hover:opacity-80"}`}>
              {urlPart}
            </a>
          );
          if (trail) nodes.push(<span key={`tr-${idx++}`}>{trail}</span>);
        } else {
          nodes.push(<span key={`bad-${idx++}`}>{part}</span>);
        }
      } else {
        nodes.push(...renderWithMentions(part, `p-${idx++}`));
      }
    }
    return nodes;
  }, [emojiMap]);


  const cancelBottomScroll = useCallback((stopInitialSettle = true) => {
    bottomScrollTimersRef.current.forEach(clearTimeout);
    bottomScrollTimersRef.current = [];
    if (stopInitialSettle) {
      if (initialBottomSettleTimerRef.current) clearTimeout(initialBottomSettleTimerRef.current);
      initialBottomSettleTimerRef.current = null;
      forceInitialBottomRef.current = false;
    }
  }, []);

  const scrollToBottom = useCallback((smooth: boolean = true, retryForMs = 700, force = false) => {
    cancelBottomScroll(false);
    if (force) manualScrollLockRef.current = false;

    const run = () => {
      if (manualScrollLockRef.current && !force) return;
      const v = getViewport();
      lastAutoScrollAtRef.current = Date.now();
      if (v) {
        if (smooth) v.scrollTo({ top: v.scrollHeight, behavior: "auto" });
        else v.scrollTop = v.scrollHeight;
      } else {
        bottomRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
      }
    };

    requestAnimationFrame(run);
    [80, 220, 520].forEach((delay) => {
      if (delay <= retryForMs) {
        bottomScrollTimersRef.current.push(setTimeout(() => requestAnimationFrame(run), delay));
      }
    });
  }, [cancelBottomScroll, getViewport]);

  const clearHydrationTimers = useCallback(() => {
    hydrateTimersRef.current.forEach(clearTimeout);
    hydrateTimersRef.current = [];
  }, []);

  const revealInitialMessages = useCallback((total: number) => {
    clearHydrationTimers();
    const startCount = Math.min(total, INITIAL_VISIBLE_MESSAGES);
    setVisibleMessageCount(startCount);
    if (total <= startCount) {
      setInitialHydrating(false);
      return;
    }

    setInitialHydrating(true);
    let nextCount = startCount;
    const tick = () => {
      nextCount = Math.min(total, nextCount + INITIAL_STAGE_BATCH);
      setVisibleMessageCount(nextCount);
      scrollToBottom(false, 0, true);
      if (nextCount >= total) {
        setInitialHydrating(false);
        return;
      }
      hydrateTimersRef.current.push(setTimeout(tick, INITIAL_STAGE_DELAY));
    };
    hydrateTimersRef.current.push(setTimeout(tick, INITIAL_STAGE_DELAY));
  }, [clearHydrationTimers, scrollToBottom]);

  const isNearBottom = useCallback((): boolean => {
    const v = getViewport();
    if (!v) return true;
    return v.scrollHeight - v.scrollTop - v.clientHeight < 180;
  }, [getViewport]);

  const tgInitData = isTelegram ? getTelegramInitData() : "";
  const canChat = !!user || (isTelegram && !!tgUser && tgInitData.length > 0);
  const myClientId: string | null = user?.id ?? (tgUser ? `tg:${tgUser.id}` : null);
  const myDisplayName: string = user?.username ?? (tgUser
    ? (tgUser.username
        ? tgUser.username
        : ([tgUser.first_name, tgUser.last_name].filter((v) => typeof v === "string" && v.trim().length > 0).join(" ").trim() || "Utilisateur Telegram"))
    : "");
  const myAvatarUrl: string | null = user?.avatar_url ?? (tgUser?.photo_url ?? null);

  // === Mentions / replies indicator (Telegram-style floating bubble) ===
  const myNameNorm = useMemo(
    () => (myDisplayName || "").replace(/^@/, "").trim().toLowerCase(),
    [myDisplayName],
  );

  const isMsgMentioningMe = useCallback((msg: ChatMessage): boolean => {
    if (!myNameNorm) return false;
    if (myClientId && msg.user_id === myClientId) return false;
    if (msg.reply_to_username && msg.reply_to_username.replace(/^@/, "").trim().toLowerCase() === myNameNorm) return true;
    if (msg.message_type === "text" && msg.content) {
      const esc = myNameNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9_])@${esc}([^a-z0-9_]|$)`, "i").test(msg.content);
    }
    return false;
  }, [myNameNorm, myClientId]);

  // Garantit que visibleMessageCount ne devient jamais inférieur au nombre de messages
  // déjà présents en mémoire. Sans cela, l'ajout d'un message optimiste (envoi) faisait
  // grandir `messages.length` sans toucher `visibleMessageCount`, et `slice(-N)` masquait
  // alors les plus anciens messages — donnant l'impression qu'ils disparaissaient.
  useEffect(() => {
    setVisibleMessageCount((c) => (messages.length > c ? messages.length : c));
  }, [messages.length]);

  const visibleMessages = useMemo(() => {
    if (visibleMessageCount >= messages.length) return messages;
    return messages.slice(-visibleMessageCount);
  }, [messages, visibleMessageCount]);

  // Set des pseudos identifiés comme Admin (depuis is_admin renvoyé par le backend)
  const adminNamesSet = useMemo(() => {
    const s = new Set<string>();
    for (const m of messages) {
      if (m.is_admin) {
        const key = (m.username || "").replace(/^@/, "").trim().toLowerCase();
        if (key) s.add(key);
      }
    }
    return s;
  }, [messages]);

  const isAdminName = useCallback((raw: string | null | undefined) => {
    const key = (raw || "").replace(/^@/, "").trim().toLowerCase();
    return !!key && adminNamesSet.has(key);
  }, [adminNamesSet]);

  const renderedMessages = useMemo(() => {
    return visibleMessages.map((msg) => {
      const shownName = displayUsername(msg.username);
      const isMe = myClientId != null && msg.user_id === myClientId;
      const isReplyToMe = !isMe && !!myNameNorm && !!msg.reply_to_username
        && msg.reply_to_username.replace(/^@/, "").trim().toLowerCase() === myNameNorm;
      const isMentionToMe = !isMe && isMsgMentioningMe(msg);
      return { msg, shownName, initial: shownName.charAt(0).toUpperCase() || "?", isMe, highlightMe: isReplyToMe || isMentionToMe, isReplyToMe };
    });
  }, [visibleMessages, myClientId, myNameNorm, isMsgMentioningMe]);

  const [seenMentions, setSeenMentions] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(CHAT_MENTIONS_SEEN_KEY) || "[]")); }
    catch { return new Set(); }
  });

  const persistSeenMentions = useCallback((set: Set<string>) => {
    try { localStorage.setItem(CHAT_MENTIONS_SEEN_KEY, JSON.stringify([...set].slice(-500))); } catch { /* ignore storage quota */ }
  }, []);

  const unseenMentions = useMemo(() => {
    return messages
      .filter((m) => isMsgMentioningMe(m) && !seenMentions.has(m.id))
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [messages, isMsgMentioningMe, seenMentions]);

  // Marque automatiquement toutes les mentions/réponses comme vues lorsque
  // l'utilisateur est sur la page de tchat. Évite les renotifications après
  // rechargement (le badge se basait avant sur un timestamp fragile).
  useEffect(() => {
    if (!myNameNorm) return;
    const mentioned = messages.filter((m) => isMsgMentioningMe(m)).map((m) => m.id);
    if (mentioned.length === 0) return;
    setSeenMentions((prev) => {
      let changed = false;
      const ns = new Set(prev);
      for (const id of mentioned) if (!ns.has(id)) { ns.add(id); changed = true; }
      if (!changed) return prev;
      persistSeenMentions(ns);
      try { window.dispatchEvent(new Event("plugs_market_chat_mentions_seen_changed")); } catch { /* ignore */ }
      return ns;
    });
  }, [messages, isMsgMentioningMe, myNameNorm, persistSeenMentions]);

  const jumpToNextMention = useCallback(() => {
    const next = unseenMentions[0];
    if (!next) return;
    const el = document.getElementById(`chat-msg-${next.id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      // Inset highlight (no overflow on small screens)
      el.classList.add("ring-2", "ring-inset", "ring-accent", "bg-accent/10");
      window.setTimeout(() => {
        el.classList.remove("ring-2", "ring-inset", "ring-accent", "bg-accent/10");
      }, 1800);
    }
    setSeenMentions((prev) => {
      const ns = new Set(prev); ns.add(next.id); persistSeenMentions(ns); return ns;
    });
  }, [unseenMentions, persistSeenMentions]);

  const authPayload = useCallback((): Record<string, unknown> => {
    const token = localStorage.getItem("plugs_market_token");
    if (token) return { session_token: token };
    if (tgInitData) return { tg_init_data: tgInitData };
    return {};
  }, [tgInitData]);


  const isAdminUser = user?.grade === "Admin";

  const loadActiveBans = useCallback(async () => {
    if (!isAdminUser) return;
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    const { data } = await invokeGroupChat({
      body: { action: "get_bans", session_token: token },
    });
    if (!data?.success) return;
    const set = new Set<string>();
    for (const b of data.bans || []) {
      if (!b.is_active) continue;
      if (b.expires_at && new Date(b.expires_at).getTime() < Date.now()) continue;
      if (b.telegram_chat_id) set.add(`tg:${b.telegram_chat_id}`);
      else if (b.user_id) set.add(b.user_id);
    }
    setBannedTargets(set);
  }, [isAdminUser]);

  useEffect(() => { loadActiveBans(); }, [loadActiveBans]);

  // La fermeture du menu contextuel est gérée uniquement par le calque plein écran.
  // (Des écouteurs globaux click/touchstart refermaient le menu instantanément à cause
  // du clic de compatibilité émis après un appui long sur la bulle du message.)


  useEffect(() => {
    const cached = readCachedMessages();
    if (cached.length) {
      setMessages(cached);
      setLoading(false);
      revealInitialMessages(cached.length);
      forceInitialBottomRef.current = true;
      scrollToBottom(false, 520, true);
    }
    return () => {
      bottomScrollTimersRef.current.forEach(clearTimeout);
      clearHydrationTimers();
      if (initialBottomSettleTimerRef.current) clearTimeout(initialBottomSettleTimerRef.current);
    };
  }, [clearHydrationTimers, revealInitialMessages, scrollToBottom]);

  useEffect(() => {
    const load = async () => {
      const auth = authPayload();
      const hasAuth = !!auth.session_token || !!auth.tg_init_data;
      const [msgRes, statusRes] = await Promise.all([
        hasAuth
          ? invokeGroupChat({ body: { action: "get_messages", ...auth, limit: INITIAL_LIMIT } })
          : Promise.resolve({ data: { success: true, messages: [] } }),
        invokeGroupChat({ body: { action: "get_chat_status" } }),
      ]);
      if (msgRes.data?.success) {
        const fresh: ChatMessage[] = msgRes.data.messages || [];
        setMessages(fresh);
        revealInitialMessages(fresh.length);
        writeCachedMessages(fresh);
        markMessagesAsSeen(fresh);
        setHasMore(fresh.length >= INITIAL_LIMIT);
      } else if (msgRes.data?.error?.includes("banni")) {
        setUserBanned(true);
        setMessages([]);
        writeCachedMessages([]);
      }
      if (statusRes.data?.success) setChatEnabled(statusRes.data.chat_enabled);
      setLoading(false);
      forceInitialBottomRef.current = true;
      scrollToBottom(false, 520, true);
    };
    load();
  }, [user?.id, tgUser?.id, authPayload, revealInitialMessages, scrollToBottom]);

  // Stats du tchat (total membres + en ligne dernières 3h) pour le header
  useEffect(() => {
    let cancelled = false;
    const fetchStats = async () => {
      const auth = authPayload();
      if (!auth.session_token && !auth.tg_init_data) return;
      try {
        const { data } = await invokeGroupChat({
          body: { action: "get_chat_stats", ...auth },
        });
        if (!cancelled && data?.success) {
          setChatStats({ total: data.total || 0, online: data.online || 0 });
        }
      } catch { /* ignore */ }
    };
    fetchStats();
    const interval = setInterval(fetchStats, 60_000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [user?.id, tgUser?.id, authPayload]);

  useEffect(() => {
    if (!forceInitialBottomRef.current || loading || messages.length === 0) return;
    scrollToBottom(false, 520, true);
    if (initialBottomSettleTimerRef.current) clearTimeout(initialBottomSettleTimerRef.current);
    initialBottomSettleTimerRef.current = setTimeout(() => {
      forceInitialBottomRef.current = false;
    }, 900);
  }, [messages.length, loading, scrollToBottom]);


  const loadOlderMessages = useCallback(async () => {
    if (loadingMoreRef.current || loadingMore || !hasMore || messages.length === 0) return;
    const auth = authPayload();
    if (!auth.session_token && !auth.tg_init_data) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    const oldestCreatedAt = messages[0].created_at;
    const viewport = scrollViewportRef.current;
    const prevScrollHeight = viewport?.scrollHeight ?? 0;
    const prevScrollTop = viewport?.scrollTop ?? 0;

    try {
      const { data } = await invokeGroupChat({
        body: { action: "get_messages", ...auth, limit: PAGE_SIZE, before: oldestCreatedAt },
      });
      if (data?.success) {
        const older: ChatMessage[] = data.messages || [];
        if (older.length === 0) {
          setHasMore(false);
        } else {
          setVisibleMessageCount((count) => count + older.length);
          setMessages((prev) => {
            const ids = new Set(prev.map((m) => m.id));
            return [...older.filter((m) => !ids.has(m.id)), ...prev];
          });
          if (older.length < PAGE_SIZE) setHasMore(false);
          requestAnimationFrame(() => {
            if (viewport) {
              const diff = viewport.scrollHeight - prevScrollHeight;
              viewport.scrollTop = prevScrollTop + diff;
            }
          });
        }
      }
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, messages, authPayload]);

  // Jump to a specific message when navigated with state.jumpTo (from media tab)
  const jumpTargetRef = useRef<string | null>(null);
  const jumpAttemptsRef = useRef(0);
  useEffect(() => {
    const target = (location.state as { jumpTo?: string } | null)?.jumpTo;
    if (target && jumpTargetRef.current !== target) {
      jumpTargetRef.current = target;
      jumpAttemptsRef.current = 0;
    }
  }, [location.state]);

  useEffect(() => {
    const target = jumpTargetRef.current;
    if (!target || loading) return;
    const found = messages.find((m) => m.id === target);
    if (found) {
      jumpTargetRef.current = null;
      navigate(location.pathname, { replace: true, state: {} });
      setTimeout(() => {
        const el = document.getElementById(`chat-msg-${target}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.classList.add("ring-2", "ring-inset", "ring-accent", "bg-accent/10");
          window.setTimeout(() => {
            el.classList.remove("ring-2", "ring-inset", "ring-accent", "bg-accent/10");
          }, 1800);
        }
      }, 100);
    } else if (hasMore && !loadingMore && jumpAttemptsRef.current < 20) {
      jumpAttemptsRef.current += 1;
      loadOlderMessages();
    } else if (!hasMore) {
      jumpTargetRef.current = null;
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [messages, loading, hasMore, loadingMore, loadOlderMessages, navigate, location.pathname]);

  // Jump to any message by id (used when clicking a reply quote in a bubble).
  // If the message isn't loaded yet, paginate older messages until found.
  const jumpToMessage = useCallback((id: string) => {
    if (!id) return;
    const el = document.getElementById(`chat-msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("chat-msg-flash");
      window.setTimeout(() => el.classList.remove("chat-msg-flash"), 1600);
      return;
    }
    jumpTargetRef.current = id;
    jumpAttemptsRef.current = 0;
    if (hasMore && !loadingMore) loadOlderMessages();
  }, [hasMore, loadingMore, loadOlderMessages]);

  useEffect(() => {
    if (!loading && messages.length > 0) writeCachedMessages(messages);
  }, [messages, loading]);

  const mergeFreshMessages = useCallback((fresh: ChatMessage[], { forceScroll = false }: { forceScroll?: boolean } = {}) => {
    if (!fresh.length) return;
    const filtered = fresh.filter((m) => !deletedIdsRef.current.has(m.id));
    if (!filtered.length) return;
    const shouldStickToBottom = forceScroll || (!manualScrollLockRef.current && isNearBottom());
    if (!shouldStickToBottom && document.visibilityState === "visible") {
      const existingIds = new Set(messagesRef.current.map((m) => m.id));
      const pendingIds = new Set(pendingFreshMessagesRef.current.map((m) => m.id));
      const unseen = filtered.filter((m) => !existingIds.has(m.id) && !pendingIds.has(m.id));
      if (unseen.length) pendingFreshMessagesRef.current = [...pendingFreshMessagesRef.current, ...unseen].slice(-60);
      return;
    }
    setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      let changed = false;
      let hasNew = false;
      const reactionsKey = (rs?: MessageReaction[]) =>
        (rs || []).map((r) => `${r.emoji}:${r.count}:${r.mine ? 1 : 0}`).join("|");
      for (const msg of filtered) {
        const existing = byId.get(msg.id);
        if (!existing) {
          changed = true;
          hasNew = true;
          byId.set(msg.id, msg);
        } else if (reactionsKey(existing.reactions) !== reactionsKey(msg.reactions)) {
          if (pendingReactionsRef.current.has(msg.id)) continue;
          changed = true;
          byId.set(msg.id, { ...existing, reactions: msg.reactions });
        }
      }
      if (!changed) return prev;
      const merged = Array.from(byId.values()).sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      markMessagesAsSeen(merged);
      if (hasNew) setVisibleMessageCount((count) => Math.min(merged.length, count + (merged.length - prev.length)));
      if (shouldStickToBottom && hasNew) requestAnimationFrame(() => scrollToBottom(true, 300, forceScroll));
      return merged;
    });
  }, [isNearBottom, scrollToBottom]);

  useEffect(() => {
    const root = getViewport();
    if (!root) return;
    scrollViewportRef.current = root;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const distanceFromBottom = root.scrollHeight - root.scrollTop - root.clientHeight;
        const nearBottom = distanceFromBottom < 180;
        setShowScrollDown(distanceFromBottom > 320);
        if (Date.now() - lastAutoScrollAtRef.current > 250 && !nearBottom) {
          manualScrollLockRef.current = true;
          cancelBottomScroll();
        } else if (nearBottom) {
          manualScrollLockRef.current = false;
          const pending = pendingFreshMessagesRef.current;
          if (pending.length) {
            pendingFreshMessagesRef.current = [];
            mergeFreshMessages(pending, { forceScroll: true });
          }
        }
        if (!initialHydrating && root.scrollTop < 80) loadOlderMessages();
      });
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      root.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [loadOlderMessages, getViewport, cancelBottomScroll, mergeFreshMessages, initialHydrating]);

  // Compteur de polls pour alterner entre fetch incrémental (since) et fetch complet
  // (refresh des réactions sur les messages récents).
  const pollTickRef = useRef(0);
  const fetchLatestMessages = useCallback(async ({ forceScroll = false }: { forceScroll?: boolean } = {}) => {
    if (document.visibilityState === "visible" && manualScrollLockRef.current && !forceScroll) return;
    const auth = authPayload();
    if (!auth.session_token && !auth.tg_init_data) return;
    const current = messagesRef.current;
    const lastCreatedAt = current.length ? current[current.length - 1].created_at : null;
    // Tous les 5 polls (~5s) ou si on force le scroll : fetch complet pour rafraîchir les réactions.
    // Sinon : fetch incrémental ultra léger via `since`.
    pollTickRef.current = (pollTickRef.current + 1) % 5;
    const useIncremental = !!lastCreatedAt && !forceScroll && pollTickRef.current !== 0;
    const body: Record<string, unknown> = { action: "get_messages", ...auth, limit: POLL_LIMIT };
    if (useIncremental) body.since = lastCreatedAt;
    const { data } = await invokeGroupChat({ body });
    if (data?.success) {
      setUserBanned(false);
      mergeFreshMessages(data.messages || [], { forceScroll });
      return;
    }
    if (data?.error?.includes("banni")) {
      setUserBanned(true);
      setMessages([]);
      writeCachedMessages([]);
    }
  }, [authPayload, mergeFreshMessages]);

  // Realtime postgres_changes désactivé pour raison de sécurité :
  // la table group_messages n'est plus publiée dans supabase_realtime afin
  // d'empêcher tout client (clé anon publique) de s'abonner et lire les
  // messages en direct. Le polling 5s + refresh sur focus prend le relais.

  useEffect(() => {
    if (!canChat || userBanned) return;
    const interval = setInterval(() => { fetchLatestMessages(); }, CHAT_POLL_INTERVAL);
    const onFocus = () => { if (isNearBottom()) fetchLatestMessages({ forceScroll: true }); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [canChat, userBanned, fetchLatestMessages, isNearBottom]);

  const handleLongPressStart = (msg: ChatMessage, e: React.TouchEvent | React.MouseEvent) => {
    if (!canChat) return;
    const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;
    longPressOriginRef.current = { x: clientX, y: clientY };
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null;
      if (navigator.vibrate) navigator.vibrate(30);
      contextMenuOpenedAtRef.current = Date.now();
      setContextMenu({ msgId: msg.id, x: clientX, y: clientY });
    }, 500);
  };

  const handleLongPressMove = (e: React.TouchEvent) => {
    if (!longPressTimer.current || !longPressOriginRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = Math.abs(t.clientX - longPressOriginRef.current.x);
    const dy = Math.abs(t.clientY - longPressOriginRef.current.y);
    if (dx > 10 || dy > 10) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleLongPressEnd = () => {
    longPressOriginRef.current = null;
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const closeContextMenu = () => {
    // Ignore le clic fantôme émis juste après l'appui long
    if (Date.now() - contextMenuOpenedAtRef.current < 350) return;
    setContextMenu(null);
  };


  const collectGroupIds = (messageId: string): string[] => {
    const target = messages.find((m) => m.id === messageId);
    if (!target?.media_group_id) return [messageId];
    const ids = messages.filter((m) => m.media_group_id === target.media_group_id).map((m) => m.id);
    return ids.length ? ids : [messageId];
  };

  const handleDeleteOwn = async (messageId: string) => {
    setContextMenu(null);
    const ids = collectGroupIds(messageId);
    ids.forEach((id) => deletedIdsRef.current.add(id));
    setMessages((prev) => prev.filter((m) => !ids.includes(m.id)));
    const realIds = ids.filter((id) => !id.startsWith("temp-"));
    if (realIds.length === 0) return;
    try {
      await Promise.all(realIds.map((id) =>
        invokeGroupChat({
          body: { action: "delete_own_message", ...authPayload(), message_id: id },
        })
      ));
    } catch (e) {
      console.warn("delete_own_message failed", e);
    }
  };

  const REACTION_EMOJIS = ["👍","❤️","🔥","😂","😮","😢","🙏","👏","🎉","💯","😍","🤔","😡","👀","🙌","💪"];

  // myDisplayName declared above

  const toggleReaction = useCallback(async (messageId: string, emoji: string) => {
    if (messageId.startsWith("temp-")) return;
    pendingReactionsRef.current.add(messageId);
    // Optimistic update
    setMessages((prev) => prev.map((m) => {
      if (m.id !== messageId) return m;
      const reactions = [...(m.reactions || [])];
      const idx = reactions.findIndex((r) => r.emoji === emoji);
      if (idx >= 0) {
        const r = reactions[idx];
        if (r.mine) {
          const newCount = r.count - 1;
          const newUsers = r.users.filter((u) => u !== myDisplayName);
          if (newCount <= 0) reactions.splice(idx, 1);
          else reactions[idx] = { ...r, count: newCount, users: newUsers, mine: false };
        } else {
          reactions[idx] = { ...r, count: r.count + 1, users: [...r.users, myDisplayName], mine: true };
        }
      } else {
        reactions.push({ emoji, count: 1, users: [myDisplayName], mine: true });
      }
      reactions.sort((a, b) => b.count - a.count);
      return { ...m, reactions };
    }));
    try {
      const { data, error } = await invokeGroupChat({
        body: { action: "toggle_reaction", ...authPayload(), message_id: messageId, emoji },
      });
      if (error || !data?.success) {
        console.warn("toggle_reaction failed", data?.error || error);
        return;
      }
      // Reconcile only if server state differs from optimistic state
      const serverReactions: MessageReaction[] = data.reactions || [];
      const key = (rs: MessageReaction[]) =>
        [...rs].sort((a, b) => a.emoji.localeCompare(b.emoji))
          .map((r) => `${r.emoji}:${r.count}:${r.mine ? 1 : 0}`).join("|");
      setMessages((prev) => prev.map((m) => {
        if (m.id !== messageId) return m;
        if (key(m.reactions || []) === key(serverReactions)) return m;
        return { ...m, reactions: serverReactions };
      }));
    } catch (e) {
      console.warn("toggle_reaction exception", e);
    } finally {
      // Release pending lock after a short grace period so the next poll uses server truth
      setTimeout(() => pendingReactionsRef.current.delete(messageId), 800);
    }
  }, [authPayload, myDisplayName]);



  const handleAdminDelete = async (messageId: string) => {
    setContextMenu(null);
    const token = localStorage.getItem("plugs_market_token");
    const prevSnapshot = messages;
    const ids = collectGroupIds(messageId);
    ids.forEach((id) => deletedIdsRef.current.add(id));
    setMessages((prev) => prev.filter((m) => !ids.includes(m.id)));
    try {
      const results = await Promise.all(ids.map((id) =>
        invokeGroupChat({
          body: { action: "delete_message", session_token: token, message_id: id },
        })
      ));
      const failed = results.find((r) => r.error || !r.data?.success);
      if (failed) {
        ids.forEach((id) => deletedIdsRef.current.delete(id));
        setMessages(prevSnapshot);
        alert(failed.data?.error || "Erreur lors de la suppression du message");
      }
    } catch (e) {
      console.warn("admin delete_message failed", e);
      ids.forEach((id) => deletedIdsRef.current.delete(id));
      setMessages(prevSnapshot);
    }
  };

  const handleAdminBanToggle = async (msg: ChatMessage) => {
    setContextMenu(null);
    const token = localStorage.getItem("plugs_market_token");
    const isBanned = bannedTargets.has(msg.user_id);

    const tgMatch = typeof msg.user_id === "string" && msg.user_id.startsWith("tg:")
      ? msg.user_id.slice(3)
      : null;

    if (isBanned) {
      const payload: Record<string, unknown> = {
        action: "unban_user",
        session_token: token,
        username: msg.username,
      };
      if (tgMatch && /^\d+$/.test(tgMatch)) payload.telegram_chat_id = Number(tgMatch);
      const { data, error } = await invokeGroupChat({ body: payload });
      if (error || !data?.success) {
        alert(data?.error || "Erreur lors du débannissement");
        return;
      }
      setBannedTargets((prev) => { const n = new Set(prev); n.delete(msg.user_id); return n; });
      alert(`${msg.username} a été débanni du tchat.`);
      return;
    }

    const reason = prompt("Raison du bannissement (optionnel) :");
    if (reason === null) return;
    const payload: Record<string, unknown> = {
      action: "ban_user",
      session_token: token,
      username: msg.username,
      reason: reason || "",
    };
    if (tgMatch && /^\d+$/.test(tgMatch)) payload.telegram_chat_id = Number(tgMatch);

    const { data, error } = await invokeGroupChat({ body: payload });
    if (error || !data?.success) {
      alert(data?.error || "Erreur lors du bannissement");
      return;
    }
    setBannedTargets((prev) => { const n = new Set(prev); n.add(msg.user_id); return n; });
    alert(`${msg.username} a été banni du tchat.`);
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

    setMessages((prev) => prev.map((m) => m.id === editingMsg.id ? { ...m, content: text } : m));
    setEditingMsg(null);
    setEditInput("");

    if (editingMsg.id.startsWith("temp-")) return;
    try {
      const { data } = await invokeGroupChat({
        body: { action: "edit_message", ...authPayload(), message_id: editingMsg.id, content: text },
      });
      if (!data?.success) {
        setMessages((prev) => prev.map((m) => m.id === editingMsg.id ? { ...m, content: editingMsg.content } : m));
      }
    } catch (e) {
      console.warn("edit_message failed", e);
      setMessages((prev) => prev.map((m) => m.id === editingMsg.id ? { ...m, content: editingMsg.content } : m));
    }
  };

  const isAdmin = !!user && (user.grade === "Admin" || (Array.isArray((user as any).grades) && (user as any).grades.includes("Admin")));
  const ALLOWED_VIDEO = ["video/mp4", "video/webm", "video/quicktime"];

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    const allowedImg = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const remaining = 9 - imageFiles.length;
    if (remaining <= 0) { alert("Maximum 9 fichiers par envoi."); return; }

    // Détection vidéo : seuls les admins peuvent envoyer une vidéo, max 50 Mo, et seule (pas de mix)
    const videoFile = files.find((f) => ALLOWED_VIDEO.includes(f.type));
    if (videoFile) {
      if (!isAdmin) { alert("Seuls les administrateurs peuvent envoyer des vidéos."); return; }
      if (imageFiles.length > 0) { alert("Envoyez la vidéo seule (sans autres fichiers)."); return; }
      if (videoFile.size > 50 * 1024 * 1024) { alert(`Vidéo trop volumineuse (max 50 Mo) : ${videoFile.name}`); return; }
      const preview = URL.createObjectURL(videoFile);
      const posterFile = await createVideoPosterFile(preview);
      const posterPreview = posterFile ? URL.createObjectURL(posterFile) : null;
      setImageFiles([{ file: videoFile, preview, kind: "video", posterFile, posterPreview }]);
      // Précharge la signed URL en arrière-plan pour gagner un aller-retour au moment de l'envoi.
      const token = localStorage.getItem("plugs_market_token");
      const auth = token ? { session_token: token } : (tgInitData ? { tg_init_data: tgInitData } : {});
      void prewarmUpload(videoFile, auth).catch(() => { /* sera retenté à l'envoi */ });
      return;
    }

    const accepted: File[] = [];
    for (const file of files.slice(0, remaining)) {
      if (!allowedImg.includes(file.type)) { alert(`Format non supporté: ${file.name}`); continue; }
      if (file.size > 30 * 1024 * 1024) { alert(`Image trop volumineuse (max 30 Mo): ${file.name}`); continue; }
      accepted.push(file);
    }
    if (accepted.length === 0) return;

    // Compression côté client (resize ≤1600px + WebP) → réduit fortement les coûts Cloud
    const compressed = await Promise.all(accepted.map((f) => compressImage(f)));
    const toAdd = compressed.map((file) => ({ file, preview: URL.createObjectURL(file), kind: "image" as const }));
    setImageFiles((prev) => [...prev, ...toAdd]);
    // Précharge les signed URLs immédiatement pour que "Envoyer" soit instantané.
    const token = localStorage.getItem("plugs_market_token");
    const auth = token ? { session_token: token } : (tgInitData ? { tg_init_data: tgInitData } : {});
    for (const item of toAdd) void prewarmUpload(item.file, auth).catch(() => {});
    if (files.length > remaining) alert(`Seules ${remaining} fichier(s) ont été ajoutés (maximum 9).`);
  };

  const removeImageAt = (idx: number) => {
    setImageFiles((prev) => {
      const item = prev[idx];
      if (item) {
        URL.revokeObjectURL(item.preview);
        if (item.posterPreview) URL.revokeObjectURL(item.posterPreview);
      }
      return prev.filter((_, i) => i !== idx);
    });
  };

  const clearImage = () => {
    setImageFiles((prev) => { prev.forEach((p) => { URL.revokeObjectURL(p.preview); if (p.posterPreview) URL.revokeObjectURL(p.posterPreview); }); return []; });
  };

  const appendAuthForm = (fd: FormData) => {
    const token = localStorage.getItem("plugs_market_token");
    if (token) fd.append("session_token", token);
    else if (tgInitData) fd.append("tg_init_data", tgInitData);
  };

  const handleSendImage = async () => {
    if (!canChat || imageFiles.length === 0 || uploadingImage) return;
    setUploadingImage(true);

    const tempGroupId = imageFiles.length > 1 ? `temp-grp-${Date.now()}` : null;
    const baseTs = Date.now();
    const filesToUpload = imageFiles.slice();
    const hasVideo = filesToUpload.some((f) => f.kind === "video");
    const optimistic: ChatMessage[] = filesToUpload.map((item, idx) => ({
      id: `temp-img-${baseTs}-${idx}`,
      user_id: myClientId || "",
      username: myDisplayName,
      content: item.preview,
      message_type: item.kind === "video" ? "video" : "image",
      created_at: new Date(baseTs + idx).toISOString(),
      avatar_url: myAvatarUrl,
      media_group_id: hasVideo ? null : tempGroupId,
      poster_url: item.posterPreview || null,
      uploading: true,
      uploadProgress: 0,
    }));
    const optimisticIds = new Set(optimistic.map((o) => o.id));
    setMessages((prev) => [...prev, ...optimistic]);
    const previewsToRevoke = filesToUpload.flatMap((p) => [p.preview, p.posterPreview].filter(Boolean) as string[]);
    setImageFiles([]);
    scrollToBottom(true, 700, true);

    const authBody: Record<string, string> = {};
    const token = localStorage.getItem("plugs_market_token");
    if (token) authBody.session_token = token;
    else if (tgInitData) authBody.tg_init_data = tgInitData;

    try {
      // 1) Récupère (ou réutilise depuis la précharge) les signed upload URLs.
      const uploads = await Promise.all(
        filesToUpload.map((f) => prewarmUpload(f.file, authBody)),
      );

      // 2) Upload direct client → bucket via le manager global.
      //    Les XHR vivent au niveau module, donc ils survivent au changement de
      //    route, au basculement d'onglet et à la mise en arrière-plan.
      await Promise.all(uploads.map((u, idx) => {
        const optId = optimistic[idx].id;
        const item = filesToUpload[idx];
        return uploadFile(item.file, u, (p) => {
          setMessages((prev) => prev.map((m) => (m.id === optId ? { ...m, uploadProgress: p } : m)));
        }).then(() => item.posterFile ? uploadVideoPoster(item.posterFile, u).catch(() => {}) : undefined);
      }));

      // 3) Confirmer (chiffrement + insertion DB) en envoyant uniquement les paths.
      const data = await commitUploads(uploads.map((u) => u.path), authBody);
      if (data?.success && Array.isArray(data.messages)) {
        const enriched: ChatMessage[] = (data.messages as ChatMessage[]).map((m) => ({ ...m, avatar_url: m.avatar_url ?? myAvatarUrl }));
        setMessages((prev) => [...prev.filter((m) => !optimisticIds.has(m.id)), ...enriched]);
      } else {
        setMessages((prev) => prev.filter((m) => !optimisticIds.has(m.id)));
      }
    } catch (err) {
      console.warn("send image failed", err);
      setMessages((prev) => prev.filter((m) => !optimisticIds.has(m.id)));
    } finally {
      previewsToRevoke.forEach((u) => URL.revokeObjectURL(u));
      setUploadingImage(false);
    }
  };


  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm" });
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mediaRecorder.onstop = () => { stream.getTracks().forEach((t) => t.stop()); };

      mediaRecorder.start();
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
      setRecordingTime(0);
      recordingTimerRef.current = setInterval(() => setRecordingTime((t) => t + 1), 1000);
    } catch {
      alert("Impossible d'accéder au microphone.");
    }
  };

  const cancelRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.onstop = () => {
        mediaRecorderRef.current?.stream.getTracks().forEach((t) => t.stop());
      };
      mediaRecorderRef.current.stop();
    }
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    setIsRecording(false);
    setRecordingTime(0);
    chunksRef.current = [];
  };

  const stopAndSendRecording = async () => {
    if (!mediaRecorderRef.current || !canChat) return;
    const recorder = mediaRecorderRef.current;

    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);

    const blob = await new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(chunksRef.current, { type: "audio/webm" }));
      };
      recorder.stop();
    });

    setIsRecording(false);
    setRecordingTime(0);

    if (blob.size < 1000) return;

    setUploadingImage(true);

    const optimistic: ChatMessage = {
      id: "temp-voice-" + Date.now(), user_id: myClientId || "", username: myDisplayName,
      content: "", message_type: "voice", created_at: new Date().toISOString(),
      avatar_url: myAvatarUrl,
    };
    setMessages((prev) => [...prev, optimistic]);
    scrollToBottom(true, 700, true);

    try {
      const token = localStorage.getItem("plugs_market_token");
      const data = await uploadChatMedia({
        sessionToken: token,
        tgInitData: token ? null : tgInitData,
        voice: blob,
      });
      if (data?.success) {
        setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...data.message, avatar_url: data.message.avatar_url ?? myAvatarUrl } : m)));
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      }
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
    }
    setUploadingImage(false);
  };

  const handleSendMedia = async (mediaType: "sticker" | "gif", url: string) => {
    if (!canChat) { setShowAuth(true); return; }
    const optimistic: ChatMessage = {
      id: `temp-${mediaType}-` + Date.now(), user_id: myClientId || "", username: myDisplayName,
      content: url, message_type: mediaType, created_at: new Date().toISOString(),
      avatar_url: myAvatarUrl,
      reply_to_id: replyTo?.id || null,
      reply_to_username: replyTo?.username || null,
      reply_to_content: replyTo?.content || null,
    };
    setMessages((prev) => [...prev, optimistic]);
    const currentReply = replyTo;
    setReplyTo(null);
    setPickerOpen(false);
    scrollToBottom(true, 700, true);

    const { data } = await invokeGroupChat({
      body: { action: "send_media", ...authPayload(), media_type: mediaType, url, reply_to_id: currentReply?.id || undefined },
    });
    if (data?.success) {
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...data.message, avatar_url: data.message.avatar_url ?? myAvatarUrl } : m)));
    } else {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      if (data?.error) alert(data.error);
    }
  };

  const handleSend = async () => {
    if (!canChat) { setShowAuth(true); return; }
    if (imageFiles.length > 0) { await handleSendImage(); return; }
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "42px";
    }

    const optimistic: ChatMessage = {
      id: "temp-" + Date.now(), user_id: myClientId || "", username: myDisplayName,
      content: text, message_type: "text", created_at: new Date().toISOString(),
      reply_to_id: replyTo?.id || null,
      reply_to_username: replyTo?.username || null,
      reply_to_content: replyTo?.content || null,
      avatar_url: myAvatarUrl,
    };
    setMessages((prev) => [...prev, optimistic]);
    scrollToBottom(true, 700, true);

    const currentReply = replyTo;
    setReplyTo(null);

    try {
      const { data, error } = await invokeGroupChat({
        body: { action: "send_message", ...authPayload(), content: text, reply_to_id: currentReply?.id || undefined },
      });

      if (data?.success) {
        setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...data.message, avatar_url: data.message.avatar_url ?? myAvatarUrl } : m)));
      } else {
        const errorMessage = data?.error || error?.message || "";
        if (errorMessage.includes("banni")) {
          setUserBanned(true);
          setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
        } else if (errorMessage.includes("fermé")) {
          setChatEnabled(false);
          setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
        } else {
          setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, uploading: true } : m)));
        }
      }
    } catch {
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, uploading: true } : m)));
    } finally {
      setSending(false);
    }
  };


  // === Mentions @ ===
  const participants = useMemo(() => {
    const seen = new Map<string, { username: string; avatar: string | null; isTelegram: boolean }>();
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      const raw = (m.username || "").replace(/^@/, "").trim();
      if (!raw) continue;
      const isTg = /^tg\d+$/i.test(raw);
      const display = displayUsername(m.username);
      if (display === "Utilisateur Telegram") continue;
      const key = display.toLowerCase();
      if (!seen.has(key)) seen.set(key, { username: display, avatar: m.avatar_url || null, isTelegram: isTg });
    }
    return Array.from(seen.values());
  }, [messages]);

  const mentionSuggestions = useMemo(() => {
    if (!mentionState) return [];
    const q = mentionState.query.toLowerCase();
    const filtered = q
      ? participants.filter((p) => p.username.toLowerCase().includes(q))
      : participants;
    return filtered.slice(0, 6);
  }, [mentionState, participants]);

  const updateMentionFromCaret = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const m = before.match(/(^|\s)@([\p{L}\p{N}_]{0,30})$/u);
    if (m) {
      setMentionState({ query: m[2], start: caret - m[2].length - 1 });
      setMentionIdx(0);
    } else if (mentionState) {
      setMentionState(null);
    }
  };

  const insertMention = (username: string) => {
    if (!mentionState) return;
    const ta = textareaRef.current;
    const caret = ta?.selectionStart ?? input.length;
    const newVal = (input.slice(0, mentionState.start) + "@" + username + " " + input.slice(caret)).slice(0, 2000);
    setInput(newVal);
    setMentionState(null);
    requestAnimationFrame(() => {
      const pos = mentionState.start + username.length + 2;
      ta?.focus();
      try { ta?.setSelectionRange(pos, pos); } catch { /* ignore */ }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (mentionState && mentionSuggestions.length > 0) {
      if (e.key === "ArrowDown") { e.preventDefault(); setMentionIdx((i) => (i + 1) % mentionSuggestions.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setMentionIdx((i) => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(mentionSuggestions[mentionIdx].username); return; }
      if (e.key === "Escape") { e.preventDefault(); setMentionState(null); return; }
    }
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

  const fmtRecTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;

  const groupedMessages = useMemo(() => {
    const groups: { date: string; items: typeof renderedMessages }[] = [];
    renderedMessages.forEach((item) => {
      const { msg } = item;
      const dateKey = new Date(msg.created_at).toDateString();
      const last = groups[groups.length - 1];
      if (last && last.date === dateKey) { last.items.push(item); }
      else { groups.push({ date: dateKey, items: [item] }); }
    });
    return groups;
  }, [renderedMessages]);

  useEffect(() => {
    const prev = document.body.style.paddingBottom;
    document.body.style.paddingBottom = "0px";
    return () => { document.body.style.paddingBottom = prev; };
  }, []);

  if (userBanned) {
    return (
      <div className="fixed inset-0 flex flex-col bg-background">
        <div className="flex items-center gap-3 px-4 pb-3 app-safe-top-fixed bg-card/80 backdrop-blur-xl border-b border-border/50 z-10">
          <Button variant="ghost" size="icon" onClick={() => navigate("/")} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-lg font-bold neon-text truncate">Tchat Groupe</h1>
            <p className="text-xs text-destructive flex items-center gap-1">
              <Shield size={10} /> Accès bloqué
            </p>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center px-6 text-center">
          <div className="max-w-sm space-y-4">
            <div className="h-14 w-14 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto border border-destructive/30">
              <Shield size={28} />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-foreground">Accès au tchat refusé</h2>
              <p className="text-sm text-muted-foreground mt-2">Votre accès au tchat groupe a été suspendu.</p>
            </div>
            <Button onClick={() => navigate("/")} className="rounded-full">
              Retour à l’accueil
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const chatStatsLine = (() => {
    const total = chatStats.total || participants.length;
    const online = chatStats.online || 0;
    return { total, online };
  })();

  const membersLogoButton = (size: string) => (
    <button
      type="button"
      onClick={() => navigate("/chat/members")}
      aria-label="Voir les membres du tchat"
      className={`${size} rounded-full bg-primary/20 flex items-center justify-center overflow-hidden ring-1 ring-primary/30 hover:ring-primary/60 transition-all active:scale-95 shrink-0`}
    >
      {siteIcon ? (
        <img src={siteIcon} alt="Logo" className="h-full w-full object-cover" />
      ) : (
        <span className="text-sm font-bold text-primary">{messages.length}</span>
      )}
    </button>
  );

  return (
    <div className="fixed inset-0 flex w-full max-w-[100dvw] min-w-0 flex-col overflow-hidden bg-background">
      {/* Header */}
      {isTelegram ? (
        /* Mini App Telegram : titre + slogan + logo remontent dans la bande
           des boutons natifs (retour à gauche, actions à droite). */
        <div
          className="bg-card border-b border-border/50 z-10 flex items-center gap-2"
          style={{
            height: "var(--tg-inset-top, 88px)",
            paddingTop: "var(--tg-safe-top, 0px)",
            paddingLeft: 110,
            paddingRight: 96,
          }}
        >
          <div className="flex-1 min-w-0 flex items-baseline gap-2">
            <h1 className="font-display text-base font-bold neon-text truncate ml-3">Tchat Groupe</h1>
            <p className="text-[10px] text-muted-foreground truncate inline-flex items-center gap-1">
              <Users size={10} className="text-primary shrink-0" />
              {chatStatsLine.total}
              <Circle size={6} className="text-primary fill-primary shrink-0" />
              {chatStatsLine.online} online
            </p>
          </div>
          {membersLogoButton("h-8 w-8")}
        </div>
      ) : (
        <div className="flex items-center gap-3 px-4 pb-3 app-safe-top-fixed bg-card border-b border-border/50 z-10">
          <Button variant="ghost" size="icon" onClick={() => navigate("/")} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-lg font-bold neon-text truncate">Tchat Groupe</h1>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <span className="truncate inline-flex items-center gap-1.5">
                <Users size={12} className="text-primary" />
                {chatStatsLine.total} membre{chatStatsLine.total > 1 ? "s" : ""}
                <span className="opacity-60">-</span>
                <Circle size={8} className="text-primary fill-primary" />
                {chatStatsLine.online} online
              </span>
            </p>
          </div>
          {membersLogoButton("h-9 w-9")}
        </div>
      )}

      {/* Messages area */}
      <div
        ref={scrollViewportRef}
        onWheel={() => { if (!isNearBottom()) { manualScrollLockRef.current = true; cancelBottomScroll(); } }}
        onTouchStart={(e) => { lastTouchYRef.current = e.touches[0]?.clientY ?? null; }}
        onTouchMove={(e) => {
          const y = e.touches[0]?.clientY ?? null;
          const prev = lastTouchYRef.current;
          lastTouchYRef.current = y;
          if (prev != null && y != null && y > prev && !isNearBottom()) {
            manualScrollLockRef.current = true;
            cancelBottomScroll();
          }
        }}
        onTouchEnd={() => { lastTouchYRef.current = null; }}
        className="flex-1 min-h-0 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain px-3 [overflow-anchor:none] [transform:translate3d(0,0,0)] [-webkit-overflow-scrolling:touch]"
      >
        <div className="mx-auto w-full max-w-2xl min-w-0 overflow-x-hidden py-4 space-y-1">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-muted-foreground">
              <Loader2 className="animate-spin text-primary" size={32} />
              <p className="text-xs">Chargement du tchat...</p>
            </div>
          ) : !canChat ? (
            <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center">
              <div className="relative mb-6">
                <div className="absolute inset-0 bg-primary/20 blur-2xl rounded-full" />
                <div className="relative h-20 w-20 rounded-2xl bg-gradient-to-br from-primary/20 to-accent/20 border border-primary/30 flex items-center justify-center backdrop-blur-xl">
                  <Shield size={40} className="text-primary" />
                </div>
              </div>
              <h2 className="font-display text-2xl text-primary mb-2">Tchat chiffré</h2>
              <p className="text-sm text-muted-foreground max-w-xs">
                Connectez-vous pour rejoindre la conversation et voir les messages du groupe.
              </p>
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground">
              <Shield size={48} className="mx-auto mb-4 text-primary/40" />
              <p className="font-display text-lg">Tchat chiffré</p>
              <p className="text-sm mt-1">Soyez le premier à envoyer un message !</p>
            </div>
          ) : (
            <>
              {(initialHydrating || loadingMore) && (
                <div className="sticky top-2 z-10 flex justify-center py-2">
                  <div className="flex items-center gap-2 rounded-full border border-border/50 bg-card px-3 py-1.5 text-[11px] text-muted-foreground shadow-lg">
                    <Loader2 size={13} className="animate-spin text-primary" />
                    {initialHydrating ? "Chargement des anciens messages..." : "Chargement..."}
                  </div>
                </div>
              )}
              {groupedMessages.map((group) => (
                <div key={group.date} className="w-full max-w-full min-w-0 overflow-x-hidden">
                <div className="flex justify-center my-3">
                  <span className="text-[11px] text-muted-foreground bg-card px-3 py-1 rounded-full border border-border/30">
                    {formatDateSeparator(group.items[0].msg.created_at)}
                  </span>
                </div>
                {group.items.map(({ msg, shownName, initial, isMe, highlightMe, isReplyToMe }, i) => {
                  // Regroupement des messages images partageant un media_group_id
                  const prevMsg = i > 0 ? group.items[i - 1].msg : null;
                  if (msg.media_group_id && prevMsg && prevMsg.media_group_id === msg.media_group_id) {
                    return null; // déjà rendu dans le premier message du groupe
                  }
                  let mediaGroup: ChatMessage[] | null = null;
                  let lastIndexInGroup = i;
                  if (msg.media_group_id && msg.message_type === "image") {
                    mediaGroup = [msg];
                    for (let j = i + 1; j < group.items.length; j++) {
                      const next = group.items[j].msg;
                      if (next.media_group_id === msg.media_group_id && next.message_type === "image") {
                        mediaGroup.push(next);
                        lastIndexInGroup = j;
                      } else break;
                    }
                    if (mediaGroup.length < 2) mediaGroup = null;
                  }
                  const nextMsg = lastIndexInGroup < group.items.length - 1 ? group.items[lastIndexInGroup + 1].msg : null;
                  const showUsername = !isMe && (!prevMsg || prevMsg.user_id !== msg.user_id);
                  const showAvatar = !nextMsg || nextMsg.user_id !== msg.user_id;

                  const Avatar = (
                    <div className="shrink-0 w-7 h-7 sm:w-8 sm:h-8 self-end mb-0.5">
                      {showAvatar ? (
                        (() => {
                          const avatarSafe = safeHttpUrl(msg.avatar_url);
                          return avatarSafe ? (
                            <img
                              src={avatarSafe}
                              alt={shownName}
                              className="w-full h-full rounded-full object-cover border border-border/40"
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                            />
                          ) : (
                            <div className={`w-full h-full rounded-full flex items-center justify-center text-[11px] font-semibold border ${
                              isMe ? "bg-primary/30 text-primary-foreground border-primary/40" : "bg-primary/20 text-primary border-primary/30"
                            }`}>
                              {initial}
                            </div>
                          );
                        })()
                      ) : null}
                    </div>
                  );

                  const isMedia = msg.message_type === "sticker" || msg.message_type === "gif" || msg.message_type === "video";

                  return (
                    <div key={msg.id} id={`chat-msg-${msg.id}`} className={`flex items-end gap-1.5 w-full max-w-full min-w-0 overflow-x-hidden mb-1 px-1 rounded-2xl [contain:layout_paint_style] ${isMe ? "justify-end" : "justify-start"}`}>
                      {!isMe && Avatar}
                      <div
                        className={`box-border min-w-0 max-w-[78%] sm:max-w-[70%] overflow-hidden relative select-none ${
                          isMedia
                            ? "bg-transparent p-0"
                            : isMe
                              ? "bg-primary/90 text-primary-foreground rounded-2xl rounded-br-md px-3 py-2"
                              : highlightMe
                                ? "bg-accent/20 border-l-4 border-accent rounded-2xl rounded-bl-md px-3 py-2 ring-1 ring-accent/50 shadow-[0_0_18px_-6px_hsl(var(--accent))]"
                                : "bg-card border border-border/50 rounded-2xl rounded-bl-md px-3 py-2"
                        } ${isMe && contextMenu?.msgId === msg.id ? "ring-2 ring-primary/50 rounded-2xl" : ""}`}
                        onTouchStart={(e) => handleLongPressStart(msg, e)}
                        onTouchMove={handleLongPressMove}
                        onTouchEnd={handleLongPressEnd}
                        onTouchCancel={handleLongPressEnd}
                        onContextMenu={(e) => {
                          if (canChat) {
                            e.preventDefault();
                            contextMenuOpenedAtRef.current = Date.now();
                            setContextMenu({ msgId: msg.id, x: e.clientX, y: e.clientY });
                          }
                        }}

                      >
                        {highlightMe && !isMedia && (
                          <p className="text-[9px] font-bold uppercase tracking-wider text-accent mb-1 flex items-center gap-1">
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                            {isReplyToMe ? "Réponse à toi" : "Tu es mentionné"}
                          </p>
                        )}
                        {showUsername && (() => {
                          const admin = !!msg.is_admin || isAdminName(msg.username);
                          const nameColor = admin ? ADMIN_NAME_COLOR : colorForName(msg.username);
                          return (
                            <p
                              className={`text-[11px] font-semibold mb-0.5 truncate ${isMedia ? "px-1" : ""} ${admin ? "font-bold" : ""}`}
                              style={{ color: nameColor, textShadow: admin ? "0 0 6px hsl(0 85% 50% / 0.35)" : undefined }}
                            >
                              {shownName}{admin ? " 🛡️" : ""}
                            </p>
                          );
                        })()}
                        {msg.reply_to_id && !isMedia && (() => {
                          const replyContent = msg.reply_to_content || "";
                          const replyIsImage = /^https?:\/\/.+\.(jpe?g|png|webp|gif)(\?|$)/i.test(replyContent);
                          const replyIsLink = /^https?:\/\//i.test(replyContent);
                          const replyThumb = replyIsImage ? safeHttpUrl(replyContent) : null;
                          const accent = isMe ? "border-primary-foreground/80" : "border-primary";
                          const bg = isMe ? "bg-white/10 hover:bg-white/15" : "bg-primary/10 hover:bg-primary/15";
                          const authorColor = isMe ? "text-primary-foreground" : "text-primary";
                          const previewColor = isMe ? "text-primary-foreground/80" : "text-foreground/80";
                          return (
                            <button
                              type="button"
                              onTouchStart={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (msg.reply_to_id) jumpToMessage(msg.reply_to_id);
                              }}
                              className={`mb-1.5 w-full max-w-full min-w-0 flex items-stretch gap-2 overflow-hidden rounded-lg border-l-[3px] ${accent} ${bg} pl-2 pr-2 py-1 text-left transition-colors active:scale-[0.99]`}
                            >
                              {replyThumb && (
                                <img src={replyThumb} alt="" loading="lazy" referrerPolicy="no-referrer"
                                  className="h-8 w-8 rounded-sm object-cover shrink-0 border border-border/40" />
                              )}
                              <div className="min-w-0 flex-1">
                                {(() => {
                                  const replyAdmin = isAdminName(msg.reply_to_username);
                                  const replyNameColor = isMe
                                    ? undefined
                                    : (replyAdmin ? ADMIN_NAME_COLOR : colorForName(msg.reply_to_username));
                                  return (
                                    <p
                                      className={`min-w-0 text-[10.5px] font-semibold truncate ${isMe ? authorColor : ""} ${replyAdmin ? "font-bold" : ""}`}
                                      style={replyNameColor ? { color: replyNameColor } : undefined}
                                    >
                                      {displayUsername(msg.reply_to_username)}{replyAdmin ? " 🛡️" : ""}
                                    </p>
                                  );
                                })()}
                                <p className={`min-w-0 max-w-full overflow-hidden text-[11px] whitespace-nowrap text-ellipsis ${previewColor}`}>
                                  {replyIsImage ? "📷 Photo" : replyIsLink ? "📎 Fichier" : replyContent}
                                </p>
                              </div>
                            </button>
                          );
                        })()}
                        {(() => {
                          const mediaSafe = (msg.message_type === "image" || msg.message_type === "sticker" || msg.message_type === "gif")
                            ? mediaDisplaySrc(msg.content, msg.uploading)
                            : null;
                          if (msg.message_type === "image") {
                            if (mediaGroup) {
                              const items = mediaGroup
                                .map((mm) => ({ url: mediaDisplaySrc(mm.content, mm.uploading), uploading: !!mm.uploading, progress: mm.uploadProgress ?? 0 }))
                                .filter((it) => !!it.url) as { url: string; uploading: boolean; progress: number }[];
                              const cols = items.length === 2 || items.length === 4 ? 2 : 3;
                              return (
                                <div className={`grid gap-1 ${cols === 2 ? "grid-cols-2" : "grid-cols-3"}`} style={{ maxWidth: 260 }}>
                                  {items.map((it, idx) => (
                                    <button key={idx} type="button" onTouchStart={(e) => e.stopPropagation()} onClick={(e) => {
                                      e.stopPropagation();
                                      if (it.uploading) return;
                                      setLightboxGroup(items.map((x) => x.url));
                                      setLightboxIndex(idx);
                                      setLightboxUrl(it.url);
                                    }}
                                    className="relative aspect-square overflow-hidden rounded-md bg-card/60">
                                      <img src={it.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={`h-full w-full object-cover ${it.uploading ? "opacity-70" : ""}`} />
                                      {it.uploading && <UploadProgressRing progress={it.progress} size={38} />}
                                    </button>
                                  ))}
                                </div>
                              );
                            }
                            if (!mediaSafe) return <p className="text-xs text-muted-foreground italic">Image invalide</p>;
                            return (
                              <button
                                type="button"
                                className="relative inline-block max-w-full overflow-hidden rounded-lg text-left active:scale-[0.99] transition-transform"
                                onTouchStart={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (msg.uploading) return;
                                  setLightboxGroup([mediaSafe]);
                                  setLightboxIndex(0);
                                  setLightboxUrl(mediaSafe);
                                }}
                              >
                                <img src={mediaSafe} alt="Image partagée"
                                  className={`block rounded-lg max-w-full max-h-60 object-cover cursor-pointer ${msg.uploading ? "opacity-70" : ""}`} loading="lazy" decoding="async" referrerPolicy="no-referrer"
                                  onLoad={() => { if (forceInitialBottomRef.current && !manualScrollLockRef.current) scrollToBottom(false, 300); }} />
                                {msg.uploading && <UploadProgressRing progress={msg.uploadProgress ?? 0} size={48} />}
                              </button>
                            );
                          }
                          if (msg.message_type === "sticker") {
                            if (!mediaSafe) return <p className="text-xs text-muted-foreground italic">Sticker invalide</p>;
                            return (
                              <img src={mediaSafe} alt="Sticker" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                                className="max-w-[180px] max-h-[180px] object-contain drop-shadow-lg"
                                onLoad={() => { if (forceInitialBottomRef.current && !manualScrollLockRef.current) scrollToBottom(false, 300); }} />
                            );
                          }
                          if (msg.message_type === "gif") {
                            if (!mediaSafe) return <p className="text-xs text-muted-foreground italic">GIF invalide</p>;
                            return (
                              <img src={mediaSafe} alt="GIF" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                                className="rounded-lg max-w-[220px] max-h-[220px] object-contain cursor-pointer"
                                onLoad={() => { if (forceInitialBottomRef.current && !manualScrollLockRef.current) scrollToBottom(false, 300); }}
                                onTouchStart={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxGroup([mediaSafe]);
                                  setLightboxIndex(0);
                                  setLightboxUrl(mediaSafe);
                                }} />
                            );
                          }
                          if (msg.message_type === "video") {
                            const videoSafe = msg.uploading && typeof msg.content === "string" && msg.content.startsWith("blob:")
                              ? msg.content
                              : safeHttpUrl(msg.content);
                            if (!videoSafe) return <p className="text-xs text-muted-foreground italic">Vidéo invalide</p>;
                            if (msg.uploading) {
                              return (
                                <div
                                  className="relative inline-block max-w-full overflow-hidden rounded-lg bg-black/40"
                                  onTouchStart={(e) => handleLongPressStart(msg, e)}
                                  onTouchMove={handleLongPressMove}
                                  onTouchEnd={handleLongPressEnd}
                                  onTouchCancel={handleLongPressEnd}

                                >
                                  {msg.poster_url ? (
                                    <img src={msg.poster_url} alt="Aperçu vidéo" className="block max-w-full max-h-60 object-cover opacity-70" />
                                  ) : (
                                    <video src={videoSafe} muted playsInline preload="metadata" className="block max-w-full max-h-60 object-cover opacity-70" />
                                  )}
                                  <UploadProgressRing progress={msg.uploadProgress ?? 0} size={48} />
                                </div>
                              );
                            }
                            return (
                              <ChatVideoPlayer
                                src={videoSafe}
                                poster={msg.poster_url || undefined}
                              />
                            );
                          }
                          if (msg.message_type === "voice") {
                            const voiceSafe = safeHttpUrl(msg.content);
                            return voiceSafe ? <VoicePlayer src={voiceSafe} isMe={isMe} /> : <p className="text-xs text-muted-foreground italic">Audio invalide</p>;
                          }
                          return (
                            <p className="block w-full max-w-full min-w-0 overflow-hidden text-sm leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] [word-break:break-word]">{renderMessageContent(msg.content, isMe)}</p>
                          );
                        })()}
                        <p className={`text-[10px] mt-1 ${isMedia ? "px-1 text-muted-foreground" : "text-right"} ${!isMedia && isMe ? "text-primary-foreground/60" : !isMedia ? "text-muted-foreground" : ""}`}>
                          {formatTime(msg.created_at)}
                        </p>
                        {msg.reactions && msg.reactions.length > 0 && (
                          <div className={`flex flex-wrap gap-1 mt-1 ${isMedia ? "px-1" : ""}`}>
                            {msg.reactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onTouchStart={(e) => {
                                  e.stopPropagation();
                                  if (reactionLongPressTimer.current) clearTimeout(reactionLongPressTimer.current);
                                  reactionLongPressTimer.current = setTimeout(() => {
                                    setReactionListFor({ msgId: msg.id, emoji: r.emoji });
                                    reactionLongPressTimer.current = null;
                                  }, 450);
                                }}
                                onTouchEnd={(e) => {
                                  e.stopPropagation();
                                  if (reactionLongPressTimer.current) {
                                    clearTimeout(reactionLongPressTimer.current);
                                    reactionLongPressTimer.current = null;
                                    if (canChat) toggleReaction(msg.id, r.emoji);
                                  }
                                }}
                                onTouchCancel={() => {
                                  if (reactionLongPressTimer.current) {
                                    clearTimeout(reactionLongPressTimer.current);
                                    reactionLongPressTimer.current = null;
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setReactionListFor({ msgId: msg.id, emoji: r.emoji });
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (canChat) toggleReaction(msg.id, r.emoji);
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                                  r.mine
                                    ? "bg-primary/25 border-primary/70 text-foreground"
                                    : isMe
                                      ? "bg-white/15 border-white/20 text-primary-foreground"
                                      : "bg-background/50 border-border/50 text-foreground"
                                }`}
                                aria-label={`Réaction ${r.emoji}, ${r.count}`}
                              >
                                <span className="leading-none">{r.emoji}</span>
                                <span className="font-semibold leading-none">{r.count}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {isMe && Avatar}
                    </div>
                  );
                })}
                </div>
              ))}
            </>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Context menu overlay */}
      {contextMenu && (() => {
        const msg = messages.find((m) => m.id === contextMenu.msgId);
        if (!msg) return null;
        const isOwn = myClientId != null && msg.user_id === myClientId;
        const isAdmin = user?.grade === "Admin";
        const menuW = 220;
        let itemCount = 1;
        if (isOwn && msg.message_type === "text") itemCount++;
        if (isOwn) itemCount++;
        if (!isOwn && isAdmin) itemCount += 2;
        const reactionBarH = 48; // emoji bar above
        const menuH = itemCount * 48 + reactionBarH;
        const x = Math.min(contextMenu.x, window.innerWidth - menuW - 8);
        const y = Math.min(contextMenu.y, window.innerHeight - menuH - 8);
        const canReact = canChat && !msg.id.startsWith("temp-");
        return (
          <div className="fixed inset-0 z-50" onClick={closeContextMenu} onTouchStart={closeContextMenu}>
            <div
              className="absolute bg-card border border-border/60 rounded-xl shadow-xl overflow-hidden backdrop-blur-xl"
              style={{ left: x, top: y, width: menuW }}
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              {canReact && (
                <div className="flex items-center gap-1 px-2 py-2 border-b border-border/60 overflow-x-auto">
                  {REACTION_EMOJIS.slice(0, 8).map((emo) => {
                    const mine = msg.reactions?.find((r) => r.emoji === emo)?.mine;
                    return (
                      <button
                        key={emo}
                        type="button"
                        onClick={() => {
                          setContextMenu(null);
                          toggleReaction(msg.id, emo);
                        }}
                        className={`shrink-0 h-9 w-9 flex items-center justify-center rounded-full text-lg transition-transform active:scale-90 ${
                          mine ? "bg-primary/30 ring-1 ring-primary/70" : "hover:bg-accent/50"
                        }`}
                        aria-label={`Réagir avec ${emo}`}
                      >
                        {emo}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                className="flex items-center gap-3 w-full px-4 py-3 text-sm text-foreground hover:bg-accent/50 active:bg-accent transition-colors"
                onClick={() => {
                  setContextMenu(null);
                  const preview = msg.message_type === "image" ? "📷 Image" : msg.message_type === "video" ? "🎥 Vidéo" : msg.message_type === "voice" ? "🎤 Vocal" : msg.message_type === "sticker" ? "🌟 Sticker" : msg.message_type === "gif" ? "🎞️ GIF" : msg.content.substring(0, 100);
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
                    Supprimer
                  </button>
                  {(() => {
                    const isTargetBanned = bannedTargets.has(msg.user_id);
                    return (
                      <button
                        className="flex items-center gap-3 w-full px-4 py-3 text-sm text-destructive hover:bg-destructive/10 active:bg-destructive/20 transition-colors"
                        onClick={() => handleAdminBanToggle(msg)}
                      >
                        <Shield size={16} />
                        {isTargetBanned ? "Débannir" : "Bannir"}
                      </button>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Reactions list modal — qui a réagi */}
      {reactionListFor && (() => {
        const msg = messages.find((m) => m.id === reactionListFor.msgId);
        const reactions = msg?.reactions || [];
        const selected = reactions.find((r) => r.emoji === reactionListFor.emoji);
        if (!msg) return null;
        return (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center px-4" onClick={() => setReactionListFor(null)}>
            <div className="bg-card border border-border/60 rounded-2xl w-full max-w-sm shadow-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-1 px-3 py-2 border-b border-border/50 overflow-x-auto">
                {reactions.map((r) => (
                  <button
                    key={r.emoji}
                    type="button"
                    onClick={() => setReactionListFor({ msgId: msg.id, emoji: r.emoji })}
                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-sm transition-colors ${
                      r.emoji === reactionListFor.emoji ? "bg-primary/25 ring-1 ring-primary/70" : "hover:bg-accent/50"
                    }`}
                  >
                    <span>{r.emoji}</span>
                    <span className="text-xs font-semibold">{r.count}</span>
                  </button>
                ))}
              </div>
              <div className="max-h-72 overflow-y-auto py-1">
                {(selected?.users || []).map((u, i) => (
                  <div key={`${u}-${i}`} className="flex items-center gap-2 px-4 py-2 text-sm">
                    <div className="h-8 w-8 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs font-bold">
                      {(u || "?").charAt(0).toUpperCase()}
                    </div>
                    <span className="truncate flex-1">{displayUsername(u)}</span>
                    <span className="text-base">{reactionListFor.emoji}</span>
                  </div>
                ))}
                {(!selected || selected.users.length === 0) && (
                  <p className="text-xs text-muted-foreground text-center py-4">Aucune réaction</p>
                )}
              </div>
              <button
                onClick={() => setReactionListFor(null)}
                className="w-full px-4 py-3 text-sm text-muted-foreground border-t border-border/50 hover:bg-accent/30"
              >Fermer</button>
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
              className="w-full resize-none bg-background/60 border border-border/50 rounded-xl px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/50 [font-size:16px_!important]"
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

      {/* Image previews (multi) */}
      {imageFiles.length > 0 && (
        <div className="px-3 pt-2 bg-card/80 backdrop-blur-xl border-t border-border/50">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {imageFiles.map((item, idx) => (
              <div key={idx} className="relative shrink-0">
                {item.kind === "video" ? (
                  item.posterPreview ? (
                    <img src={item.posterPreview} alt="Aperçu vidéo" className="h-20 w-20 rounded-lg object-cover border border-border/40 bg-card" />
                  ) : (
                    <video src={item.preview} muted playsInline preload="metadata" className="h-20 w-20 rounded-lg object-cover border border-border/40 bg-card" />
                  )
                ) : (
                  <img src={item.preview} alt={`Aperçu ${idx + 1}`} className="h-20 w-20 rounded-lg object-cover border border-border/40" />
                )}
                <button
                  type="button"
                  onClick={() => removeImageAt(idx)}
                  className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
                  aria-label="Retirer"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            <span className="text-[11px] text-muted-foreground shrink-0 px-1">{imageFiles.length}/9</span>
          </div>
        </div>
      )}

      {/* Reply bar */}
      {replyTo && (() => {
        const isImg = /^https?:\/\/.+\.(jpe?g|png|webp|gif)(\?|$)/i.test(replyTo.content);
        const isLink = /^https?:\/\//i.test(replyTo.content);
        const thumb = isImg ? safeHttpUrl(replyTo.content) : null;
        return (
          <div className="px-3 pt-2 bg-card/80 backdrop-blur-xl border-t border-border/50">
            <button
              type="button"
              onClick={() => replyTo.id && jumpToMessage(replyTo.id)}
              className="w-full flex items-center gap-2 bg-primary/10 hover:bg-primary/15 rounded-xl px-3 py-2 border-l-[3px] border-primary text-left transition-colors"
            >
              <Reply size={14} className="text-primary shrink-0" />
              {thumb && (
                <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-sm object-cover shrink-0 border border-border/40" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold text-primary truncate">Répondre à {displayUsername(replyTo.username)}</p>
                <p className="text-[11px] text-muted-foreground truncate">{isImg ? "📷 Photo" : isLink ? "📎 Fichier" : replyTo.content}</p>
              </div>
              <span
                onClick={(e) => { e.stopPropagation(); setReplyTo(null); }}
                className="shrink-0 text-muted-foreground hover:text-foreground p-1"
                role="button"
                aria-label="Annuler la réponse"
              >
                <X size={14} />
              </span>
            </button>
          </div>
        );
      })()}

      {/* Input bar */}
      <div className="relative z-40 w-full max-w-full min-w-0 overflow-visible px-3 pt-4 pb-3 bg-card/80 backdrop-blur-xl border-t border-border/50">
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
        ) : canChat ? (
          isRecording ? (
            <div className="flex items-center gap-3 max-w-2xl mx-auto">
              <Button variant="ghost" size="icon" className="shrink-0 rounded-full h-[42px] w-[42px] text-destructive" onClick={cancelRecording}>
                <X size={20} />
              </Button>
              <div className="flex-1 flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-destructive animate-pulse" />
                <span className="text-sm font-mono text-destructive">{fmtRecTime(recordingTime)}</span>
                <span className="text-xs text-muted-foreground">Enregistrement...</span>
              </div>
              <Button size="icon" className="rounded-full h-[42px] w-[42px] shrink-0" onClick={stopAndSendRecording}>
                <Send size={18} />
              </Button>
            </div>
          ) : (
            <div className="relative w-full max-w-2xl mx-auto">
              <ChatComposerPicker
                open={pickerOpen}
                onClose={() => setPickerOpen(false)}
                onPickEmoji={(c) => setInput((v) => (v + c).slice(0, 2000))}
                onPickCustomEmoji={(e) => setInput((v) => (v + `:${e.shortcode}:`).slice(0, 2000))}
                onPickSticker={(s) => handleSendMedia("sticker", s.image_url)}
                onPickGif={(g) => handleSendMedia("gif", g.preview || g.url)}
              />
              <div className="flex w-full min-w-0 items-end gap-2 overflow-visible pt-1">
                <input ref={fileInputRef} type="file" multiple accept={isAdmin ? "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp,image/gif"} className="hidden" onChange={handleImageSelect} />
                <Button variant="ghost" size="icon" className="shrink-0 rounded-full h-[42px] w-[42px]"
                  onClick={() => fileInputRef.current?.click()} disabled={uploadingImage}>
                  <ImagePlus size={20} />
                </Button>
                <Button variant="ghost" size="icon" className={`shrink-0 rounded-full h-[42px] w-[42px] ${pickerOpen ? "text-primary" : ""}`}
                  onClick={() => setPickerOpen((v) => !v)} disabled={uploadingImage}>
                  <Smile size={20} />
                </Button>
                <div className="flex-1 min-w-0 relative">
                  <textarea
                    ref={textareaRef}
                    value={input}
                    onChange={(e) => {
                      const v = e.target.value.slice(0, 2000);
                      setInput(v);
                      updateMentionFromCaret(v, e.target.selectionStart ?? v.length);
                    }}
                    onKeyUp={(e) => updateMentionFromCaret(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
                    onClick={(e) => updateMentionFromCaret(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
                    onBlur={() => setTimeout(() => setMentionState(null), 150)}
                    onKeyDown={handleKeyDown}
                    onFocus={() => setPickerOpen(false)}
                    placeholder="Message chiffré..." maxLength={2000} rows={1}
                    className="w-full max-w-full min-w-0 resize-none overflow-y-auto bg-background/60 border border-border/50 rounded-2xl px-4 py-2.5 text-sm leading-5 placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/50 [font-size:16px_!important]"
                    style={{ minHeight: 42, maxHeight: 130 }}
                    onInput={(e) => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 130) + "px"; }} />
                </div>
                {input.trim() || imageFiles.length > 0 ? (
                  <Button size="icon" className="rounded-full h-[42px] w-[42px] shrink-0" onClick={handleSend}
                    disabled={(!input.trim() && imageFiles.length === 0) || sending || uploadingImage}>
                    {uploadingImage ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                  </Button>
                ) : (
                  <Button variant="ghost" size="icon" className="rounded-full h-[42px] w-[42px] shrink-0" onClick={startRecording}
                    disabled={uploadingImage}>
                    <Mic size={20} />
                  </Button>
                )}
              </div>
            </div>
          )
        ) : (
          <Button className="w-full rounded-full" onClick={() => setShowAuth(true)}>
            Connectez-vous pour discuter
          </Button>
        )}
      </div>

      {/* Floating mentions bubble (Telegram-style) - priority over scroll-down */}
      {!keyboardOpen && unseenMentions.length > 0 && typeof document !== "undefined" && createPortal(
        <button
          type="button"
          onClick={jumpToNextMention}
          aria-label={`${unseenMentions.length} mention${unseenMentions.length > 1 ? "s" : ""} non lue${unseenMentions.length > 1 ? "s" : ""}`}
          className="fixed right-3 z-[9998] h-12 w-12 rounded-full bg-card/95 backdrop-blur-xl border border-accent/60 shadow-[0_0_20px_-4px_hsl(var(--accent))] flex items-center justify-center text-accent hover:scale-105 active:scale-95 transition-transform"
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 96px)" }}
        >
          <AtSign size={22} />
          <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-accent text-accent-foreground text-[11px] font-bold flex items-center justify-center ring-2 ring-background">
            {unseenMentions.length > 99 ? "99+" : unseenMentions.length}
          </span>
        </button>,
        document.body
      )}

      {/* Floating scroll-to-bottom bubble (only when no mentions) */}
      {!keyboardOpen && unseenMentions.length === 0 && showScrollDown && typeof document !== "undefined" && createPortal(
        <button
          type="button"
          onClick={() => scrollToBottom(true, 300, true)}
          aria-label="Revenir au dernier message"
          className="fixed right-3 z-[9998] h-12 w-12 rounded-full bg-card/95 backdrop-blur-xl border border-primary/60 shadow-[0_0_20px_-4px_hsl(var(--primary))] flex items-center justify-center text-primary hover:scale-105 active:scale-95 transition-transform"
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 96px)" }}
        >
          <ChevronDown size={24} />
          {pendingFreshMessagesRef.current.length > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center ring-2 ring-background">
              {pendingFreshMessagesRef.current.length > 99 ? "99+" : pendingFreshMessagesRef.current.length}
            </span>
          )}
        </button>,
        document.body
      )}

      <AuthModal open={showAuth} onOpenChange={setShowAuth} />
      {mentionState && mentionSuggestions.length > 0 && typeof document !== "undefined" && createPortal(
        <div
          className="fixed left-2 right-2 sm:left-1/2 sm:right-auto sm:w-full sm:max-w-2xl sm:-translate-x-1/2 z-[9999] bg-card/95 backdrop-blur-xl border border-border/60 rounded-2xl shadow-2xl overflow-hidden max-h-64 overflow-y-auto"
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)" }}
        >
          {mentionSuggestions.map((p, idx) => {
            const avatarSafe = safeHttpUrl(p.avatar);
            return (
              <button
                key={p.username}
                type="button"
                onMouseDown={(e) => { e.preventDefault(); insertMention(p.username); }}
                onMouseEnter={() => setMentionIdx(idx)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-left transition ${idx === mentionIdx ? "bg-primary/15" : "hover:bg-primary/10"}`}
              >
                {avatarSafe ? (
                  <img src={avatarSafe} alt={p.username} className="w-8 h-8 rounded-full object-cover border border-border/40" referrerPolicy="no-referrer" />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-primary/20 text-primary border border-primary/30 flex items-center justify-center text-xs font-semibold">
                    {p.username.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{p.username}</p>
                  <p className="text-[10px] text-muted-foreground">{p.isTelegram ? "Telegram" : "Membre"}</p>
                </div>
                <span className="text-[11px] text-muted-foreground">@</span>
              </button>
            );
          })}
        </div>,
        document.body
      )}
      {lightboxUrl && createPortal(
        <ImageLightbox src={lightboxUrl} images={lightboxGroup || undefined} initialIndex={lightboxIndex} onClose={() => { setLightboxUrl(null); setLightboxGroup(null); setLightboxIndex(0); }} />,
        document.body
      )}
    </div>
  );
};

export default GroupChatPage;
