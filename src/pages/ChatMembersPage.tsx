import { useChatBubbles } from "@/themes/bubbles/useChatBubbles";
import { invokeGroupChat } from "@/lib/chat/group-chat-client";
import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useNavigate } from "@/lib/router-compat";
import { ArrowLeft, Users2, Users, Circle, Shield, Loader2, MessageSquare, Image as ImageIcon, X, BarChart3, MessageCircle, Mic, Search, SlidersHorizontal, Check, Link2, ExternalLink, Settings, Lock, Unlock, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useTelegram } from "@/hooks/useTelegram";
import { getTelegramInitData, loadTelegramScript } from "@/lib/telegram";
import ImageLightbox from "@/components/ImageLightbox";
import { toast } from "sonner";

interface Member {
  id: string;
  username: string;
  avatar_url: string | null;
  last_seen_at: string;
  message_count: number;
  source: "app" | "telegram";
  is_online?: boolean;
}

interface MediaItem {
  id: string;
  url: string;
  message_type: string;
  created_at: string;
}

interface AudioItem {
  id: string;
  url: string;
  username: string;
  message_type: string;
  created_at: string;
}

interface LinkItem {
  id: string;
  url: string;
  domain: string;
  username: string;
  created_at: string;
  title?: string;
  description?: string;
  image?: string;
}

const formatRelative = (iso: string) => {
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const days = Math.floor(h / 24);
  if (days < 7) return `il y a ${days} j`;
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
};

const isVideoUrl = (u: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u);

