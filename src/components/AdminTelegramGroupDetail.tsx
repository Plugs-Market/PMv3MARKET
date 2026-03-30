import { useState, useEffect } from "react";
import { ArrowLeft, Crown, Shield, Users2, Radio, Globe, Hash, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface TelegramGroup {
  id: string;
  chat_id: number;
  chat_type: string;
  title: string | null;
  username: string | null;
  member_count: number | null;
  bot_status: string;
  first_seen_at: string;
  last_seen_at: string;
  left_at: string | null;
}

interface GroupAdmin {
  user_id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  status: string;
  is_bot: boolean;
}

interface AdminTelegramGroupDetailProps {
  group: TelegramGroup;
  onBack: () => void;
}

const AdminTelegramGroupDetail = ({ group, onBack }: AdminTelegramGroupDetailProps) => {
  const [admins, setAdmins] = useState<GroupAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const sessionToken = localStorage.getItem("plugs_market_token");

  const fetchDetail = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "get_group_detail", session_token: sessionToken, chat_id: group.chat_id },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors du chargement");
        return;
      }
      setAdmins(data.admins || []);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchDetail();
    setRefreshing(false);
    toast.success("Informations actualisées");
  };

  useEffect(() => {
    fetchDetail();
  }, []);

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleString("fr-FR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });

  const getTypeIcon = (type: string) => {
    if (type === "channel") return <Radio size={20} className="text-primary" />;
    if (type === "supergroup") return <Globe size={20} className="text-primary" />;
    return <Hash size={20} className="text-primary" />;
  };

  const getTypeLabel = (type: string) => {
    if (type === "channel") return "Canal";
    if (type === "supergroup") return "Supergroupe";
    return "Groupe";
  };

  const getStatusIcon = (status: string) => {
    if (status === "creator") return <Crown size={14} className="text-yellow-400" />;
    if (status === "administrator") return <Shield size={14} className="text-primary" />;
    return null;
  };

  const getStatusLabel = (status: string) => {
    if (status === "creator") return "Créateur";
    if (status === "administrator") return "Admin";
    return "Membre";
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <button onClick={onBack} className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </button>
        {getTypeIcon(group.chat_type)}
        <h2 className="font-display text-xl font-bold neon-text truncate flex-1">
          {group.title || `Chat ${group.chat_id}`}
        </h2>
        <Button variant="ghost" size="icon" onClick={handleRefresh} disabled={refreshing} className="shrink-0">
          <RefreshCw size={18} className={refreshing ? "animate-spin" : ""} />
        </Button>
      </div>

      {/* Info card */}
      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Type</span>
            <span className="text-sm font-medium text-foreground">{getTypeLabel(group.chat_type)}</span>
          </div>
          {group.username && (
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Username</span>
              <span className="text-sm font-mono text-primary">@{group.username}</span>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">ID</span>
            <span className="text-sm font-mono text-foreground">{group.chat_id}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Membres</span>
            <span className="text-sm font-medium text-foreground flex items-center gap-1">
              <Users2 size={14} />
              {group.member_count ?? "—"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Statut du bot</span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
              group.bot_status === "administrator" 
                ? "bg-primary/20 text-primary" 
                : group.bot_status === "left" || group.bot_status === "kicked"
                ? "bg-destructive/20 text-destructive"
                : "bg-primary/20 text-primary"
            }`}>
              {group.bot_status === "administrator" ? "Admin" : group.bot_status === "member" ? "Membre" : group.bot_status === "kicked" ? "Expulsé" : "Quitté"}
            </span>
          </div>
          <div className="border-t border-border pt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
            <div>
              <span className="block text-[10px] uppercase tracking-wider opacity-60">Détecté le</span>
              <span>{formatDate(group.first_seen_at)}</span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider opacity-60">
                {group.left_at ? "Quitté le" : "Dernière activité"}
              </span>
              <span>{formatDate(group.left_at || group.last_seen_at)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Admins / Members list */}
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Shield size={16} className="text-primary" />
          {group.chat_type === "channel" ? "Administrateurs" : "Administrateurs & Modérateurs"}
        </h3>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-8 text-sm">Chargement...</p>
      ) : admins.length === 0 ? (
        <div className="text-center py-8 space-y-2">
          <Users2 size={32} className="mx-auto text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">Impossible de récupérer la liste</p>
          <p className="text-xs text-muted-foreground/60">Le bot doit être administrateur pour voir les membres</p>
        </div>
      ) : (
        <div className="space-y-2">
          {admins.map((admin) => (
            <Card key={admin.user_id} className="bg-card card-neon-border">
              <CardContent className="p-3 flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center shrink-0">
                  {admin.is_bot ? (
                    <span className="text-[10px] font-bold text-primary">BOT</span>
                  ) : (
                    <span className="text-sm font-bold text-foreground">
                      {(admin.first_name || "?")[0].toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground truncate flex items-center gap-1.5">
                    {getStatusIcon(admin.status)}
                    {admin.first_name}{admin.last_name ? ` ${admin.last_name}` : ""}
                    {admin.is_bot && (
                      <span className="text-[9px] px-1 py-0.5 rounded bg-secondary text-muted-foreground font-mono">bot</span>
                    )}
                  </p>
                  {admin.username && (
                    <p className="text-xs text-primary font-mono">@{admin.username}</p>
                  )}
                </div>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-muted-foreground font-medium shrink-0">
                  {getStatusLabel(admin.status)}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminTelegramGroupDetail;
