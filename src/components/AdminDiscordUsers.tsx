import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Users, Link as LinkIcon, RefreshCw, Plus, Copy, Trash2, Power, ExternalLink, UserCheck, History, Send, Save, Pencil, FolderOpen, Globe, Monitor, Ban, ShieldCheck, X } from "lucide-react";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { parseUserAgent } from "@/lib/userAgent";
import { discordInvoke } from "@/lib/discord/discord-admin-client";

interface Props { onBack: () => void; }

type Guild = { id: string; name: string; icon: string | null };
type Role = { id: string; name: string; color: number; position: number; managed: boolean };
type EmbedConfig = {
  title?: string; description?: string; color?: string;
  thumbnail_url?: string; image_url?: string;
  footer_text?: string; author_name?: string; author_icon_url?: string;
  button_label?: string; button_emoji?: string;
  content?: string;
  log_channel_id?: string;
};
type Link = {
  id: string; token: string; label: string | null;
  guild_id: string; guild_name: string | null;
  role_id: string | null; role_name: string | null;
  max_uses: number | null; uses_count: number;
  expires_at: string | null; is_active: boolean;
  created_at: string; last_used_at: string | null;
  embed_config?: EmbedConfig | null;
  success_count?: number; fail_count?: number; unique_users_count?: number;
};
type Channel = { id: string; name: string; parent_id: string | null };
type VerifiedGuild = { guild_id: string; guild_name: string | null; present: boolean | null };
type VerifiedUser = {
  id: string; discord_id: string; discord_username: string | null;
  discord_global_name: string | null; avatar: string | null;
  email: string | null; first_verified_at: string; last_verified_at: string;
  token_expires_at: string | null; has_refresh: boolean; joins_count: number;
  verified_guilds?: VerifiedGuild[];
  banner?: string | null;
  accent_color?: number | null;
  public_flags?: number | null;
  premium_type?: number | null;
  bot?: boolean | null;
  system?: boolean | null;
  last_ip?: string | null;
  last_ip_at?: string | null;
  last_user_agent?: string | null;
  last_accept_language?: string | null;
  last_country?: string | null;
  is_banned?: boolean;
  ban_reason?: string | null;
  ban_until?: string | null;
  banned_at?: string | null;
};
type Use = {
  id: string; guild_id: string; guild_name: string | null;
  role_id: string | null; role_name: string | null;
  success: boolean; error_message: string | null; joined_at: string;
};

const DISCORD_BADGES: { bit: number; label: string; emoji: string }[] = [
  { bit: 1 << 0, label: "Discord Staff", emoji: "🛡️" },
  { bit: 1 << 1, label: "Partner", emoji: "🤝" },
  { bit: 1 << 2, label: "HypeSquad Events", emoji: "🎉" },
  { bit: 1 << 3, label: "Bug Hunter 1", emoji: "🐛" },
  { bit: 1 << 6, label: "HypeSquad Bravery", emoji: "💜" },
  { bit: 1 << 7, label: "HypeSquad Brilliance", emoji: "🧡" },
  { bit: 1 << 8, label: "HypeSquad Balance", emoji: "💚" },
  { bit: 1 << 9, label: "Early Supporter", emoji: "⭐" },
  { bit: 1 << 14, label: "Bug Hunter 2", emoji: "🐞" },
  { bit: 1 << 16, label: "Verified Bot", emoji: "✅" },
  { bit: 1 << 17, label: "Early Verified Dev", emoji: "🛠️" },
  { bit: 1 << 18, label: "Moderator Alumni", emoji: "🛡️" },
  { bit: 1 << 22, label: "Active Developer", emoji: "⚙️" },
];
const PREMIUM_LABELS: Record<number, string> = { 1: "Nitro Classic", 2: "Nitro", 3: "Nitro Basic" };
const snowflakeToDate = (id: string): Date | null => {
  try { return new Date(Number((BigInt(id) >> 22n)) + 1420070400000); } catch { return null; }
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
const maskIp = (ip: string) => ip.replace(/[0-9a-fA-F]/g, "•");

const formatDate = (iso: string | null) => {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); }
  catch { return "—"; }
};


