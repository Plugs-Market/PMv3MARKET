import { useState, useEffect } from "react";
import { ArrowLeft, MessageSquare, RefreshCw, Lock, Unlock, Ban, Trash2, Loader2, UserX, UserCheck, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props {
  onBack: () => void;
  isReadOnly?: boolean;
}

interface ChatBan {
  id: string;
  user_id: string;
  username: string;
  reason: string;
  banned_at: string;
  expires_at: string | null;
  is_active: boolean;
}

const AdminChatManagement = ({ onBack, isReadOnly = false }: Props) => {
  const [chatEnabled, setChatEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [bans, setBans] = useState<ChatBan[]>([]);
  const [loadingBans, setLoadingBans] = useState(true);

  const [banUsername, setBanUsername] = useState("");
  const [banReason, setBanReason] = useState("");
  const [banDuration, setBanDuration] = useState("permanent");
  const [banning, setBanning] = useState(false);

  const [deleteMode, setDeleteMode] = useState<"all" | "period">("period");
  const [deleteDays, setDeleteDays] = useState("7");
  const [deleting, setDeleting] = useState(false);

  const sessionToken = localStorage.getItem("plugs_market_token");

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const { data } = await supabase.functions.invoke("group-chat", { body: { action: "get_chat_status" } });
      if (data?.success) setChatEnabled(data.chat_enabled);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  };

  const fetchBans = async () => {
    setLoadingBans(true);
    try {
      const { data } = await supabase.functions.invoke("group-chat", { body: { action: "get_bans", session_token: sessionToken } });
      if (data?.success) setBans(data.bans || []);
    } catch { /* ignore */ }
    finally { setLoadingBans(false); }
  };

  useEffect(() => { fetchStatus(); fetchBans(); }, []);

  const toggleChat = async () => {
    if (isReadOnly) return;
    setToggling(true);
    try {
      const { data } = await supabase.functions.invoke("group-chat", {
        body: { action: "toggle_chat", session_token: sessionToken, enabled: !chatEnabled },
      });
      if (data?.success) { setChatEnabled(!chatEnabled); toast.success(!chatEnabled ? "Tchat ouvert" : "Tchat fermé"); }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setToggling(false); }
  };

  const handleBan = async () => {
    if (isReadOnly || !banUsername.trim()) return;
    setBanning(true);
    try {
      const durationHours = banDuration === "permanent" ? null :
        banDuration === "1h" ? 1 : banDuration === "24h" ? 24 :
        banDuration === "7d" ? 168 : banDuration === "30d" ? 720 : null;

      const { data } = await supabase.functions.invoke("group-chat", {
        body: { action: "ban_user", session_token: sessionToken, username: banUsername.trim(), reason: banReason.trim(), duration_hours: durationHours },
      });
      if (data?.success) { toast.success(`${banUsername} banni du tchat`); setBanUsername(""); setBanReason(""); fetchBans(); }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setBanning(false); }
  };

  const handleUnban = async (banId: string) => {
    if (isReadOnly) return;
    try {
      const { data } = await supabase.functions.invoke("group-chat", { body: { action: "unban_user", session_token: sessionToken, ban_id: banId } });
      if (data?.success) { toast.success("Utilisateur débanni"); fetchBans(); }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
  };

  const handleDeleteMessages = async () => {
    if (isReadOnly) return;
    const confirmText = deleteMode === "all" ? "Supprimer TOUS les messages du tchat ?" : `Supprimer les messages de plus de ${deleteDays} jours ?`;
    if (!confirm(confirmText)) return;

    setDeleting(true);
    try {
      const { data } = await supabase.functions.invoke("group-chat", {
        body: { action: "bulk_delete_messages", session_token: sessionToken, mode: deleteMode, days: deleteMode === "period" ? parseInt(deleteDays) : undefined },
      });
      if (data?.success) toast.success(`${data.deleted_count || 0} messages supprimés`);
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setDeleting(false); }
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <MessageSquare className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Tchat</h2>
        <Button variant="ghost" size="icon" onClick={() => { fetchStatus(); fetchBans(); }} className="ml-auto shrink-0"><RefreshCw size={18} /></Button>
      </div>

      <div className="space-y-4">
        {/* Toggle chat */}
        <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            {chatEnabled ? <Unlock size={16} className="text-green-400" /> : <Lock size={16} className="text-destructive" />}
            Statut du tchat
          </h3>
          {loading ? (
            <Loader2 size={20} className="animate-spin text-primary" />
          ) : (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm">{chatEnabled ? "Tchat ouvert" : "Tchat fermé"}</p>
                <p className="text-xs text-muted-foreground">{chatEnabled ? "Les utilisateurs peuvent envoyer des messages" : "L'envoi de messages est désactivé"}</p>
              </div>
              {!isReadOnly && <Switch checked={chatEnabled} onCheckedChange={toggleChat} disabled={toggling} />}
            </div>
          )}
        </div>

        {/* Ban user */}
        <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <UserX size={16} className="text-orange-400" /> Bannir un utilisateur
          </h3>
          {!isReadOnly && (
            <>
              <div className="space-y-1">
                <Label className="text-xs">Pseudo exact</Label>
                <Input value={banUsername} onChange={(e) => setBanUsername(e.target.value)} placeholder="username" className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Raison (optionnel)</Label>
                <Input value={banReason} onChange={(e) => setBanReason(e.target.value)} placeholder="Spam, insultes..." className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Durée</Label>
                <div className="flex gap-1.5 flex-wrap">
                  {[{ id: "1h", label: "1h" }, { id: "24h", label: "24h" }, { id: "7d", label: "7 jours" }, { id: "30d", label: "30 jours" }, { id: "permanent", label: "Permanent" }].map(d => (
                    <button key={d.id} onClick={() => setBanDuration(d.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${banDuration === d.id ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground border border-border"}`}>
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              <Button size="sm" className="w-full gap-2" onClick={handleBan} disabled={banning || !banUsername.trim()}>
                <Ban size={14} /> {banning ? "Bannissement..." : "Bannir"}
              </Button>
            </>
          )}
          <div className="pt-2 border-t border-border/50">
            <p className="text-xs text-muted-foreground mb-2">Bans actifs ({bans.filter(b => b.is_active).length})</p>
            {loadingBans ? <Loader2 size={16} className="animate-spin text-primary" /> : bans.filter(b => b.is_active).length === 0 ? (
              <p className="text-xs text-muted-foreground">Aucun ban actif</p>
            ) : (
              <div className="space-y-2">
                {bans.filter(b => b.is_active).map(ban => (
                  <div key={ban.id} className="flex items-center justify-between p-2 rounded-lg bg-background/50 border border-border/30">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{ban.username}</p>
                      <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Clock size={9} />
                        {ban.expires_at ? `Expire ${new Date(ban.expires_at).toLocaleDateString("fr-FR")}` : "Permanent"}
                      </p>
                      {ban.reason && <p className="text-[10px] text-muted-foreground truncate">{ban.reason}</p>}
                    </div>
                    {!isReadOnly && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => handleUnban(ban.id)}>
                        <UserCheck size={14} className="text-green-400" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Delete messages */}
        <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Trash2 size={16} className="text-destructive" /> Supprimer des messages
          </h3>
          {!isReadOnly && (
            <>
              <div className="flex gap-2">
                <button onClick={() => setDeleteMode("period")}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium transition-all ${deleteMode === "period" ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground border border-border"}`}>Par période</button>
                <button onClick={() => setDeleteMode("all")}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium transition-all ${deleteMode === "all" ? "bg-destructive text-destructive-foreground" : "bg-secondary text-foreground border border-border"}`}>Tout supprimer</button>
              </div>
              {deleteMode === "period" && (
                <div className="space-y-1">
                  <Label className="text-xs">Messages de plus de X jours</Label>
                  <div className="flex gap-1.5 flex-wrap">
                    {["1", "3", "7", "14", "30"].map(d => (
                      <button key={d} onClick={() => setDeleteDays(d)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${deleteDays === d ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground border border-border"}`}>
                        {d} jour{parseInt(d) > 1 ? "s" : ""}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <Button variant="destructive" size="sm" className="w-full gap-2" onClick={handleDeleteMessages} disabled={deleting}>
                <Trash2 size={14} /> {deleting ? "Suppression..." : deleteMode === "all" ? "Supprimer tous les messages" : `Supprimer les messages > ${deleteDays}j`}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminChatManagement;
