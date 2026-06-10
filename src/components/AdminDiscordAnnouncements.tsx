import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Megaphone, Plus, Send, Save, Trash2, Copy, Play, Pause,
  ChevronDown, ChevronUp, History, X, Loader2, Image as ImageIcon, Link2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import { scrollToPageTop } from "@/lib/scroll";

interface Props { onBack: () => void; }

type EmbedField = { name: string; value: string; inline?: boolean };
type Embed = {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  author?: { name?: string; icon_url?: string; url?: string };
  thumbnail?: { url?: string };
  image?: { url?: string };
  footer?: { text?: string; icon_url?: string };
  fields?: EmbedField[];
};
type ButtonComp = { type: 2; style: 5; label: string; url: string; emoji?: { name: string } };
type ActionRow = { type: 1; components: ButtonComp[] };

interface Announcement {
  id?: string;
  name: string;
  guild_id?: string | null;
  channel_id?: string | null;
  content: string;
  embeds: Embed[];
  components: ActionRow[];
  schedule_enabled: boolean;
  schedule_paused: boolean;
  schedule_interval_minutes: number;
  schedule_next_run_at?: string | null;
  last_sent_at?: string | null;
  last_error?: string | null;
  updated_at?: string;
}

interface Guild { id: string; name: string; icon?: string | null; }
interface Channel { id: string; name: string; type: number; parent_id?: string | null; position?: number }

const emptyAnnouncement = (): Announcement => ({
  name: "Nouvelle annonce",
  guild_id: null,
  channel_id: null,
  content: "",
  embeds: [],
  components: [],
  schedule_enabled: false,
  schedule_paused: false,
  schedule_interval_minutes: 60,
});

const colorToHex = (n?: number) => "#" + (n ?? 0x5865f2).toString(16).padStart(6, "0");
const hexToColor = (h: string) => parseInt(h.replace("#", ""), 16) || 0x5865f2;

const intervalPresets = [
  { label: "5 min", v: 5 },
  { label: "15 min", v: 15 },
  { label: "30 min", v: 30 },
  { label: "1 h", v: 60 },
  { label: "3 h", v: 180 },
  { label: "6 h", v: 360 },
  { label: "12 h", v: 720 },
  { label: "1 j", v: 1440 },
  { label: "3 j", v: 4320 },
  { label: "7 j", v: 10080 },
];

