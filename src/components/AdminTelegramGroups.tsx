import { useState, useEffect } from "react";
import { ArrowLeft, Users2, RefreshCw, Hash, Globe, Lock, Radio, ChevronRight, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminTelegramGroupDetail from "@/components/AdminTelegramGroupDetail";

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

interface AdminTelegramGroupsProps {
  onBack: () => void;
  isReadOnly?: boolean;
}

const AdminTelegramGroups = ({ onBack, isReadOnly = false }: AdminTelegramGroupsProps) => {
  const [groups, setGroups] = useState<TelegramGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<TelegramGroup | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [checking, setChecking] = useState(false);

  const sessionToken = localStorage.getItem("plugs_market_token");

  const fetchGroups = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "list_groups", session_token: sessionToken },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors du chargement");
        return;
      }
      setGroups(data.groups || []);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await supabase.functions.invoke("admin-telegram", {
        body: { action: "refresh_groups", session_token: sessionToken },
      });
      await fetchGroups();
      toast.success("Webhook mis à jour et groupes actualisés");
    } catch {
      toast.error("Erreur");
    } finally {
      setRefreshing(false);
    }
  };

  const handleCheckHealth = async () => {
    setChecking(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "check_chats_health", session_token: sessionToken },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de la vérification");
        return;
      }
      const { total, banned, gone, ok } = data;
      await fetchGroups();
      if (banned === 0 && gone === 0) {
        toast.success(`✅ ${ok}/${total} chats OK`);
      } else {
        toast.warning(`Vérifié ${total} chats — ${banned} banni(s) · ${gone} parti(s) · ${ok} OK`);
      }
    } catch {
      toast.error("Erreur");
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    fetchGroups();
  }, []);

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleString("fr-FR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });

  const getTypeIcon = (type: string) => {
    if (type === "channel") return <Radio size={16} className="text-primary" />;
    if (type === "supergroup") return <Globe size={16} className="text-primary" />;
    return <Hash size={16} className="text-primary" />;
  };

  const getTypeLabel = (type: string) => {
    if (type === "channel") return "Canal";
    if (type === "supergroup") return "Supergroupe";
    return "Groupe";
  };

  const getStatusBadge = (status: string) => {
    if (status === "administrator") {
      return (<span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary text-[10px] font-bold uppercase">Admin</span>);
    }
    if (status === "member") {
      return (<span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary text-[10px] font-bold uppercase">Membre</span>);
    }
    if (status === "restricted") {
      return (<span className="px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-500 text-[10px] font-bold uppercase">Restreint</span>);
    }
    if (status === "banned") {
      return (<span className="px-1.5 py-0.5 rounded bg-destructive/20 text-destructive text-[10px] font-bold uppercase">⚠ Banni</span>);
    }
    if (status === "not_found") {
      return (<span className="px-1.5 py-0.5 rounded bg-destructive/20 text-destructive text-[10px] font-bold uppercase">Supprimé</span>);
    }
    if (status === "left" || status === "kicked") {
      return (<span className="px-1.5 py-0.5 rounded bg-destructive/20 text-destructive text-[10px] font-bold uppercase">{status === "kicked" ? "Expulsé" : "Quitté"}</span>);
    }
    return null;
  };

  const inactiveStatuses = ["left", "kicked", "banned", "not_found"];
  const activeGroups = groups.filter(g => !inactiveStatuses.includes(g.bot_status));
  const inactiveGroups = groups.filter(g => inactiveStatuses.includes(g.bot_status));

  if (selectedGroup) {
    return <AdminTelegramGroupDetail group={selectedGroup} onBack={() => setSelectedGroup(null)} isReadOnly={isReadOnly} />;
  }

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-6">
        <button onClick={onBack} className="text-muted-foreground hover:text-foreground transition-colors shrink-0">
          <ArrowLeft size={20} />
        </button>
        <Users2 className="text-primary shrink-0" size={22} />
        <h2 className="font-display text-xl font-bold neon-text truncate">Canaux & Groupes</h2>
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <Button variant="ghost" size="icon" onClick={handleCheckHealth} disabled={checking || loading} title="Vérifier l'état des chats (banni/supprimé)">
            <ShieldAlert size={18} className={checking ? "animate-pulse text-yellow-500" : ""} />
          </Button>
          <Button variant="ghost" size="icon" onClick={handleRefresh} disabled={refreshing} title="Rafraîchir le webhook">
            <RefreshCw size={18} className={refreshing ? "animate-spin" : ""} />
          </Button>
        </div>
      </div>

      <div className="mb-4 p-3 rounded-xl bg-primary/10 border border-primary/20">
        <p className="text-sm text-primary font-medium">
          {activeGroups.length} actif{activeGroups.length > 1 ? "s" : ""}
          {inactiveGroups.length > 0 && (
            <span className="text-muted-foreground"> • {inactiveGroups.length} inactif{inactiveGroups.length > 1 ? "s" : ""}</span>
          )}
        </p>
      </div>

      <div className="mb-4 p-3 rounded-xl bg-secondary/50 border border-border text-xs text-muted-foreground space-y-1">
        <p className="font-medium text-foreground">💡 Comment ça marche ?</p>
        <p>Le bot détecte automatiquement les groupes et canaux où il est ajouté. Ajoutez le bot dans un groupe ou canal, et il apparaîtra ici.</p>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : groups.length === 0 ? (
        <div className="text-center py-12 space-y-2">
          <Lock size={40} className="mx-auto text-muted-foreground/40" />
          <p className="text-muted-foreground">Aucun groupe ou canal détecté</p>
          <p className="text-xs text-muted-foreground/60">Ajoutez votre bot dans un groupe ou canal Telegram pour le voir apparaître ici</p>
        </div>
      ) : (
        <div className="space-y-3">
          {[...activeGroups, ...inactiveGroups].map((g) => (
            <Card key={g.id} className={`bg-card card-neon-border cursor-pointer hover:border-primary/50 transition-colors ${g.bot_status === "left" || g.bot_status === "kicked" ? "opacity-50" : ""}`} onClick={() => setSelectedGroup(g)}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between mb-2">
                  <div className="min-w-0 flex-1 flex items-center gap-2">
                    {getTypeIcon(g.chat_type)}
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate flex items-center gap-2">
                        {g.title || `Chat ${g.chat_id}`}
                        {getStatusBadge(g.bot_status)}
                      </p>
                      {g.username && (
                        <p className="text-xs text-primary font-mono">@{g.username}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    <span className="px-2 py-0.5 rounded-full bg-secondary text-[10px] font-medium text-muted-foreground">
                      {getTypeLabel(g.chat_type)}
                    </span>
                    <ChevronRight size={16} className="text-muted-foreground/40" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider opacity-60">ID</span>
                    <span className="font-mono">{g.chat_id}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider opacity-60">Membres</span>
                    <span className="flex items-center gap-1">
                      <Users2 size={10} />
                      {g.member_count ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider opacity-60">Détecté le</span>
                    <span>{formatDate(g.first_seen_at)}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider opacity-60">
                      {g.left_at ? "Quitté le" : "Dernière activité"}
                    </span>
                    <span>{formatDate(g.left_at || g.last_seen_at)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminTelegramGroups;
