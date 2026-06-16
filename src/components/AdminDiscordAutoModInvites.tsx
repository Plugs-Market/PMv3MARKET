import { useEffect, useState } from "react";
import {
  ArrowLeft, Mail, Plus, X, Save, Loader2,
  Hash, Users, EyeOff, VolumeX, Ban, Bell, CheckCircle2, AlertTriangle,
  UserMinus, Gavel, MicOff, ShieldCheck, Server,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { guildId: string; guildName: string; onBack: () => void; }

interface Role { id: string; name: string; color: number; managed: boolean; }
interface Channel { id: string; name: string; type: number; }
interface BotGuild { id: string; name: string; icon?: string | null; }

interface Config {
  enabled: boolean;
  allowed_invites: string[];
  allowed_guild_ids: string[];
  ignored_role_ids: string[];
  ignored_channel_ids: string[];
  censor: boolean;
  silent: boolean;
  block_before_send: boolean;
  alert_channel_id: string | null;
  timeout_enabled: boolean;
  timeout_seconds: number;
  kick_enabled: boolean;
  ban_enabled: boolean;
  ban_seconds: number;
  custom_block_message: string | null;
  last_synced_at?: string | null;
  last_sync_error?: string | null;
}

const TIMEOUT_PRESETS = [
  { v: 60, label: "1 minute" },
  { v: 300, label: "5 minutes" },
  { v: 600, label: "10 minutes" },
  { v: 3600, label: "1 heure" },
  { v: 21600, label: "6 heures" },
  { v: 86400, label: "1 jour" },
  { v: 604800, label: "7 jours" },
];

const BAN_PRESETS = [
  { v: 0, label: "Définitif (permanent)" },
  { v: 3600, label: "1 heure" },
  { v: 21600, label: "6 heures" },
  { v: 86400, label: "1 jour" },
  { v: 604800, label: "7 jours" },
  { v: 2592000, label: "30 jours" },
];

function extractInviteCode(input: string): string | null {
  let v = input.trim();
  if (!v) return null;
  v = v.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  const m = v.match(/^(?:discord\.gg|discord(?:app)?\.com\/invite)\/([a-zA-Z0-9-]{2,32})/i);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-]{2,32}$/.test(v)) return v;
  return null;
}

const AdminDiscordAutoModInvites = ({ guildId, guildName, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cfg, setCfg] = useState<Config>({
    enabled: false, allowed_invites: [], allowed_guild_ids: [],
    ignored_role_ids: [], ignored_channel_ids: [],
    censor: false, silent: false, block_before_send: true,
    alert_channel_id: null,
    timeout_enabled: false, timeout_seconds: 600,
    kick_enabled: false,
    ban_enabled: false, ban_seconds: 0,
    custom_block_message: null,
  });
  const [roles, setRoles] = useState<Role[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [botGuilds, setBotGuilds] = useState<BotGuild[]>([]);
  const [newInvite, setNewInvite] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const [cfgRes, rolesRes, chanRes, guildsRes] = await Promise.all([
        supabase.functions.invoke("admin-discord", { body: { action: "automod_invites_get", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "list_roles", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "announcement_list_channels", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "list_guilds", session_token: sessionToken } }),
      ]);
      if (cfgRes.data?.config) setCfg((c) => ({ ...c, ...cfgRes.data.config }));
      if (rolesRes.data?.roles) setRoles(rolesRes.data.roles.filter((r: Role) => r.name !== "@everyone"));
      if (chanRes.data?.channels) setChannels(chanRes.data.channels);
      if (guildsRes.data?.guilds) setBotGuilds(guildsRes.data.guilds);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  const addInvite = () => {
    const code = extractInviteCode(newInvite);
    if (!code) { toast.error("Code d'invitation invalide"); return; }
    if (cfg.allowed_invites.includes(code)) { toast.error("Déjà dans la liste"); return; }
    if (cfg.allowed_invites.length >= 100) { toast.error("Limite : 100 entrées"); return; }
    setCfg({ ...cfg, allowed_invites: [...cfg.allowed_invites, code] });
    setNewInvite("");
  };

  const removeInvite = (v: string) => setCfg({ ...cfg, allowed_invites: cfg.allowed_invites.filter((x) => x !== v) });

  const toggleGuildAllow = (id: string) => setCfg({
    ...cfg,
    allowed_guild_ids: cfg.allowed_guild_ids.includes(id)
      ? cfg.allowed_guild_ids.filter((g) => g !== id)
      : [...cfg.allowed_guild_ids, id],
  });

  const toggleRole = (id: string) => setCfg({
    ...cfg,
    ignored_role_ids: cfg.ignored_role_ids.includes(id)
      ? cfg.ignored_role_ids.filter((r) => r !== id)
      : [...cfg.ignored_role_ids, id],
  });

  const toggleChannel = (id: string) => setCfg({
    ...cfg,
    ignored_channel_ids: cfg.ignored_channel_ids.includes(id)
      ? cfg.ignored_channel_ids.filter((c) => c !== id)
      : [...cfg.ignored_channel_ids, id],
  });

  const save = async () => {
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "automod_invites_save", session_token: sessionToken, guild_id: guildId, config: cfg },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur de sauvegarde"); return; }
      if (data?.sync_error) toast.warning("Sauvegardé, mais sync Discord échouée : " + data.sync_error);
      else toast.success("Configuration enregistrée et synchronisée avec Discord");
      if (data?.config) setCfg((c) => ({ ...c, ...data.config }));
    } finally { setSaving(false); }
  };

  const roleColor = (c: number) => c ? `#${c.toString(16).padStart(6, "0")}` : undefined;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Mail className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Filtre d'invitations</h2>
      </div>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4 text-sm text-muted-foreground">
          <p className="font-semibold text-foreground">{guildName}</p>
          <p className="text-xs font-mono opacity-70">ID : {guildId}</p>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : (
        <Card className="bg-card card-neon-border">
          <CardContent className="p-4 space-y-5">
            <div className="flex items-start gap-3 pb-3 border-b border-border">
              <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                <Mail className="text-primary" size={20} />
              </div>
              <div className="flex-1">
                <p className="font-semibold">Module activé</p>
                <p className="text-xs text-muted-foreground">
                  Bloque toute invitation Discord qui ne renvoie pas vers ce serveur, un serveur autorisé ou un code de la liste blanche.
                </p>
              </div>
              <Switch checked={cfg.enabled} onCheckedChange={(v) => setCfg({ ...cfg, enabled: v })} />
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm">
                <ShieldCheck size={14} className="text-emerald-400" /> Invitations autorisées
                <span className="text-xs text-muted-foreground ml-auto">{cfg.allowed_invites.length}/100</span>
              </Label>
              <div className="flex gap-2">
                <Input
                  value={newInvite}
                  onChange={(e) => setNewInvite(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addInvite(); } }}
                  placeholder="ex. discord.gg/moncode ou moncode"
                  maxLength={80}
                />
                <Button onClick={addInvite} size="icon" type="button"><Plus size={16} /></Button>
              </div>
              {cfg.allowed_invites.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 max-h-48 overflow-y-auto">
                  {cfg.allowed_invites.map((code) => (
                    <span key={code} className="inline-flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs rounded-full px-2 py-0.5">
                      discord.gg/{code}
                      <button onClick={() => removeInvite(code)} className="hover:text-white">
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                Ajoutez ici des codes d'invitation précis à laisser passer (ex. lien d'un partenaire).
              </p>
            </div>

            <div className="space-y-2 pt-3 border-t border-border">
              <Label className="flex items-center gap-2 text-sm">
                <Server size={14} className="text-cyan-400" /> Serveurs Discord autorisés
                <span className="text-xs text-muted-foreground ml-auto">{cfg.allowed_guild_ids.length}/{botGuilds.length}</span>
              </Label>
              <div className="max-h-48 overflow-y-auto rounded-md border border-border divide-y divide-border">
                {botGuilds.length === 0 && <p className="p-3 text-xs text-muted-foreground">Aucun serveur où le bot est présent.</p>}
                {botGuilds.map((g) => {
                  const isCurrent = String(g.id) === String(guildId);
                  const selected = cfg.allowed_guild_ids.includes(g.id);
                  return (
                    <button key={g.id} type="button" onClick={() => !isCurrent && toggleGuildAllow(g.id)}
                      disabled={isCurrent}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted/50 disabled:opacity-60 disabled:cursor-default ${selected || isCurrent ? "bg-primary/10" : ""}`}>
                      <Server size={12} className="opacity-60" />
                      <span className="flex-1 truncate">{g.name}</span>
                      {isCurrent && <span className="text-[10px] uppercase text-muted-foreground">Ce serveur</span>}
                      {(selected || isCurrent) && <CheckCircle2 size={14} className="text-primary" />}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Toute invitation menant vers l'un de ces serveurs sera autorisée automatiquement.
              </p>
            </div>

            <div className="space-y-3 pt-3 border-t border-border">
              <p className="text-sm font-semibold flex items-center gap-2">
                <AlertTriangle size={14} className="text-yellow-400" /> Sanctions
              </p>

              <Row icon={<Ban size={14} className="text-red-400" />} title="Bloquer avant envoi" desc="Obligatoire : l'invitation n'apparaît jamais dans le salon." checked={true} disabled onChange={() => {}} />
              <Row icon={<EyeOff size={14} className="text-purple-400" />} title="Censure" desc="Remplace le code d'invitation dans les logs." checked={cfg.censor} onChange={(v) => setCfg({ ...cfg, censor: v })} />
              <Row icon={<VolumeX size={14} className="text-cyan-400" />} title="Mode silencieux" desc="L'utilisateur n'est pas notifié. Les logs admin restent envoyés si un salon est configuré." checked={cfg.silent} onChange={(v) => setCfg({ ...cfg, silent: v })} />

              <SanctionBlock
                icon={<MicOff size={14} className="text-orange-400" />}
                title="Réduire au silence (mute)"
                desc="L'utilisateur ne pourra plus envoyer de messages pendant la durée définie."
                enabled={cfg.timeout_enabled}
                onToggle={(v) => setCfg({ ...cfg, timeout_enabled: v })}
                duration={cfg.timeout_seconds}
                onDuration={(v) => setCfg({ ...cfg, timeout_seconds: v })}
                presets={TIMEOUT_PRESETS}
              />

              <div className="flex items-start gap-3">
                <div className="mt-0.5"><UserMinus size={14} className="text-amber-400" /></div>
                <div className="flex-1">
                  <p className="text-sm font-medium">Exclure du serveur (kick)</p>
                  <p className="text-xs text-muted-foreground">L'utilisateur est expulsé. Il peut rejoindre à nouveau avec une invitation.</p>
                </div>
                <Switch checked={cfg.kick_enabled} onCheckedChange={(v) => setCfg({ ...cfg, kick_enabled: v })} />
              </div>

              <SanctionBlock
                icon={<Gavel size={14} className="text-red-500" />}
                title="Bannir du serveur"
                desc="L'utilisateur est banni. Choisissez une durée ou un bannissement définitif."
                enabled={cfg.ban_enabled}
                onToggle={(v) => setCfg({ ...cfg, ban_enabled: v })}
                duration={cfg.ban_seconds}
                onDuration={(v) => setCfg({ ...cfg, ban_seconds: v })}
                presets={BAN_PRESETS}
                durationLabel="Durée du bannissement"
              />

              <div>
                <Label className="flex items-center gap-2 text-sm mb-1.5">
                  <Bell size={14} className="text-yellow-400" /> Salon d'alerte modération
                </Label>
                <Select
                  value={cfg.alert_channel_id || "__none__"}
                  onValueChange={(v) => setCfg({ ...cfg, alert_channel_id: v === "__none__" ? null : v })}
                >
                  <SelectTrigger><SelectValue placeholder="Aucun" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Aucun</SelectItem>
                    {channels.map((c) => (<SelectItem key={c.id} value={c.id}>#{c.name}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-sm mb-1.5 block">Message affiché à l'utilisateur</Label>
                <Textarea
                  value={cfg.custom_block_message || ""}
                  onChange={(e) => setCfg({ ...cfg, custom_block_message: e.target.value })}
                  maxLength={150}
                  placeholder="Ex. Les invitations vers d'autres serveurs ne sont pas autorisées."
                  rows={2}
                />
                <p className="text-[11px] text-muted-foreground mt-1">{(cfg.custom_block_message?.length || 0)}/150</p>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-border">
              <Label className="flex items-center gap-2 text-sm">
                <Users size={14} className="text-emerald-400" /> Rôles ignorés
                <span className="text-xs text-muted-foreground ml-auto">{cfg.ignored_role_ids.length}/20</span>
              </Label>
              <div className="max-h-40 overflow-y-auto rounded-md border border-border divide-y divide-border">
                {roles.length === 0 && <p className="p-3 text-xs text-muted-foreground">Aucun rôle</p>}
                {roles.map((r) => {
                  const selected = cfg.ignored_role_ids.includes(r.id);
                  return (
                    <button key={r.id} type="button" onClick={() => toggleRole(r.id)}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted/50 ${selected ? "bg-primary/10" : ""}`}>
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: roleColor(r.color) || "#888" }} />
                      <span className="flex-1 truncate">{r.name}</span>
                      {selected && <CheckCircle2 size={14} className="text-primary" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-border">
              <Label className="flex items-center gap-2 text-sm">
                <Hash size={14} className="text-cyan-400" /> Salons ignorés
                <span className="text-xs text-muted-foreground ml-auto">{cfg.ignored_channel_ids.length}/50</span>
              </Label>
              <div className="max-h-40 overflow-y-auto rounded-md border border-border divide-y divide-border">
                {channels.length === 0 && <p className="p-3 text-xs text-muted-foreground">Aucun salon</p>}
                {channels.map((c) => {
                  const selected = cfg.ignored_channel_ids.includes(c.id);
                  return (
                    <button key={c.id} type="button" onClick={() => toggleChannel(c.id)}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted/50 ${selected ? "bg-primary/10" : ""}`}>
                      <Hash size={12} className="opacity-60" />
                      <span className="flex-1 truncate">{c.name}</span>
                      {selected && <CheckCircle2 size={14} className="text-primary" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {cfg.last_synced_at && !cfg.last_sync_error && (
              <p className="text-[11px] text-emerald-400 flex items-center gap-1">
                <CheckCircle2 size={12} /> Synchronisé avec Discord le {new Date(cfg.last_synced_at).toLocaleString("fr-FR")}
              </p>
            )}
            {cfg.last_sync_error && (
              <p className="text-[11px] text-red-400 flex items-start gap-1">
                <AlertTriangle size={12} className="mt-0.5 shrink-0" /> Sync échouée : {cfg.last_sync_error}
              </p>
            )}

            <Button onClick={save} disabled={saving} className="w-full" size="lg">
              {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
              <span className="ml-2">Enregistrer</span>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const Row = ({ icon, title, desc, checked, disabled = false, onChange }: {
  icon: React.ReactNode; title: string; desc: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void;
}) => (
  <div className="flex items-start gap-3">
    <div className="mt-0.5">{icon}</div>
    <div className="flex-1">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">{desc}</p>
    </div>
    <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
  </div>
);

const SanctionBlock = ({ icon, title, desc, enabled, onToggle, duration, onDuration, presets, durationLabel = "Durée" }: {
  icon: React.ReactNode; title: string; desc: string;
  enabled: boolean; onToggle: (v: boolean) => void;
  duration: number; onDuration: (v: number) => void;
  presets: { v: number; label: string }[]; durationLabel?: string;
}) => (
  <div className="space-y-2">
    <div className="flex items-start gap-3">
      <div className="mt-0.5">{icon}</div>
      <div className="flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
      <Switch checked={enabled} onCheckedChange={onToggle} />
    </div>
    {enabled && (
      <div className="pl-7">
        <Label className="text-xs text-muted-foreground mb-1 block">{durationLabel}</Label>
        <Select value={String(duration)} onValueChange={(v) => onDuration(Number(v))}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {presets.map((p) => <SelectItem key={p.v} value={String(p.v)}>{p.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    )}
  </div>
);

export default AdminDiscordAutoModInvites;
