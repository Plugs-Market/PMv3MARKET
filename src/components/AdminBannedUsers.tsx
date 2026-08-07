import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { RefreshCw, Users, Search, ArrowLeft, Ban, ShieldCheck, Clock, Globe, Monitor, MessageSquare, Eye, Repeat } from "lucide-react";
import { parseUserAgent } from "@/lib/userAgent";
import { toast } from "sonner";
import IpLookupDialog from "@/components/IpLookupDialog";

interface BannedSiteUser {
  id: string;
  username: string;
  grade: string;
  grades: string[] | null;
  telegram_id: number | null;
  created_at: string;
  balance_eur: number;
  last_ip: string | null;
  last_ip_at: string | null;
  last_user_agent: string | null;
  banned_at: string | null;
  ban_until: string | null;
  ban_reason: string | null;
}

interface BannedTelegramUser {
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
  last_ip: string | null;
  last_user_agent: string | null;
}

interface BannedVisitor {
  subject_key: string;
  visitor_id: string;
  ban_reason: string | null;
  ban_until: string | null;
  banned_at: string;
  last_ip: string | null;
  last_user_agent: string | null;
  first_seen_at: string;
  last_seen_at: string;
  total_views: number;
}

const GRADES: { value: string; label: string; classes: string }[] = [
  { value: "membre", label: "Membre", classes: "bg-muted/40 text-muted-foreground border-border" },
  { value: "Clients", label: "Clients", classes: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  { value: "Admin", label: "Admin", classes: "bg-primary/20 text-primary border-primary/40" },
];
const gradeMeta = (g: string) =>
  GRADES.find((x) => x.value === g) ?? { value: g, label: g, classes: "bg-secondary text-foreground border-border" };

const AdminBannedUsers = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const token = localStorage.getItem("plugs_market_token");

  const [siteUsers, setSiteUsers] = useState<BannedSiteUser[]>([]);
  const [totalSiteBanned, setTotalSiteBanned] = useState(0);
  const [loadingSite, setLoadingSite] = useState(true);
  const [searchSite, setSearchSite] = useState("");

  const [tgUsers, setTgUsers] = useState<BannedTelegramUser[]>([]);
  const [totalTgBanned, setTotalTgBanned] = useState(0);
  const [loadingTg, setLoadingTg] = useState(true);
  const [searchTg, setSearchTg] = useState("");

  const [visitors, setVisitors] = useState<BannedVisitor[]>([]);
  const [totalVisBanned, setTotalVisBanned] = useState(0);
  const [loadingVis, setLoadingVis] = useState(true);
  const [searchVis, setSearchVis] = useState("");

  const [lookupIp, setLookupIp] = useState<string | null>(null);
  const [lookupIpOpen, setLookupIpOpen] = useState(false);

  const fetchBannedSiteUsers = async () => {
    if (!token || user?.grade !== "Admin") { setLoadingSite(false); return; }
    setLoadingSite(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "list_banned_users", session_token: token },
      });
      if (error || !data?.success) {
        if (data?.error && data.error !== "Accès refusé") toast.error(data.error);
        return;
      }
      setSiteUsers(data.users || []);
      setTotalSiteBanned(data.totalCount ?? (data.users || []).length);
    } catch { toast.error("Erreur de connexion"); } finally { setLoadingSite(false); }
  };

  const fetchBannedTgUsers = async () => {
    if (!token || user?.grade !== "Admin") { setLoadingTg(false); return; }
    setLoadingTg(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "list_banned_telegram_users", session_token: token },
      });
      if (error || !data?.success) {
        if (data?.error && data.error !== "Accès refusé") toast.error(data.error);
        return;
      }
      setTgUsers(data.users || []);
      setTotalTgBanned(data.totalCount ?? (data.users || []).length);
    } catch { toast.error("Erreur de connexion"); } finally { setLoadingTg(false); }
  };

  const handleUnbanSite = async (userId: string, username: string) => {
    if (!confirm(`Débannir l'utilisateur "${username}" ?`)) return;
    try {
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "unban_user", session_token: token, target_user_id: userId },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success(`${username} débanni`);
      fetchBannedSiteUsers();
    } catch { toast.error("Erreur de connexion"); }
  };

  const handleUnbanTg = async (chatId: number, name: string) => {
    if (!confirm(`Débannir l'utilisateur Telegram "${name}" ?`)) return;
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "unban_telegram_user", session_token: token, chat_id: chatId },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success(`${name} débanni`);
      fetchBannedTgUsers();
    } catch { toast.error("Erreur de connexion"); }
  };

  const fetchBannedVisitors = async () => {
    if (!token || user?.grade !== "Admin") { setLoadingVis(false); return; }
    setLoadingVis(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "list_banned_visitors", session_token: token },
      });
      if (error || !data?.success) {
        if (data?.error && data.error !== "Accès refusé") toast.error(data.error);
        return;
      }
      setVisitors(data.visitors || []);
      setTotalVisBanned(data.totalCount ?? (data.visitors || []).length);
    } catch { toast.error("Erreur de connexion"); } finally { setLoadingVis(false); }
  };

  const handleUnbanVisitor = async (visitorId: string) => {
    if (!confirm(`Débannir le visiteur "${visitorId.slice(0, 8)}…" ?`)) return;
    try {
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "unban_visitor", session_token: token, target_visitor_id: visitorId },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Visiteur débanni");
      fetchBannedVisitors();
    } catch { toast.error("Erreur de connexion"); }
  };

  useEffect(() => {
    if (!token || user?.grade !== "Admin") return;
    fetchBannedSiteUsers();
    fetchBannedTgUsers();
    fetchBannedVisitors();
  }, [token, user?.grade]);

  const filteredSite = siteUsers.filter((u) =>
    u.username.toLowerCase().includes(searchSite.toLowerCase()) ||
    (u.last_ip || "").toLowerCase().includes(searchSite.toLowerCase())
  );
  const filteredTg = tgUsers.filter((u) => {
    const q = searchTg.toLowerCase();
    return (u.username || "").toLowerCase().includes(q) ||
      (u.first_name || "").toLowerCase().includes(q) ||
      (u.last_name || "").toLowerCase().includes(q) ||
      String(u.chat_id).includes(q) ||
      (u.last_ip || "").toLowerCase().includes(q);
  });
  const filteredVis = visitors.filter((v) => {
    const q = searchVis.toLowerCase();
    return v.visitor_id.toLowerCase().includes(q) || (v.last_ip || "").toLowerCase().includes(q);
  });

  const formatDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={onBack} className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </button>
        <Ban className="text-destructive" size={24} />
        <h2 className="font-display text-xl font-bold neon-text text-destructive">Utilisateurs Bannis</h2>
      </div>

      <Tabs defaultValue="site" className="w-full">
        <TabsList className="w-full mb-4">
          <TabsTrigger value="site" className="flex-1 text-xs gap-1.5">
            <Users size={14} /> Site ({totalSiteBanned})
          </TabsTrigger>
          <TabsTrigger value="telegram" className="flex-1 text-xs gap-1.5">
            <MessageSquare size={14} /> TG ({totalTgBanned})
          </TabsTrigger>
          <TabsTrigger value="visitors" className="flex-1 text-xs gap-1.5">
            <Eye size={14} /> Visiteurs ({totalVisBanned})
          </TabsTrigger>
        </TabsList>

        {/* ===== BANNED SITE USERS ===== */}
        <TabsContent value="site">
          <div className="flex items-center gap-2 mb-4">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="text" placeholder="Rechercher par nom ou IP..." value={searchSite} onChange={(e) => setSearchSite(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-hidden focus:ring-2 focus:ring-primary" />
            </div>
            <Button variant="ghost" size="icon" onClick={fetchBannedSiteUsers} className="shrink-0"><RefreshCw size={18} /></Button>
          </div>

          <div className="mb-4 p-3 rounded-xl bg-destructive/10 border border-destructive/20">
            <p className="text-sm text-destructive font-medium">{filteredSite.length} utilisateur{filteredSite.length > 1 ? "s" : ""} banni{filteredSite.length > 1 ? "s" : ""}{searchSite && ` trouvé${filteredSite.length > 1 ? "s" : ""}`}</p>
          </div>

          {loadingSite ? (
            <p className="text-muted-foreground text-center py-12">Chargement...</p>
          ) : filteredSite.length === 0 ? (
            <p className="text-muted-foreground text-center py-12">Aucun utilisateur du site banni</p>
          ) : (
            <div className="space-y-3">
              {filteredSite.map((u) => (
                <div key={u.id} className="p-4 rounded-xl bg-card card-neon-border border-destructive/30">
                  <div className="flex items-center justify-between mb-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground truncate">{u.username}</p>
                      <p className="text-xs text-muted-foreground">
                        Inscrit le {new Date(u.created_at).toLocaleDateString("fr-FR")}
                        {u.telegram_id ? ` • TG: ${u.telegram_id}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1 shrink-0 ml-2 justify-end max-w-[60%]">
                      {((u.grades && u.grades.length > 0) ? u.grades : [u.grade || "membre"]).map((g) => {
                        const m = gradeMeta(g);
                        return (
                          <span key={g} className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border ${m.classes}`}>
                            {m.label}
                          </span>
                        );
                      })}
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border bg-destructive/20 text-destructive border-destructive/40">
                        Banni
                      </span>
                    </div>
                  </div>

                  <div className="mb-2 p-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs space-y-1">
                    {u.ban_reason && <p className="text-foreground"><span className="text-muted-foreground">Raison : </span>{u.ban_reason}</p>}
                    <p className="text-foreground flex items-center gap-1">
                      <Clock size={10} className="text-muted-foreground" />
                      <span className="text-muted-foreground">Banni le : </span>
                      {formatDate(u.banned_at)}
                    </p>
                    <p className="text-foreground flex items-center gap-1">
                      <ShieldCheck size={10} className="text-muted-foreground" />
                      <span className="text-muted-foreground">Expire : </span>
                      {u.ban_until ? formatDate(u.ban_until) : "Permanent"}
                    </p>
                  </div>

                  <div className="mb-2 py-1.5 px-3 rounded-lg bg-secondary/30 text-xs space-y-1">
                    <div className="flex items-center gap-2">
                      <Globe size={12} className="text-primary shrink-0" />
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">IP</span>
                      {u.last_ip ? (
                      <button type="button" onClick={() => { setLookupIp(u.last_ip!); setLookupIpOpen(true); }}
                          className="font-mono text-foreground truncate hover:text-primary hover:underline transition-colors">
                          {u.last_ip}
                        </button>
                      ) : (
                        <span className="font-mono text-muted-foreground">—</span>
                      )}
                    </div>
                    {(() => {
                      const ua = parseUserAgent(u.last_user_agent);
                      return (
                        <div className="flex items-center gap-2 pl-[18px]">
                          <Monitor size={11} className="text-muted-foreground shrink-0" />
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Matériel</span>
                          <span className="text-foreground/80 truncate" title={u.last_user_agent || ""}>
                            {ua?.label || "—"}
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex gap-2 mt-3 pt-3 border-t border-border">
                    <Button size="sm" variant="outline" className="text-xs gap-1.5 flex-1 text-primary hover:bg-primary/10"
                      onClick={() => handleUnbanSite(u.id, u.username)}>
                      <ShieldCheck size={14} /> Débannir
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* ===== BANNED TELEGRAM USERS ===== */}
        <TabsContent value="telegram">
          <div className="flex items-center gap-2 mb-4">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="text" placeholder="Rechercher par nom, ID ou IP..." value={searchTg} onChange={(e) => setSearchTg(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-hidden focus:ring-2 focus:ring-primary" />
            </div>
            <Button variant="ghost" size="icon" onClick={fetchBannedTgUsers} className="shrink-0"><RefreshCw size={18} /></Button>
          </div>

          <div className="mb-4 p-3 rounded-xl bg-destructive/10 border border-destructive/20">
            <p className="text-sm text-destructive font-medium">{filteredTg.length} utilisateur{filteredTg.length > 1 ? "s" : ""} Telegram banni{filteredTg.length > 1 ? "s" : ""}{searchTg && ` trouvé${filteredTg.length > 1 ? "s" : ""}`}</p>
          </div>

          {loadingTg ? (
            <p className="text-muted-foreground text-center py-12">Chargement...</p>
          ) : filteredTg.length === 0 ? (
            <p className="text-muted-foreground text-center py-12">Aucun utilisateur Telegram banni</p>
          ) : (
            <div className="space-y-3">
              {filteredTg.map((u) => (
                <div key={u.id} className="p-4 rounded-xl bg-card card-neon-border border-destructive/30">
                  <div className="flex items-start justify-between mb-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground truncate flex items-center gap-2">
                        {u.first_name || ""}{u.last_name ? ` ${u.last_name}` : ""}{!u.first_name && !u.last_name ? `Chat ${u.chat_id}` : ""}
                        <span className="px-1.5 py-0.5 rounded-sm bg-destructive/20 text-destructive text-[10px] font-bold uppercase">Banni</span>
                      </p>
                      {u.username && <p className="text-xs text-primary font-mono">@{u.username}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0 ml-2">
                      <div className="flex items-center gap-1.5">
                        <MessageSquare size={12} className="text-muted-foreground" />
                        <span className="text-xs font-bold text-muted-foreground">{u.message_count}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mb-2 p-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs space-y-1">
                    {u.ban_reason && <p className="text-foreground"><span className="text-muted-foreground">Raison : </span>{u.ban_reason}</p>}
                    <p className="text-foreground flex items-center gap-1">
                      <Clock size={10} className="text-muted-foreground" />
                      <span className="text-muted-foreground">Banni le : </span>
                      {formatDate(u.banned_at)}
                    </p>
                    <p className="text-foreground flex items-center gap-1">
                      <ShieldCheck size={10} className="text-muted-foreground" />
                      <span className="text-muted-foreground">Expire : </span>
                      {u.ban_until ? formatDate(u.ban_until) : "Permanent"}
                    </p>
                  </div>

                  <div className="mb-2 py-1.5 px-3 rounded-lg bg-secondary/30 text-xs space-y-1">
                    <div className="flex items-center gap-2">
                      <Globe size={12} className="text-primary shrink-0" />
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">IP</span>
                      {u.last_ip ? (
                      <button type="button" onClick={() => { setLookupIp(u.last_ip!); setLookupIpOpen(true); }}
                          className="font-mono text-foreground truncate hover:text-primary hover:underline transition-colors">
                          {u.last_ip}
                        </button>
                      ) : (
                        <span className="font-mono text-muted-foreground">—</span>
                      )}
                    </div>
                    {(() => {
                      const ua = parseUserAgent(u.last_user_agent);
                      return (
                        <div className="flex items-center gap-2 pl-[18px]">
                          <Monitor size={11} className="text-muted-foreground shrink-0" />
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Matériel</span>
                          <span className="text-foreground/80 truncate" title={u.last_user_agent || ""}>
                            {ua?.label || "—"}
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
                    <div><span className="block text-[10px] uppercase tracking-wider opacity-60">ID</span><span className="font-mono">{u.chat_id}</span></div>
                    <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Langue</span><span>{u.language_code || "—"}</span></div>
                    <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Premier contact</span><span>{formatDate(u.first_seen_at)}</span></div>
                    <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Dernier contact</span><span>{formatDate(u.last_seen_at)}</span></div>
                  </div>

                  <div className="flex gap-2 mt-3 pt-3 border-t border-border">
                    <Button size="sm" variant="outline" className="text-xs gap-1.5 flex-1 text-primary hover:bg-primary/10"
                      onClick={() => handleUnbanTg(u.chat_id, u.first_name || u.username || `Chat ${u.chat_id}`)}>
                      <ShieldCheck size={14} /> Débannir
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* ===== BANNED VISITORS ===== */}
        <TabsContent value="visitors">
          <div className="flex items-center gap-2 mb-4">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="text" placeholder="Rechercher par ID ou IP..." value={searchVis} onChange={(e) => setSearchVis(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-hidden focus:ring-2 focus:ring-primary" />
            </div>
            <Button variant="ghost" size="icon" onClick={fetchBannedVisitors} className="shrink-0"><RefreshCw size={18} /></Button>
          </div>

          <div className="mb-4 p-3 rounded-xl bg-destructive/10 border border-destructive/20">
            <p className="text-sm text-destructive font-medium">{filteredVis.length} visiteur{filteredVis.length > 1 ? "s" : ""} banni{filteredVis.length > 1 ? "s" : ""}{searchVis && ` trouvé${filteredVis.length > 1 ? "s" : ""}`}</p>
          </div>

          {loadingVis ? (
            <p className="text-muted-foreground text-center py-12">Chargement...</p>
          ) : filteredVis.length === 0 ? (
            <p className="text-muted-foreground text-center py-12">Aucun visiteur banni</p>
          ) : (
            <div className="space-y-3">
              {filteredVis.map((v) => {
                const ua = parseUserAgent(v.last_user_agent);
                return (
                  <div key={v.visitor_id} className="p-4 rounded-xl bg-card card-neon-border border-destructive/30">
                    <div className="flex items-center justify-between mb-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs text-foreground truncate" title={v.visitor_id}>
                          {v.visitor_id.slice(0, 8)}…{v.visitor_id.slice(-4)}
                        </p>
                        <p className="text-[10px] text-muted-foreground">Première visite : {formatDate(v.first_seen_at)}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="px-1.5 py-0.5 rounded-sm bg-secondary text-foreground/80 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                          <Repeat size={10} /> {v.total_views}×
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border bg-destructive/20 text-destructive border-destructive/40">
                          Banni
                        </span>
                      </div>
                    </div>

                    <div className="mb-2 p-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs space-y-1">
                      {v.ban_reason && <p className="text-foreground"><span className="text-muted-foreground">Raison : </span>{v.ban_reason}</p>}
                      <p className="text-foreground flex items-center gap-1">
                        <Clock size={10} className="text-muted-foreground" />
                        <span className="text-muted-foreground">Banni le : </span>
                        {formatDate(v.banned_at)}
                      </p>
                      <p className="text-foreground flex items-center gap-1">
                        <ShieldCheck size={10} className="text-muted-foreground" />
                        <span className="text-muted-foreground">Expire : </span>
                        {v.ban_until ? formatDate(v.ban_until) : "Permanent"}
                      </p>
                    </div>

                    <div className="mb-2 py-1.5 px-3 rounded-lg bg-secondary/30 text-xs space-y-1">
                      <div className="flex items-center gap-2">
                        <Globe size={12} className="text-primary shrink-0" />
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">IP</span>
                        {v.last_ip ? (
                          <button type="button" onClick={() => { setLookupIp(v.last_ip!); setLookupIpOpen(true); }}
                            className="font-mono text-foreground truncate hover:text-primary hover:underline transition-colors">
                            {v.last_ip}
                          </button>
                        ) : (
                          <span className="font-mono text-muted-foreground">—</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 pl-[18px]">
                        <Monitor size={11} className="text-muted-foreground shrink-0" />
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Matériel</span>
                        <span className="text-foreground/80 truncate" title={v.last_user_agent || ""}>
                          {ua?.label || "—"}
                        </span>
                      </div>
                    </div>

                    <div className="flex gap-2 mt-3 pt-3 border-t border-border">
                      <Button size="sm" variant="outline" className="text-xs gap-1.5 flex-1 text-primary hover:bg-primary/10"
                        onClick={() => handleUnbanVisitor(v.visitor_id)}>
                        <ShieldCheck size={14} /> Débannir
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <IpLookupDialog ip={lookupIp} open={lookupIpOpen} onOpenChange={(v) => { setLookupIpOpen(v); if (!v) setLookupIp(null); }} />
    </div>
  );
};

export default AdminBannedUsers;