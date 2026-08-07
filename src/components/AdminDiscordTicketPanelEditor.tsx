import { useEffect, useState } from "react";
import { ArrowLeft, Save, Loader2, Send, Trash2, Plus, GripVertical, TicketCheck, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { panelId: string | null; onBack: () => void; }
interface Guild { id: string; name: string; }
interface Channel { id: string; name: string; type: number; }
interface Category { id: string; name: string; }
interface Role { id: string; name: string; color: number; managed: boolean; }
interface BtnRow {
  id?: string;
  label: string;
  emoji: string;
  style: number;
  allowed_role_ids: string[];
  required_role_ids: string[];
  channel_prefix: string;
  welcome_message: string;
}
interface Panel {
  id?: string;
  name: string;
  guild_id: string;
  channel_id: string | null;
  category_id: string | null;
  log_channel_id: string | null;
  title: string;
  description: string;
  color: number;
  enabled: boolean;
  message_id?: string | null;
  last_published_at?: string | null;
  last_error?: string | null;
  buttons: BtnRow[];
}

const STYLES = [
  { v: 1, label: "Bleu (primary)" },
  { v: 3, label: "Vert (success)" },
  { v: 2, label: "Gris (secondary)" },
  { v: 4, label: "Rouge (danger)" },
];

const defaultButton = (): BtnRow => ({
  label: "Ouvrir un ticket",
  emoji: "🎫",
  style: 1,
  allowed_role_ids: [],
  required_role_ids: [],
  channel_prefix: "ticket-",
  welcome_message: "Bonjour {user}, merci d'avoir ouvert un ticket. Un membre du staff vous répondra rapidement.",
});

const AdminDiscordTicketPanelEditor = ({ panelId, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [panel, setPanel] = useState<Panel>({
    name: "Nouveau panneau",
    guild_id: "",
    channel_id: null,
    category_id: null,
    log_channel_id: null,
    title: "Support",
    description: "Cliquez sur un bouton pour ouvrir un ticket.",
    color: 5793266,
    enabled: true,
    buttons: [defaultButton()],
  });

  const loadGuilds = async () => {
    const r = await supabase.functions.invoke("admin-discord", { body: { action: "list_guilds", session_token: sessionToken } });
    if (r.data?.guilds) setGuilds(r.data.guilds.map((g: any) => ({ id: g.id, name: g.name })));
  };

  const loadGuildData = async (gid: string) => {
    if (!gid) { setChannels([]); setCategories([]); setRoles([]); return; }
    const [ch, cat, rl] = await Promise.all([
      supabase.functions.invoke("admin-discord", { body: { action: "announcement_list_channels", session_token: sessionToken, guild_id: gid } }),
      supabase.functions.invoke("admin-discord", { body: { action: "ticket_list_categories", session_token: sessionToken, guild_id: gid } }),
      supabase.functions.invoke("admin-discord", { body: { action: "list_roles", session_token: sessionToken, guild_id: gid } }),
    ]);
    if (ch.data?.channels) setChannels(ch.data.channels);
    if (cat.data?.categories) setCategories(cat.data.categories);
    if (rl.data?.roles) setRoles(rl.data.roles.filter((r: Role) => r.name !== "@everyone"));
  };

  const init = async () => {
    setLoading(true);
    try {
      await loadGuilds();
      if (panelId) {
        const r = await supabase.functions.invoke("admin-discord", { body: { action: "ticket_get_panel", session_token: sessionToken, id: panelId } });
        if (r.data?.panel) {
          const p = r.data.panel;
          setPanel({
            id: p.id,
            name: p.name,
            guild_id: p.guild_id,
            channel_id: p.channel_id,
            category_id: p.category_id,
            log_channel_id: p.log_channel_id,
            title: p.title,
            description: p.description,
            color: p.color,
            enabled: p.enabled,
            message_id: p.message_id,
            last_published_at: p.last_published_at,
            last_error: p.last_error,
            buttons: (p.buttons || []).map((b: any) => ({
              id: b.id, label: b.label, emoji: b.emoji || "",
              style: b.style, allowed_role_ids: b.allowed_role_ids || [],
              required_role_ids: b.required_role_ids || [],
              channel_prefix: b.channel_prefix, welcome_message: b.welcome_message,
            })),
          });
          if (p.guild_id) await loadGuildData(p.guild_id);
        }
      }
    } finally { setLoading(false); }
  };
  useEffect(() => { init(); /* eslint-disable-next-line */ }, [panelId]);

  const updateBtn = (idx: number, patch: Partial<BtnRow>) =>
    setPanel({ ...panel, buttons: panel.buttons.map((b, i) => i === idx ? { ...b, ...patch } : b) });
  const addBtn = () => {
    if (panel.buttons.length >= 5) { toast.error("Maximum 5 boutons"); return; }
    setPanel({ ...panel, buttons: [...panel.buttons, defaultButton()] });
  };
  const removeBtn = (idx: number) => setPanel({ ...panel, buttons: panel.buttons.filter((_, i) => i !== idx) });
  const toggleRole = (idx: number, rid: string) => {
    const b = panel.buttons[idx];
    updateBtn(idx, {
      allowed_role_ids: b.allowed_role_ids.includes(rid)
        ? b.allowed_role_ids.filter((x) => x !== rid)
        : [...b.allowed_role_ids, rid],
    });
  };
  const toggleRequiredRole = (idx: number, rid: string) => {
    const b = panel.buttons[idx];
    updateBtn(idx, {
      required_role_ids: b.required_role_ids.includes(rid)
        ? b.required_role_ids.filter((x) => x !== rid)
        : [...b.required_role_ids, rid],
    });
  };

  const save = async () => {
    if (!panel.guild_id) { toast.error("Serveur requis"); return; }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "ticket_save_panel", session_token: sessionToken, panel },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur d'enregistrement"); return; }
      toast.success("Panneau enregistré");
      if (data?.panel) setPanel({ ...panel, ...data.panel, buttons: (data.panel.buttons || []).map((b: any) => ({
        id: b.id, label: b.label, emoji: b.emoji || "", style: b.style,
        allowed_role_ids: b.allowed_role_ids || [],
        required_role_ids: b.required_role_ids || [],
        channel_prefix: b.channel_prefix, welcome_message: b.welcome_message,
      })) });
    } finally { setSaving(false); }
  };

  const publish = async () => {
    if (!panel.id) { toast.error("Enregistrez d'abord le panneau"); return; }
    if (!panel.channel_id) { toast.error("Salon de publication requis"); return; }
    if (!panel.category_id) { toast.error("Catégorie requise"); return; }
    setPublishing(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "ticket_publish_panel", session_token: sessionToken, id: panel.id },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur de publication"); return; }
      toast.success("Panneau publié sur Discord");
      await init();
    } finally { setPublishing(false); }
  };

  const remove = async () => {
    if (!panel.id) { onBack(); return; }
    const { error } = await supabase.functions.invoke("admin-discord", {
      body: { action: "ticket_delete_panel", session_token: sessionToken, id: panel.id },
    });
    if (error) { toast.error("Erreur de suppression"); return; }
    toast.success("Panneau supprimé");
    onBack();
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <TicketCheck className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">{panel.id ? "Éditer panneau" : "Nouveau panneau"}</h2>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : (
        <div className="space-y-4">
          {panel.last_error && (
            <Card className="bg-destructive/10 border-destructive/40"><CardContent className="p-3 text-xs flex items-start gap-2">
              <AlertTriangle size={14} className="text-destructive mt-0.5 shrink-0" />
              <p>Dernière erreur Discord : {panel.last_error}</p>
            </CardContent></Card>
          )}

          <Card className="bg-card card-neon-border"><CardContent className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-semibold">Panneau actif</p>
                <p className="text-xs text-muted-foreground">Permet aux membres de cliquer sur les boutons.</p>
              </div>
              <Switch checked={panel.enabled} onCheckedChange={(v) => setPanel({ ...panel, enabled: v })} />
            </div>
            <div>
              <Label className="text-sm mb-1.5 block">Nom interne du panneau</Label>
              <Input value={panel.name} onChange={(e) => setPanel({ ...panel, name: e.target.value })} maxLength={100} />
            </div>

            <div>
              <Label className="text-sm mb-1.5 block">Serveur Discord</Label>
              <Select value={panel.guild_id} onValueChange={async (v) => {
                setPanel({ ...panel, guild_id: v, channel_id: null, category_id: null, log_channel_id: null });
                await loadGuildData(v);
              }}>
                <SelectTrigger><SelectValue placeholder="Sélectionner un serveur" /></SelectTrigger>
                <SelectContent>{guilds.map((g) => (<SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>))}</SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <Label className="text-sm mb-1.5 block">Salon de publication du message</Label>
                <Select value={panel.channel_id || ""} onValueChange={(v) => setPanel({ ...panel, channel_id: v })} disabled={!panel.guild_id}>
                  <SelectTrigger><SelectValue placeholder="Choisir un salon" /></SelectTrigger>
                  <SelectContent>{channels.map((c) => (<SelectItem key={c.id} value={c.id}>#{c.name}</SelectItem>))}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-sm mb-1.5 block">Catégorie d'ouverture des tickets</Label>
                <Select value={panel.category_id || ""} onValueChange={(v) => setPanel({ ...panel, category_id: v })} disabled={!panel.guild_id}>
                  <SelectTrigger><SelectValue placeholder="Choisir une catégorie" /></SelectTrigger>
                  <SelectContent>{categories.map((c) => (<SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>))}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-sm mb-1.5 block">Salon de logs (ouverture/fermeture)</Label>
                <Select value={panel.log_channel_id || "__none__"} onValueChange={(v) => setPanel({ ...panel, log_channel_id: v === "__none__" ? null : v })} disabled={!panel.guild_id}>
                  <SelectTrigger><SelectValue placeholder="Aucun" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Aucun</SelectItem>
                    {channels.map((c) => (<SelectItem key={c.id} value={c.id}>#{c.name}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent></Card>

          <Card className="bg-card card-neon-border"><CardContent className="p-4 space-y-3">
            <p className="font-semibold text-sm">Apparence du message d'embed</p>
            <div>
              <Label className="text-sm mb-1.5 block">Titre</Label>
              <Input value={panel.title} onChange={(e) => setPanel({ ...panel, title: e.target.value })} maxLength={256} />
            </div>
            <div>
              <Label className="text-sm mb-1.5 block">Description</Label>
              <Textarea value={panel.description} onChange={(e) => setPanel({ ...panel, description: e.target.value })} maxLength={4000} rows={4} />
            </div>
            <div>
              <Label className="text-sm mb-1.5 block">Couleur</Label>
              <div className="flex items-center gap-2">
                <input type="color"
                  value={"#" + panel.color.toString(16).padStart(6, "0")}
                  onChange={(e) => setPanel({ ...panel, color: parseInt(e.target.value.slice(1), 16) })}
                  className="w-12 h-9 rounded-sm border border-border bg-transparent cursor-pointer"
                />
                <Input value={"#" + panel.color.toString(16).padStart(6, "0")} readOnly className="font-mono text-xs" />
              </div>
            </div>
          </CardContent></Card>

          <Card className="bg-card card-neon-border"><CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-sm">Boutons du panneau ({panel.buttons.length}/5)</p>
              <Button size="sm" variant="outline" onClick={addBtn} disabled={panel.buttons.length >= 5}><Plus size={14} className="mr-1" /> Ajouter</Button>
            </div>
            {panel.buttons.map((b, idx) => (
              <Card key={idx} className="bg-muted/20 border-border">
                <CardContent className="p-3 space-y-3">
                  <div className="flex items-center gap-2">
                    <GripVertical size={14} className="text-muted-foreground" />
                    <Badge variant="outline">#{idx + 1}</Badge>
                    <p className="text-sm font-medium flex-1 truncate">{b.label}</p>
                    <Button size="icon" variant="ghost" onClick={() => removeBtn(idx)} className="h-7 w-7 text-destructive"><Trash2 size={14} /></Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <Label className="text-xs mb-1 block">Libellé</Label>
                      <Input value={b.label} onChange={(e) => updateBtn(idx, { label: e.target.value })} maxLength={80} />
                    </div>
                    <div>
                      <Label className="text-xs mb-1 block">Emoji</Label>
                      <Input value={b.emoji} onChange={(e) => updateBtn(idx, { emoji: e.target.value })} placeholder="🎫" maxLength={32} />
                    </div>
                    <div>
                      <Label className="text-xs mb-1 block">Couleur</Label>
                      <Select value={String(b.style)} onValueChange={(v) => updateBtn(idx, { style: Number(v) })}>
                        <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                        <SelectContent>{STYLES.map((s) => (<SelectItem key={s.v} value={String(s.v)}>{s.label}</SelectItem>))}</SelectContent>
                      </Select>
                    </div>
                    <div className="col-span-2">
                      <Label className="text-xs mb-1 block">Préfixe nom de salon</Label>
                      <Input value={b.channel_prefix} onChange={(e) => updateBtn(idx, { channel_prefix: e.target.value })} maxLength={30} placeholder="ticket-" />
                    </div>
                    <div className="col-span-2">
                      <Label className="text-xs mb-1 block">Message d'accueil (variable : {"{user}"})</Label>
                      <Textarea value={b.welcome_message} onChange={(e) => updateBtn(idx, { welcome_message: e.target.value })} rows={2} maxLength={2000} />
                    </div>
                    <div className="col-span-2">
                      <Label className="text-xs mb-1 block">Grades autorisés à voir le ticket ({b.allowed_role_ids.length})</Label>
                      <div className="max-h-32 overflow-y-auto rounded-md border border-border divide-y divide-border">
                        {roles.length === 0 && <p className="p-2 text-xs text-muted-foreground">Sélectionnez d'abord un serveur</p>}
                        {roles.map((r) => {
                          const sel = b.allowed_role_ids.includes(r.id);
                          return (
                            <button key={r.id} type="button" onClick={() => toggleRole(idx, r.id)}
                              className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-muted/50 ${sel ? "bg-primary/10" : ""}`}>
                              <span className="w-2 h-2 rounded-full" style={{ background: r.color ? `#${r.color.toString(16).padStart(6, "0")}` : "#888" }} />
                              <span className="flex-1 truncate">{r.name}</span>
                              {sel && <span className="text-primary">✓</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="col-span-2">
                      <Label className="text-xs mb-1 block">Grades autorisés à ouvrir un ticket ({b.required_role_ids.length}) — vide = tout le monde</Label>
                      <div className="max-h-32 overflow-y-auto rounded-md border border-border divide-y divide-border">
                        {roles.length === 0 && <p className="p-2 text-xs text-muted-foreground">Sélectionnez d'abord un serveur</p>}
                        {roles.map((r) => {
                          const sel = b.required_role_ids.includes(r.id);
                          return (
                            <button key={r.id} type="button" onClick={() => toggleRequiredRole(idx, r.id)}
                              className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-muted/50 ${sel ? "bg-primary/10" : ""}`}>
                              <span className="w-2 h-2 rounded-full" style={{ background: r.color ? `#${r.color.toString(16).padStart(6, "0")}` : "#888" }} />
                              <span className="flex-1 truncate">{r.name}</span>
                              {sel && <span className="text-primary">✓</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </CardContent></Card>

          <div className="flex flex-col gap-2">
            <Button onClick={save} disabled={saving} size="lg">
              {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <Save size={16} className="mr-2" />}
              Enregistrer
            </Button>
            <Button onClick={publish} disabled={publishing || !panel.id} variant="outline" size="lg">
              {publishing ? <Loader2 className="animate-spin mr-2" size={16} /> : <Send size={16} className="mr-2" />}
              {panel.message_id ? "Republier sur Discord" : "Publier sur Discord"}
            </Button>
            {panel.last_published_at && (
              <p className="text-[11px] text-muted-foreground text-center">Publié le {new Date(panel.last_published_at).toLocaleString("fr-FR")}</p>
            )}
            {panel.id && (
              <Button variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} className="mr-2" /> Supprimer ce panneau
              </Button>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce panneau ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le message Discord publié sera supprimé. Les tickets et transcriptions existants seront conservés.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-destructive text-destructive-foreground">Supprimer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminDiscordTicketPanelEditor;
