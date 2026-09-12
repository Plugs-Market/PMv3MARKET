import { useState, useEffect } from "react";
import { ArrowLeft, Crown, Shield, Users2, Radio, Globe, Hash, RefreshCw, Archive, Send, Trash2, Database, Terminal, UserPlus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { telegramInvoke } from "@/lib/telegram-admin/telegram-admin-client";
import AdminTelegramGroupModeration, { EMPTY_GROUP_MODERATION, type GroupModerationSettings } from "@/components/AdminTelegramGroupModeration";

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

interface AllowedUserMeta {
  user_id: number;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  photo_url?: string | null;
  resolved?: boolean;
}

interface ChatCommand {
  id: string;
  label: string;
  description: string;
}

interface AdminTelegramGroupDetailProps {
  group: TelegramGroup;
  onBack: () => void;}

const AdminTelegramGroupDetail = ({ group, onBack }: AdminTelegramGroupDetailProps) => {
  const [admins, setAdmins] = useState<GroupAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Archive state
  const [archiveEnabled, setArchiveEnabled] = useState(false);
  const [archiveCount, setArchiveCount] = useState(0);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayTarget, setReplayTarget] = useState<string>("");
  const [replaying, setReplaying] = useState(false);
  const [availableTargets, setAvailableTargets] = useState<TelegramGroup[]>([]);

  // Commandes de modération
  const [commands, setCommands] = useState<ChatCommand[]>([]);
  const [enabledCommands, setEnabledCommands] = useState<Record<string, boolean>>({});
  const [cmdSaving, setCmdSaving] = useState<string | null>(null);
  const [allowedMeta, setAllowedMeta] = useState<AllowedUserMeta[]>([]);
  const [allowedIds, setAllowedIds] = useState<number[]>([]);
  const [allowedInput, setAllowedInput] = useState("");
  const [allowedSaving, setAllowedSaving] = useState(false);
  const [moderation, setModeration] = useState<GroupModerationSettings>(EMPTY_GROUP_MODERATION);

  const sessionToken = localStorage.getItem("plugs_market_token");

  const fetchDetail = async () => {
    setLoading(true);
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "get_group_detail", session_token: sessionToken, chat_id: group.chat_id },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors du chargement");
        return;
      }
      setAdmins(data.admins || []);
      setCommands(data.commands || []);
      setEnabledCommands(data.enabled_chat_commands || {});
      setAllowedMeta(data.allowed_command_users_meta || []);
      setAllowedIds((data.allowed_command_users || []).map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n)));
      if (data.moderation_settings) setModeration(data.moderation_settings as GroupModerationSettings);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  const fetchArchiveStatus = async () => {
    try {
      const { data } = await telegramInvoke({
        body: { action: "get_archive_status", session_token: sessionToken, chat_id: group.chat_id },
      });
      if (data?.success) {
        setArchiveEnabled(!!data.is_enabled);
        setArchiveCount(data.message_count || 0);
      }
    } catch { /* ignore */ }
  };

  const fetchTargets = async () => {
    try {
      const { data } = await telegramInvoke({
        body: { action: "list_groups", session_token: sessionToken },
      });
      if (data?.success) {
        setAvailableTargets((data.groups || []).filter((g: TelegramGroup) =>
          g.chat_id !== group.chat_id && g.bot_status !== "left" && g.bot_status !== "kicked"
        ));
      }
    } catch { /* ignore */ }
  };

  const toggleArchive = async (next: boolean) => {
    setArchiveLoading(true);
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "toggle_archive", session_token: sessionToken, chat_id: group.chat_id, enable: next },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setArchiveEnabled(next);
      toast.success(next ? "Archivage activé" : "Archivage désactivé");
    } finally {
      setArchiveLoading(false);
    }
  };

  const handleReplay = async () => {
    if (!replayTarget) return;
    setReplaying(true);
    try {
      const { data, error } = await telegramInvoke({
        body: {
          action: "replay_archive",
          session_token: sessionToken,
          source_chat_id: group.chat_id,
          target_chat_id: Number(replayTarget),
        },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors du réimport");
        return;
      }
      toast.success(`${data.sent}/${data.total} messages réimportés`);
      setReplayOpen(false);
      setReplayTarget("");
    } finally {
      setReplaying(false);
    }
  };

  const handleDeleteArchive = async () => {
    if (!confirm("Supprimer définitivement toutes les sauvegardes de ce chat ?")) return;
    setArchiveLoading(true);
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "delete_archive", session_token: sessionToken, chat_id: group.chat_id },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      toast.success("Sauvegardes supprimées");
      setArchiveCount(0);
    } finally {
      setArchiveLoading(false);
    }
  };

  const isCmdEnabled = (id: string) => enabledCommands[id] !== false;

  const toggleChatCommand = async (command: string, enabled: boolean) => {
    setCmdSaving(command);
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "set_group_chat_command", session_token: sessionToken, chat_id: group.chat_id, command, enabled },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setEnabledCommands(data.enabled_chat_commands || {});
    } finally {
      setCmdSaving(null);
    }
  };

  const saveAllowedUsers = async (ids: number[]) => {
    setAllowedSaving(true);
    try {
      const { data, error } = await telegramInvoke({
        body: { action: "set_group_allowed_command_users", session_token: sessionToken, chat_id: group.chat_id, user_ids: ids },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setAllowedIds((data.allowed_command_users || []).map((v: any) => Number(v)));
      setAllowedMeta(data.allowed_command_users_meta || []);
      setAllowedInput("");
      toast.success("Liste mise à jour");
    } finally {
      setAllowedSaving(false);
    }
  };

  const addAllowedUsers = () => {
    const parsed = allowedInput
      .split(/[,\s]+/)
      .map((v) => Number(v.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (parsed.length === 0) {
      toast.error("Entre un ou plusieurs identifiants Telegram");
      return;
    }
    void saveAllowedUsers(Array.from(new Set([...allowedIds, ...parsed])));
  };

  const removeAllowedUser = (uid: number) => {
    void saveAllowedUsers(allowedIds.filter((n) => n !== uid));
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchDetail(), fetchArchiveStatus()]);
    setRefreshing(false);
    toast.success("Informations actualisées");
  };

  useEffect(() => {
    fetchDetail();
    fetchArchiveStatus();
    fetchTargets();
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
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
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
            <span className={`px-2 py-0.5 rounded-sm text-[10px] font-bold uppercase ${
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

      {/* Archive card */}
      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Archive size={18} className="text-primary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Sauvegarde chiffrée</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Capture en continu des messages (texte + médias) chiffrés AES-256-GCM sur le cloud.
                </p>
              </div>
            </div>
            <Switch
              checked={archiveEnabled}
              disabled={archiveLoading || false}
              onCheckedChange={toggleArchive}
            />
          </div>

          <div className="flex items-center justify-between p-2 rounded-lg bg-secondary/50">
            <span className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Database size={12} /> Messages archivés
            </span>
            <span className="text-sm font-bold text-primary font-mono">{archiveCount}</span>
          </div>

                      <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={archiveCount === 0 || availableTargets.length === 0}
                onClick={() => setReplayOpen(true)}
                className="gap-1"
              >
                <Send size={14} /> Réimporter
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={archiveCount === 0 || archiveLoading}
                onClick={handleDeleteArchive}
                className="gap-1 text-destructive hover:text-destructive"
              >
                <Trash2 size={14} /> Supprimer
              </Button>
            </div>

          {archiveEnabled && (
            <p className="text-[11px] text-muted-foreground/70 italic">
              ℹ️ Le bot doit être présent dans le {getTypeLabel(group.chat_type).toLowerCase()} pour capturer les messages. Pour les canaux, il doit être administrateur.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Replay dialog */}
      <Dialog open={replayOpen} onOpenChange={setReplayOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Réimporter les messages</DialogTitle>
            <DialogDescription>
              Republie les <strong>{archiveCount}</strong> messages sauvegardés (avec auteur et date d'origine en préfixe) dans le {getTypeLabel(group.chat_type).toLowerCase()} cible.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <label className="text-sm font-medium">Cible</label>
            <Select value={replayTarget} onValueChange={setReplayTarget}>
              <SelectTrigger>
                <SelectValue placeholder="Choisir un canal/groupe..." />
              </SelectTrigger>
              <SelectContent>
                {availableTargets.map((t) => (
                  <SelectItem key={t.chat_id} value={String(t.chat_id)}>
                    {t.title || `Chat ${t.chat_id}`} <span className="text-xs text-muted-foreground ml-1">· {getTypeLabel(t.chat_type)}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {availableTargets.length === 0 && (
              <p className="text-xs text-muted-foreground">Aucun autre canal/groupe disponible.</p>
            )}
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setReplayOpen(false)} disabled={replaying}>Annuler</Button>
            <Button onClick={handleReplay} disabled={!replayTarget || replaying}>
              {replaying ? "Envoi..." : "Lancer le réimport"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                      <span className="text-[9px] px-1 py-0.5 rounded-sm bg-secondary text-muted-foreground font-mono">bot</span>
                    )}
                  </p>
                  {admin.username && (
                    <p className="text-xs text-primary font-mono">@{admin.username}</p>
                  )}
                </div>
                <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-secondary text-muted-foreground font-medium shrink-0">
                  {getStatusLabel(admin.status)}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Utilisateurs autorisés aux commandes */}
      <Card className="bg-card card-neon-border mt-4">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <UserPlus size={18} className="text-primary shrink-0" />
            <p className="text-sm font-semibold text-foreground">Utilisateurs autorisés aux commandes</p>
          </div>
          <p className="text-xs text-muted-foreground">
            Ajoute des identifiants Telegram (séparés par une virgule) autorisés à utiliser les commandes de
            modération dans ce {group.chat_type === "channel" ? "canal" : "groupe"}, même s'ils ne sont pas administrateurs Telegram.
          </p>
          <Input
            value={allowedInput}
            onChange={(e) => setAllowedInput(e.target.value)}
            placeholder="123456789, 987654321"
            className="text-sm"
            inputMode="numeric"
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={addAllowedUsers} disabled={allowedSaving}>
              {allowedSaving ? "Résolution..." : "Ajouter"}
            </Button>
          </div>

          {allowedMeta.length > 0 ? (
            <div className="space-y-2 pt-2 border-t border-border/40">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Utilisateurs ajoutés ({allowedMeta.length})
              </p>
              {allowedMeta.map((u) => {
                const name = [u.first_name, u.last_name].filter(Boolean).join(" ")
                  || (u.resolved === false ? "Utilisateur inconnu" : `User ${u.user_id}`);
                return (
                  <div key={u.user_id} className="flex items-center gap-3 p-2 rounded-xl bg-background/50 border border-border/30">
                    <div className="w-9 h-9 rounded-full bg-secondary overflow-hidden flex items-center justify-center shrink-0">
                      {u.photo_url ? (
                        <img src={u.photo_url} alt={name} className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <span className="text-sm font-bold text-foreground">{(name || "?")[0].toUpperCase()}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground truncate">{name}</p>
                      <div className="flex items-center gap-2 text-[11px]">
                        {u.username ? <span className="text-primary font-mono truncate">@{u.username}</span> : null}
                        <span className="text-muted-foreground font-mono">{u.user_id}</span>
                      </div>
                      {u.resolved === false && (
                        <p className="text-[10px] text-destructive mt-0.5">Infos non trouvées (le bot ne voit pas cet utilisateur)</p>
                      )}
                    </div>
                    <button
                      onClick={() => removeAllowedUser(Number(u.user_id))}
                      disabled={allowedSaving}
                      className="text-muted-foreground hover:text-destructive transition-colors shrink-0 p-1"
                      title="Retirer"
                    >
                      <X size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground italic pt-1">Aucun utilisateur ajouté.</p>
          )}
        </CardContent>
      </Card>

      {/* Commandes de modération */}
      <Card className="bg-card card-neon-border mt-4">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Terminal size={18} className="text-primary shrink-0" />
            <p className="text-sm font-semibold text-foreground">Commandes admin</p>
          </div>
          <p className="text-xs text-muted-foreground">
            Activer ou désactiver chaque commande indépendamment dans ce {group.chat_type === "channel" ? "canal" : "groupe"}.
            Les commandes s'utilisent directement dans le chat, en réponse à un message ou avec un @pseudo.
          </p>
          <div className="space-y-2 pt-1">
            {commands.map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-3 p-2.5 rounded-xl bg-background/50 border border-border/30">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-mono font-semibold text-primary">{c.label}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{c.description}</p>
                </div>
                <Switch
                  checked={isCmdEnabled(c.id)}
                  onCheckedChange={(v) => toggleChatCommand(c.id, v)}
                  disabled={cmdSaving === c.id}
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Modération du groupe (groupes uniquement) */}
      {group.chat_type !== "channel" && !loading && (
        <AdminTelegramGroupModeration chatId={group.chat_id} initial={moderation} />
      )}
    </div>
  );
};

export default AdminTelegramGroupDetail;
