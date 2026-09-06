import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { discordVerifyInvoke } from "@/lib/discord-verify/discord-verify-client";
import { adminUsersInvoke } from "@/lib/users/users-admin-client";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Trash2, UserCog, RefreshCw, Users, Search, Wallet, Check, X, MessageSquare, Ban, ShieldCheck, Clock, ArrowLeft, Radar, Globe, Monitor, Eye, EyeOff, Repeat, Send, Gift, Fingerprint, Copy, Loader2, History, Sparkles } from "lucide-react";
import { parseUserAgent } from "@/lib/userAgent";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import IpLookupDialog from "@/components/IpLookupDialog";
import UserSessionsDialog from "@/components/UserSessionsDialog";
import UserMovementsDialog from "@/components/UserMovementsDialog";
import SharedDeviceDialog from "@/components/SharedDeviceDialog";
import { telegramInvoke } from "@/lib/telegram-admin/telegram-admin-client";

const DiscordIcon = ({ size = 16, className }: { size?: number; className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M20.317 4.369A19.79 19.79 0 0 0 16.558 3a.07.07 0 0 0-.074.035c-.211.375-.444.864-.608 1.249a18.36 18.36 0 0 0-5.756 0A12.51 12.51 0 0 0 9.5 3.035.07.07 0 0 0 9.426 3 19.74 19.74 0 0 0 5.668 4.369a.06.06 0 0 0-.03.024C2.78 8.602 1.965 12.728 2.36 16.802a.08.08 0 0 0 .031.055 19.9 19.9 0 0 0 5.995 3.03.07.07 0 0 0 .076-.027c.462-.63.873-1.295 1.225-1.994a.07.07 0 0 0-.04-.098 13.12 13.12 0 0 1-1.872-.892.07.07 0 0 1-.008-.118c.126-.094.252-.192.372-.291a.07.07 0 0 1 .074-.01c3.927 1.793 8.18 1.793 12.061 0a.07.07 0 0 1 .075.01c.12.099.246.197.373.291a.07.07 0 0 1-.006.118c-.598.348-1.22.642-1.873.891a.07.07 0 0 0-.04.099c.36.698.772 1.363 1.225 1.993a.07.07 0 0 0 .076.028 19.84 19.84 0 0 0 6.002-3.03.08.08 0 0 0 .032-.054c.5-4.78-.838-8.872-3.548-12.41a.05.05 0 0 0-.028-.024ZM8.02 14.331c-1.183 0-2.157-1.085-2.157-2.418 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.094 2.157 2.418 0 1.333-.955 2.418-2.157 2.418Zm7.974 0c-1.183 0-2.157-1.085-2.157-2.418 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.094 2.157 2.418 0 1.333-.946 2.418-2.157 2.418Z"/>
  </svg>
);

const TelegramIcon = ({ size = 16, className }: { size?: number; className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M21.944 4.302c-.27-.227-.694-.26-1.137-.087h-.001c-.466.182-19.587 8.27-20.365 8.601-.142.05-1.378.516-1.25 1.541.114.918 1.107 1.298 1.228 1.342l4.862 1.663c.323 1.072 1.512 5.024 1.775 5.873.164.531.43 1.227 1.317 1.227.155 0 .322-.022.5-.072.605-.166 1.236-.728 1.555-1.026l3.044-2.823 4.769 3.713.115.07c.319.142.624.213.913.213.222 0 .425-.042.608-.126.622-.286.851-.882.875-.95l3.589-18.658c.146-.66-.055-1.227-.404-1.501Zm-13.218 13.06-1.673 4.366c-.04.106-.087.197-.142.272l-1.748-5.798 13.405-9.93-9.842 11.09Z"/>
  </svg>
);

interface DiscordVerifiedUser {
  id: string;
  discord_id: string;
  discord_username: string | null;
  discord_global_name: string | null;
  avatar: string | null;
  email: string | null;
  first_verified_at: string;
  last_verified_at: string;
  joins_count: number;
  verified_guilds?: { guild_id: string; guild_name: string | null }[];
  // Enrichissement via API Discord publique
  banner?: string | null;
  accent_color?: number | null;
  public_flags?: number | null;
  premium_type?: number | null;
  bot?: boolean | null;
  system?: boolean | null;
  avatar_decoration_url?: string | null;
  // Infos client capturées lors de la vérification
  last_ip?: string | null;
  last_ip_at?: string | null;
  last_user_agent?: string | null;
  last_accept_language?: string | null;
  last_country?: string | null;
  app_user_id?: string | null;
  is_banned?: boolean;
  ban_reason?: string | null;
  ban_until?: string | null;
  banned_at?: string | null;
  fp_combined_hash?: string | null;
  visitor_uid?: string | null;
  device_hash?: string | null;
}


// Discord public badges (from public_flags bitfield)
const DISCORD_BADGES: { bit: number; label: string; emoji: string }[] = [
  { bit: 1 << 0, label: "Discord Staff", emoji: "🛡️" },
  { bit: 1 << 1, label: "Partner", emoji: "🤝" },
  { bit: 1 << 2, label: "HypeSquad Events", emoji: "🎉" },
  { bit: 1 << 3, label: "Bug Hunter Lvl 1", emoji: "🐛" },
  { bit: 1 << 6, label: "HypeSquad Bravery", emoji: "🦁" },
  { bit: 1 << 7, label: "HypeSquad Brilliance", emoji: "💎" },
  { bit: 1 << 8, label: "HypeSquad Balance", emoji: "⚖️" },
  { bit: 1 << 9, label: "Early Supporter", emoji: "🌟" },
  { bit: 1 << 14, label: "Bug Hunter Lvl 2", emoji: "🐞" },
  { bit: 1 << 16, label: "Verified Bot Dev", emoji: "✅" },
  { bit: 1 << 17, label: "Moderator Alumni", emoji: "🎖️" },
  { bit: 1 << 18, label: "Active Developer", emoji: "🛠️" },
  { bit: 1 << 22, label: "Active Developer", emoji: "🛠️" },
];
const PREMIUM_LABELS: Record<number, string> = { 1: "Nitro Classic", 2: "Nitro", 3: "Nitro Basic" };

// Date de création du compte Discord à partir du snowflake
const DISCORD_EPOCH = 1420070400000n;
const snowflakeToDate = (id: string): Date | null => {
  try { return new Date(Number((BigInt(id) >> 22n) + DISCORD_EPOCH)); } catch { return null; }
};

const buildDiscordAvatarUrl = (raw: string | null, discordId: string): string | null => {
  if (!raw) return null;
  if (raw.startsWith("http")) return raw;
  const ext = raw.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${discordId}/${raw}.${ext}?size=128`;
};
const buildDiscordBannerUrl = (raw: string | null | undefined, discordId: string): string | null => {
  if (!raw) return null;
  if (raw.startsWith("http")) return raw;
  const ext = raw.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/banners/${discordId}/${raw}.${ext}?size=600`;
};

interface AdminUser {
  id: string;
  username: string;
  grade: string;
  grades: string[] | null;
  telegram_id: number | null;
  created_at: string;
  balance_eur: number;
  points_balance?: number | null;
  last_ip: string | null;
  last_ip_at: string | null;
  last_user_agent: string | null;
  is_banned?: boolean;
  ban_reason?: string | null;
  ban_until?: string | null;
  banned_at?: string | null;
  fp_combined_hash?: string | null;
  visitor_uid?: string | null;
  device_hash?: string | null;
}


interface TelegramUser {
  id: string;
  chat_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  language_code: string | null;
  first_seen_at: string;
  last_seen_at: string;
  message_count: number;
  is_banned: boolean;
  ban_reason: string | null;
  ban_until: string | null;
  banned_at: string | null;
  bot_source?: string | null;
  used_main_bot?: boolean;
  used_backup_bot?: boolean;
  last_ip?: string | null;
  last_ip_at?: string | null;
  last_user_agent?: string | null;
  fp_combined_hash?: string | null;
  visitor_uid?: string | null;
  device_hash?: string | null;
}


const GRADES: { value: string; label: string; classes: string }[] = [
  { value: "membre", label: "Membre", classes: "bg-muted/40 text-muted-foreground border-border" },
  { value: "Clients", label: "Clients", classes: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  { value: "Admin", label: "Admin", classes: "bg-primary/20 text-primary border-primary/40" },
];
const gradeMeta = (g: string) =>
  GRADES.find((x) => x.value === g) ?? { value: g, label: g, classes: "bg-secondary text-foreground border-border" };
const BAN_DURATIONS = [
  { value: "1", label: "1 heure" },
  { value: "6", label: "6 heures" },
  { value: "24", label: "1 jour" },
  { value: "72", label: "3 jours" },
  { value: "168", label: "1 semaine" },
  { value: "720", label: "1 mois" },
  { value: "permanent", label: "Permanent" },
];

const maskText = (text: string) => {
  if (text.length <= 2) return "••••";
  return text[0] + "•".repeat(Math.min(text.length - 2, 6)) + text[text.length - 1];
};
const maskId = (id: string) => id.slice(0, 4) + "••••" + id.slice(-4);
const maskNumber = (n: number) => {
  const s = String(n);
  if (s.length <= 2) return "••••";
  return s[0] + "•".repeat(s.length - 2) + s[s.length - 1];
};

const maskIp = (ip: string) => ip.replace(/[0-9a-fA-F]/g, "•");

const IpDisplayButton = ({ ip, onLookup, className, title, children }: { ip: string; onLookup: (ip: string) => void; className?: string; title?: string; children: React.ReactNode }) => {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onLookup(ip);
  };
  return (
    <button
      type="button"
      onClick={handleClick}
      onContextMenu={(e) => e.preventDefault()}
      className={className}
      title={title || "Voir les infos de l'IP"}
    >
      {children}
    </button>
  );
};

const CopyIpBtn = ({ ip }: { ip: string }) => {
  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard.writeText(ip).then(
      () => toast.success("IP copiée"),
      () => toast.error("Impossible de copier")
    );
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center justify-center h-5 w-5 rounded-sm hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors shrink-0"
      title="Copier l'IP"
      aria-label="Copier l'IP"
    >
      <Copy size={11} />
    </button>
  );
};


const FpRow = ({ hash, hidden, indent = true, showMissing = false, onShared, sharedCount, sharedKey }: { hash?: string | null; hidden?: boolean; indent?: boolean; showMissing?: boolean; onShared?: (hash: string) => void; sharedCount?: number; sharedKey?: string | null }) => {
  if (!hash && !showMissing) return null;
  const short = hash ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : "—";
  const copy = (e: React.MouseEvent) => {
    if (!hash) return;
    e.stopPropagation();
    navigator.clipboard.writeText(hash).then(
      () => toast.success("Fingerprint copié"),
      () => toast.error("Impossible de copier")
    );
  };
  const openShared = (e: React.MouseEvent) => {
    const key = sharedKey || hash;
    if (!key || !onShared) return;
    e.stopPropagation();
    onShared(key);
  };

  return (
    <div className={`flex items-center gap-2 min-w-0 ${indent ? "pl-[18px]" : ""}`}>
      <Fingerprint size={11} className="text-muted-foreground shrink-0" />
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Fingerprint</span>
      <span className="font-mono text-foreground/80 text-[11px] truncate min-w-0" title={hidden || !hash ? "" : hash}>
        {hash ? (hidden ? "••••••••" : short) : "—"}
      </span>
      {!hidden && hash && sharedCount && sharedCount >= 1 && (
        <button
          type="button"
          onClick={openShared}
          disabled={!onShared}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-bold shrink-0 hover:bg-amber-500/25 transition-colors disabled:cursor-default"
          title={`${sharedCount} sujets partagent cet appareil — cliquer pour voir`}
          aria-label="Voir l'appareil partagé"
        >
          <Users size={10} />
          {sharedCount}
        </button>
      )}
      {!hidden && hash && (
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center justify-center h-5 w-5 rounded-sm hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors"
          title="Copier le fingerprint complet"
          aria-label="Copier le fingerprint"
        >
          <Copy size={11} />
        </button>
      )}
    </div>
  );
};

const PAGE_VISIBLE = 50;

const InfiniteSentinel = ({ hasMore, onLoadMore }: { hasMore: boolean; onLoadMore: () => void }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!hasMore) return;
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) onLoadMore(); },
      { rootMargin: "300px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, onLoadMore]);
  if (!hasMore) return null;
  return (
    <div ref={ref} className="flex items-center justify-center py-6 text-muted-foreground gap-2 text-xs">
      <Loader2 size={16} className="animate-spin text-primary" />
      Chargement des suivants…
    </div>
  );
};

