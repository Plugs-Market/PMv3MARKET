import { useEffect, useState } from "react";
import { ArrowLeft, UserPlus, UserMinus, Save, RefreshCw, Plus, Trash2, ExternalLink, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { guildId: string; guildName: string; onBack: () => void; }

type Channel = { id: string; name: string; type: number; parent_id?: string | null };
type ButtonComp = { type: 2; style: 5; label: string; url: string };

type Embed = { title?: string; description?: string; color?: number; image?: { url?: string }; thumbnail?: { url?: string } };

interface Config {
  guild_id: string;
  guild_name?: string | null;
  enabled: boolean;
  primed?: boolean;
  join_enabled: boolean;
  join_channel_id: string | null;
  join_content: string;
  join_embeds: Embed[];
  join_components: { type: 1; components: ButtonComp[] }[];
  leave_enabled: boolean;
  leave_channel_id: string | null;
  leave_content: string;
  leave_embeds: Embed[];
  leave_components: { type: 1; components: ButtonComp[] }[];
  last_polled_at?: string | null;
  last_error?: string | null;
}

const empty = (guildId: string, guildName: string): Config => ({
  guild_id: guildId, guild_name: guildName, enabled: false,
  join_enabled: true, join_channel_id: null,
  join_content: "Bienvenue {mention} sur **{server}** ! Nous sommes maintenant {count} membres 🎉",
  join_embeds: [], join_components: [],
  leave_enabled: true, leave_channel_id: null,
  leave_content: "👋 **{username}** vient de quitter le serveur.",
  leave_embeds: [], leave_components: [],
});

const hexToInt = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); return m ? parseInt(m[1], 16) : 0;
};
const intToHex = (n: number | undefined) => "#" + ((n ?? 0) >>> 0).toString(16).padStart(6, "0").slice(-6);