const ChatMembersPage = () => {
  useChatBubbles();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { user: tgUser, isTelegram, loading: tgLoading } = useTelegram();
  const [tab, setTab] = useState<"members" | "media" | "audio" | "links">("members");

  const [members, setMembers] = useState<Member[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberSort, setMemberSort] = useState<"recent" | "messages" | "alpha">("recent");
  const [sortOpen, setSortOpen] = useState(false);

  const isAdmin = user?.grade === "Admin";
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatEnabled, setChatEnabled] = useState<boolean | null>(null);
  const [chatReopenAt, setChatReopenAt] = useState<string | null>(null);
  const [chatStatusLoading, setChatStatusLoading] = useState(false);
  const [chatToggling, setChatToggling] = useState(false);
  const [reopenDraft, setReopenDraft] = useState("");
  const [reopenSaving, setReopenSaving] = useState(false);
  const [deleteMode, setDeleteMode] = useState<"all" | "period">("period");
  const [deleteDays, setDeleteDays] = useState("7");
  const [deleting, setDeleting] = useState(false);

  const handleDeleteMessages = useCallback(async () => {
    const confirmText = deleteMode === "all"
      ? "Supprimer TOUS les messages du tchat ?"
      : `Supprimer les messages de plus de ${deleteDays} jours ?`;
    if (!confirm(confirmText)) return;
    setDeleting(true);
    try {
      const sessionToken = localStorage.getItem("plugs_market_token");
      const { data } = await invokeGroupChat({
        body: {
          action: "bulk_delete_messages",
          session_token: sessionToken,
          mode: deleteMode,
          days: deleteMode === "period" ? parseInt(deleteDays) : undefined,
        },
      });
      if (data?.success) toast.success(`${data.deleted_count || 0} messages supprimés`);
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setDeleting(false); }
  }, [deleteMode, deleteDays]);

  const toDatetimeLocal = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const formatReopen = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  };

  const fetchChatStatus = useCallback(async () => {
    setChatStatusLoading(true);
    try {
      const { data } = await invokeGroupChat({ body: { action: "get_chat_status" } });
      if (data?.success) {
        setChatEnabled(!!data.chat_enabled);
        setChatReopenAt(data.chat_reopen_at ?? null);
        setReopenDraft(data.chat_reopen_at ? toDatetimeLocal(data.chat_reopen_at) : "");
      }
    } catch { /* ignore */ }
    finally { setChatStatusLoading(false); }
  }, []);

  const toggleChatEnabled = useCallback(async () => {
    if (chatEnabled === null) return;
    setChatToggling(true);
    try {
      const sessionToken = localStorage.getItem("plugs_market_token");
      const { data } = await invokeGroupChat({
        body: { action: "toggle_chat", session_token: sessionToken, enabled: !chatEnabled },
      });
      if (data?.success) {
        setChatEnabled(!chatEnabled);
        if (!chatEnabled) {
          // on rouvre → reset reopen
          setChatReopenAt(null);
          setReopenDraft("");
        }
      }
    } catch { /* ignore */ }
    finally { setChatToggling(false); }
  }, [chatEnabled]);

  const saveReopenAt = useCallback(async (clear = false) => {
    setReopenSaving(true);
    try {
      const sessionToken = localStorage.getItem("plugs_market_token");
      const payload: Record<string, unknown> = {
        action: "set_chat_reopen_at",
        session_token: sessionToken,
        reopen_at: clear ? null : (reopenDraft ? new Date(reopenDraft).toISOString() : null),
      };
      const { data } = await invokeGroupChat({ body: payload });
      if (data?.success) {
        setChatReopenAt(data.chat_reopen_at ?? null);
        if (clear) setReopenDraft("");
      }
    } catch { /* ignore */ }
    finally { setReopenSaving(false); }
  }, [reopenDraft]);

  useEffect(() => {
    if (settingsOpen && isAdmin && chatEnabled === null) fetchChatStatus();
  }, [settingsOpen, isAdmin, chatEnabled, fetchChatStatus]);

  const cleanMemberName = (raw: string) => raw
    .replace(/^@/, "")
    .replace(/^tg\d+$/i, "Utilisateur Telegram")
    .trim() || "Utilisateur Telegram";

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    let arr = members.filter((m) => !q || cleanMemberName(m.username).toLowerCase().includes(q));
    if (memberSort === "messages") {
      arr = [...arr].sort((a, b) => b.message_count - a.message_count);
    } else if (memberSort === "alpha") {
      arr = [...arr].sort((a, b) => cleanMemberName(a.username).localeCompare(cleanMemberName(b.username), "fr", { sensitivity: "base" }));
    } else {
      arr = [...arr].sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime());
    }
    return arr;
  }, [members, memberSearch, memberSort]);



  const [media, setMedia] = useState<MediaItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [mediaMenu, setMediaMenu] = useState<{ item: MediaItem; x: number; y: number } | null>(null);

  const [audio, setAudio] = useState<AudioItem[]>([]);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioLoaded, setAudioLoaded] = useState(false);

  const [links, setLinks] = useState<LinkItem[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [linksLoaded, setLinksLoaded] = useState(false);

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);

  const startLongPress = (item: MediaItem, x: number, y: number) => {
    longPressFired.current = false;
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true;
      if (navigator.vibrate) navigator.vibrate(30);
      setMediaMenu({ item, x, y });
    }, 500);
  };
  const cancelLongPress = () => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  };

  useEffect(() => {
    if (!mediaMenu) return;
    const close = () => setMediaMenu(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [mediaMenu]);

  const buildAuth = useCallback(async () => {
    await loadTelegramScript();
    const token = localStorage.getItem("plugs_market_token");
    const initData = getTelegramInitData();
    const body: Record<string, unknown> = {};
    if (token) body.session_token = token;
    if (initData) body.tg_init_data = initData;
    return body;
  }, []);

  // Charge membres
  useEffect(() => {
    if (authLoading || tgLoading) return;
    if (!user && !(isTelegram && tgUser)) return;
    let cancelled = false;
    (async () => {
      const base = await buildAuth();
      try {
        const { data, error } = await invokeGroupChat({ body: { ...base, action: "get_members" } });
        if (cancelled) return;
        if (error || !data?.success) setMembersError(data?.error || "Erreur de chargement");
        else setMembers(data.members || []);
      } catch {
        if (!cancelled) setMembersError("Erreur réseau");
      } finally {
        if (!cancelled) setMembersLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [buildAuth, authLoading, tgLoading, user, isTelegram, tgUser]);


  // Charge médias à la demande
  useEffect(() => {
    if (authLoading || tgLoading) return;
    if (!user && !(isTelegram && tgUser)) return;
    if (tab !== "media" || mediaLoaded) return;
    let cancelled = false;
    setMediaLoading(true);
    (async () => {
      const base = await buildAuth();
      try {
        const { data, error } = await invokeGroupChat({ body: { ...base, action: "get_media" } });
        if (cancelled) return;
        if (error || !data?.success) setMediaError(data?.error || "Erreur de chargement");
        else setMedia(data.media || []);
      } catch {
        if (!cancelled) setMediaError("Erreur réseau");
      } finally {
        if (!cancelled) { setMediaLoading(false); setMediaLoaded(true); }
      }
    })();
    return () => { cancelled = true; };
  }, [tab, mediaLoaded, buildAuth, authLoading, tgLoading, user, isTelegram, tgUser]);

  // Charge audios à la demande
  useEffect(() => {
    if (authLoading || tgLoading) return;
    if (!user && !(isTelegram && tgUser)) return;
    if (tab !== "audio" || audioLoaded) return;
    let cancelled = false;
    setAudioLoading(true);
    (async () => {
      const base = await buildAuth();
      try {
        const { data, error } = await invokeGroupChat({ body: { ...base, action: "get_audio" } });
        if (cancelled) return;
        if (error || !data?.success) setAudioError(data?.error || "Erreur de chargement");
        else setAudio(data.audio || []);
      } catch {
        if (!cancelled) setAudioError("Erreur réseau");
      } finally {
        if (!cancelled) { setAudioLoading(false); setAudioLoaded(true); }
      }
    })();
    return () => { cancelled = true; };
  }, [tab, audioLoaded, buildAuth, authLoading, tgLoading, user, isTelegram, tgUser]);

  // Charge liens à la demande
  useEffect(() => {
    if (authLoading || tgLoading) return;
    if (!user && !(isTelegram && tgUser)) return;
    if (tab !== "links" || linksLoaded) return;
    let cancelled = false;
    setLinksLoading(true);
    (async () => {
      const base = await buildAuth();
      try {
        const { data, error } = await invokeGroupChat({ body: { ...base, action: "get_links" } });
        if (cancelled) return;
        if (error || !data?.success) setLinksError(data?.error || "Erreur de chargement");
        else setLinks(data.links || []);
      } catch {
        if (!cancelled) setLinksError("Erreur réseau");
      } finally {
        if (!cancelled) { setLinksLoading(false); setLinksLoaded(true); }
      }
    })();
    return () => { cancelled = true; };
  }, [tab, linksLoaded, buildAuth, authLoading, tgLoading, user, isTelegram, tgUser]);

  // Lock body scroll when preview open
  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPreview(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [preview]);

  // Redirect non-authenticated / non-Telegram users
  useEffect(() => {
    if (authLoading || tgLoading) return;
    const canAccess = !!user || (isTelegram && !!tgUser);
    if (!canAccess) {
      navigate("/chat", { replace: true });
    }
  }, [authLoading, tgLoading, user, isTelegram, tgUser, navigate]);

  if (authLoading || tgLoading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background z-50">
        <Loader2 className="animate-spin text-primary" size={32} />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-background overflow-hidden">
      {isTelegram ? (
        /* Mini App Telegram : titre + stats remontent dans la bande des boutons natifs
           (retour à gauche, actions à droite). */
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
            <h1 className="font-display text-base font-bold neon-text truncate ml-3">Statistique du groupe</h1>
            <p className="text-[10px] text-muted-foreground truncate inline-flex items-center gap-1">
              {tab === "members" ? (
                membersLoading ? (
                  "Chargement…"
                ) : (() => {
                  const onlineCount = members.filter((m) => m.is_online).length;
                  return (
                    <>
                      <Users size={10} className="text-primary shrink-0" />
                      {members.length}
                      <Circle size={6} className="text-primary fill-primary shrink-0" />
                      {onlineCount} online
                    </>
                  );
                })()
              ) : tab === "media"
                ? (mediaLoading ? "Chargement…" : `${media.length} média${media.length > 1 ? "s" : ""}`)
                : tab === "audio"
                ? (audioLoading ? "Chargement…" : `${audio.length} vocal${audio.length > 1 ? "s" : ""}`)
                : (linksLoading ? "Chargement…" : `${links.length} lien${links.length > 1 ? "s" : ""}`)}
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="shrink-0 p-2 rounded-full text-primary hover:bg-primary/10 transition"
              aria-label="Paramètres du tchat"
            >
              <Settings size={20} />
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-3 px-4 pb-3 app-safe-top-fixed bg-card/80 backdrop-blur-xl border-b border-border/50 z-10">
          <Button variant="ghost" size="icon" onClick={() => navigate("/chat")} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-lg font-bold neon-text truncate">Statistique du groupe</h1>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              {tab === "members" ? (
                membersLoading ? (
                  <>
                    <BarChart3 size={10} className="text-primary" />
                    Chargement…
                  </>
                ) : (() => {
                  const onlineCount = members.filter((m) => m.is_online).length;
                  return (
                    <span className="truncate inline-flex items-center gap-1.5">
                      <Users size={12} className="text-primary" />
                      {members.length} membre{members.length > 1 ? "s" : ""}
                      <span className="opacity-60">-</span>
                      <Circle size={8} className="text-primary fill-primary" />
                      {onlineCount} online
                    </span>
                  );
                })()
              ) : (
                <>
                  <BarChart3 size={10} className="text-primary" />
                  {tab === "media"
                    ? (mediaLoading ? "Chargement…" : `${media.length} média${media.length > 1 ? "s" : ""} partagé${media.length > 1 ? "s" : ""}`)
                    : tab === "audio"
                    ? (audioLoading ? "Chargement…" : `${audio.length} vocal${audio.length > 1 ? "s" : ""} partagé${audio.length > 1 ? "s" : ""}`)
                    : (linksLoading ? "Chargement…" : `${links.length} lien${links.length > 1 ? "s" : ""} partagé${links.length > 1 ? "s" : ""}`)}
                </>
              )}
            </p>
          </div>
          {isAdmin && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSettingsOpen(true)}
              className="shrink-0 text-primary hover:text-primary"
              aria-label="Paramètres du tchat"
            >
              <Settings size={20} />
            </Button>
          )}
        </div>
      )}

      {isAdmin && settingsOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-background/80 backdrop-blur-xs p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-card card-neon-border neon-glow p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 mb-4">
              <Settings size={18} className="text-primary" />
              <h2 className="font-display text-base font-bold neon-text flex-1">Paramètres du tchat</h2>
              <button
                onClick={() => setSettingsOpen(false)}
                className="p-1 rounded-full text-muted-foreground hover:text-foreground"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-xl bg-background/40 border border-border/40 p-4 flex items-center gap-3">
              {chatEnabled ? (
                <Unlock size={18} className="text-primary shrink-0" />
              ) : (
                <Lock size={18} className="text-destructive shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {chatStatusLoading || chatEnabled === null
                    ? "Chargement…"
                    : chatEnabled
                    ? "Tchat ouvert"
                    : "Tchat fermé"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {chatEnabled
                    ? "Les membres peuvent envoyer des messages"
                    : "Personne ne peut envoyer de messages"}
                </p>
              </div>
              {chatToggling ? (
                <Loader2 size={16} className="animate-spin text-primary" />
              ) : (
                <Switch
                  checked={!!chatEnabled}
                  disabled={chatStatusLoading || chatEnabled === null}
                  onCheckedChange={toggleChatEnabled}
                  aria-label="Activer ou désactiver le tchat"
                />
              )}
            </div>

            {chatEnabled === false && (
              <div className="mt-3 rounded-xl bg-background/40 border border-border/40 p-4 space-y-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">Réouverture automatique</p>
                  <p className="text-xs text-muted-foreground">
                    Programme une date/heure de réouverture. Sans programmation, le tchat reste fermé jusqu'à réouverture manuelle.
                  </p>
                </div>

                {chatReopenAt && (
                  <p className="text-xs text-primary">
                    🕒 Réouverture prévue le <span className="font-semibold">{formatReopen(chatReopenAt)}</span>
                  </p>
                )}

                <input
                  type="datetime-local"
                  value={reopenDraft}
                  min={toDatetimeLocal(new Date(Date.now() + 60_000).toISOString())}
                  onChange={(e) => setReopenDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border/60 text-sm text-foreground focus:outline-hidden focus:border-primary"
                />

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    disabled={reopenSaving || !reopenDraft}
                    onClick={() => saveReopenAt(false)}
                  >
                    {reopenSaving ? <Loader2 size={14} className="animate-spin" /> : (chatReopenAt ? "Mettre à jour" : "Programmer")}
                  </Button>
                  {chatReopenAt && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={reopenSaving}
                      onClick={() => saveReopenAt(true)}
                    >
                      Annuler
                    </Button>
                  )}
                </div>
              </div>
            )}


            <div className="mt-3 rounded-xl bg-background/40 border border-border/40 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Trash2 size={16} className="text-destructive" />
                <p className="text-sm font-semibold text-foreground">Supprimer des messages</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setDeleteMode("period")}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium transition-all ${deleteMode === "period" ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground border border-border"}`}
                >
                  Par période
                </button>
                <button
                  onClick={() => setDeleteMode("all")}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium transition-all ${deleteMode === "all" ? "bg-destructive text-destructive-foreground" : "bg-secondary text-foreground border border-border"}`}
                >
                  Tout supprimer
                </button>
              </div>
              {deleteMode === "period" && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Messages de plus de X jours</p>
                  <div className="flex gap-1.5 flex-wrap">
                    {["1", "3", "7", "14", "30"].map((d) => (
                      <button
                        key={d}
                        onClick={() => setDeleteDays(d)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${deleteDays === d ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground border border-border"}`}
                      >
                        {d} jour{parseInt(d) > 1 ? "s" : ""}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <Button
                variant="destructive"
                size="sm"
                className="w-full gap-2"
                onClick={handleDeleteMessages}
                disabled={deleting}
              >
                <Trash2 size={14} />
                {deleting ? "Suppression..." : deleteMode === "all" ? "Supprimer tous les messages" : `Supprimer les messages > ${deleteDays}j`}
              </Button>
            </div>

            <p className="text-[10px] text-muted-foreground text-center mt-4">
              D'autres paramètres avancés sont disponibles dans le panel admin → Tchat
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="px-4 pt-3 pb-2 bg-card/40 border-b border-border/40">
        <div className="mx-auto w-full max-w-2xl grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => setTab("members")}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition ${
              tab === "members"
                ? "bg-primary/20 text-primary border border-primary/40"
                : "bg-card/60 text-muted-foreground border border-border/40 hover:text-foreground"
            }`}
          >
            <Users2 size={14} /> Membres
          </button>
          <button
            type="button"
            onClick={() => setTab("media")}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition ${
              tab === "media"
                ? "bg-primary/20 text-primary border border-primary/40"
                : "bg-card/60 text-muted-foreground border border-border/40 hover:text-foreground"
            }`}
          >
            <ImageIcon size={14} /> Médias
          </button>
          <button
            type="button"
            onClick={() => setTab("audio")}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition ${
              tab === "audio"
                ? "bg-primary/20 text-primary border border-primary/40"
                : "bg-card/60 text-muted-foreground border border-border/40 hover:text-foreground"
            }`}
          >
            <Mic size={14} /> Audio
          </button>
          <button
            type="button"
            onClick={() => setTab("links")}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition ${
              tab === "links"
                ? "bg-primary/20 text-primary border border-primary/40"
                : "bg-card/60 text-muted-foreground border border-border/40 hover:text-foreground"
            }`}
          >
            <Link2 size={14} /> Liens
          </button>
        </div>
      </div>


      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto w-full max-w-2xl">
          {tab === "members" ? (
            membersLoading ? (
              <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary" size={32} /></div>
            ) : membersError ? (
              <div className="text-center py-20 text-destructive">
                <Shield size={48} className="mx-auto mb-4 opacity-60" />
                <p>{membersError}</p>
              </div>
            ) : members.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground">
                <Users2 size={48} className="mx-auto mb-4 text-primary/40" />
                <p className="font-display text-lg">Aucun membre actif</p>
                <p className="text-sm mt-1">Personne n'a encore discuté dans le tchat.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 mb-3">
                  <div className="relative flex-1">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Rechercher un membre…"
                      className="w-full h-10 pl-9 pr-9 rounded-xl bg-card/60 border border-border/40 text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/40"
                      style={{ fontSize: 16 }}
                    />
                    {memberSearch && (
                      <button
                        type="button"
                        onClick={() => setMemberSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted-foreground hover:text-foreground"
                        aria-label="Effacer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSortOpen(true)}
                    className="h-10 w-10 flex items-center justify-center rounded-xl bg-card/60 border border-border/40 text-foreground hover:text-primary"
                    aria-label="Trier"
                  >
                    <SlidersHorizontal size={16} />
                  </button>
                </div>
                {filteredMembers.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <Search size={32} className="mx-auto mb-2 text-primary/40" />
                    <p className="text-sm">Aucun membre trouvé</p>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {filteredMembers.map((m) => {
                      const cleanName = cleanMemberName(m.username);
                      const isMe = !!user?.username && cleanName.toLowerCase() === user.username.toLowerCase();
                      return (
                        <li key={m.id} className="flex items-center gap-3 p-3 rounded-2xl bg-card/60 border border-border/40 backdrop-blur-xs">
                          <div className="h-11 w-11 rounded-full bg-primary/20 flex items-center justify-center overflow-hidden shrink-0 border border-primary/30">
                            {m.avatar_url ? (
                              <img src={m.avatar_url} alt={cleanName} className="h-full w-full object-cover" loading="lazy" />
                            ) : (
                              <span className="text-base font-bold text-primary">{cleanName.charAt(0).toUpperCase()}</span>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="font-semibold text-foreground truncate">
                                {cleanName}
                                {isMe && <span className="ml-1 text-xs text-primary">(vous)</span>}
                              </p>
                              {m.source === "telegram" && (
                                <span className="px-1.5 py-0.5 rounded-sm bg-primary/15 text-primary text-[10px] font-bold uppercase">TG</span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">Vu {formatRelative(m.last_seen_at)}</p>
                          </div>
                          <div className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
                            <MessageSquare size={12} />
                            <span>{m.message_count}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )
          ) : tab === "media" ? (
            mediaLoading ? (
              <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary" size={32} /></div>
            ) : mediaError ? (
              <div className="text-center py-20 text-destructive">
                <Shield size={48} className="mx-auto mb-4 opacity-60" />
                <p>{mediaError}</p>
              </div>
            ) : media.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground">
                <ImageIcon size={48} className="mx-auto mb-4 text-primary/40" />
                <p className="font-display text-lg">Aucun média</p>
                <p className="text-sm mt-1">Aucune photo ni vidéo n'a encore été partagée.</p>
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-1.5">
                {media.map((m) => {
                  const video = isVideoUrl(m.url);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => { if (!longPressFired.current) setPreview(m); }}
                      onTouchStart={(e) => startLongPress(m, e.touches[0].clientX, e.touches[0].clientY)}
                      onTouchEnd={cancelLongPress}
                      onTouchMove={cancelLongPress}
                      onTouchCancel={cancelLongPress}
                      onContextMenu={(e) => { e.preventDefault(); setMediaMenu({ item: m, x: e.clientX, y: e.clientY }); }}
                      className="aspect-square relative overflow-hidden rounded-lg bg-card/60 border border-border/40 group focus:outline-hidden focus:ring-2 focus:ring-primary/60"
                    >
                      {video ? (
                        <video src={m.url} className="h-full w-full object-cover" muted playsInline preload="metadata" />
                      ) : (
                        <img src={m.url} alt="" loading="lazy" className="h-full w-full object-cover transition group-active:scale-95" />
                      )}
                      {video && (
                        <span className="absolute bottom-1 right-1 bg-black/60 text-white text-[10px] px-1 rounded-sm">▶</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )
          ) : tab === "audio" ? (
            audioLoading ? (
              <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary" size={32} /></div>
            ) : audioError ? (
              <div className="text-center py-20 text-destructive">
                <Shield size={48} className="mx-auto mb-4 opacity-60" />
                <p>{audioError}</p>
              </div>
            ) : audio.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground">
                <Mic size={48} className="mx-auto mb-4 text-primary/40" />
                <p className="font-display text-lg">Aucun vocal</p>
                <p className="text-sm mt-1">Aucun message vocal n'a encore été partagé.</p>
              </div>
            ) : (
              <ul className="space-y-2">
                {audio.map((a) => {
                  const cleanName = (a.username || "")
                    .replace(/^@/, "")
                    .replace(/^tg\d+$/i, "Utilisateur Telegram")
                    .trim() || "Utilisateur Telegram";
                  return (
                    <li key={a.id} className="p-3 rounded-2xl bg-card/60 border border-border/40 backdrop-blur-xs">
                      <div className="flex items-center justify-between mb-2 gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center shrink-0 border border-primary/30">
                            <Mic size={14} className="text-primary" />
                          </div>
                          <p className="text-sm font-semibold text-foreground truncate">{cleanName}</p>
                        </div>
                        <p className="text-[11px] text-muted-foreground shrink-0">{formatRelative(a.created_at)}</p>
                      </div>
                      <audio src={a.url} controls preload="none" className="w-full h-9" />
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            linksLoading ? (
              <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary" size={32} /></div>
            ) : linksError ? (
              <div className="text-center py-20 text-destructive">
                <Shield size={48} className="mx-auto mb-4 opacity-60" />
                <p>{linksError}</p>
              </div>
            ) : links.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground">
                <Link2 size={48} className="mx-auto mb-4 text-primary/40" />
                <p className="font-display text-lg">Aucun lien</p>
                <p className="text-sm mt-1">Aucun lien n'a encore été partagé.</p>
              </div>
            ) : (
              <ul className="space-y-2">
                {links.map((l) => {
                  const cleanName = (l.username || "")
                    .replace(/^@/, "")
                    .replace(/^tg\d+$/i, "Utilisateur Telegram")
                    .trim() || "Utilisateur Telegram";
                  const favicon = `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(l.domain)}`;
                  return (
                    <li key={l.id} className="rounded-2xl bg-card/60 border border-border/40 backdrop-blur-xs overflow-hidden">
                      <a href={l.url} target="_blank" rel="noopener noreferrer" className="block hover:bg-accent/30 transition">
                        {l.image && (
                          <div className="w-full aspect-[16/8] bg-muted overflow-hidden">
                            <img src={l.image} alt="" loading="lazy" className="w-full h-full object-cover" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }} />
                          </div>
                        )}
                        <div className="p-3 flex gap-3">
                          <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center overflow-hidden shrink-0 border border-border/40">
                            <img src={favicon} alt="" className="h-6 w-6" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{l.title || l.domain}</p>
                            {l.description && (
                              <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{l.description}</p>
                            )}
                            <div className="flex items-center gap-1 mt-1 text-[11px] text-primary truncate">
                              <ExternalLink size={10} className="shrink-0" />
                              <span className="truncate">{l.domain}</span>
                            </div>
                          </div>
                        </div>
                      </a>
                      <div className="px-3 pb-2 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="truncate">Par {cleanName}</span>
                        <span className="shrink-0">{formatRelative(l.created_at)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          )}
        </div>
      </div>

      {/* Lightbox carousel */}
      {preview && (
        <ImageLightbox
          images={media.map((m) => m.url)}
          initialIndex={Math.max(0, media.findIndex((m) => m.id === preview.id))}
          onClose={() => setPreview(null)}
        />
      )}

      {/* Context menu on long-press media */}
      {mediaMenu && (() => {
        const menuW = 200;
        const menuH = 48;
        const x = Math.min(mediaMenu.x, window.innerWidth - menuW - 8);
        const y = Math.min(mediaMenu.y, window.innerHeight - menuH - 8);
        return (
          <div className="fixed inset-0 z-50" onClick={() => setMediaMenu(null)} onTouchStart={() => setMediaMenu(null)}>
            <div
              className="absolute bg-card border border-border/60 rounded-xl shadow-xl overflow-hidden backdrop-blur-xl"
              style={{ left: x, top: y, width: menuW }}
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              <button
                className="flex items-center gap-3 w-full px-4 py-3 text-sm text-foreground hover:bg-accent/50 active:bg-accent transition-colors"
                onClick={() => {
                  const id = mediaMenu.item.id;
                  setMediaMenu(null);
                  navigate("/chat", { state: { jumpTo: id } });
                }}
              >
                <MessageCircle size={16} className="text-primary" />
                Voir dans le tchat
              </button>
            </div>
          </div>
        );
      })()}

      {/* Sort popup */}
      {sortOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
          onClick={() => setSortOpen(false)}
        >
          <div
            className="w-full sm:max-w-sm bg-card border-t sm:border border-border/60 sm:rounded-2xl rounded-t-2xl p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold neon-text">Trier les membres</h3>
              <button type="button" onClick={() => setSortOpen(false)} className="p-1 rounded-full text-muted-foreground hover:text-foreground">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-1.5">
              {([
                { id: "recent", label: "Message reçu plus récent" },
                { id: "messages", label: "Plus de messages envoyés" },
                { id: "alpha", label: "Par ordre alphabétique" },
              ] as const).map((opt) => {
                const active = memberSort === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => { setMemberSort(opt.id); setSortOpen(false); }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-3 rounded-xl text-sm transition ${
                      active
                        ? "bg-primary/20 text-primary border border-primary/40"
                        : "bg-card/60 text-foreground border border-border/40 hover:border-primary/40"
                    }`}
                  >
                    <span className="font-medium text-left">{opt.label}</span>
                    {active && <Check size={16} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChatMembersPage;