const AdminDiscordUsers = ({ onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [tab, setTab] = useState<"links" | "users">("links");
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [redirectUri, setRedirectUri] = useState<string>("");
  const [siteBaseUrl, setSiteBaseUrl] = useState<string>("");

  // Links
  const [links, setLinks] = useState<Link[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newLink, setNewLink] = useState({ label: "", guild_id: "", role_id: "none", max_uses: "", expires_at: "", is_login_verifier: false });
  const [rolesForCreate, setRolesForCreate] = useState<Role[]>([]);

  // Edit link
  const [editingLink, setEditingLink] = useState<Link | null>(null);
  const [editForm, setEditForm] = useState({ label: "", guild_id: "", role_id: "none", max_uses: "", expires_at: "", is_active: true, is_login_verifier: false });
  const [rolesForEdit, setRolesForEdit] = useState<Role[]>([]);
  const [editSaving, setEditSaving] = useState(false);

  // Verified users
  const [users, setUsers] = useState<VerifiedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [search, setSearch] = useState("");

  // Rejoin dialog
  const [rejoinUser, setRejoinUser] = useState<VerifiedUser | null>(null);
  const [rejoinGuild, setRejoinGuild] = useState("");
  const [rejoinRole, setRejoinRole] = useState("none");
  const [rejoinRoles, setRejoinRoles] = useState<Role[]>([]);
  const [rejoinLoading, setRejoinLoading] = useState(false);

  // History
  const [historyUser, setHistoryUser] = useState<VerifiedUser | null>(null);
  const [historyUses, setHistoryUses] = useState<Use[]>([]);

  // Ban
  const [banningUser, setBanningUser] = useState<VerifiedUser | null>(null);
  const [banReason, setBanReason] = useState("");
  const [banDuration, setBanDuration] = useState("permanent");
  const [banLoading, setBanLoading] = useState(false);
  const [unbanLoading, setUnbanLoading] = useState<string | null>(null);


  // Publish embed dialog
  const [publishLink, setPublishLink] = useState<Link | null>(null);
  const [publishGuild, setPublishGuild] = useState("");
  const [publishChannel, setPublishChannel] = useState("");
  const [publishChannels, setPublishChannels] = useState<Channel[]>([]);
  const [publishEmbed, setPublishEmbed] = useState<EmbedConfig>({});
  const [libField, setLibField] = useState<null | "thumbnail_url" | "image_url">(null);
  const [publishSending, setPublishSending] = useState(false);
  const [publishSaving, setPublishSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<"thumbnail_url" | "image_url" | null>(null);

  const uploadImage = async (field: "thumbnail_url" | "image_url", file: File) => {
    if (file.size > 8 * 1024 * 1024) { toast.error("Image > 8 Mo"); return; }
    setUploadingField(field);
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      const { data, error } = await supabase.functions.invoke("discord-verify", {
        body: { action: "upload_image", session_token: sessionToken, data_url: dataUrl, filename: file.name },
      });
      if (error || data?.error) { toast.error(data?.error || "Échec upload"); return; }
      setPublishEmbed((prev) => ({ ...prev, [field]: data.url }));
      toast.success("Image uploadée");
    } finally { setUploadingField(null); }
  };

  const guildName = (id: string) => guilds.find((g) => g.id === id)?.name || id;

  const loadGuilds = async () => {
    const { data } = await discordInvoke({
      body: { action: "list_guilds", session_token: sessionToken },
    });
    if (data?.guilds) setGuilds(data.guilds.map((g: any) => ({ id: g.id, name: g.name, icon: g.icon })));
  };

  const loadLinks = async () => {
    setLoadingLinks(true);
    try {
      const { data } = await supabase.functions.invoke("discord-verify", {
        body: { action: "list_links", session_token: sessionToken },
      });
      if (data?.error) { toast.error(data.error); return; }
      setLinks(data?.links || []);
      if (data?.redirect_uri) setRedirectUri(data.redirect_uri);
      if (data?.site_base_url) setSiteBaseUrl(data.site_base_url);
    } finally { setLoadingLinks(false); }
  };

  const loadUsers = async () => {
    setLoadingUsers(true);
    try {
      const { data } = await supabase.functions.invoke("discord-verify", {
        body: { action: "list_verified", session_token: sessionToken },
      });
      if (data?.error) { toast.error(data.error); return; }
      setUsers(data?.users || []);
    } finally { setLoadingUsers(false); }
  };

  const [usersLoadedOnce, setUsersLoadedOnce] = useState(false);
  useEffect(() => { loadGuilds(); loadLinks(); /* eslint-disable-next-line */ }, []);
  useEffect(() => {
    if (tab === "users" && !usersLoadedOnce) {
      setUsersLoadedOnce(true);
      loadUsers();
    }
    /* eslint-disable-next-line */
  }, [tab]);

  useEffect(() => {
    if (tab !== "users" || users.length === 0) return;
    const pairs = users.flatMap((u) => (u.verified_guilds || [])
      .filter((g) => g.present === null)
      .map((g) => ({ user_id: u.id, discord_id: u.discord_id, guild_id: g.guild_id })));
    if (pairs.length === 0) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.functions.invoke("discord-verify", {
        body: { action: "check_verified_presence", session_token: sessionToken, pairs },
      });
      if (cancelled || !data?.presence) return;
      const status = new Map<string, boolean>(data.presence.map((p: any) => [`${p.user_id}:${p.guild_id}`, !!p.present]));
      setUsers((prev) => prev.map((u) => ({
        ...u,
        verified_guilds: (u.verified_guilds || []).map((g) => {
          const key = `${u.id}:${g.guild_id}`;
          return status.has(key) ? { ...g, present: status.get(key)! } : g;
        }),
      })));
    })();
    return () => { cancelled = true; };
  }, [tab, users, sessionToken]);

  const loadRolesFor = async (guildId: string, setter: (r: Role[]) => void) => {
    if (!guildId) { setter([]); return; }
    const { data } = await discordInvoke({
      body: { action: "list_roles", session_token: sessionToken, guild_id: guildId },
    });
    if (data?.roles) {
      const filtered = (data.roles as Role[])
        .filter((r) => r.id !== guildId && !r.managed)
        .sort((a, b) => b.position - a.position);
      setter(filtered);
    }
  };

  useEffect(() => { loadRolesFor(newLink.guild_id, setRolesForCreate); }, [newLink.guild_id, sessionToken]);
  useEffect(() => { loadRolesFor(rejoinGuild, setRejoinRoles); }, [rejoinGuild, sessionToken]);
  useEffect(() => { loadRolesFor(editForm.guild_id, setRolesForEdit); }, [editForm.guild_id, sessionToken]);

  const openEdit = (l: Link) => {
    setEditingLink(l);
    setEditForm({
      label: l.label || "",
      guild_id: l.guild_id,
      role_id: l.role_id || "none",
      max_uses: l.max_uses != null ? String(l.max_uses) : "",
      expires_at: l.expires_at ? new Date(l.expires_at).toISOString().slice(0, 16) : "",
      is_active: l.is_active,
      is_login_verifier: !!(l as any).is_login_verifier,
    });
  };

  const saveEdit = async () => {
    if (!editingLink) return;
    setEditSaving(true);
    try {
      const role = rolesForEdit.find((r) => r.id === editForm.role_id);
      const guild = guilds.find((g) => g.id === editForm.guild_id);
      const { data, error } = await supabase.functions.invoke("discord-verify", {
        body: {
          action: "update_link",
          session_token: sessionToken,
          id: editingLink.id,
          label: editForm.label.trim() || null,
          guild_id: editForm.guild_id,
          guild_name: guild?.name || null,
          role_id: editForm.role_id !== "none" ? editForm.role_id : null,
          role_name: editForm.role_id !== "none" ? (role?.name || null) : null,
          max_uses: editForm.max_uses ? Number(editForm.max_uses) : null,
          expires_at: editForm.expires_at ? new Date(editForm.expires_at).toISOString() : null,
          is_active: editForm.is_active,
          is_login_verifier: editForm.is_login_verifier,
        },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Lien mis à jour — la même URL fonctionne avec la nouvelle config");
      setEditingLink(null);
      loadLinks();
    } finally { setEditSaving(false); }
  };

  useEffect(() => {
    (async () => {
      if (!publishGuild) { setPublishChannels([]); return; }
      const { data } = await supabase.functions.invoke("discord-verify", {
        body: { action: "list_channels", session_token: sessionToken, guild_id: publishGuild },
      });
      if (data?.error) { toast.error(data.error); return; }
      setPublishChannels(data?.channels || []);
    })();
  }, [publishGuild, sessionToken]);

  const openPublish = (l: Link) => {
    setPublishLink(l);
    setPublishGuild(l.guild_id);
    setPublishChannel("");
    setPublishEmbed({
      title: "✅ Vérification Membre",
      description: `Cliquez sur le bouton ci-dessous pour lier votre compte Discord à **${l.guild_name || "ce serveur"}**${l.role_name ? ` et obtenir le rôle **${l.role_name}**` : ""}.`,
      color: "#5865F2",
      button_label: "Se vérifier",
      ...(l.embed_config || {}),
    });
  };

  const saveEmbed = async () => {
    if (!publishLink) return;
    setPublishSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("discord-verify", {
        body: { action: "save_embed", session_token: sessionToken, id: publishLink.id, embed_config: publishEmbed },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Personnalisation sauvegardée");
      loadLinks();
    } finally { setPublishSaving(false); }
  };

  const sendEmbed = async () => {
    if (!publishLink || !publishChannel) { toast.error("Choisissez un salon"); return; }
    setPublishSending(true);
    try {
      await supabase.functions.invoke("discord-verify", {
        body: { action: "save_embed", session_token: sessionToken, id: publishLink.id, embed_config: publishEmbed },
      });
      const { data, error } = await supabase.functions.invoke("discord-verify", {
        body: {
          action: "post_embed", session_token: sessionToken,
          id: publishLink.id, channel_id: publishChannel,
          content: publishEmbed.content || null,
        },
      });
      if (error || data?.error) { toast.error(data?.error || "Échec"); return; }
      toast.success("Embed publié sur Discord");
      setPublishLink(null);
    } finally { setPublishSending(false); }
  };

  const handleCreate = async () => {
    if (!newLink.guild_id) { toast.error("Choisissez un serveur"); return; }
    const role = rolesForCreate.find((r) => r.id === newLink.role_id);
    const guild = guilds.find((g) => g.id === newLink.guild_id);
    const { data, error } = await supabase.functions.invoke("discord-verify", {
      body: {
        action: "create_link",
        session_token: sessionToken,
        label: newLink.label.trim() || null,
        guild_id: newLink.guild_id,
        guild_name: guild?.name || null,
        role_id: newLink.role_id !== "none" ? newLink.role_id : null,
        role_name: role?.name || null,
        max_uses: newLink.max_uses ? Number(newLink.max_uses) : null,
        expires_at: newLink.expires_at ? new Date(newLink.expires_at).toISOString() : null,
        is_login_verifier: newLink.is_login_verifier,
      },
    });
    if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
    toast.success("Lien créé");
    setCreating(false);
    setNewLink({ label: "", guild_id: "", role_id: "none", max_uses: "", expires_at: "", is_login_verifier: false });
    loadLinks();
  };

  const toggleLink = async (link: Link) => {
    await supabase.functions.invoke("discord-verify", {
      body: { action: "update_link", session_token: sessionToken, id: link.id, is_active: !link.is_active },
    });
    loadLinks();
  };

  const deleteLink = async (id: string) => {
    if (!confirm("Supprimer ce lien ?")) return;
    await supabase.functions.invoke("discord-verify", {
      body: { action: "delete_link", session_token: sessionToken, id },
    });
    loadLinks();
  };

  const publicUrl = (token: string) => `${(siteBaseUrl || window.location.origin).replace(/\/+$/, "")}/discord-verify/${token}`;

  const copy = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Copié");
  };

  const handleRejoin = async () => {
    if (!rejoinUser || !rejoinGuild) return;
    setRejoinLoading(true);
    try {
      const role = rejoinRoles.find((r) => r.id === rejoinRole);
      const guild = guilds.find((g) => g.id === rejoinGuild);
      const { data, error } = await supabase.functions.invoke("discord-verify", {
        body: {
          action: "rejoin", session_token: sessionToken,
          verified_user_id: rejoinUser.id,
          guild_id: rejoinGuild,
          guild_name: guild?.name || null,
          role_id: rejoinRole !== "none" ? rejoinRole : null,
          role_name: role?.name || null,
        },
      });
      if (error || data?.error) { toast.error(data?.error || "Échec"); return; }
      toast.success(`${rejoinUser.discord_global_name || rejoinUser.discord_username} ajouté à ${guild?.name}`);
      setRejoinUser(null);
      setRejoinGuild(""); setRejoinRole("none");
    } finally { setRejoinLoading(false); }
  };

  const openHistory = async (u: VerifiedUser) => {
    setHistoryUser(u);
    setHistoryUses([]);
    const { data } = await supabase.functions.invoke("discord-verify", {
      body: { action: "list_user_uses", session_token: sessionToken, verified_user_id: u.id },
    });
    setHistoryUses(data?.uses || []);
  };

  const deleteUser = async (u: VerifiedUser) => {
    if (!confirm(`Supprimer ${u.discord_global_name || u.discord_username} de la base ?`)) return;
    await supabase.functions.invoke("discord-verify", {
      body: { action: "delete_verified", session_token: sessionToken, id: u.id },
    });
    loadUsers();
  };

  const handleBan = async () => {
    if (!banningUser) return;
    setBanLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("discord-verify", {
        body: {
          action: "ban_discord_user",
          session_token: sessionToken,
          id: banningUser.id,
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
      setBanningUser(null); setBanReason(""); setBanDuration("permanent");
      loadUsers();
    } finally { setBanLoading(false); }
  };

  const handleUnban = async (u: VerifiedUser) => {
    if (!confirm(`Débannir ${u.discord_global_name || u.discord_username || u.discord_id} ?`)) return;
    setUnbanLoading(u.id);
    try {
      const { data, error } = await supabase.functions.invoke("discord-verify", {
        body: { action: "unban_discord_user", session_token: sessionToken, id: u.id },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Utilisateur débanni");
      loadUsers();
    } finally { setUnbanLoading(null); }
  };


  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      (u.discord_username || "").toLowerCase().includes(q) ||
      (u.discord_global_name || "").toLowerCase().includes(q) ||
      u.discord_id.includes(q),
    );
  }, [users, search]);

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Users className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Utilisateurs Discord</h2>
      </div>


      <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
        <TabsList className="w-full grid grid-cols-2 mb-4">
          <TabsTrigger value="links"><LinkIcon size={14} className="mr-1" /> Liens</TabsTrigger>
          <TabsTrigger value="users"><UserCheck size={14} className="mr-1" /> Vérifiés ({users.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="links" className="space-y-3">
          <div className="flex gap-2">
            <Button onClick={() => setCreating(true)} className="flex-1"><Plus size={16} /> Nouveau lien</Button>
            <Button variant="ghost" size="icon" onClick={loadLinks} disabled={loadingLinks}>
              <RefreshCw size={18} className={loadingLinks ? "animate-spin" : ""} />
            </Button>
          </div>

          {links.length === 0 && !loadingLinks && (
            <Card className="bg-card card-neon-border">
              <CardContent className="py-6 text-center text-sm text-muted-foreground">
                Aucun lien créé. Créez-en un pour commencer.
              </CardContent>
            </Card>
          )}

          {links.map((l) => (
            <Card key={l.id} className="bg-card card-neon-border">
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{l.label || guildName(l.guild_id)}</div>
                    <div className="text-xs text-muted-foreground">
                      {guildName(l.guild_id)}{l.role_name ? ` • Rôle: ${l.role_name}` : " • Sans rôle"}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className={`text-xs px-2 py-0.5 rounded-sm ${l.is_active ? "bg-green-500/20 text-green-400" : "bg-muted text-muted-foreground"}`}>
                      {l.is_active ? "Actif" : "Inactif"}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => deleteLink(l.id)} className="h-6 w-6 p-0 text-destructive hover:bg-destructive/10" title="Supprimer">
                      <Trash2 size={12} />
                    </Button>
                  </div>
                </div>
                <div className="text-xs text-muted-foreground space-y-0.5">
                  <div>
                    Usages : {l.uses_count}{l.max_uses != null ? ` / ${l.max_uses}` : " (illimité)"}
                    {" • "}
                    <span className="text-foreground">{l.unique_users_count ?? 0}</span> utilisateur{(l.unique_users_count ?? 0) > 1 ? "s" : ""}
                  </div>
                  <div className="flex gap-3">
                    <span className="text-green-400">✓ {l.success_count ?? 0} succès</span>
                    <span className="text-red-400">✗ {l.fail_count ?? 0} échec{(l.fail_count ?? 0) > 1 ? "s" : ""}</span>
                  </div>
                  {l.expires_at && <div>Expire : {formatDate(l.expires_at)}</div>}
                  {l.last_used_at && <div>Dernier usage : {formatDate(l.last_used_at)}</div>}
                </div>
                <button onClick={() => copy(publicUrl(l.token))} className="w-full text-left font-mono text-xs text-primary truncate hover:underline inline-flex items-center gap-1">
                  <Copy size={12} /> {publicUrl(l.token)}
                </button>
                <div className="flex flex-wrap gap-2 pt-1 items-center">
                  <Button size="sm" variant="outline" onClick={() => window.open(publicUrl(l.token), "_blank")}>
                    <ExternalLink size={14} /> Tester
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => openEdit(l)}>
                    <Pencil size={14} /> Modifier
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => openPublish(l)}>
                    <Send size={14} /> Publier
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => toggleLink(l)}>
                    <Power size={14} /> {l.is_active ? "Désactiver" : "Activer"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="users" className="space-y-3">
          <div className="flex gap-2">
            <Input placeholder="Rechercher pseudo ou Discord ID" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Button variant="ghost" size="icon" onClick={loadUsers} disabled={loadingUsers}>
              <RefreshCw size={18} className={loadingUsers ? "animate-spin" : ""} />
            </Button>
          </div>

          {filteredUsers.length === 0 && !loadingUsers && (
            <Card className="bg-card card-neon-border">
              <CardContent className="py-6 text-center text-sm text-muted-foreground">
                Aucun utilisateur vérifié pour l'instant.
              </CardContent>
            </Card>
          )}

          {filteredUsers.map((u) => {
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
            const ua = parseUserAgent(u.last_user_agent);
            return (
              <Card key={u.id} className={`bg-card card-neon-border overflow-hidden ${u.is_banned ? "border-destructive/40 opacity-90" : ""}`}>
                {bannerUrl ? (
                  <div className="h-20 w-full bg-cover bg-center" style={{ backgroundImage: `url(${bannerUrl})` }} aria-hidden="true" />
                ) : accentHex ? (
                  <div className="h-12 w-full" style={{ backgroundColor: accentHex }} aria-hidden="true" />
                ) : null}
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
                      <div className="w-12 h-12 rounded-full shrink-0 bg-secondary border-2 border-card -mt-8 flex items-center justify-center text-muted-foreground">?</div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground truncate flex items-center gap-1.5 flex-wrap">
                        {displayName}
                        {u.bot && <span className="px-1 py-0.5 rounded-sm bg-[#5865F2]/20 text-[#5865F2] text-[9px] font-bold uppercase">Bot</span>}
                        {premiumLabel && <span className="px-1 py-0.5 rounded-sm bg-pink-500/15 text-pink-400 text-[9px] font-bold uppercase">{premiumLabel}</span>}
                      </p>
                      {u.discord_username && (
                        <p className="text-xs text-primary font-mono truncate">@{u.discord_username}</p>
                      )}
                      <p className="text-[10px] text-muted-foreground font-mono truncate">ID : {u.discord_id}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="px-1.5 py-0.5 rounded-sm bg-primary/20 text-primary text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                        {u.joins_count} join{u.joins_count > 1 ? "s" : ""}
                      </span>
                      {u.is_banned && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-destructive/20 text-destructive text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                          Banni
                        </span>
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
                    <div><span className="block text-[10px] uppercase tracking-wider opacity-60">Email</span><span className="truncate block">{u.email || "—"}</span></div>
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
                          <span
                            className="font-mono text-foreground truncate"
                            title={u.last_ip_at ? new Date(u.last_ip_at).toLocaleString("fr-FR") : undefined}
                          >
                            {u.last_ip}
                          </span>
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
                    <div className="flex items-center gap-2 pl-[18px]">
                      <Monitor size={11} className="text-muted-foreground shrink-0" />
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Matériel</span>
                      <span className="text-foreground/80 truncate" title={u.last_user_agent || ""}>
                        {ua?.label || "—"}
                      </span>
                    </div>
                    {u.last_accept_language && (
                      <div className="flex items-center gap-2 pl-[18px]">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Langue</span>
                        <span className="text-foreground/80 truncate font-mono">{u.last_accept_language.split(",")[0]}</span>
                      </div>
                    )}
                  </div>

                  {u.verified_guilds && u.verified_guilds.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-border">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Vérifié sur</div>
                      <div className="flex flex-wrap gap-1">
                        {u.verified_guilds.map((g) => (
                          <span
                            key={`v-${g.guild_id}`}
                            className={
                              g.present === null
                                ? "text-[10px] px-2 py-0.5 rounded-sm bg-muted text-muted-foreground border border-border"
                                : g.present
                                ? "text-[10px] px-2 py-0.5 rounded-sm bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                                : "text-[10px] px-2 py-0.5 rounded-sm bg-red-500/15 text-red-400 border border-red-500/30"
                            }
                            title={g.present === null ? "Vérification en cours" : g.present ? "Toujours présent sur ce serveur" : "Plus présent sur ce serveur"}
                          >
                            {g.guild_name || g.guild_id}
                          </span>
                        ))}
                      </div>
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

                  <div className="flex flex-wrap gap-2 mt-3">
                    <Button size="sm" variant="outline" onClick={() => { setRejoinUser(u); setRejoinGuild(""); setRejoinRole("none"); }} disabled={!u.has_refresh && (!u.token_expires_at || new Date(u.token_expires_at) < new Date())}>
                      <UserCheck size={14} /> Réinjecter
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openHistory(u)}>
                      <History size={14} /> Historique
                    </Button>
                    {u.is_banned ? (
                      <Button size="sm" variant="outline" className="text-green-400 border-green-500/40 hover:bg-green-500/10" disabled={unbanLoading === u.id} onClick={() => handleUnban(u)}>
                        {unbanLoading === u.id ? <RefreshCw size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                        Débannir
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="text-destructive border-destructive/40 hover:bg-destructive/10" onClick={() => { setBanningUser(u); setBanReason(""); setBanDuration("permanent"); }}>
                        <Ban size={14} /> Bannir
                      </Button>
                    )}
                    <Button size="sm" variant="destructive" onClick={() => deleteUser(u)} className="ml-auto">
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}

        </TabsContent>
      </Tabs>

      {/* Create link dialog */}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Nouveau lien de vérification</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Label (optionnel)</Label>
              <Input value={newLink.label} onChange={(e) => setNewLink({ ...newLink, label: e.target.value })} placeholder="Ex: Campagne décembre" />
            </div>
            <div>
              <Label>Serveur</Label>
              <Select value={newLink.guild_id} onValueChange={(v) => setNewLink({ ...newLink, guild_id: v, role_id: "none" })}>
                <SelectTrigger><SelectValue placeholder={guilds.length ? "Choisir un serveur" : "Aucun serveur détecté"} /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  {guilds.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">Aucun serveur. Vérifiez la config du bot.</div>}
                  {guilds.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Rôle à assigner (optionnel)</Label>
              <Select value={newLink.role_id} onValueChange={(v) => setNewLink({ ...newLink, role_id: v })} disabled={!newLink.guild_id}>
                <SelectTrigger><SelectValue placeholder="Aucun rôle" /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  <SelectItem value="none">Aucun rôle</SelectItem>
                  {rolesForCreate.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Max usages</Label>
                <Input type="number" min="1" value={newLink.max_uses} onChange={(e) => setNewLink({ ...newLink, max_uses: e.target.value })} placeholder="∞" />
              </div>
              <div>
                <Label>Expire le</Label>
                <Input type="datetime-local" value={newLink.expires_at} onChange={(e) => setNewLink({ ...newLink, expires_at: e.target.value })} />
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm p-2 rounded-sm border border-border bg-secondary/30 cursor-pointer">
              <input type="checkbox" checked={newLink.is_login_verifier} onChange={(e) => setNewLink({ ...newLink, is_login_verifier: e.target.checked })} className="mt-0.5" />
              <span>
                <span className="font-semibold text-foreground">Lien de vérification de connexion application</span>
                <span className="block text-[11px] text-muted-foreground">Si activé, ce lien sera utilisé par le widget « Lier mon Discord » des paramètres utilisateur (le 1er actif est sélectionné).</span>
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreating(false)}>Annuler</Button>
            <Button onClick={handleCreate}>Créer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit link dialog */}
      <Dialog open={!!editingLink} onOpenChange={(o) => !o && setEditingLink(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Modifier le lien</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-[11px] text-muted-foreground bg-muted/40 border border-border rounded-sm p-2">
              L'URL publique reste identique. Vos modifications s'appliqueront immédiatement aux prochaines utilisations.
            </p>
            <div>
              <Label>Label</Label>
              <Input value={editForm.label} onChange={(e) => setEditForm({ ...editForm, label: e.target.value })} placeholder="Ex: Campagne décembre" />
            </div>
            <div>
              <Label>Serveur</Label>
              <Select value={editForm.guild_id} onValueChange={(v) => setEditForm({ ...editForm, guild_id: v, role_id: "none" })}>
                <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  {guilds.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Rôle à assigner</Label>
              <Select value={editForm.role_id} onValueChange={(v) => setEditForm({ ...editForm, role_id: v })} disabled={!editForm.guild_id}>
                <SelectTrigger><SelectValue placeholder="Aucun rôle" /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  <SelectItem value="none">Aucun rôle</SelectItem>
                  {rolesForEdit.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {editingLink?.role_id && !rolesForEdit.find((r) => r.id === editingLink.role_id) && (
                <p className="text-[10px] text-amber-400 mt-1">
                  ⚠ L'ancien rôle « {editingLink.role_name || editingLink.role_id} » n'existe plus sur ce serveur. Choisissez-en un nouveau ou laissez « Aucun rôle ».
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Max usages</Label>
                <Input type="number" min="1" value={editForm.max_uses} onChange={(e) => setEditForm({ ...editForm, max_uses: e.target.value })} placeholder="∞" />
              </div>
              <div>
                <Label>Expire le</Label>
                <Input type="datetime-local" value={editForm.expires_at} onChange={(e) => setEditForm({ ...editForm, expires_at: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={editForm.is_active} onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })} />
              Lien actif
            </label>
            <label className="flex items-start gap-2 text-sm p-2 rounded-sm border border-border bg-secondary/30 cursor-pointer">
              <input type="checkbox" checked={editForm.is_login_verifier} onChange={(e) => setEditForm({ ...editForm, is_login_verifier: e.target.checked })} className="mt-0.5" />
              <span>
                <span className="font-semibold text-foreground">Vérificateur de connexion application</span>
                <span className="block text-[11px] text-muted-foreground">Si activé, ce lien sera utilisé par le widget « Lier mon Discord » dans les paramètres utilisateur.</span>
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditingLink(null)}>Annuler</Button>
            <Button onClick={saveEdit} disabled={editSaving || !editForm.guild_id}>
              {editSaving ? <RefreshCw size={14} className="animate-spin" /> : <><Save size={14} /> Enregistrer</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!rejoinUser} onOpenChange={(o) => !o && setRejoinUser(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Réinjecter {rejoinUser?.discord_global_name || rejoinUser?.discord_username}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Serveur cible</Label>
              <Select value={rejoinGuild} onValueChange={setRejoinGuild}>
                <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  {guilds.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Rôle</Label>
              <Select value={rejoinRole} onValueChange={setRejoinRole} disabled={!rejoinGuild}>
                <SelectTrigger><SelectValue placeholder="Aucun" /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  <SelectItem value="none">Aucun rôle</SelectItem>
                  {rejoinRoles.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejoinUser(null)}>Annuler</Button>
            <Button onClick={handleRejoin} disabled={!rejoinGuild || rejoinLoading}>
              {rejoinLoading ? <RefreshCw size={14} className="animate-spin" /> : "Réinjecter"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* History dialog */}
      <Dialog open={!!historyUser} onOpenChange={(o) => !o && setHistoryUser(null)}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Historique de {historyUser?.discord_global_name || historyUser?.discord_username}</DialogTitle></DialogHeader>
          <div className="space-y-2">
            {historyUses.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">Aucun historique</p>}
            {historyUses.map((u) => (
              <div key={u.id} className="border border-border rounded-sm p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{u.guild_name || u.guild_id}</span>
                  <span className={u.success ? "text-green-400" : "text-red-400"}>{u.success ? "OK" : "Échec"}</span>
                </div>
                <div className="text-muted-foreground">{u.role_name ? `Rôle: ${u.role_name}` : "Sans rôle"} • {formatDate(u.joined_at)}</div>
                {u.error_message && <div className="text-red-400 mt-1">{u.error_message}</div>}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Ban dialog */}
      <Dialog open={!!banningUser} onOpenChange={(o) => !o && setBanningUser(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Ban size={16} /> Bannir {banningUser?.discord_global_name || banningUser?.discord_username || banningUser?.discord_id}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-xs text-muted-foreground bg-muted/40 border border-border rounded-sm p-2">
              Cet utilisateur sera banni de <strong>tous les serveurs Discord</strong> où votre bot est présent et dispose de la permission « Bannir des membres ».
              Si son compte Discord est lié à un compte du site, le compte du site et son éventuel profil Telegram seront aussi bannis (multi-ban).
            </p>
            <div>
              <Label className="text-xs">Raison du ban</Label>
              <Textarea
                placeholder="Optionnel"
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                rows={2}
              />
            </div>
            <div>
              <Label className="text-xs">Durée</Label>
              <Select value={banDuration} onValueChange={setBanDuration}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  <SelectItem value="1">1 heure</SelectItem>
                  <SelectItem value="24">24 heures</SelectItem>
                  <SelectItem value="168">7 jours</SelectItem>
                  <SelectItem value="720">30 jours</SelectItem>
                  <SelectItem value="permanent">Permanent</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBanningUser(null)}>Annuler</Button>
            <Button variant="destructive" onClick={handleBan} disabled={banLoading}>
              {banLoading ? <RefreshCw size={14} className="animate-spin" /> : <Ban size={14} />}
              Confirmer le ban
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* Publish embed dialog */}
      <Dialog open={!!publishLink} onOpenChange={(o) => !o && setPublishLink(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Publier l'embed sur Discord</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Serveur</Label>
                <Select value={publishGuild} onValueChange={(v) => { setPublishGuild(v); setPublishChannel(""); }}>
                  <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
                  <SelectContent className="z-[1400] bg-popover">
                    {guilds.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Salon</Label>
                <Select value={publishChannel} onValueChange={setPublishChannel} disabled={!publishGuild}>
                  <SelectTrigger><SelectValue placeholder={publishChannels.length ? "Choisir" : "Aucun salon"} /></SelectTrigger>
                  <SelectContent className="z-[1400] bg-popover">
                    {publishChannels.map((c) => <SelectItem key={c.id} value={c.id}>#{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label>Salon de logs (optionnel)</Label>
              <Select value={publishEmbed.log_channel_id || "none"} onValueChange={(v) => setPublishEmbed({ ...publishEmbed, log_channel_id: v === "none" ? "" : v })} disabled={!publishGuild}>
                <SelectTrigger><SelectValue placeholder={publishChannels.length ? "Aucun (désactivé)" : "Choisissez d'abord un serveur"} /></SelectTrigger>
                <SelectContent className="z-[1400] bg-popover">
                  <SelectItem value="none">Aucun (désactivé)</SelectItem>
                  {publishChannels.map((c) => <SelectItem key={c.id} value={c.id}>#{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground mt-1">Si défini, un embed de succès/échec sera envoyé ici à chaque vérification.</p>
            </div>

            <div>
              <Label>Message hors embed (optionnel)</Label>
              <Input value={publishEmbed.content || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, content: e.target.value })} placeholder="Ex: @everyone" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Titre</Label>
                <Input value={publishEmbed.title || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, title: e.target.value })} />
              </div>
              <div>
                <Label>Couleur</Label>
                <div className="flex gap-2">
                  <input type="color" value={publishEmbed.color || "#5865F2"} onChange={(e) => setPublishEmbed({ ...publishEmbed, color: e.target.value })} className="h-10 w-12 rounded-sm border border-border bg-background" />
                  <Input value={publishEmbed.color || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, color: e.target.value })} placeholder="#5865F2" />
                </div>
              </div>
            </div>

            <div>
              <Label>Description (markdown Discord)</Label>
              <Textarea rows={5} value={publishEmbed.description || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, description: e.target.value })} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Auteur</Label>
                <Input value={publishEmbed.author_name || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, author_name: e.target.value })} />
              </div>
              <div>
                <Label>Footer</Label>
                <Input value={publishEmbed.footer_text || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, footer_text: e.target.value })} />
              </div>
            </div>

            {(["thumbnail_url", "image_url"] as const).map((field) => (
              <div key={field}>
                <Label>{field === "thumbnail_url" ? "Miniature (thumbnail)" : "Grande image"}</Label>
                <div className="flex flex-col gap-2">
                  {publishEmbed[field] && (
                    <div className="relative inline-block">
                      <img src={publishEmbed[field]} alt="" className={`rounded-sm border border-border ${field === "thumbnail_url" ? "w-20 h-20 object-cover" : "max-h-32"}`} />
                      <button onClick={() => setPublishEmbed({ ...publishEmbed, [field]: "" })} className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full w-5 h-5 flex items-center justify-center text-xs">×</button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <label className="flex-1">
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadImage(field, f); e.target.value = ""; }} />
                      <span className="inline-flex items-center justify-center gap-1 w-full text-xs px-3 py-2 border border-border rounded-sm cursor-pointer hover:bg-accent">
                        {uploadingField === field ? <RefreshCw size={12} className="animate-spin" /> : <Plus size={12} />}
                        {publishEmbed[field] ? "Remplacer" : "Choisir une image"}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setLibField(field)}
                      className="inline-flex items-center justify-center gap-1 text-xs px-3 py-2 border border-primary/30 text-primary rounded-sm hover:bg-primary/10"
                    >
                      <FolderOpen size={12} /> Bibliothèque
                    </button>
                  </div>
                  <Input className="text-xs" value={publishEmbed[field] || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, [field]: e.target.value })} placeholder="ou collez une URL https://..." />
                </div>
              </div>
            ))}


            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Texte du bouton</Label>
                <Input value={publishEmbed.button_label || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, button_label: e.target.value })} placeholder="Se vérifier" />
              </div>
              <div>
                <Label>Emoji bouton (optionnel)</Label>
                <Input value={publishEmbed.button_emoji || ""} onChange={(e) => setPublishEmbed({ ...publishEmbed, button_emoji: e.target.value })} placeholder="🔗" />
              </div>
            </div>

            {/* Preview */}
            <div>
              <Label className="text-xs text-muted-foreground">Aperçu</Label>
              <div className="rounded-md bg-[#2b2d31] p-3 text-sm text-white border-l-4" style={{ borderColor: publishEmbed.color || "#5865F2" }}>
                {publishEmbed.author_name && <div className="text-xs text-gray-300 mb-1">{publishEmbed.author_name}</div>}
                {publishEmbed.title && <div className="font-semibold mb-1">{publishEmbed.title}</div>}
                {publishEmbed.description && <div className="text-sm text-gray-200 whitespace-pre-wrap mb-2">{publishEmbed.description}</div>}
                {publishEmbed.image_url && <img src={publishEmbed.image_url} alt="" className="rounded-sm max-w-full mb-2" />}
                {publishEmbed.footer_text && <div className="text-xs text-gray-400 mt-2">{publishEmbed.footer_text}</div>}
                <div className="mt-2">
                  <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-[#4e5058] text-white text-sm">
                    {publishEmbed.button_emoji} {publishEmbed.button_label || "Se vérifier"} <ExternalLink size={12} />
                  </span>
                </div>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setPublishLink(null)}>Fermer</Button>
            <Button variant="outline" onClick={saveEmbed} disabled={publishSaving}>
              {publishSaving ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />} Sauvegarder
            </Button>
            <Button onClick={sendEmbed} disabled={!publishChannel || publishSending}>
              {publishSending ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />} Envoyer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <MediaLibraryPicker
        open={libField !== null}
        onClose={() => setLibField(null)}
        accept="image"
        multiple={false}
        onSelect={(items) => { const it = items[0]; if (it && libField) { setPublishEmbed((prev) => ({ ...prev, [libField]: it.url })); toast.success("Image sélectionnée"); } }}
      />
    </div>
  );
};

export default AdminDiscordUsers;