const AdminUsersList = ({ onBack, onNavigate }: { onBack?: () => void; onNavigate?: (tab: string) => void }) => {
  const { user } = useAuth();

  // Site users state
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [totalSiteUsers, setTotalSiteUsers] = useState(0);
  const [loadingSite, setLoadingSite] = useState(true);
  const [editingUser, setEditingUser] = useState<string | null>(null);
  const [editingGrades, setEditingGrades] = useState<string[]>([]);
  const [savingGrades, setSavingGrades] = useState(false);
  const [editingBalance, setEditingBalance] = useState<string | null>(null);
  const [balanceValue, setBalanceValue] = useState("");
  const [editingPoints, setEditingPoints] = useState<string | null>(null);
  const [pointsValue, setPointsValue] = useState("");
  const [movementsUser, setMovementsUser] = useState<{ id: string; username: string } | null>(null);
  const [searchSite, setSearchSite] = useState("");

  // Telegram users state
  const [tgUsers, setTgUsers] = useState<TelegramUser[]>([]);
  const [totalTgUsers, setTotalTgUsers] = useState(0);
  const [loadingTg, setLoadingTg] = useState(true);
  const [searchTg, setSearchTg] = useState("");
  const [banningUser, setBanningUser] = useState<TelegramUser | null>(null);
  const [banningSiteUser, setBanningSiteUser] = useState<AdminUser | null>(null);
  const [banReason, setBanReason] = useState("");
  const [banDuration, setBanDuration] = useState("24");
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [siteActionLoading, setSiteActionLoading] = useState<string | null>(null);
  const [banningDiscordUser, setBanningDiscordUser] = useState<DiscordVerifiedUser | null>(null);
  const [discordActionLoading, setDiscordActionLoading] = useState<string | null>(null);
  const [refreshingReach, setRefreshingReach] = useState(false);
  const [lookupIp, setLookupIp] = useState<string | null>(null);
  const [sessionsTarget, setSessionsTarget] = useState<{ userId?: string; chatId?: number; subjectKey?: string; title?: string } | null>(null);
  const [deviceLookup, setDeviceLookup] = useState<{ kind: "uid" | "fp" | "device"; value: string } | null>(null);

  // Détecte UID cookie (UUID v4, 36 caractères) ou fingerprint hash (sha256 hex, 64 caractères)
  const detectDeviceQuery = (q: string): { kind: "uid" | "fp"; value: string } | null => {
    const t = q.trim();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return { kind: "uid", value: t.toLowerCase() };
    if (/^[0-9a-f]{64}$/i.test(t)) return { kind: "fp", value: t.toLowerCase() };
    return null;
  };

  // Visiteurs (legacy — uniquement pour les sessions des utilisateurs inscrits/Telegram)
  interface VisitorRow {
    subject_key: string;
    visitor_id: string;
    display_label?: string;
  }


  const token = localStorage.getItem("plugs_market_token");

  // Discord verified users

  const [discordUsers, setDiscordUsers] = useState<DiscordVerifiedUser[]>([]);
  const [loadingDiscord, setLoadingDiscord] = useState(false);
  const [discordLoadedOnce, setDiscordLoadedOnce] = useState(false);
  const [searchDiscord, setSearchDiscord] = useState("");
  const discordFetchedAt = useRef(0);
  const fetchDiscordVerified = useCallback(async (force = true) => {
    // Anti-doublon : plusieurs déclencheurs (montage, changement d'onglet,
    // actions) peuvent demander la même liste en quelques secondes.
    if (!force && Date.now() - discordFetchedAt.current < 30_000) return;
    discordFetchedAt.current = Date.now();
    setLoadingDiscord(true);
    try {
      // 1) Fast pass — sans appels à l'API publique Discord (instantané)
      const fast = await discordVerifyInvoke( {
        body: { action: "list_verified", session_token: token, skip_enrich: true },
      });
      if (fast.data?.error) { toast.error(fast.data.error); return; }
      const baseUsers: DiscordVerifiedUser[] = fast.data?.users || [];
      setDiscordUsers(baseUsers);
      setLoadingDiscord(false);

      // 2) Enrichissement en arrière-plan (fusion par discord_id)
      const full = await discordVerifyInvoke( {
        body: { action: "list_verified", session_token: token },
      });
      if (full.data?.users) {
        const map = new Map<string, DiscordVerifiedUser>(
          (full.data.users as DiscordVerifiedUser[]).map((u) => [u.discord_id, u])
        );
        setDiscordUsers((prev) => prev.map((u) => map.get(u.discord_id) ?? u));
      }
      discordFetchedAt.current = Date.now();
    } catch { toast.error("Erreur de connexion"); } finally { setLoadingDiscord(false); }
  }, [token]);

  const filteredDiscord = useMemo(() => {
    const q = searchDiscord.toLowerCase();
    if (!q) return discordUsers;
    return discordUsers.filter((u) =>
      (u.discord_username || "").toLowerCase().includes(q)
      || (u.discord_global_name || "").toLowerCase().includes(q)
      || u.discord_id.includes(q)
      || (u.email || "").toLowerCase().includes(q)
      || (u.last_ip || "").toLowerCase().includes(q)
      || (u.fp_combined_hash || "").toLowerCase().includes(q)
      || (u.visitor_uid || "").toLowerCase().includes(q)
    );
  }, [discordUsers, searchDiscord]);


  // Pagination "infinite scroll" — affiche 50 utilisateurs puis charge les suivants à l'approche du bas
  const [visibleSite, setVisibleSite] = useState(PAGE_VISIBLE);
  const [visibleTg, setVisibleTg] = useState(PAGE_VISIBLE);
  const [visibleDiscord, setVisibleDiscord] = useState(PAGE_VISIBLE);

  // Toggle pour masquer les infos sensibles (IPs, IDs telegram, matériel, soldes)
  const [hideSensitive, setHideSensitive] = useState<boolean>(() => {
    try { return localStorage.getItem("admin_hide_sensitive") === "1"; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem("admin_hide_sensitive", hideSensitive ? "1" : "0"); } catch {}
  }, [hideSensitive]);
  const handleLookupIp = (ip: string) => {
    if (hideSensitive) {
      toast.info("Infos sensibles masquées — désactivez le masque pour ouvrir le lookup IP");
      return;
    }
    setLookupIp(ip);
  };

  const handleRefreshReachability = async () => {
    if (refreshingReach) return;
    const confirmed = window.confirm(
      "Vérifier maintenant quels utilisateurs sont réellement joignables par les bots ?\n\nChaque utilisateur sera testé via Telegram (sendChatAction). Les flags « Bot principal » / « Bot secours » seront mis à jour en conséquence. L'opération peut prendre jusqu'à 1 minute pour ~300 utilisateurs."
    );
    if (!confirmed) return;
    setRefreshingReach(true);
    const toastId = toast.loading("Vérification de la joignabilité en cours…");
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "refresh_user_reachability", session_token: token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de la vérification", { id: toastId });
        return;
      }
      const parts: string[] = [];
      if (data.main_checked) parts.push(`Principal : ${data.main_reachable}/${data.total}`);
      if (data.backup_checked) parts.push(`Secours : ${data.backup_reachable}/${data.total}`);
      toast.success(parts.join(" • ") || "Vérification terminée", { id: toastId });
      await fetchTgUsers();
    } catch {
      toast.error("Erreur de connexion", { id: toastId });
    } finally {
      setRefreshingReach(false);
    }
  };


  // ---- Site Users ----
  const fetchUsers = async () => {
    if (!user) return;
    setLoadingSite(true);
    try {
      // Les liaisons Discord sont chargées par fetchDiscordVerified() : on ne
      // duplique plus l'appel list_verified ici.
      const { data, error } = await adminUsersInvoke({
        body: { action: "list_users", session_token: token },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      setUsers(data.users);
      setTotalSiteUsers(data.totalCount ?? data.users.length);
    } catch { toast.error("Erreur de connexion"); } finally { setLoadingSite(false); }
  };


  const discordLinkByAppUserId = useMemo(() => {
    const m = new Map<string, DiscordVerifiedUser>();
    for (const d of discordUsers) if (d.app_user_id) m.set(d.app_user_id, d);
    return m;
  }, [discordUsers]);

  const saveGrades = async (targetId: string) => {
    if (!user) return;
    const finalGrades = editingGrades.length > 0 ? editingGrades : ["membre"];
    setSavingGrades(true);
    try {
      const { data, error } = await adminUsersInvoke({
        body: { action: "update_grades", session_token: token, target_user_id: targetId, new_grades: finalGrades },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Grades mis à jour");
      setEditingUser(null);
      setEditingGrades([]);
      fetchUsers();
    } catch { toast.error("Erreur de connexion"); } finally { setSavingGrades(false); }
  };

  const toggleEditingGrade = (g: string) => {
    setEditingGrades((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  const openGradeEditor = (u: AdminUser) => {
    const initial = (u.grades && u.grades.length > 0) ? u.grades : [u.grade || "membre"];
    setEditingGrades(initial);
    setEditingUser(u.id);
    setEditingBalance(null);
  };

  const updateBalance = async (targetId: string) => {
    if (!user) return;
    const numVal = parseFloat(balanceValue);
    if (isNaN(numVal) || numVal < 0) { toast.error("Montant invalide"); return; }
    try {
      const { data, error } = await adminUsersInvoke({
        body: { action: "update_balance", session_token: token, target_user_id: targetId, new_balance: numVal },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Solde mis à jour");
      setEditingBalance(null);
      fetchUsers();
    } catch { toast.error("Erreur de connexion"); }
  };

  const updatePoints = async (targetId: string) => {
    if (!user) return;
    const numVal = Math.floor(Number(pointsValue));
    if (!Number.isFinite(numVal) || numVal < 0) { toast.error("Valeur invalide"); return; }
    try {
      const { data, error } = await adminUsersInvoke({
        body: { action: "update_points", session_token: token, target_user_id: targetId, new_points: numVal },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Points mis à jour");
      setEditingPoints(null);
      fetchUsers();
    } catch { toast.error("Erreur de connexion"); }
  };

  const deleteUser = async (targetId: string, username: string) => {
    if (!user) return;
    if (!confirm(`Supprimer le compte "${username}" ? Cette action est irréversible.`)) return;
    try {
      const { data, error } = await adminUsersInvoke({
        body: { action: "delete_user", session_token: token, target_user_id: targetId },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Utilisateur supprimé");
      fetchUsers();
    } catch { toast.error("Erreur de connexion"); }
  };

  const handleBanSite = async () => {
    if (!banningSiteUser) return;
    setSiteActionLoading(banningSiteUser.id);
    try {
      const banUntil = banDuration === "permanent"
        ? null
        : new Date(Date.now() + parseInt(banDuration) * 3600 * 1000).toISOString();
      const { data, error } = await adminUsersInvoke({
        body: {
          action: "ban_user", session_token: token,
          target_user_id: banningSiteUser.id,
          ban_reason: banReason || null,
          ban_until: banUntil,
        },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success(`${banningSiteUser.username} banni — sessions révoquées`);
      setBanningSiteUser(null); setBanReason(""); setBanDuration("24");
      fetchUsers();
    } catch { toast.error("Erreur de connexion"); } finally { setSiteActionLoading(null); }
  };

  // ---- Telegram Users ----
  const fetchTgUsers = async () => {
    if (!token || user?.grade !== "Admin") { setLoadingTg(false); return; }
    setLoadingTg(true);
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "list_telegram_users", session_token: token },
      });
      if (error || !data?.success) {
        // Silence les 403 transitoires (session pas encore prête)
        if (data?.error && data.error !== "Accès refusé") toast.error(data.error);
        return;
      }
      setTgUsers(data.users || []);
      setTotalTgUsers(data.totalCount ?? (data.users || []).length);
    } catch { toast.error("Erreur de connexion"); } finally { setLoadingTg(false); }
  };

  const handleBan = async () => {
    if (!banningUser) return;
    setActionLoading(banningUser.chat_id);
    try {
      const { data, error } = await telegramInvoke({
        body: {
          action: "ban_telegram_user", session_token: token,
          chat_id: banningUser.chat_id, reason: banReason || null,
          duration_hours: banDuration === "permanent" ? null : parseInt(banDuration),
        },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success(`${banningUser.first_name || banningUser.username || "Utilisateur"} banni`);
      setBanningUser(null); setBanReason(""); setBanDuration("24");
      fetchTgUsers();
    } catch { toast.error("Erreur de connexion"); } finally { setActionLoading(null); }
  };

  const handleUnban = async (u: TelegramUser) => {
    setActionLoading(u.chat_id);
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "unban_telegram_user", session_token: token, chat_id: u.chat_id },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success(`${u.first_name || u.username || "Utilisateur"} débanni`);
      fetchTgUsers();
    } catch { toast.error("Erreur de connexion"); } finally { setActionLoading(null); }
  };

  const handleBanDiscord = async () => {
    if (!banningDiscordUser) return;
    setDiscordActionLoading(banningDiscordUser.id);
    try {
      const { data, error } = await discordVerifyInvoke( {
        body: {
          action: "ban_discord_user",
          session_token: token,
          id: banningDiscordUser.id,
          reason: banReason || null,
          duration_hours: banDuration === "permanent" ? null : parseInt(banDuration),
        },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      const guildsOk = (data?.guilds || []).filter((g: any) => g.ok).length;
      const guildsTotal = (data?.guilds || []).length;
      const extra: string[] = [];
      if (data?.propagation?.app_user) extra.push("compte site");
      if (data?.propagation?.telegram) extra.push("Telegram");
      toast.success(
        `Banni de ${guildsOk}/${guildsTotal} serveur${guildsTotal > 1 ? "s" : ""}` +
        (extra.length ? ` + ${extra.join(" + ")}` : "")
      );
      setBanningDiscordUser(null); setBanReason(""); setBanDuration("24");
      fetchDiscordVerified();
    } catch { toast.error("Erreur de connexion"); } finally { setDiscordActionLoading(null); }
  };

  const handleUnbanDiscord = async (u: DiscordVerifiedUser) => {
    setDiscordActionLoading(u.id);
    try {
      const { data, error } = await discordVerifyInvoke( {
        body: { action: "unban_discord_user", session_token: token, id: u.id },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Utilisateur débanni");
      fetchDiscordVerified();
    } catch { toast.error("Erreur de connexion"); } finally { setDiscordActionLoading(null); }
  };

  useEffect(() => {
    if (!token || user?.grade !== "Admin") return;
    fetchUsers();
    fetchTgUsers();
    setDiscordLoadedOnce(true);
    fetchDiscordVerified(false);

  }, [token, user?.grade]);

  const filteredSite = useMemo(() => {
    const q = searchSite.toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      u.username.toLowerCase().includes(q)
      || (u.last_ip || "").toLowerCase().includes(q)
      || (u.fp_combined_hash || "").toLowerCase().includes(q)
      || (u.visitor_uid || "").toLowerCase().includes(q)
    );
  }, [users, searchSite]);
  const filteredTg = useMemo(() => {
    const q = searchTg.toLowerCase();
    if (!q) return tgUsers;
    return tgUsers.filter((u) =>
      (u.username || "").toLowerCase().includes(q) ||
      (u.first_name || "").toLowerCase().includes(q) ||
      (u.last_name || "").toLowerCase().includes(q) ||
      String(u.chat_id).includes(q) ||
      (u.last_ip || "").toLowerCase().includes(q) ||
      (u.fp_combined_hash || "").toLowerCase().includes(q) ||
      (u.visitor_uid || "").toLowerCase().includes(q)
    );
  }, [tgUsers, searchTg]);

  // Reset le compteur visible quand la liste/recherche change
  useEffect(() => { setVisibleSite(PAGE_VISIBLE); }, [searchSite, users.length]);
  useEffect(() => { setVisibleTg(PAGE_VISIBLE); }, [searchTg, tgUsers.length]);
  useEffect(() => { setVisibleDiscord(PAGE_VISIBLE); }, [searchDiscord, discordUsers.length]);




  const siteIpCounts = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const u of users) if (u.last_ip) acc[u.last_ip] = (acc[u.last_ip] || 0) + 1;
    return acc;
  }, [users]);
  const tgIpCounts = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const u of tgUsers) if (u.last_ip) acc[u.last_ip] = (acc[u.last_ip] || 0) + 1;
    return acc;
  }, [tgUsers]);
  const discordIpCounts = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const u of discordUsers) if (u.last_ip) acc[u.last_ip] = (acc[u.last_ip] || 0) + 1;
    return acc;
  }, [discordUsers]);

  // Compteur global de sujets distincts par DEVICE.
  // device_hash = strict (install_id + UA) → distingue les installations navigateur.
  // fp_combined_hash = hardware seul (canvas+webgl+audio+envHw) → relie le même
  // appareil physique à travers Safari / Telegram WebView / Chrome.
  // On garde le plus grand des deux pour l'affichage du badge "X comptes".
  const deviceSharedCounts = useMemo(() => {
    const dev: Record<string, number> = {};
    const fp: Record<string, number> = {};
    const bumpDev = (h?: string | null) => { if (h) dev[h] = (dev[h] || 0) + 1; };
    const bumpFp = (h?: string | null) => { if (h) fp[h] = (fp[h] || 0) + 1; };
    for (const u of users) { bumpDev((u as any).device_hash); bumpFp((u as any).fp_combined_hash); }
    for (const u of tgUsers) { bumpDev((u as any).device_hash); bumpFp((u as any).fp_combined_hash); }
    for (const u of discordUsers) { bumpDev((u as any).device_hash); bumpFp((u as any).fp_combined_hash); }
    // Proxy : on annote sur device_hash le max(device, fp) pour les composants qui lisent par device_hash.
    const acc: Record<string, number> = { ...dev };
    // Expose aussi les fp counts via une clé séparée que les composants peuvent lire.
    (acc as any).__fp = fp;
    return acc;
  }, [users, tgUsers, discordUsers]);
  const fpSharedCounts = (deviceSharedCounts as any).__fp as Record<string, number>;

  const getSharedDeviceLookup = useCallback((deviceHash?: string | null, fpHash?: string | null) => {
    const dc = deviceHash ? deviceSharedCounts[deviceHash] || 1 : 1;
    const fc = fpHash ? fpSharedCounts[fpHash] || 1 : 1;
    const useFp = fc > dc;
    const kind: "device" | "fp" = useFp ? "fp" : (deviceHash ? "device" : "fp");
    const value = useFp ? (fpHash || deviceHash || "") : (deviceHash || fpHash || "");
    return { kind, value, count: Math.max(dc, fc) };
  }, [deviceSharedCounts, fpSharedCounts]);



  const formatDate = useCallback((iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), []);



  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        {onBack && (
          <button onClick={onBack} className="text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft size={20} />
          </button>
        )}
        <Users className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Utilisateurs</h2>
        <button
          type="button"
          onClick={() => setHideSensitive((v) => !v)}
          className={`p-1.5 rounded-md border transition-colors ${hideSensitive ? "bg-destructive/10 text-destructive border-destructive/30" : "bg-secondary/40 text-muted-foreground border-border hover:text-foreground"}`}
          title={hideSensitive ? "Afficher les infos sensibles" : "Masquer les infos sensibles (IP, ID, matériel, solde)"}
          aria-label="Basculer l'affichage des infos sensibles"
        >
          {hideSensitive ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate?.("banned")}
            className="relative p-1.5 rounded-md border border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors"
            title={`Utilisateurs bannis (${users.filter((u) => u.is_banned).length + tgUsers.filter((u) => u.is_banned).length})`}
            aria-label="Utilisateurs bannis"
          >
            <Ban size={16} />
            {(users.filter((u) => u.is_banned).length + tgUsers.filter((u) => u.is_banned).length) > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground flex items-center justify-center leading-none">
                {users.filter((u) => u.is_banned).length + tgUsers.filter((u) => u.is_banned).length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate?.("referrals")}
            className="p-1.5 rounded-md border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
            title="Parrainages"
            aria-label="Parrainages"
          >
            <Gift size={16} />
          </button>
        </div>
      </div>

      <Tabs defaultValue="site" className="w-full" onValueChange={(v) => { if (v === "discord" && !discordLoadedOnce) { setDiscordLoadedOnce(true); fetchDiscordVerified(false); } }}>
        <TabsList className="w-full mb-4 overflow-hidden p-0 h-auto rounded-md flex border border-border divide-x divide-border">
          <TabsTrigger value="site" className="flex-1 min-w-0 text-xs flex-col gap-0.5 py-2 rounded-none data-[state=active]:shadow-none" title={`Site (${totalSiteUsers})`} aria-label={`Site (${totalSiteUsers})`}>
            <Users size={16} />
            <span className="text-[10px] font-bold leading-none">{totalSiteUsers}</span>
          </TabsTrigger>
          <TabsTrigger value="telegram" className="flex-1 min-w-0 text-xs flex-col gap-0.5 py-2 rounded-none data-[state=active]:shadow-none" title={`Telegram (${totalTgUsers})`} aria-label={`Telegram (${totalTgUsers})`}>
            <TelegramIcon size={16} />
            <span className="text-[10px] font-bold leading-none">{totalTgUsers}</span>
          </TabsTrigger>
          <TabsTrigger value="discord" className="flex-1 min-w-0 text-xs flex-col gap-0.5 py-2 rounded-none data-[state=active]:shadow-none" title={`Discord (${discordUsers.length})`} aria-label={`Discord (${discordUsers.length})`}>
            <DiscordIcon size={16} />
            <span className="text-[10px] font-bold leading-none">{discordUsers.length}</span>
          </TabsTrigger>
        </TabsList>


        {/* ===== SITE USERS TAB ===== */}
        <TabsContent value="site">
          <div className="flex items-center gap-2 mb-4">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="text" placeholder="Rechercher par nom, IP, UID cookie ou fingerprint…" value={searchSite} onChange={(e) => setSearchSite(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-hidden focus:ring-2 focus:ring-primary" />
            </div>
            {detectDeviceQuery(searchSite) && (
              <Button
                size="sm"
                variant="outline"
                className="shrink-0 gap-1 text-[10px] border-primary/30 text-primary"
                onClick={() => setDeviceLookup(detectDeviceQuery(searchSite))}
                title="Rechercher tous les sujets partageant cette empreinte appareil"
              >
                <Users size={14} /> Appareil
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={fetchUsers} className="shrink-0"><RefreshCw size={18} /></Button>
          </div>




          {loadingSite ? (
            <p className="text-muted-foreground text-center py-12">Chargement...</p>
          ) : (
            <div className="space-y-3">
              {filteredSite.slice(0, visibleSite).map((u) => {
                const dLink = discordLinkByAppUserId.get(u.id);
                return (
                <div key={u.id} className={`p-4 rounded-xl bg-card card-neon-border ${u.is_banned ? "border-destructive/30 opacity-80" : ""}`}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground truncate">{u.username}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(u.created_at).toLocaleDateString("fr-FR")}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1 shrink-0 ml-2 justify-end max-w-[60%]">
                      {u.is_banned && <span className="px-1.5 py-0.5 rounded-sm bg-destructive/20 text-destructive text-[10px] font-bold uppercase">Banni</span>}
                      {((u.grades && u.grades.length > 0) ? u.grades : [u.grade || "membre"]).map((g) => {
                        const m = gradeMeta(g);
                        return (
                          <span key={g} className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border ${m.classes}`}>
                            {m.label}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Comptes liés Discord / Telegram */}
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    {dLink ? (
                      <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-[#5865F2]/15 border border-[#5865F2]/40 text-[11px] text-foreground max-w-full">
                        <DiscordIcon size={12} className="text-[#a5b3ff]" />

                        <span className="font-semibold text-[#a5b3ff]">Discord</span>
                        <span className="truncate max-w-[140px]">{dLink.discord_global_name || dLink.discord_username || dLink.discord_id}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-secondary/40 border border-border text-[10px] text-muted-foreground">
                        <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
                        Discord non lié
                      </span>
                    )}
                    {u.telegram_id ? (
                      <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-sky-500/15 border border-sky-500/40 text-[11px] text-foreground">
                        <Send size={11} className="text-sky-400" />
                        <span className="font-semibold text-sky-300">Telegram</span>
                        <span className="font-mono">{hideSensitive ? maskNumber(u.telegram_id) : u.telegram_id}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-secondary/40 border border-border text-[10px] text-muted-foreground">
                        <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
                        Telegram non lié
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 mb-2 py-2 px-3 rounded-lg bg-secondary/50">
                    <Wallet size={14} className="text-primary shrink-0" />
                    {editingBalance === u.id ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input type="number" step="0.01" min="0" value={balanceValue} onChange={(e) => setBalanceValue(e.target.value)}
                          className="flex-1 px-2 py-1 rounded-sm bg-background border border-border text-foreground text-sm focus:outline-hidden focus:ring-1 focus:ring-primary [font-size:16px_!important]" />
                        <span className="text-xs text-muted-foreground">€</span>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-primary" onClick={() => updateBalance(u.id)}><Check size={14} /></Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => setEditingBalance(null)}><X size={14} /></Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-1">
                        <span className="text-sm font-medium text-foreground">{hideSensitive ? "•••• €" : `${Number(u.balance_eur).toFixed(2)} €`}</span>
                        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs text-primary ml-auto"
                          onClick={() => { setEditingBalance(u.id); setBalanceValue(String(u.balance_eur)); setEditingPoints(null); setEditingUser(null); }}>Modifier</Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-primary" title="Transactions et mouvements"
                          onClick={() => setMovementsUser({ id: u.id, username: u.username })}><History size={14} /></Button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 mb-2 py-2 px-3 rounded-lg bg-amber-500/10 border border-amber-500/30">
                    <Sparkles size={14} className="text-amber-400 shrink-0" />
                    {editingPoints === u.id ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input type="number" step="1" min="0" value={pointsValue} onChange={(e) => setPointsValue(e.target.value)}
                          className="flex-1 px-2 py-1 rounded-sm bg-background border border-border text-foreground text-sm focus:outline-hidden focus:ring-1 focus:ring-primary [font-size:16px_!important]" />
                        <span className="text-xs text-muted-foreground">pts</span>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-primary" onClick={() => updatePoints(u.id)}><Check size={14} /></Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => setEditingPoints(null)}><X size={14} /></Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-1">
                        <span className="text-sm font-medium text-amber-300">{hideSensitive ? "•••• pts" : `${Number(u.points_balance ?? 0).toLocaleString("fr-FR")} pts`}</span>
                        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs text-amber-400 ml-auto"
                          onClick={() => { setEditingPoints(u.id); setPointsValue(String(Number(u.points_balance ?? 0))); setEditingBalance(null); setEditingUser(null); }}>Modifier</Button>
                      </div>
                    )}
                  </div>

                  <div className="mb-2 py-1.5 px-3 rounded-lg bg-secondary/30 text-xs space-y-1">
                    <div className="flex items-center gap-2">
                      <Globe size={12} className="text-primary shrink-0" />
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">IP</span>
                      {u.last_ip ? (
                        <>
                          <IpDisplayButton
                            ip={u.last_ip}
                            onLookup={handleLookupIp}
                            className="font-mono text-foreground truncate hover:text-primary hover:underline transition-colors"
                            title={u.last_ip_at ? `Clic long pour copier — Clic pour infos — ${new Date(u.last_ip_at).toLocaleString("fr-FR")}` : undefined}
                          >
                            {hideSensitive ? maskIp(u.last_ip) : u.last_ip}
                          </IpDisplayButton>
                          {siteIpCounts[u.last_ip] >= 1 && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-bold"
                              title={`${siteIpCounts[u.last_ip]} comptes partagent cette IP`}
                            >
                              <Users size={10} />
                              {siteIpCounts[u.last_ip]}
                            </span>
                          )}
                          {!hideSensitive && <CopyIpBtn ip={u.last_ip} />}

                        </>
                      ) : (
                        <span className="font-mono text-muted-foreground">—</span>
                      )}

                    </div>
                    {(() => { const lookup = getSharedDeviceLookup(u.device_hash, u.fp_combined_hash); return (<FpRow hash={u.fp_combined_hash} hidden={hideSensitive} showMissing sharedKey={lookup.value || undefined} sharedCount={lookup.count} onShared={(h) => setDeviceLookup({ kind: lookup.kind, value: lookup.value || h })} />); })()}
                    {(() => {
                      const ua = parseUserAgent(u.last_user_agent);
                      return (
                        <div className="flex items-center gap-2 pl-[18px]">
                          <Monitor size={11} className="text-muted-foreground shrink-0" />
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Matériel</span>
                          <span className="text-foreground/80 truncate" title={hideSensitive ? "" : (u.last_user_agent || "")}>
                            {hideSensitive ? "••••" : (ua?.label || "—")}
                          </span>
                        </div>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => {
                        const lookup = getSharedDeviceLookup(u.device_hash, u.fp_combined_hash);
                        if (lookup.value) setDeviceLookup({ kind: lookup.kind, value: lookup.value });
                        else setSessionsTarget({ userId: u.id, title: u.username });
                      }}

                      className="mt-1 ml-[18px] inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-semibold uppercase tracking-wider transition-colors"
                    >
                      <Clock size={10} /> Voir toutes les sessions
                    </button>
                  </div>

                  {u.is_banned && (
                    <div className="mb-3 p-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs space-y-1">
                      {u.ban_reason && <p className="text-foreground"><span className="text-muted-foreground">Raison : </span>{u.ban_reason}</p>}
                      <p className="text-foreground flex items-center gap-1">
                        <Clock size={10} className="text-muted-foreground" />
                        <span className="text-muted-foreground">Jusqu'au : </span>
                        {u.ban_until ? formatDate(u.ban_until) : "Permanent"}
                      </p>
                    </div>
                  )}

                  {editingUser === u.id ? (
                    <div className="mt-3 pt-3 border-t border-border space-y-3">
                      <p className="text-[11px] text-muted-foreground">Sélectionne un ou plusieurs grades pour cet utilisateur :</p>
                      <div className="flex flex-wrap gap-2">
                        {GRADES.map((g) => {
                          const active = editingGrades.includes(g.value);
                          return (
                            <button
                              key={g.value}
                              type="button"
                              onClick={() => toggleEditingGrade(g.value)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                                active
                                  ? `${g.classes} ring-2 ring-offset-2 ring-offset-background ring-primary/40`
                                  : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary"
                              }`}
                            >
                              {active && <Check size={12} />}
                              {g.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" className="flex-1 text-xs" onClick={() => saveGrades(u.id)} disabled={savingGrades}>
                          {savingGrades ? <RefreshCw size={14} className="animate-spin" /> : <><Check size={14} className="mr-1" /> Enregistrer</>}
                        </Button>
                        <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" onClick={() => { setEditingUser(null); setEditingGrades([]); }}>Annuler</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2 mt-3 pt-3 border-t border-border">
                      <Button size="sm" variant="outline" className="text-xs gap-1.5 flex-1"
                        onClick={() => openGradeEditor(u)}>
                        <UserCog size={14} /> Gérer les grades
                      </Button>
                      {u.id !== user?.id && (
                        <>
                          <Button size="sm" variant="outline" className="text-xs gap-1.5 text-destructive hover:bg-destructive/10 border-destructive/30"
                            onClick={() => { setBanningSiteUser(u); setBanReason(""); setBanDuration("24"); }}
                            title="Bannir l'utilisateur">
                            <Ban size={14} />
                          </Button>
                          <Button size="sm" variant="outline" className="text-xs gap-1.5 text-destructive hover:bg-destructive/10 border-destructive/30"
                            onClick={() => deleteUser(u.id, u.username)}>
                            <Trash2 size={14} />
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
              <InfiniteSentinel hasMore={visibleSite < filteredSite.length} onLoadMore={() => setVisibleSite((v) => v + PAGE_VISIBLE)} />
            </div>
          )}
        </TabsContent>

        {/* ===== TELEGRAM USERS TAB ===== */}
        <TabsContent value="telegram">
          <div className="flex items-center gap-2 mb-4">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="text" placeholder="Rechercher par nom, ID, IP ou fingerprint..." value={searchTg} onChange={(e) => setSearchTg(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-hidden focus:ring-2 focus:ring-primary" />
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleRefreshReachability}
              disabled={refreshingReach || loadingTg}
              className="shrink-0"
              title="Vérifier qui peut réellement recevoir les bots (après changement de token)"
            >
              <Radar size={18} className={refreshingReach ? "animate-pulse text-primary" : ""} />
            </Button>
            <Button variant="ghost" size="icon" onClick={fetchTgUsers} disabled={loadingTg || refreshingReach} className="shrink-0"><RefreshCw size={18} className={loadingTg ? "animate-spin" : ""} /></Button>
          </div>


          {loadingTg ? (
            <p className="text-muted-foreground text-center py-12">Chargement...</p>
          ) : filteredTg.length === 0 ? (
            <p className="text-muted-foreground text-center py-12">Aucun utilisateur Telegram trouvé</p>
          ) : (
            <div className="space-y-3">
              {filteredTg.slice(0, visibleTg).map((u) => (
                <Card key={u.id} className={`bg-card card-neon-border ${u.is_banned ? "border-destructive/30 opacity-80" : ""}`}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground truncate flex items-center gap-2">
                          {(u.first_name || "")}{u.last_name ? ` ${u.last_name}` : ""}{!u.first_name && !u.last_name ? `Chat ${hideSensitive ? maskNumber(u.chat_id) : u.chat_id}` : ""}
                          {u.is_banned && <span className="px-1.5 py-0.5 rounded-sm bg-destructive/20 text-destructive text-[10px] font-bold uppercase">Banni</span>}
                        </p>
                        {u.username && <p className="text-xs text-primary font-mono">@{u.username}</p>}
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0 ml-2">
                        <div className="flex items-center gap-1.5">
                          <MessageSquare size={12} className="text-muted-foreground" />
                          <span className="text-xs font-bold text-muted-foreground">{u.message_count}</span>
                        </div>
                        {(() => {
                          const usedMain = u.used_main_bot ?? (u.bot_source !== "backup");
                          const usedBackup = u.used_backup_bot ?? (u.bot_source === "backup");
                          return (
                            <div className="flex flex-col items-end gap-1">
                              {usedMain && (
                                <span className="px-1.5 py-0.5 rounded-sm bg-primary/20 text-primary text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                                  Bot principal
                                </span>
                              )}
                              {usedBackup && (
                                <span className="px-1.5 py-0.5 rounded-sm bg-accent/20 text-accent text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                                  Bot secours
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {u.is_banned && (
                      <div className="mb-3 p-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs space-y-1">
                        {u.ban_reason && <p className="text-foreground"><span className="text-muted-foreground">Raison : </span>{u.ban_reason}</p>}
                        <p className="text-foreground flex items-center gap-1">
                          <Clock size={10} className="text-muted-foreground" />
                          <span className="text-muted-foreground">Jusqu'au : </span>
                          {u.ban_until ? formatDate(u.ban_until) : "Permanent"}
                        </p>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
                      <div><span className="block text-[10px] uppercase tracking-wider opacity-60">ID</span><span className="font-mono">{hideSensitive ? maskNumber(u.chat_id) : u.chat_id}</span></div>
                      <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Langue</span><span>{u.language_code || "—"}</span></div>
                      <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Premier message</span><span>{formatDate(u.first_seen_at)}</span></div>
                      <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Dernier message</span><span>{formatDate(u.last_seen_at)}</span></div>
                      <div className="col-span-2">
                        <span className="block text-[10px] uppercase tracking-wider opacity-60">IP</span>
                        {u.last_ip ? (
                          <div className="flex items-center gap-2 flex-wrap">
                            <IpDisplayButton
                              ip={u.last_ip}
                              onLookup={handleLookupIp}
                              className="font-mono text-foreground hover:text-primary hover:underline transition-colors"
                              title={`Clic long pour copier — Clic pour infos${u.last_ip_at ? ` — ${new Date(u.last_ip_at).toLocaleString("fr-FR")}` : ""}`}
                            >
                              {hideSensitive ? maskIp(u.last_ip) : u.last_ip}
                            </IpDisplayButton>
                            {tgIpCounts[u.last_ip] >= 1 && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-bold"
                                title={`${tgIpCounts[u.last_ip]} comptes partagent cette IP`}
                              >
                                <Users size={10} />
                                {tgIpCounts[u.last_ip]}
                              </span>
                            )}
                            {!hideSensitive && <CopyIpBtn ip={u.last_ip} />}

                          </div>
                        ) : (
                          <span className="font-mono text-muted-foreground">— (en attente d'ouverture Mini App)</span>
                        )}

                        <div className="mt-1">{(() => { const lookup = getSharedDeviceLookup(u.device_hash, u.fp_combined_hash); return (<FpRow hash={u.fp_combined_hash} hidden={hideSensitive} indent={false} showMissing sharedKey={lookup.value || undefined} sharedCount={lookup.count} onShared={(h) => setDeviceLookup({ kind: lookup.kind, value: lookup.value || h })} />); })()}</div>
                        {(() => {
                          const ua = parseUserAgent(u.last_user_agent);
                          return (
                            <div className="flex items-center gap-1.5 mt-1">
                              <Monitor size={11} className="text-muted-foreground shrink-0" />
                              <span className="text-[10px] uppercase tracking-wider opacity-60">Matériel</span>
                              <span className="text-foreground/80 truncate" title={hideSensitive ? "" : (u.last_user_agent || "")}>
                                {hideSensitive ? "••••" : (ua?.label || "—")}
                              </span>
                            </div>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => {
                            const lookup = getSharedDeviceLookup(u.device_hash, u.fp_combined_hash);
                            if (lookup.value) setDeviceLookup({ kind: lookup.kind, value: lookup.value });
                            else setSessionsTarget({ chatId: u.chat_id, title: u.username || u.first_name || String(u.chat_id) });
                          }}

                          className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-semibold uppercase tracking-wider transition-colors"
                        >
                          <Clock size={10} /> Voir toutes les sessions
                        </button>
                      </div>
                    </div>

                                          <div className="mt-3 pt-3 border-t border-border">
                        {u.is_banned ? (
                          <Button size="sm" variant="outline" className="w-full text-xs gap-1.5" onClick={() => handleUnban(u)} disabled={actionLoading === u.chat_id}>
                            {actionLoading === u.chat_id ? <RefreshCw size={14} className="animate-spin" /> : <ShieldCheck size={14} />} Débannir
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" className="w-full text-xs gap-1.5 text-destructive hover:bg-destructive/10 border-destructive/30"
                            onClick={() => { setBanningUser(u); setBanReason(""); setBanDuration("24"); }}>
                            <Ban size={14} /> Bannir
                          </Button>
                        )}
                      </div>
                  </CardContent>
                </Card>
              ))}
              <InfiniteSentinel hasMore={visibleTg < filteredTg.length} onLoadMore={() => setVisibleTg((v) => v + PAGE_VISIBLE)} />
            </div>
          )}
        </TabsContent>

        {/* ===== DISCORD VERIFIED USERS TAB ===== */}
        <TabsContent value="discord">
          <div className="flex items-center gap-2 mb-4">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder="Rechercher par nom, ID Discord, IP ou fingerprint..."
                value={searchDiscord}
                onChange={(e) => setSearchDiscord(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-hidden focus:ring-2 focus:ring-primary"
              />
            </div>
            <Button variant="ghost" size="icon" onClick={() => fetchDiscordVerified(true)} disabled={loadingDiscord} className="shrink-0">
              <RefreshCw size={18} className={loadingDiscord ? "animate-spin" : ""} />
            </Button>
          </div>


          {loadingDiscord ? (
            <p className="text-muted-foreground text-center py-12">Chargement...</p>
          ) : filteredDiscord.length === 0 ? (
            <p className="text-muted-foreground text-center py-12">Aucun utilisateur Discord vérifié</p>
          ) : (
            <div className="space-y-3">
              {filteredDiscord.slice(0, visibleDiscord).map((u) => {
                const displayName = u.discord_global_name || u.discord_username || u.discord_id;
                const avatarUrl = buildDiscordAvatarUrl(u.avatar, u.discord_id);
                const bannerUrl = buildDiscordBannerUrl(u.banner, u.discord_id);
                const accentHex = typeof u.accent_color === "number"
                  ? `#${u.accent_color.toString(16).padStart(6, "0")}`
                  : null;
                const createdAt = snowflakeToDate(u.discord_id);
                const ageYears = createdAt ? ((Date.now() - createdAt.getTime()) / (365.25 * 24 * 3600 * 1000)) : null;
                const badges = typeof u.public_flags === "number"
                  ? Array.from(new Map(DISCORD_BADGES.filter((b) => (u.public_flags! & b.bit) !== 0).map((b) => [b.label, b])).values())
                  : [];
                const premiumLabel = u.premium_type && PREMIUM_LABELS[u.premium_type];
                return (
                  <Card key={u.id} className="bg-card card-neon-border overflow-hidden">
                    {bannerUrl ? (
                      <div className="h-20 w-full bg-cover bg-center" style={{ backgroundImage: `url(${bannerUrl})` }} aria-hidden="true" />
                    ) : (
                      <div className="h-20 w-full" style={{ backgroundColor: accentHex || "hsl(var(--secondary))" }} aria-hidden="true" />
                    )}
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        {avatarUrl ? (
                          <img
                            src={avatarUrl}
                            alt={displayName}
                            className="w-12 h-12 rounded-full shrink-0 border-2 border-card -mt-8 bg-card object-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-full shrink-0 bg-secondary border-2 border-card -mt-8 flex items-center justify-center">
                            <DiscordIcon size={20} className="text-muted-foreground" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-foreground truncate flex items-center gap-1.5 flex-wrap">
                            {displayName}
                            <DiscordIcon size={12} className="text-[#5865F2] shrink-0" />
                            {u.bot && <span className="px-1 py-0.5 rounded-sm bg-[#5865F2]/20 text-[#5865F2] text-[9px] font-bold uppercase">Bot</span>}
                            {premiumLabel && <span className="px-1 py-0.5 rounded-sm bg-pink-500/15 text-pink-400 text-[9px] font-bold uppercase">{premiumLabel}</span>}
                          </p>
                          {u.discord_username && (
                            <p className="text-xs text-primary font-mono truncate">@{u.discord_username}</p>
                          )}
                          <p className="text-[10px] text-muted-foreground font-mono truncate">ID : {hideSensitive ? "••••" : u.discord_id}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <span className="px-1.5 py-0.5 rounded-sm bg-primary/20 text-primary text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                            {u.joins_count} join{u.joins_count > 1 ? "s" : ""}
                          </span>
                          {u.is_banned ? (
                            <>
                              <span className="px-1.5 py-0.5 rounded-sm bg-destructive/20 text-destructive text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                                Banni
                              </span>
                              <Button size="sm" variant="outline" className="text-green-400 border-green-500/40 hover:bg-green-500/10 h-6 text-[10px] px-2 gap-1" disabled={discordActionLoading === u.id} onClick={() => handleUnbanDiscord(u)}>
                                {discordActionLoading === u.id ? <RefreshCw size={10} className="animate-spin" /> : <ShieldCheck size={10} />}
                                Débannir
                              </Button>
                            </>
                          ) : (
                            <Button size="sm" variant="outline" className="text-destructive border-destructive/40 hover:bg-destructive/10 h-6 text-[10px] px-2 gap-1" onClick={() => { setBanningDiscordUser(u); setBanReason(""); setBanDuration("24"); }}>
                              <Ban size={10} /> Bannir
                            </Button>
                          )}
                        </div>
                      </div>

                      {badges.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {badges.map((b) => (
                            <span key={b.label} title={b.label} className="px-1.5 py-0.5 rounded-sm bg-secondary text-foreground/80 text-[10px] font-medium inline-flex items-center gap-1">
                              <span aria-hidden="true">{b.emoji}</span>{b.label}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
                        <div className="col-span-2">
                          <span className="block text-[10px] uppercase tracking-wider opacity-60">Compte créé le</span>
                          <span className="text-foreground/90">{createdAt ? formatDate(createdAt.toISOString()) : "—"}{ageYears !== null && ` • ${ageYears.toFixed(1)} ans`}</span>
                        </div>
                        <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Email</span><span className="truncate block">{hideSensitive ? "••••" : (u.email || "—")}</span></div>
                        <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Serveurs</span><span>{u.verified_guilds?.length ?? 0}</span></div>
                        <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Première vérif.</span><span>{formatDate(u.first_verified_at)}</span></div>
                        <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Dernière vérif.</span><span>{formatDate(u.last_verified_at)}</span></div>
                        {accentHex && (
                          <div className="col-span-2 flex items-center gap-2">
                            <span className="text-[10px] uppercase tracking-wider opacity-60">Couleur</span>
                            <span className="inline-block w-4 h-4 rounded-sm border border-border" style={{ backgroundColor: accentHex }} />
                            <span className="font-mono text-foreground/80">{accentHex}</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 pt-3 border-t border-border py-1.5 px-3 rounded-lg bg-secondary/30 text-xs space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Globe size={12} className="text-primary shrink-0" />
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">IP</span>
                          {u.last_ip ? (
                            <>
                              <IpDisplayButton
                                ip={u.last_ip}
                                onLookup={handleLookupIp}
                                className="font-mono text-foreground truncate hover:text-primary hover:underline transition-colors"
                                title={u.last_ip_at ? `Clic long pour copier — Clic pour infos — ${new Date(u.last_ip_at).toLocaleString("fr-FR")}` : undefined}
                              >
                                {hideSensitive ? maskIp(u.last_ip) : u.last_ip}
                              </IpDisplayButton>
                              {discordIpCounts[u.last_ip] > 1 && (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-bold"
                                  title={`${discordIpCounts[u.last_ip]} comptes partagent cette IP`}
                                >
                                  <Users size={10} />
                                  {discordIpCounts[u.last_ip]}
                                </span>
                              )}
                              {!hideSensitive && <CopyIpBtn ip={u.last_ip} />}

                              {u.last_country && (
                                <span className="px-1.5 py-0.5 rounded-sm bg-secondary text-foreground/80 text-[10px] font-bold uppercase tracking-wider">
                                  {u.last_country}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="font-mono text-muted-foreground">—</span>
                          )}
                        </div>
                        {(() => { const dh = (u as any).device_hash as string | undefined; const fh = (u as any).fp_combined_hash as string | undefined; const lookup = getSharedDeviceLookup(dh, fh); return (<FpRow hash={fh} hidden={hideSensitive} showMissing sharedKey={lookup.value || undefined} sharedCount={lookup.count} onShared={(h) => setDeviceLookup({ kind: lookup.kind, value: lookup.value || h })} />); })()}
                        {(() => {
                          const ua = parseUserAgent(u.last_user_agent);
                          return (
                            <div className="flex items-center gap-2 pl-[18px]">
                              <Monitor size={11} className="text-muted-foreground shrink-0" />
                              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Matériel</span>
                              <span className="text-foreground/80 truncate" title={hideSensitive ? "" : (u.last_user_agent || "")}>
                                {hideSensitive ? "••••" : (ua?.label || "—")}
                              </span>
                            </div>
                          );
                        })()}
                        {u.last_accept_language && (
                          <div className="flex items-center gap-2 pl-[18px]">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Langue</span>
                            <span className="text-foreground/80 truncate font-mono">
                              {u.last_accept_language.split(",")[0]}
                            </span>
                          </div>
                        )}
                      </div>


                      {u.verified_guilds && u.verified_guilds.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-border flex flex-wrap gap-1.5">
                          {u.verified_guilds.map((g) => (
                            <span key={g.guild_id} className="px-2 py-0.5 rounded-sm bg-secondary text-foreground/80 text-[10px] font-medium">
                              {g.guild_name || g.guild_id}
                            </span>
                          ))}
                        </div>
                      )}

                      {u.is_banned && (
                        <div className="mt-3 p-2 rounded-lg bg-destructive/10 border border-destructive/30 text-xs space-y-0.5">
                          {u.ban_reason && (
                            <div><span className="text-muted-foreground">Raison : </span>{u.ban_reason}</div>
                          )}
                          <div>
                            <span className="text-muted-foreground">Jusqu'au : </span>
                            {u.ban_until ? formatDate(u.ban_until) : "Permanent"}
                          </div>
                          {u.banned_at && (
                            <div><span className="text-muted-foreground">Banni le : </span>{formatDate(u.banned_at)}</div>
                          )}
                        </div>
                      )}

                    </CardContent>
                  </Card>
                );
              })}
              <InfiniteSentinel hasMore={visibleDiscord < filteredDiscord.length} onLoadMore={() => setVisibleDiscord((v) => v + PAGE_VISIBLE)} />
            </div>
          )}
        </TabsContent>

      </Tabs>
      <IpLookupDialog ip={lookupIp} open={!!lookupIp} onOpenChange={(v) => !v && setLookupIp(null)} />

      {/* Dialog de bannissement — utilisateur du site */}
      <Dialog open={!!banningSiteUser} onOpenChange={(v) => !v && setBanningSiteUser(null)}>
        <DialogContent
          className="bg-card border-destructive/30 max-w-md"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2 text-base">
              <Ban size={18} /> Bannir {banningSiteUser?.username}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-[11px] text-muted-foreground">L'utilisateur sera déconnecté de toutes ses sessions et ne pourra plus se connecter pendant la durée du ban.</p>
            <div className="space-y-2">
              <Label className="text-xs">Raison du ban</Label>
              <Textarea placeholder="Spam, fraude, comportement abusif..." value={banReason} onChange={(e) => setBanReason(e.target.value)} className="text-xs min-h-[60px]" />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Durée</Label>
              <select
                value={banDuration}
                onChange={(e) => setBanDuration(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
              >
                {BAN_DURATIONS.map((d) => (<option key={d.value} value={d.value}>{d.label}</option>))}
              </select>
            </div>
            <Button variant="destructive" size="sm" className="w-full" onClick={handleBanSite} disabled={siteActionLoading === banningSiteUser?.id}>
              {siteActionLoading === banningSiteUser?.id ? <RefreshCw size={14} className="animate-spin" /> : <Ban size={14} />} Confirmer le ban
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog de bannissement — utilisateur Telegram */}
      <Dialog open={!!banningUser} onOpenChange={(v) => !v && setBanningUser(null)}>
        <DialogContent
          className="bg-card border-destructive/30 max-w-md"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2 text-base">
              <Ban size={18} /> Bannir {banningUser?.first_name || banningUser?.username || `Chat ${banningUser?.chat_id}`}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label className="text-xs">Raison du ban</Label>
              <Textarea placeholder="Spam, comportement abusif..." value={banReason} onChange={(e) => setBanReason(e.target.value)} className="text-xs min-h-[60px]" />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Durée</Label>
              <select
                value={banDuration}
                onChange={(e) => setBanDuration(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
              >
                {BAN_DURATIONS.map((d) => (<option key={d.value} value={d.value}>{d.label}</option>))}
              </select>
            </div>
            <Button variant="destructive" size="sm" className="w-full" onClick={handleBan} disabled={actionLoading === banningUser?.chat_id}>
              {actionLoading === banningUser?.chat_id ? <RefreshCw size={14} className="animate-spin" /> : <Ban size={14} />} Confirmer le ban
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog de bannissement — utilisateur Discord */}
      <Dialog open={!!banningDiscordUser} onOpenChange={(v) => !v && setBanningDiscordUser(null)}>
        <DialogContent
          className="bg-card border-destructive/30 max-w-md"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2 text-base">
              <Ban size={18} /> Bannir {banningDiscordUser?.discord_global_name || banningDiscordUser?.discord_username || banningDiscordUser?.discord_id}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label className="text-xs">Raison du ban</Label>
              <Textarea placeholder="Spam, comportement abusif..." value={banReason} onChange={(e) => setBanReason(e.target.value)} className="text-xs min-h-[60px]" />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Durée</Label>
              <select
                value={banDuration}
                onChange={(e) => setBanDuration(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
              >
                {BAN_DURATIONS.map((d) => (<option key={d.value} value={d.value}>{d.label}</option>))}
              </select>
            </div>
            <Button variant="destructive" size="sm" className="w-full" onClick={handleBanDiscord} disabled={discordActionLoading === banningDiscordUser?.id}>
              {discordActionLoading === banningDiscordUser?.id ? <RefreshCw size={14} className="animate-spin" /> : <Ban size={14} />} Confirmer le ban
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <UserSessionsDialog
        open={!!sessionsTarget}
        onOpenChange={(v) => !v && setSessionsTarget(null)}
        targetUserId={sessionsTarget?.userId ?? null}
        targetChatId={sessionsTarget?.chatId ?? null}
        targetSubjectKey={sessionsTarget?.subjectKey ?? null}
        title={sessionsTarget?.title}
        onIpClick={handleLookupIp}
        hideSensitive={hideSensitive}
      />
      <SharedDeviceDialog
        open={!!deviceLookup}
        onOpenChange={(v) => !v && setDeviceLookup(null)}
        lookup={deviceLookup}
      />
      <UserMovementsDialog
        userId={movementsUser?.id ?? null}
        username={movementsUser?.username ?? null}
        onClose={() => setMovementsUser(null)}
      />
    </div>
  );
};

export default AdminUsersList;