const AdminDiscordMemberEvents = ({ guildId, guildName, onBack }: Props) => {
  const [cfg, setCfg] = useState<Config>(empty(guildId, guildName));
  const [channels, setChannels] = useState<Channel[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const getToken = () => localStorage.getItem("plugs_market_token");

  const extractErr = async (error: any, data: any) => {
    if (data?.error) return data.error as string;
    if (error?.context?.json) { try { const j = await error.context.json(); if (j?.error) return j.error; } catch {} }
    if (error?.context?.text) { try { const t = await error.context.text(); if (t) return t; } catch {} }
    return error?.message || "Erreur inconnue";
  };

  const load = async () => {
    setLoading(true);
    try {
      const token = getToken();
      const [a, b] = await Promise.all([
        supabase.functions.invoke("admin-discord", { body: { action: "member_events_get", session_token: token, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "announcement_list_channels", session_token: token, guild_id: guildId } }),
      ]);
      if (a.data?.config) setCfg({ ...empty(guildId, guildName), ...a.data.config });
      else setCfg(empty(guildId, guildName));
      setRuns(a.data?.runs || []);
      setChannels(b.data?.channels || []);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  const save = async () => {
    const token = getToken();
    if (!token) { toast.error("Session expirée — reconnectez-vous"); return; }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "member_events_save", session_token: token, config: { ...cfg, guild_name: guildName } },
      });
      if (error || data?.error) { toast.error(await extractErr(error, data)); return; }
      toast.success("Configuration enregistrée");
      setCfg({ ...empty(guildId, guildName), ...data.config });
    } finally { setSaving(false); }
  };

  const resetSnapshot = async () => {
    const token = getToken();
    if (!token) { toast.error("Session expirée — reconnectez-vous"); return; }
    if (!confirm("Réinitialiser le snapshot ? La prochaine vérification ne déclenchera AUCUN message (réamorçage).")) return;
    const { data, error } = await supabase.functions.invoke("admin-discord", {
      body: { action: "member_events_reset_snapshot", session_token: token, guild_id: guildId },
    });
    if (error || data?.error) { toast.error(await extractErr(error, data)); return; }
    toast.success("Snapshot réinitialisé");
    load();
  };

  if (loading) return (
    <div className="px-4 py-6 max-w-2xl mx-auto">
      <div className="animate-pulse text-muted-foreground">Chargement…</div>
    </div>
  );

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <UserPlus className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Départs & Arrivées</h2>
        <Button variant="ghost" size="icon" onClick={load}><RefreshCw size={18} /></Button>
      </div>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold">Activer pour ce serveur</p>
              <p className="text-xs text-muted-foreground">Vérification toutes les 2 minutes</p>
            </div>
            <Switch checked={cfg.enabled} onCheckedChange={(v) => setCfg({ ...cfg, enabled: v })} />
          </div>
          <div className="text-xs text-muted-foreground flex items-start gap-2 pt-2 border-t border-border/50">
            <Info size={14} className="mt-0.5 shrink-0" />
            <div>
              Variables disponibles : <code className="text-primary">{"{mention}"}</code> <code className="text-primary">{"{user}"}</code> <code className="text-primary">{"{username}"}</code> <code className="text-primary">{"{id}"}</code> <code className="text-primary">{"{server}"}</code> <code className="text-primary">{"{count}"}</code>
            </div>
          </div>
          {cfg.primed === false && cfg.enabled && (
            <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-sm p-2">
              Premier tick : initialisation du snapshot, AUCUN message envoyé. Les arrivées/départs seront détectés dès le prochain tick.
            </div>
          )}
          {cfg.last_polled_at && (
            <div className="text-xs text-muted-foreground">
              Dernière vérification : {new Date(cfg.last_polled_at).toLocaleString("fr-FR")}
              {cfg.last_error && <span className="text-red-400 block">Erreur : {cfg.last_error}</span>}
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="join" className="mb-4">
        <TabsList className="grid grid-cols-2 w-full">
          <TabsTrigger value="join"><UserPlus size={14} className="mr-1" /> Arrivée</TabsTrigger>
          <TabsTrigger value="leave"><UserMinus size={14} className="mr-1" /> Départ</TabsTrigger>
        </TabsList>

        <TabsContent value="join">
          <EventEditor
            label="arrivée"
            enabled={cfg.join_enabled}
            onEnabled={(v) => setCfg({ ...cfg, join_enabled: v })}
            channelId={cfg.join_channel_id}
            onChannelId={(v) => setCfg({ ...cfg, join_channel_id: v })}
            content={cfg.join_content}
            onContent={(v) => setCfg({ ...cfg, join_content: v })}
            embeds={cfg.join_embeds}
            onEmbeds={(v) => setCfg({ ...cfg, join_embeds: v })}
            buttons={cfg.join_components}
            onButtons={(v) => setCfg({ ...cfg, join_components: v })}
            channels={channels}
          />
        </TabsContent>

        <TabsContent value="leave">
          <EventEditor
            label="départ"
            enabled={cfg.leave_enabled}
            onEnabled={(v) => setCfg({ ...cfg, leave_enabled: v })}
            channelId={cfg.leave_channel_id}
            onChannelId={(v) => setCfg({ ...cfg, leave_channel_id: v })}
            content={cfg.leave_content}
            onContent={(v) => setCfg({ ...cfg, leave_content: v })}
            embeds={cfg.leave_embeds}
            onEmbeds={(v) => setCfg({ ...cfg, leave_embeds: v })}
            buttons={cfg.leave_components}
            onButtons={(v) => setCfg({ ...cfg, leave_components: v })}
            channels={channels}
          />
        </TabsContent>
      </Tabs>

      <div className="flex gap-2 mb-6">
        <Button onClick={save} disabled={saving} className="flex-1">
          <Save size={16} className="mr-1" /> {saving ? "Enregistrement…" : "Enregistrer"}
        </Button>
        <Button variant="outline" onClick={resetSnapshot}>Réamorcer</Button>
      </div>

      {runs.length > 0 && (
        <Card className="bg-card card-neon-border">
          <CardContent className="p-4">
            <p className="font-semibold mb-2 text-sm">Historique récent</p>
            <div className="space-y-1 text-xs">
              {runs.map((r) => (
                <div key={r.id} className="flex items-center gap-2">
                  {r.event_type === "join" ? <UserPlus size={12} className="text-emerald-400" /> : <UserMinus size={12} className="text-red-400" />}
                  <span className="text-muted-foreground">{new Date(r.sent_at).toLocaleString("fr-FR")}</span>
                  <span className="font-mono opacity-70">{r.member_id}</span>
                  <span className={r.status === "sent" ? "text-emerald-400" : "text-red-400"}>{r.status}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const EventEditor = ({
  label, enabled, onEnabled, channelId, onChannelId, content, onContent,
  embeds, onEmbeds, buttons, onButtons, channels,
}: {
  label: string; enabled: boolean; onEnabled: (v: boolean) => void;
  channelId: string | null; onChannelId: (v: string) => void;
  content: string; onContent: (v: string) => void;
  embeds: Embed[]; onEmbeds: (v: Embed[]) => void;
  buttons: { type: 1; components: ButtonComp[] }[]; onButtons: (v: { type: 1; components: ButtonComp[] }[]) => void;
  channels: Channel[];
}) => {
  const flatButtons = buttons.flatMap((r) => r.components);
  const addButton = () => {
    const next = [...flatButtons, { type: 2 as const, style: 5 as const, label: "Voir", url: "https://" }];
    onButtons(chunk(next, 5).map((c) => ({ type: 1 as const, components: c })));
  };
  const updateButton = (i: number, patch: Partial<ButtonComp>) => {
    const next = flatButtons.map((b, idx) => idx === i ? { ...b, ...patch } : b);
    onButtons(chunk(next, 5).map((c) => ({ type: 1 as const, components: c })));
  };
  const removeButton = (i: number) => {
    const next = flatButtons.filter((_, idx) => idx !== i);
    onButtons(chunk(next, 5).map((c) => ({ type: 1 as const, components: c })));
  };

  const addEmbed = () => onEmbeds([...embeds, { color: 0x5865f2, description: "" }]);
  const updateEmbed = (i: number, patch: Partial<Embed>) => onEmbeds(embeds.map((e, idx) => idx === i ? { ...e, ...patch } : e));
  const removeEmbed = (i: number) => onEmbeds(embeds.filter((_, idx) => idx !== i));

  return (
    <Card className="bg-card card-neon-border mt-2">
      <CardContent className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <Label className="text-sm">Activer le message de {label}</Label>
          <Switch checked={enabled} onCheckedChange={onEnabled} />
        </div>

        <div>
          <Label className="text-xs mb-1 block">Salon</Label>
          <Select value={channelId || ""} onValueChange={onChannelId}>
            <SelectTrigger><SelectValue placeholder="Sélectionner un salon…" /></SelectTrigger>
            <SelectContent className="max-h-72">
              {channels.map((c) => (
                <SelectItem key={c.id} value={c.id}># {c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="text-xs mb-1 block">Message (texte)</Label>
          <Textarea rows={3} value={content} onChange={(e) => onContent(e.target.value)} placeholder={`Texte du message de ${label}…`} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Embeds ({embeds.length})</Label>
            <Button size="sm" variant="outline" onClick={addEmbed} disabled={embeds.length >= 10}>
              <Plus size={14} /> Ajouter
            </Button>
          </div>
          {embeds.map((e, i) => (
            <div key={i} className="rounded-lg border border-border/60 p-3 space-y-2 bg-background/40">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Embed #{i + 1}</span>
                <input
                  type="color"
                  value={intToHex(e.color)}
                  onChange={(ev) => updateEmbed(i, { color: hexToInt(ev.target.value) })}
                  className="h-7 w-10 rounded-sm border border-border bg-transparent cursor-pointer"
                />
                <div className="flex-1" />
                <Button size="icon" variant="ghost" onClick={() => removeEmbed(i)}><Trash2 size={14} /></Button>
              </div>
              <Input placeholder="Titre" value={e.title || ""} onChange={(ev) => updateEmbed(i, { title: ev.target.value })} />
              <Textarea rows={2} placeholder="Description" value={e.description || ""} onChange={(ev) => updateEmbed(i, { description: ev.target.value })} />
              <Input placeholder="URL image" value={e.image?.url || ""} onChange={(ev) => updateEmbed(i, { image: { url: ev.target.value } })} />
              <Input placeholder="URL miniature" value={e.thumbnail?.url || ""} onChange={(ev) => updateEmbed(i, { thumbnail: { url: ev.target.value } })} />
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Boutons lien ({flatButtons.length}/25)</Label>
            <Button size="sm" variant="outline" onClick={addButton} disabled={flatButtons.length >= 25}>
              <Plus size={14} /> Ajouter
            </Button>
          </div>
          {flatButtons.map((b, i) => (
            <div key={i} className="rounded-lg border border-border/60 p-3 space-y-2 bg-background/40">
              <div className="flex items-center gap-2">
                <ExternalLink size={14} className="text-muted-foreground" />
                <span className="text-xs text-muted-foreground flex-1">Bouton lien #{i + 1}</span>
                <Button size="icon" variant="ghost" onClick={() => removeButton(i)}><Trash2 size={14} /></Button>
              </div>
              <Input placeholder="Libellé" value={b.label} onChange={(ev) => updateButton(i, { label: ev.target.value })} />
              <Input placeholder="https://..." value={b.url} onChange={(ev) => updateButton(i, { url: ev.target.value })} />
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Les boutons interactifs (rôles, messages éphémères…) ne sont pas pertinents pour les messages d'arrivée/départ : seuls les boutons URL sont supportés ici.
          </p>
        </div>
      </CardContent>
    </Card>
  );
};

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export default AdminDiscordMemberEvents;