const AdminDiscordAnnouncements = ({ onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [view, setView] = useState<"list" | "edit">("list");
  const [tab, setTab] = useState<"drafts" | "scheduled">("drafts");
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<Announcement[]>([]);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [saving, setSaving] = useState(false);

  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(false);

  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [historyRuns, setHistoryRuns] = useState<any[]>([]);

  const invoke = async (action: string, payload: Record<string, any> = {}) => {
    const { data, error } = await invokeWithRetry("admin-discord", {
      body: { action, session_token: sessionToken, ...payload },
    });
    if (error) throw new Error(error.message || "Erreur");
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  };

  const load = async () => {
    setLoading(true);
    try {
      const [a, g] = await Promise.all([invoke("announcement_list"), invoke("list_guilds")]);
      setItems(a.announcements || []);
      setGuilds(g.guilds || []);
    } catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const loadChannels = async (gid: string) => {
    setChannels([]);
    if (!gid) return;
    setChannelsLoading(true);
    try {
      const d = await invoke("announcement_list_channels", { guild_id: gid });
      setChannels(d.channels || []);
    } catch (e: any) { toast.error(e.message); }
    finally { setChannelsLoading(false); }
  };

  const openEdit = async (a?: Announcement) => {
    const draft = a ? { ...a, embeds: a.embeds || [], components: a.components || [] } : emptyAnnouncement();
    setEditing(draft);
    setView("edit");
    scrollToPageTop();
    if (draft.guild_id) await loadChannels(draft.guild_id);
  };

  const save = async (sendAfter = false) => {
    if (!editing) return;
    setSaving(true);
    try {
      const d = await invoke("announcement_save", { announcement: editing });
      const saved = d.announcement;
      setEditing(saved);
      toast.success("Annonce enregistrée");
      if (sendAfter) {
        await invoke("announcement_send_now", { id: saved.id });
        toast.success("Message envoyé sur Discord");
      }
      await load();
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const sendNow = async (id: string) => {
    try { await invoke("announcement_send_now", { id }); toast.success("Envoyé"); await load(); }
    catch (e: any) { toast.error(e.message); }
  };

  const togglePause = async (a: Announcement) => {
    try { await invoke("announcement_schedule_toggle", { id: a.id, paused: !a.schedule_paused }); await load(); }
    catch (e: any) { toast.error(e.message); }
  };

  const duplicate = async (id: string) => {
    try { await invoke("announcement_duplicate", { id }); await load(); toast.success("Dupliquée"); }
    catch (e: any) { toast.error(e.message); }
  };

  const remove = async (id: string) => {
    if (!confirm("Supprimer définitivement cette annonce ?")) return;
    try { await invoke("announcement_delete", { id }); await load(); }
    catch (e: any) { toast.error(e.message); }
  };

  const openHistory = async (id: string) => {
    setHistoryOpen(id);
    try { const d = await invoke("announcement_runs", { id }); setHistoryRuns(d.runs || []); }
    catch (e: any) { toast.error(e.message); }
  };

  const filtered = useMemo(() => {
    return items.filter((a) => tab === "scheduled" ? a.schedule_enabled : !a.schedule_enabled);
  }, [items, tab]);

  // ===== LIST VIEW =====
  if (view === "list") {
    return (
      <div className="px-4 py-6 pb-28 max-w-3xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
          <Megaphone className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text flex-1">Annonces Discord</h2>
          <Button size="sm" onClick={() => openEdit()}><Plus size={16} /> Nouvelle</Button>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as any)} className="mb-4">
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="drafts">Brouillons</TabsTrigger>
            <TabsTrigger value="scheduled">Programmées</TabsTrigger>
          </TabsList>
        </Tabs>

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground text-sm">Aucune annonce ici.</div>
        ) : (
          <div className="space-y-3">
            {filtered.map((a) => {
              const guild = guilds.find((g) => g.id === a.guild_id);
              return (
                <div key={a.id} className="glass-card p-4 rounded-xl">
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{a.name}</div>
                      <div className="text-xs text-muted-foreground mt-0.5 truncate">
                        {guild?.name || "Aucun serveur"} • #{(a.channel_id && channels.find(c => c.id === a.channel_id)?.name) || (a.channel_id ? "salon" : "aucun salon")}
                      </div>
                      <div className="flex flex-wrap gap-2 mt-2 text-[11px]">
                        {a.schedule_enabled ? (
                          <span className={`px-2 py-0.5 rounded-full ${a.schedule_paused ? "bg-yellow-500/20 text-yellow-300" : "bg-green-500/20 text-green-300"}`}>
                            {a.schedule_paused ? "En pause" : `Toutes les ${formatInterval(a.schedule_interval_minutes)}`}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground">Brouillon</span>
                        )}
                        {a.last_sent_at && (
                          <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                            Dernier envoi : {new Date(a.last_sent_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                          </span>
                        )}
                        {a.last_error && (
                          <span className="px-2 py-0.5 rounded-full bg-destructive/20 text-destructive">Erreur</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <Button size="sm" variant="outline" onClick={() => openEdit(a)}>Éditer</Button>
                    <Button size="sm" variant="outline" onClick={() => sendNow(a.id!)}><Send size={14} /> Envoyer</Button>
                    {a.schedule_enabled && (
                      <Button size="sm" variant="outline" onClick={() => togglePause(a)}>
                        {a.schedule_paused ? <><Play size={14} /> Reprendre</> : <><Pause size={14} /> Pause</>}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => openHistory(a.id!)}><History size={14} /></Button>
                    <Button size="sm" variant="ghost" onClick={() => duplicate(a.id!)}><Copy size={14} /></Button>
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(a.id!)}><Trash2 size={14} /></Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Dialog open={!!historyOpen} onOpenChange={(o) => !o && setHistoryOpen(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Historique d'envois</DialogTitle></DialogHeader>
            <div className="space-y-2 max-h-[60vh] overflow-auto">
              {historyRuns.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-6">Aucun envoi.</div>
              ) : historyRuns.map((r) => (
                <div key={r.id} className="text-xs border border-border/40 rounded-md p-2">
                  <div className="flex justify-between gap-2">
                    <span className={r.status === "sent" ? "text-green-400" : "text-destructive"}>{r.status}</span>
                    <span className="text-muted-foreground">{new Date(r.sent_at).toLocaleString("fr-FR")}</span>
                  </div>
                  {r.error && <div className="text-destructive mt-1 break-all">{r.error}</div>}
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // ===== EDIT VIEW =====
  if (!editing) return null;

  const patch = (p: Partial<Announcement>) => setEditing((e) => ({ ...(e as Announcement), ...p }));
  const patchEmbed = (idx: number, p: Partial<Embed>) => {
    const eds = [...editing.embeds];
    eds[idx] = { ...eds[idx], ...p };
    patch({ embeds: eds });
  };
  const removeEmbed = (idx: number) => patch({ embeds: editing.embeds.filter((_, i) => i !== idx) });
  const addEmbed = () => patch({ embeds: [...editing.embeds, { color: 0x5865f2, description: "" }] });

  const buttons: ButtonComp[] = editing.components[0]?.components || [];
  const setButtons = (bs: ButtonComp[]) => patch({ components: bs.length ? [{ type: 1, components: bs.slice(0, 5) }] : [] });

  return (
    <div className="px-4 py-6 pb-28 max-w-5xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={() => { setView("list"); load(); }} className="shrink-0"><ArrowLeft size={20} /></Button>
        <Megaphone className="text-primary" size={24} />
        <Input
          value={editing.name}
          onChange={(e) => patch({ name: e.target.value })}
          className="flex-1 font-display font-bold text-lg"
          placeholder="Nom de l'annonce"
        />
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* ===== BUILDER ===== */}
        <div className="space-y-4">
          {/* Cible */}
          <div className="glass-card p-4 rounded-xl space-y-3">
            <h3 className="font-semibold text-sm">Cible</h3>
            <div>
              <label className="text-xs text-muted-foreground">Serveur</label>
              <select
                className="w-full bg-background border border-input rounded-md px-3 py-2 text-sm mt-1"
                value={editing.guild_id || ""}
                onChange={(e) => { patch({ guild_id: e.target.value || null, channel_id: null }); loadChannels(e.target.value); }}
              >
                <option value="">— Choisir —</option>
                {guilds.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Salon</label>
              <select
                className="w-full bg-background border border-input rounded-md px-3 py-2 text-sm mt-1"
                value={editing.channel_id || ""}
                onChange={(e) => patch({ channel_id: e.target.value || null })}
                disabled={!editing.guild_id || channelsLoading}
              >
                <option value="">{channelsLoading ? "Chargement…" : "— Choisir —"}</option>
                {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
              </select>
            </div>
          </div>

          {/* Contenu */}
          <div className="glass-card p-4 rounded-xl space-y-2">
            <h3 className="font-semibold text-sm">Message texte</h3>
            <Textarea
              value={editing.content}
              onChange={(e) => patch({ content: e.target.value })}
              rows={4}
              maxLength={2000}
              placeholder="Texte affiché hors de l'embed (markdown Discord supporté)"
            />
            <div className="text-[11px] text-muted-foreground text-right">{editing.content.length}/2000</div>
          </div>

          {/* Embeds */}
          <div className="glass-card p-4 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">Embeds ({editing.embeds.length}/10)</h3>
              {editing.embeds.length < 10 && (
                <Button size="sm" variant="outline" onClick={addEmbed}><Plus size={14} /> Ajouter</Button>
              )}
            </div>
            {editing.embeds.map((em, i) => (
              <EmbedEditor key={i} embed={em} onChange={(p) => patchEmbed(i, p)} onRemove={() => removeEmbed(i)} index={i} />
            ))}
          </div>

          {/* Boutons */}
          <div className="glass-card p-4 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">Boutons liens ({buttons.length}/5)</h3>
              {buttons.length < 5 && (
                <Button size="sm" variant="outline" onClick={() => setButtons([...buttons, { type: 2, style: 5, label: "Nouveau", url: "https://" }])}>
                  <Plus size={14} /> Ajouter
                </Button>
              )}
            </div>
            {buttons.map((b, i) => (
              <div key={i} className="border border-border/40 rounded-md p-2 space-y-2">
                <div className="flex gap-2">
                  <Input value={b.label} maxLength={80} onChange={(e) => { const nb = [...buttons]; nb[i] = { ...b, label: e.target.value }; setButtons(nb); }} placeholder="Libellé" />
                  <Button size="icon" variant="ghost" className="text-destructive shrink-0" onClick={() => setButtons(buttons.filter((_, j) => j !== i))}><X size={16} /></Button>
                </div>
                <Input value={b.url} onChange={(e) => { const nb = [...buttons]; nb[i] = { ...b, url: e.target.value }; setButtons(nb); }} placeholder="https://…" />
              </div>
            ))}
          </div>

          {/* Programmation */}
          <div className="glass-card p-4 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">Programmation</h3>
              <Switch checked={editing.schedule_enabled} onCheckedChange={(v) => patch({ schedule_enabled: v, schedule_paused: false })} />
            </div>
            {editing.schedule_enabled && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {intervalPresets.map((p) => (
                    <button
                      key={p.v}
                      type="button"
                      onClick={() => patch({ schedule_interval_minutes: p.v })}
                      className={`text-xs px-2 py-1 rounded-md border transition ${editing.schedule_interval_minutes === p.v ? "border-primary bg-primary/20 text-primary" : "border-border/40 hover:bg-muted"}`}
                    >{p.label}</button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="number" min={1}
                    value={editing.schedule_interval_minutes}
                    onChange={(e) => patch({ schedule_interval_minutes: Math.max(1, parseInt(e.target.value) || 1) })}
                    className="w-28"
                  />
                  <span className="text-xs text-muted-foreground">minutes entre chaque envoi</span>
                </div>
                <div className="flex items-center gap-2">
                  <Switch checked={editing.schedule_paused} onCheckedChange={(v) => patch({ schedule_paused: v })} />
                  <span className="text-xs">{editing.schedule_paused ? "En pause" : "Actif"}</span>
                </div>
                {editing.schedule_next_run_at && !editing.schedule_paused && (
                  <div className="text-[11px] text-muted-foreground">
                    Prochain envoi : {new Date(editing.schedule_next_run_at).toLocaleString("fr-FR")}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-2 sticky bottom-20 bg-background/80 backdrop-blur p-3 rounded-xl border border-border/40">
            <Button onClick={() => save(false)} disabled={saving} className="flex-1">
              {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />} Enregistrer
            </Button>
            <Button onClick={() => save(true)} disabled={saving || !editing.channel_id} variant="default" className="flex-1">
              <Send size={16} /> Envoyer
            </Button>
          </div>
        </div>

        {/* ===== APERÇU ===== */}
        <div className="md:sticky md:top-4 md:self-start">
          <h3 className="text-xs uppercase text-muted-foreground mb-2">Aperçu</h3>
          <DiscordPreview ann={editing} />
        </div>
      </div>
    </div>
  );
};

const formatInterval = (m: number) => {
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} j`;
};

// ============ Embed editor ============
const EmbedEditor = ({ embed, onChange, onRemove, index }: { embed: Embed; onChange: (p: Partial<Embed>) => void; onRemove: () => void; index: number }) => {
  const [open, setOpen] = useState(true);
  const setField = (i: number, p: Partial<EmbedField>) => {
    const f = [...(embed.fields || [])]; f[i] = { ...f[i], ...p }; onChange({ fields: f });
  };
  return (
    <div className="border-l-4 rounded-md p-3 bg-muted/30" style={{ borderColor: colorToHex(embed.color) }}>
      <div className="flex items-center justify-between mb-2">
        <button className="flex items-center gap-1 text-sm font-medium" onClick={() => setOpen(!open)}>
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Embed {index + 1}
        </button>
        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={onRemove}><X size={14} /></Button>
      </div>
      {open && (
        <div className="space-y-2">
          <Input value={embed.author?.name || ""} onChange={(e) => onChange({ author: { ...(embed.author || {}), name: e.target.value } })} placeholder="Auteur (nom)" />
          <Input value={embed.author?.icon_url || ""} onChange={(e) => onChange({ author: { ...(embed.author || {}), icon_url: e.target.value } })} placeholder="Auteur (icône URL)" />
          <Input value={embed.title || ""} maxLength={256} onChange={(e) => onChange({ title: e.target.value })} placeholder="Titre" />
          <Input value={embed.url || ""} onChange={(e) => onChange({ url: e.target.value })} placeholder="URL du titre" />
          <Textarea value={embed.description || ""} maxLength={4000} rows={4} onChange={(e) => onChange({ description: e.target.value })} placeholder="Description (markdown)" />
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground">Couleur</label>
            <input type="color" value={colorToHex(embed.color)} onChange={(e) => onChange({ color: hexToColor(e.target.value) })} className="w-10 h-8 rounded cursor-pointer bg-transparent" />
          </div>
          <Input value={embed.thumbnail?.url || ""} onChange={(e) => onChange({ thumbnail: { url: e.target.value } })} placeholder="Miniature URL" />
          <Input value={embed.image?.url || ""} onChange={(e) => onChange({ image: { url: e.target.value } })} placeholder="Grande image URL" />
          <Input value={embed.footer?.text || ""} maxLength={2048} onChange={(e) => onChange({ footer: { ...(embed.footer || {}), text: e.target.value } })} placeholder="Pied (texte)" />
          <Input value={embed.footer?.icon_url || ""} onChange={(e) => onChange({ footer: { ...(embed.footer || {}), icon_url: e.target.value } })} placeholder="Pied (icône URL)" />

          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">Champs ({(embed.fields || []).length}/25)</span>
              {(embed.fields || []).length < 25 && (
                <Button size="sm" variant="outline" onClick={() => onChange({ fields: [...(embed.fields || []), { name: "Titre", value: "Valeur" }] })}><Plus size={12} /> Champ</Button>
              )}
            </div>
            {(embed.fields || []).map((f, i) => (
              <div key={i} className="border border-border/40 rounded p-2 space-y-1">
                <div className="flex gap-1">
                  <Input value={f.name} maxLength={256} onChange={(e) => setField(i, { name: e.target.value })} placeholder="Nom" />
                  <Button size="icon" variant="ghost" className="h-9 w-9 text-destructive" onClick={() => onChange({ fields: (embed.fields || []).filter((_, j) => j !== i) })}><X size={14} /></Button>
                </div>
                <Textarea value={f.value} maxLength={1024} rows={2} onChange={(e) => setField(i, { value: e.target.value })} placeholder="Valeur" />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!f.inline} onChange={(e) => setField(i, { inline: e.target.checked })} /> En ligne</label>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ============ Preview ============
const DiscordPreview = ({ ann }: { ann: Announcement }) => {
  const buttons: ButtonComp[] = ann.components[0]?.components || [];
  return (
    <div className="bg-[#313338] text-white rounded-lg p-4 font-sans text-[15px] leading-snug">
      <div className="flex gap-3">
        <div className="w-10 h-10 rounded-full bg-primary/30 shrink-0 flex items-center justify-center text-xs font-bold">BOT</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">Bot</span>
            <span className="text-[10px] bg-primary text-primary-foreground px-1.5 py-0.5 rounded">APP</span>
            <span className="text-xs text-[#949ba4]">aujourd'hui</span>
          </div>
          {ann.content && <div className="whitespace-pre-wrap break-words mt-0.5">{ann.content}</div>}
          {ann.embeds.map((em, i) => (
            <div key={i} className="mt-2 rounded bg-[#2b2d31] border-l-4 max-w-[440px]" style={{ borderColor: colorToHex(em.color) }}>
              <div className="p-3 space-y-2">
                {em.author?.name && (
                  <div className="flex items-center gap-2 text-sm">
                    {em.author.icon_url && <img src={em.author.icon_url} alt="" className="w-6 h-6 rounded-full" />}
                    <span className="font-medium">{em.author.name}</span>
                  </div>
                )}
                {em.title && (em.url ? <a href={em.url} className="block font-semibold text-[#00a8fc]">{em.title}</a> : <div className="font-semibold">{em.title}</div>)}
                {em.description && <div className="text-sm text-[#dbdee1] whitespace-pre-wrap break-words">{em.description}</div>}
                {em.fields && em.fields.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    {em.fields.map((f, j) => (
                      <div key={j} className={f.inline ? "col-span-1" : "col-span-3"}>
                        <div className="font-semibold text-white">{f.name}</div>
                        <div className="text-[#dbdee1] whitespace-pre-wrap break-words">{f.value}</div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-3">
                  <div className="flex-1 space-y-2">
                    {em.image?.url && <img src={em.image.url} alt="" className="rounded max-w-full" />}
                  </div>
                  {em.thumbnail?.url && <img src={em.thumbnail.url} alt="" className="w-16 h-16 rounded object-cover" />}
                </div>
                {(em.footer?.text || em.footer?.icon_url) && (
                  <div className="flex items-center gap-2 text-xs text-[#949ba4] pt-1">
                    {em.footer.icon_url && <img src={em.footer.icon_url} alt="" className="w-4 h-4 rounded-full" />}
                    {em.footer.text}
                  </div>
                )}
              </div>
            </div>
          ))}
          {buttons.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2">
              {buttons.map((b, i) => (
                <a key={i} href={b.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 bg-[#4e5058] hover:bg-[#6d6f78] text-white text-sm font-medium px-3 py-1.5 rounded">
                  {b.label} <Link2 size={12} />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminDiscordAnnouncements;
