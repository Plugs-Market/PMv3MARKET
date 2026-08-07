import { useEffect, useState } from "react";
import { ArrowLeft, Mic, Loader2, Save, RefreshCw, Trash2, Copy, Volume2, Folder, AlertCircle, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { guildId: string; guildName: string; onBack: () => void; }

interface HubCfg {
  guild_id: string; guild_name: string | null; enabled: boolean;
  hub_channel_id: string | null; category_id: string | null;
  default_name_template: string; default_user_limit: number; default_bitrate: number;
  allow_rename: boolean; allow_limit_change: boolean; allow_lock: boolean; allow_kick: boolean;
  delete_when_empty: boolean; webhook_secret: string;
}
interface TempCh { id: string; channel_id: string; channel_name: string | null; owner_username: string | null; owner_discord_id: string; created_at: string; }

const PROJECT_REF = "fjnlealojdadgtldlzyy";
const WEBHOOK_URL = `https://${PROJECT_REF}.supabase.co/functions/v1/discord-voice-hub`;

const AdminDiscordVoiceHubs = ({ guildId, guildName, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cfg, setCfg] = useState<HubCfg | null>(null);
  const [voiceChannels, setVoiceChannels] = useState<{ id: string; name: string }[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [active, setActive] = useState<TempCh[]>([]);
  const [showSecret, setShowSecret] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        supabase.functions.invoke("admin-discord", { body: { action: "voice_hub_get", session_token: sessionToken, guild_id: guildId, guild_name: guildName } }),
        supabase.functions.invoke("admin-discord", { body: { action: "voice_hub_list_voice_channels", session_token: sessionToken, guild_id: guildId } }),
      ]);
      if (a.data?.config) setCfg(a.data.config);
      if (a.data?.active) setActive(a.data.active);
      if (b.data?.voice) setVoiceChannels(b.data.voice);
      if (b.data?.categories) setCategories(b.data.categories);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  const save = async () => {
    if (!cfg) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "voice_hub_save", session_token: sessionToken, config: { ...cfg, guild_name: guildName } },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      setCfg(data.config);
      toast.success("Configuration enregistrée");
    } finally { setSaving(false); }
  };

  const regenSecret = async () => {
    if (!confirm("Régénérer le secret ? L'ancien sera invalidé.")) return;
    const { data } = await supabase.functions.invoke("admin-discord", { body: { action: "voice_hub_regen_secret", session_token: sessionToken, guild_id: guildId } });
    if (data?.config) { setCfg(data.config); toast.success("Secret régénéré"); }
  };

  const deleteTemp = async (channel_id: string) => {
    if (!confirm("Supprimer ce salon vocal temporaire ?")) return;
    await supabase.functions.invoke("admin-discord", { body: { action: "voice_hub_force_delete", session_token: sessionToken, channel_id } });
    setActive((prev) => prev.filter((t) => t.channel_id !== channel_id));
    toast.success("Salon supprimé");
  };

  const copy = (v: string, label = "Copié") => { navigator.clipboard.writeText(v); toast.success(label); };

  if (loading || !cfg) {
    return (
      <div className="px-4 py-6 max-w-2xl mx-auto flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <Mic className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Hub Vocal</h2>
        <Button variant="ghost" size="icon" onClick={load}><RefreshCw size={16} /></Button>
      </div>

      <Card className="bg-amber-500/10 border border-amber-500/40 mb-4">
        <CardContent className="p-4 text-xs space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="text-amber-400 shrink-0 mt-0.5" size={16} />
            <div>
              <p className="font-semibold text-amber-200 mb-1">Worker Gateway requis</p>
              <p className="text-amber-100/80">
                Discord ne pousse pas les évènements vocaux via webhook. Un petit worker Node.js
                doit tourner en parallèle (Railway, Fly.io, VPS…) et notifier ce webhook. Voir
                <code className="mx-1 px-1 rounded-sm bg-black/30">README_VOICE_HUB.md</code> dans le repo.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold">Activer le hub vocal</p>
              <p className="text-xs text-muted-foreground">Crée un salon privé quand un membre rejoint le hub</p>
            </div>
            <Switch checked={cfg.enabled} onCheckedChange={(v) => setCfg({ ...cfg, enabled: v })} />
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5"><Volume2 size={14} /> Salon vocal "Hub" (à rejoindre)</Label>
            <Select value={cfg.hub_channel_id || ""} onValueChange={(v) => setCfg({ ...cfg, hub_channel_id: v })}>
              <SelectTrigger><SelectValue placeholder="— Sélectionner —" /></SelectTrigger>
              <SelectContent>
                {voiceChannels.map((c) => <SelectItem key={c.id} value={c.id}>🔊 {c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5"><Folder size={14} /> Catégorie pour les salons créés</Label>
            <Select value={cfg.category_id || ""} onValueChange={(v) => setCfg({ ...cfg, category_id: v })}>
              <SelectTrigger><SelectValue placeholder="— Sélectionner —" /></SelectTrigger>
              <SelectContent>
                {categories.map((c) => <SelectItem key={c.id} value={c.id}>📁 {c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Nom par défaut (placeholders : <code>{"{username}"}</code>)</Label>
            <Input value={cfg.default_name_template} onChange={(e) => setCfg({ ...cfg, default_name_template: e.target.value })} maxLength={90} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Limite d'utilisateurs (0 = aucune)</Label>
              <Input type="number" min={0} max={99} value={cfg.default_user_limit} onChange={(e) => setCfg({ ...cfg, default_user_limit: Number(e.target.value) || 0 })} />
            </div>
            <div className="space-y-1.5">
              <Label>Bitrate (bps)</Label>
              <Input type="number" min={8000} max={384000} step={1000} value={cfg.default_bitrate} onChange={(e) => setCfg({ ...cfg, default_bitrate: Number(e.target.value) || 64000 })} />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold">Permissions du propriétaire</p>
            {[
              ["allow_rename", "Renommer son salon"],
              ["allow_limit_change", "Changer la limite"],
              ["allow_lock", "Verrouiller / déverrouiller"],
              ["allow_kick", "Expulser un membre"],
              ["delete_when_empty", "Supprimer automatiquement le salon quand vide"],
            ].map(([k, label]) => (
              <div key={k} className="flex items-center justify-between text-sm">
                <span>{label}</span>
                <Switch checked={(cfg as any)[k]} onCheckedChange={(v) => setCfg({ ...cfg, [k]: v } as HubCfg)} />
              </div>
            ))}
          </div>

          <Button onClick={save} disabled={saving} className="w-full">
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} className="mr-2" />}
            Enregistrer
          </Button>
        </CardContent>
      </Card>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4 space-y-3">
          <p className="font-semibold text-sm">Connexion du worker Gateway</p>
          <div className="space-y-1.5">
            <Label className="text-xs">Webhook URL</Label>
            <div className="flex gap-2">
              <Input readOnly value={WEBHOOK_URL} className="font-mono text-xs" />
              <Button size="icon" variant="ghost" onClick={() => copy(WEBHOOK_URL, "URL copiée")}><Copy size={14} /></Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Secret (header <code>x-hub-secret</code>)</Label>
            <div className="flex gap-2">
              <Input readOnly type={showSecret ? "text" : "password"} value={cfg.webhook_secret} className="font-mono text-xs" />
              <Button size="icon" variant="ghost" onClick={() => setShowSecret(!showSecret)}>👁</Button>
              <Button size="icon" variant="ghost" onClick={() => copy(cfg.webhook_secret, "Secret copié")}><Copy size={14} /></Button>
              <Button size="icon" variant="ghost" onClick={regenSecret}><RefreshCw size={14} /></Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Guild ID</Label>
            <div className="flex gap-2">
              <Input readOnly value={guildId} className="font-mono text-xs" />
              <Button size="icon" variant="ghost" onClick={() => copy(guildId, "ID copié")}><Copy size={14} /></Button>
            </div>
          </div>
          <a href="https://github.com/" target="_blank" rel="noreferrer" className="text-xs text-primary inline-flex items-center gap-1 hover:underline">
            Code du worker Node.js <ExternalLink size={12} />
          </a>
        </CardContent>
      </Card>

      <Card className="bg-card card-neon-border">
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="font-semibold text-sm">Salons temporaires actifs</p>
            <Badge variant="secondary">{active.length}</Badge>
          </div>
          {active.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">Aucun salon temporaire pour l'instant.</p>
          ) : (
            <div className="space-y-2">
              {active.map((t) => (
                <div key={t.id} className="flex items-center gap-2 p-2 rounded-lg bg-muted/30 text-sm">
                  <Volume2 size={14} className="text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="truncate">{t.channel_name || t.channel_id}</p>
                    <p className="text-[11px] text-muted-foreground truncate">par {t.owner_username || t.owner_discord_id} • {new Date(t.created_at).toLocaleString("fr-FR")}</p>
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => deleteTemp(t.channel_id)}><Trash2 size={14} className="text-destructive" /></Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminDiscordVoiceHubs;
