import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Megaphone, Plus, Send, Save, Trash2, Copy, Play, Pause,
  ChevronDown, ChevronUp, History, X, Loader2, Link2, Upload, Image as ImageIcon,
  User as UserIcon, Palette, Type as TypeIcon, AlignLeft, ListTree, Hash, Clock, MousePointerClick, Target,
  ArrowUp, ArrowDown, Rows3, ExternalLink, FolderOpen,
} from "lucide-react";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
type ButtonStyle = 1 | 2 | 3 | 4 | 5;
type ButtonAction =
  | { action_type: "none" }
  | { action_type: "ephemeral_link"; payload: { text: string; url: string; label?: string } }
  | { action_type: "public_message"; payload: { text: string } }
  | { action_type: "toggle_role"; payload: { role_id: string; mode: "add" | "remove" | "toggle" } };
type ButtonComp = {
  type: 2; style: ButtonStyle; label: string; url?: string; custom_id?: string; emoji?: { name: string };
  action_type?: ButtonAction["action_type"];
  action_payload?: any;
};
type ActionRow = { type: 1; components: ButtonComp[] };
type FlatButton = ButtonComp & { row: number };

const ACTION_TYPES: { value: ButtonAction["action_type"]; label: string; hint: string }[] = [
  { value: "none", label: "Aucune action", hint: "Le bouton ne fait rien." },
  { value: "ephemeral_link", label: "Message éphémère avec lien", hint: "Réponse privée au clicker avec un texte et un bouton lien." },
  { value: "public_message", label: "Message public dans le salon", hint: "Le bot poste un message visible de tous." },
  { value: "toggle_role", label: "Donner / retirer un rôle", hint: "Ajoute, retire ou bascule un rôle sur le membre qui clique." },
];


const BUTTON_STYLES: { value: ButtonStyle; label: string; className: string; dot: string }[] = [
  { value: 1, label: "Primaire", className: "bg-[#5865f2] hover:bg-[#4752c4] text-white", dot: "#5865f2" },
  { value: 2, label: "Secondaire", className: "bg-[#4e5058] hover:bg-[#6d6f78] text-white", dot: "#4e5058" },
  { value: 3, label: "Succès", className: "bg-[#23a559] hover:bg-[#1e8a4a] text-white", dot: "#23a559" },
  { value: 4, label: "Danger", className: "bg-[#da373c] hover:bg-[#b62b30] text-white", dot: "#da373c" },
  { value: 5, label: "Lien", className: "bg-[#4e5058] hover:bg-[#6d6f78] text-white", dot: "#00a8fc" },
];

const flattenButtons = (rows: ActionRow[]): FlatButton[] =>
  (rows || []).flatMap((r, ri) => (r.components || []).map((b) => ({ ...b, row: ri })));

const groupButtons = (flat: FlatButton[]): ActionRow[] => {
  const map = new Map<number, ButtonComp[]>();
  for (const fb of flat) {
    const { row, ...rest } = fb;
    const arr = map.get(row) || [];
    if (arr.length >= 5) continue;
    arr.push(rest);
    map.set(row, arr);
  }
  return Array.from(map.keys())
    .sort((a, b) => a - b)
    .slice(0, 5)
    .map((k) => ({ type: 1 as const, components: map.get(k)! }));
};

const genCustomId = () => "btn_" + Math.random().toString(36).slice(2, 10);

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

const colorPresets = [
  0x5865f2, 0xeb459e, 0xed4245, 0xf26522, 0xfaa61a, 0xfee75c,
  0x57f287, 0x2ecc71, 0x1abc9c, 0x00a8fc, 0x3498db, 0x9b59b6,
  0x2f3136, 0x747f8d,
];

const intervalPresets = [
  { label: "5 min", v: 5 }, { label: "15 min", v: 15 }, { label: "30 min", v: 30 },
  { label: "1 h", v: 60 }, { label: "3 h", v: 180 }, { label: "6 h", v: 360 },
  { label: "12 h", v: 720 }, { label: "1 j", v: 1440 }, { label: "3 j", v: 4320 },
  { label: "7 j", v: 10080 },
];

// ============== Upload helper ==============
async function uploadDiscordImage(file: File, sessionToken: string | null): Promise<string> {
  const { data, error } = await invokeWithRetry("admin-discord", {
    body: { action: "announcement_image_upload_url", session_token: sessionToken, filename: file.name, content_type: file.type || "image/png" },
  });
  if (error) throw new Error(error.message || "Erreur préparation upload");
  const d = data as any;
  if (d?.error) throw new Error(d.error);
  const supaUrl = import.meta.env.VITE_SUPABASE_URL;
  const putRes = await fetch(`${supaUrl}/storage/v1/object/upload/sign/site-banners/${d.path}?token=${encodeURIComponent(d.token)}`, {
    method: "PUT",
    headers: { "Content-Type": file.type || "image/png", "x-upsert": "false" },
    body: file,
  });
  if (!putRes.ok) throw new Error(`Upload échoué: ${putRes.status}`);
  return d.publicUrl as string;
}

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
  const [roles, setRoles] = useState<{ id: string; name: string; managed: boolean }[]>([]);

  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [historyRuns, setHistoryRuns] = useState<any[]>([]);

  // Section refs (for click-on-preview → scroll to editor)
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const [highlight, setHighlight] = useState<string | null>(null);
  const focusSection = (key: string) => {
    const el = refs.current[key];
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlight(key);
    setTimeout(() => setHighlight((h) => (h === key ? null : h)), 1400);
  };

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

  const loadRoles = async (gid: string) => {
    setRoles([]);
    if (!gid) return;
    try {
      const d = await invoke("list_roles", { guild_id: gid });
      setRoles((d.roles || []).filter((r: any) => !r.managed && r.name !== "@everyone"));
    } catch { /* silent */ }
  };

  const openEdit = async (a?: Announcement) => {
    const draft = a ? { ...a, embeds: a.embeds || [], components: a.components || [] } : emptyAnnouncement();
    // Merge stored button actions into components
    if (a?.id) {
      try {
        const d = await invoke("get_button_actions", { announcement_id: a.id });
        const actMap = new Map<string, { action_type: string; payload: any }>();
        (d.actions || []).forEach((act: any) => actMap.set(act.custom_id, act));
        draft.components = (draft.components || []).map((row) => ({
          ...row,
          components: (row.components || []).map((b) => {
            if (b.style !== 5 && b.custom_id && actMap.has(b.custom_id)) {
              const act = actMap.get(b.custom_id)!;
              return { ...b, action_type: act.action_type as any, action_payload: act.payload };
            }
            return b;
          }),
        }));
      } catch { /* silent */ }
    }
    setEditing(draft);
    setView("edit");
    scrollToPageTop();
    if (draft.guild_id) {
      await Promise.all([loadChannels(draft.guild_id), loadRoles(draft.guild_id)]);
    }
  };

  const save = async (sendAfter = false) => {
    if (!editing) return;
    setSaving(true);
    try {
      // Extract button actions, strip extra fields before sending to Discord API
      const actionsToSave: { custom_id: string; action_type: string; payload: any }[] = [];
      const cleanedComponents: ActionRow[] = (editing.components || []).map((row) => ({
        type: 1 as const,
        components: (row.components || []).map((b) => {
          if (b.style !== 5 && b.custom_id && b.action_type && b.action_type !== "none") {
            actionsToSave.push({ custom_id: b.custom_id, action_type: b.action_type, payload: b.action_payload || {} });
          }
          const { action_type, action_payload, ...rest } = b as any;
          return rest as ButtonComp;
        }),
      }));
      const payloadToSave = { ...editing, components: cleanedComponents };
      const d = await invoke("announcement_save", { announcement: payloadToSave });
      const saved = d.announcement;
      // Re-attach the action fields locally for the editor
      const savedWithActions: Announcement = {
        ...saved,
        components: (saved.components || []).map((row: ActionRow) => ({
          ...row,
          components: (row.components || []).map((b: ButtonComp) => {
            const original = (editing.components || [])
              .flatMap((r) => r.components || [])
              .find((ob) => ob.custom_id && ob.custom_id === b.custom_id);
            return original?.action_type
              ? { ...b, action_type: original.action_type, action_payload: original.action_payload }
              : b;
          }),
        })),
      };
      setEditing(savedWithActions);
      // Persist button actions
      if (saved.id) {
        await invoke("save_button_actions", {
          announcement_id: saved.id,
          guild_id: saved.guild_id,
          actions: actionsToSave,
        });
      }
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
      <div className="px-4 py-6 pb-12 max-w-3xl mx-auto">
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
                        {guild?.name || "Aucun serveur"} • {a.channel_id ? "#salon configuré" : "aucun salon"}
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
                            Dernier : {new Date(a.last_sent_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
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

  const buttons: FlatButton[] = flattenButtons(editing.components);
  const setButtons = (bs: FlatButton[]) => patch({ components: groupButtons(bs) });
  const updateBtn = (i: number, p: Partial<FlatButton>) => {
    const nb = [...buttons];
    nb[i] = { ...nb[i], ...p } as FlatButton;
    setButtons(nb);
  };
  const moveBtn = (i: number, dir: -1 | 1) => {
    const target = i + dir;
    if (target < 0 || target >= buttons.length) return;
    const nb = [...buttons];
    [nb[i], nb[target]] = [nb[target], nb[i]];
    setButtons(nb);
  };
  const addBtn = () => {
    if (buttons.length >= 25) { toast.error("Maximum 25 boutons (5 par ligne × 5 lignes)"); return; }
    const rowsInUse = Array.from(new Set(buttons.map((b) => b.row)));
    const rowCounts = new Map<number, number>();
    buttons.forEach((b) => rowCounts.set(b.row, (rowCounts.get(b.row) || 0) + 1));
    // Find first row with <5 buttons, else create new row
    let targetRow = 0;
    if (rowsInUse.length === 0) targetRow = 0;
    else {
      const free = rowsInUse.sort((a, b) => a - b).find((r) => (rowCounts.get(r) || 0) < 5);
      if (free !== undefined) targetRow = free;
      else targetRow = Math.min(4, Math.max(...rowsInUse) + 1);
    }
    setButtons([...buttons, { type: 2, style: 5, label: "Nouveau", url: "https://", row: targetRow }]);
  };
  const getRowOptions = (currentIndex: number): number[] => {
    const rowsInUse = Array.from(new Set(buttons.map((b, i) => i === currentIndex ? -999 : b.row).filter((r) => r !== -999))).sort((a, b) => a - b);
    const opts = new Set<number>(rowsInUse);
    opts.add(buttons[currentIndex].row);
    const max = rowsInUse.length > 0 ? Math.max(...rowsInUse) : -1;
    if (max + 1 < 5) opts.add(max + 1);
    return Array.from(opts).sort((a, b) => a - b);
  };

  const sectionClass = (key: string) =>
    `glass-card p-4 rounded-xl space-y-3 transition-shadow scroll-mt-24 ${highlight === key ? "ring-2 ring-primary shadow-[0_0_24px_rgba(88,101,242,0.35)]" : ""}`;

  return (
    <div className="px-4 py-6 pb-12 max-w-6xl mx-auto">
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
          <div ref={(el) => { refs.current["target"] = el; }} className={sectionClass("target")}>
            <SectionHeader icon={<Target size={14} />} title="Destination" />
            <div className="grid grid-cols-2 gap-2">
              <select
                className="w-full bg-background border border-input rounded-md px-3 py-2 text-sm"
                value={editing.guild_id || ""}
                onChange={(e) => { patch({ guild_id: e.target.value || null, channel_id: null }); loadChannels(e.target.value); loadRoles(e.target.value); }}
              >
                <option value="">— Serveur —</option>
                {guilds.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
              <select
                className="w-full bg-background border border-input rounded-md px-3 py-2 text-sm"
                value={editing.channel_id || ""}
                onChange={(e) => patch({ channel_id: e.target.value || null })}
                disabled={!editing.guild_id || channelsLoading}
              >
                <option value="">{channelsLoading ? "Chargement…" : "— Salon —"}</option>
                {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
              </select>
            </div>
          </div>

          {/* Contenu */}
          <div ref={(el) => { refs.current["content"] = el; }} className={sectionClass("content")}>
            <SectionHeader icon={<AlignLeft size={14} />} title="Message hors embed" hint={`${editing.content.length}/2000`} />
            <Textarea
              value={editing.content}
              onChange={(e) => patch({ content: e.target.value })}
              rows={3}
              maxLength={2000}
              placeholder="Ex. @everyone — markdown Discord supporté"
            />
          </div>

          {/* Embeds */}
          <div ref={(el) => { refs.current["embeds"] = el; }} className={sectionClass("embeds")}>
            <SectionHeader
              icon={<ImageIcon size={14} />}
              title={`Embeds (${editing.embeds.length}/10)`}
              right={editing.embeds.length < 10 && (
                <Button size="sm" variant="outline" onClick={addEmbed}><Plus size={14} /> Ajouter</Button>
              )}
            />
            {editing.embeds.length === 0 ? (
              <button onClick={addEmbed} className="w-full border border-dashed border-primary/40 rounded-lg py-6 text-sm text-muted-foreground hover:bg-primary/5 transition">
                + Ajouter un embed
              </button>
            ) : editing.embeds.map((em, i) => (
              <EmbedEditor
                key={i}
                embed={em}
                onChange={(p) => patchEmbed(i, p)}
                onRemove={() => removeEmbed(i)}
                index={i}
                sessionToken={sessionToken}
              />
            ))}
          </div>

          {/* Boutons */}
          <div ref={(el) => { refs.current["buttons"] = el; }} className={sectionClass("buttons")}>
            <SectionHeader
              icon={<MousePointerClick size={14} />}
              title={`Boutons (${buttons.length}/25)`}
              right={buttons.length < 25 && (
                <Button size="sm" variant="outline" onClick={addBtn}>
                  <Plus size={14} /> Ajouter
                </Button>
              )}
            />
            {buttons.length > 0 && (
              <p className="text-[10px] text-muted-foreground -mt-1">
                Plusieurs boutons sur la <b>même ligne</b> = côte à côte (max 5/ligne, 5 lignes). ↑/↓ pour réorganiser. Les boutons colorés exécutent l'<b>action</b> choisie ci-dessous au clic (nécessite la configuration de l'Interactions Endpoint Discord).
              </p>
            )}
            {buttons.map((b, i) => {
              const rowOptions = getRowOptions(i);
              const styleMeta = BUTTON_STYLES.find((s) => s.value === b.style)!;
              return (
                <div key={i} className="p-3 rounded-lg border border-border bg-background/50 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground font-medium shrink-0">#{i + 1}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <Rows3 size={12} className="text-muted-foreground" />
                      <Select value={String(b.row)} onValueChange={(v) => updateBtn(i, { row: Number(v) })}>
                        <SelectTrigger className="h-8 w-[110px] text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {rowOptions.map((r) => (
                            <SelectItem key={r} value={String(r)} className="text-xs">Ligne {r + 1}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0 ml-auto">
                      <Button variant="ghost" size="sm" onClick={() => moveBtn(i, -1)} disabled={i === 0} className="h-8 w-8 p-0" title="Monter"><ArrowUp size={14} /></Button>
                      <Button variant="ghost" size="sm" onClick={() => moveBtn(i, 1)} disabled={i === buttons.length - 1} className="h-8 w-8 p-0" title="Descendre"><ArrowDown size={14} /></Button>
                      <Button variant="ghost" size="sm" onClick={() => setButtons(buttons.filter((_, j) => j !== i))} className="text-destructive hover:bg-destructive/10 h-8 w-8 p-0" title="Supprimer"><Trash2 size={14} /></Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <Input value={b.label} maxLength={80} onChange={(e) => updateBtn(i, { label: e.target.value })} placeholder="Libellé" className="text-xs" />
                    <Select
                      value={String(b.style)}
                      onValueChange={(v) => {
                        const ns = Number(v) as ButtonStyle;
                        const patch: Partial<FlatButton> = { style: ns };
                        if (ns === 5) { patch.custom_id = undefined; if (!b.url) patch.url = "https://"; }
                        else { patch.url = undefined; if (!b.custom_id) patch.custom_id = genCustomId(); }
                        updateBtn(i, patch);
                      }}
                    >
                      <SelectTrigger className="w-[140px] text-xs">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ background: styleMeta.dot }} />
                          {styleMeta.label}
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        {BUTTON_STYLES.map((s) => (
                          <SelectItem key={s.value} value={String(s.value)} className="text-xs">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.dot }} />
                              {s.label}{s.value === 5 ? " (URL)" : ""}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {b.style === 5 ? (
                    <Input value={b.url || ""} onChange={(e) => updateBtn(i, { url: e.target.value })} placeholder="https://…" className="text-xs" />
                  ) : (() => {
                    const at = (b.action_type || "none") as ButtonAction["action_type"];
                    const pl = (b.action_payload || {}) as any;
                    const setAction = (newType: ButtonAction["action_type"]) => {
                      let newPayload: any = {};
                      if (newType === "ephemeral_link") newPayload = { text: "Voici votre lien :", url: "https://", label: "Ouvrir" };
                      else if (newType === "public_message") newPayload = { text: "" };
                      else if (newType === "toggle_role") newPayload = { role_id: "", mode: "toggle" };
                      updateBtn(i, { action_type: newType, action_payload: newPayload });
                    };
                    const setPayload = (p: any) => updateBtn(i, { action_payload: { ...pl, ...p } });
                    return (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5">
                          <Label className="text-[10px] text-muted-foreground shrink-0">Action au clic</Label>
                          <Select value={at} onValueChange={(v) => setAction(v as any)}>
                            <SelectTrigger className="h-8 text-xs flex-1"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {ACTION_TYPES.map((a) => (
                                <SelectItem key={a.value} value={a.value as string} className="text-xs">{a.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        {at === "ephemeral_link" && (
                          <div className="space-y-1.5">
                            <Textarea value={pl.text || ""} onChange={(e) => setPayload({ text: e.target.value })} placeholder="Texte affiché au clicker" rows={2} className="text-xs" maxLength={2000} />
                            <Input value={pl.url || ""} onChange={(e) => setPayload({ url: e.target.value })} placeholder="https://…" className="text-xs" />
                            <Input value={pl.label || ""} onChange={(e) => setPayload({ label: e.target.value })} placeholder="Libellé du bouton lien (ex. Ouvrir)" maxLength={80} className="text-xs" />
                          </div>
                        )}
                        {at === "public_message" && (
                          <Textarea value={pl.text || ""} onChange={(e) => setPayload({ text: e.target.value })} placeholder="Message public dans le salon" rows={3} className="text-xs" maxLength={2000} />
                        )}
                        {at === "toggle_role" && (
                          <div className="space-y-1.5">
                            <Select value={pl.role_id || ""} onValueChange={(v) => setPayload({ role_id: v })}>
                              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={roles.length ? "— Choisir un rôle —" : "Choisis d'abord un serveur"} /></SelectTrigger>
                              <SelectContent>
                                {roles.map((r) => <SelectItem key={r.id} value={r.id} className="text-xs">{r.name}</SelectItem>)}
                              </SelectContent>
                            </Select>
                            <Select value={pl.mode || "toggle"} onValueChange={(v) => setPayload({ mode: v })}>
                              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="toggle" className="text-xs">Basculer (ajouter si absent, retirer sinon)</SelectItem>
                                <SelectItem value="add" className="text-xs">Toujours ajouter</SelectItem>
                                <SelectItem value="remove" className="text-xs">Toujours retirer</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                        <p className="text-[9px] text-muted-foreground italic">{ACTION_TYPES.find((a) => a.value === at)?.hint}</p>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>

          {/* Programmation */}
          <div ref={(el) => { refs.current["schedule"] = el; }} className={sectionClass("schedule")}>
            <SectionHeader
              icon={<Clock size={14} />}
              title="Programmation"
              right={<Switch checked={editing.schedule_enabled} onCheckedChange={(v) => patch({ schedule_enabled: v, schedule_paused: false })} />}
            />
            {editing.schedule_enabled && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {intervalPresets.map((p) => (
                    <button
                      key={p.v}
                      type="button"
                      onClick={() => patch({ schedule_interval_minutes: p.v })}
                      className={`text-xs px-2.5 py-1 rounded-full border transition ${editing.schedule_interval_minutes === p.v ? "border-primary bg-primary/20 text-primary" : "border-border/40 hover:bg-muted"}`}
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

          <div className="flex flex-wrap gap-2 sticky bottom-20 bg-background/90 backdrop-blur-sm p-3 rounded-xl border border-border/40 z-10">
            <Button onClick={() => save(false)} disabled={saving} variant="outline" className="flex-1">
              {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />} Sauvegarder
            </Button>
            <Button onClick={() => save(true)} disabled={saving || !editing.channel_id} className="flex-1">
              <Send size={16} /> Envoyer
            </Button>
          </div>
        </div>

        {/* ===== APERÇU CLIQUABLE ===== */}
        <div className="md:sticky md:top-4 md:self-start">
          <h3 className="text-xs uppercase text-muted-foreground mb-2 flex items-center gap-1.5">
            <ImageIcon size={12} /> Aperçu Discord
            <span className="ml-auto text-[10px] opacity-60">Cliquez sur un élément pour l'éditer</span>
          </h3>
          <DiscordPreview ann={editing} onFocus={focusSection} />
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

// ============ Section header ============
const SectionHeader = ({ icon, title, hint, right }: { icon: React.ReactNode; title: string; hint?: string; right?: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-2">
    <h3 className="font-semibold text-sm flex items-center gap-2">
      <span className="text-primary">{icon}</span> {title}
      {hint && <span className="text-[10px] text-muted-foreground font-normal">{hint}</span>}
    </h3>
    {right}
  </div>
);

// ============ Image picker (URL + upload) ============
const ImagePicker = ({
  value, onChange, placeholder, sessionToken, compact = false,
}: { value: string; onChange: (v: string) => void; placeholder: string; sessionToken: string | null; compact?: boolean }) => {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [libOpen, setLibOpen] = useState(false);
  const handle = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast.error("Image trop lourde (max 8 Mo)"); return; }
    setBusy(true);
    try {
      const url = await uploadDiscordImage(file, sessionToken);
      onChange(url);
      toast.success("Image envoyée");
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className={`flex gap-2 ${compact ? "items-center" : "items-start"}`}>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      <input ref={ref} type="file" accept="image/*" className="hidden" onChange={(e) => handle(e.target.files?.[0])} />
      <Button type="button" size="icon" variant="outline" className="shrink-0" disabled={busy} onClick={() => ref.current?.click()} title="Uploader">
        {busy ? <Loader2 className="animate-spin" size={14} /> : <Upload size={14} />}
      </Button>
      <Button type="button" size="icon" variant="outline" className="shrink-0 border-primary/30 text-primary hover:bg-primary/10" onClick={() => setLibOpen(true)} title="Bibliothèque">
        <FolderOpen size={14} />
      </Button>
      {value && (
        <Button type="button" size="icon" variant="ghost" className="shrink-0 text-destructive" onClick={() => onChange("")}>
          <X size={14} />
        </Button>
      )}
      <MediaLibraryPicker
        open={libOpen}
        onClose={() => setLibOpen(false)}
        accept="image"
        multiple={false}
        onSelect={(items) => { const it = items[0]; if (it) { onChange(it.url); toast.success("Image sélectionnée"); } }}
      />
    </div>
  );
};

// ============ Embed editor (regrouped & modernized) ============
type SubKey = "author" | "title" | "color" | "media" | "footer" | "fields";

const EmbedEditor = ({
  embed, onChange, onRemove, index, sessionToken,
}: { embed: Embed; onChange: (p: Partial<Embed>) => void; onRemove: () => void; index: number; sessionToken: string | null }) => {
  const [open, setOpen] = useState(true);
  // Auto-déplie les sous-sections qui contiennent déjà des données (édition d'un brouillon).
  const [sub, setSub] = useState<Record<SubKey, boolean>>(() => ({
    author: !!(embed.author?.name || embed.author?.icon_url || embed.author?.url),
    title: !!(embed.title || embed.description || embed.url) || !(embed.author?.name || embed.image?.url || embed.thumbnail?.url || (embed.fields || []).length || embed.footer?.text),
    color: false,
    media: !!(embed.image?.url || embed.thumbnail?.url),
    footer: !!(embed.footer?.text || embed.footer?.icon_url),
    fields: (embed.fields || []).length > 0,
  }));
  const toggle = (k: SubKey) => setSub((s) => ({ ...s, [k]: !s[k] }));
  const setField = (i: number, p: Partial<EmbedField>) => {
    const f = [...(embed.fields || [])]; f[i] = { ...f[i], ...p }; onChange({ fields: f });
  };

  const SubBtn = ({ k, icon, label, active }: { k: SubKey; icon: React.ReactNode; label: string; active?: boolean }) => (
    <button
      type="button"
      onClick={() => toggle(k)}
      className={`text-[11px] px-2.5 py-1 rounded-full border inline-flex items-center gap-1 transition ${sub[k] || active ? "border-primary bg-primary/15 text-primary" : "border-border/40 text-muted-foreground hover:bg-muted"}`}
    >{icon} {label}</button>
  );

  return (
    <div className="border-l-4 rounded-md bg-muted/30 overflow-hidden" style={{ borderColor: colorToHex(embed.color) }}>
      <div className="flex items-center justify-between px-3 py-2 bg-background/40">
        <button className="flex items-center gap-1 text-sm font-medium" onClick={() => setOpen(!open)}>
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Embed {index + 1}
        </button>
        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={onRemove}><X size={14} /></Button>
      </div>
      {open && (
        <div className="p-3 space-y-3">
          {/* Sub-section pills */}
          <div className="flex flex-wrap gap-1.5">
            <SubBtn k="author" icon={<UserIcon size={11} />} label="Auteur" active={!!embed.author?.name} />
            <SubBtn k="title" icon={<TypeIcon size={11} />} label="Titre" active={!!embed.title} />
            <SubBtn k="color" icon={<Palette size={11} />} label="Couleur" />
            <SubBtn k="media" icon={<ImageIcon size={11} />} label="Images" active={!!(embed.image?.url || embed.thumbnail?.url)} />
            <SubBtn k="fields" icon={<ListTree size={11} />} label={`Champs (${(embed.fields || []).length})`} active={(embed.fields || []).length > 0} />
            <SubBtn k="footer" icon={<Hash size={11} />} label="Footer" active={!!embed.footer?.text} />
          </div>

          {sub.author && (
            <div className="space-y-2 p-2 rounded-md bg-background/30">
              <Input value={embed.author?.name || ""} onChange={(e) => onChange({ author: { ...(embed.author || {}), name: e.target.value } })} placeholder="Nom de l'auteur" />
              <ImagePicker value={embed.author?.icon_url || ""} onChange={(v) => onChange({ author: { ...(embed.author || {}), icon_url: v } })} placeholder="Icône (URL ou upload)" sessionToken={sessionToken} />
              <Input value={embed.author?.url || ""} onChange={(e) => onChange({ author: { ...(embed.author || {}), url: e.target.value } })} placeholder="Lien de l'auteur" />
            </div>
          )}

          {sub.title && (
            <div className="space-y-2 p-2 rounded-md bg-background/30">
              <Input value={embed.title || ""} maxLength={256} onChange={(e) => onChange({ title: e.target.value })} placeholder="Titre" />
              <Input value={embed.url || ""} onChange={(e) => onChange({ url: e.target.value })} placeholder="Lien du titre (optionnel)" />
              <Textarea value={embed.description || ""} maxLength={4000} rows={4} onChange={(e) => onChange({ description: e.target.value })} placeholder="Description (markdown)" />
            </div>
          )}

          {sub.color && (
            <div className="space-y-2 p-2 rounded-md bg-background/30">
              <div className="flex items-center gap-2">
                <input type="color" value={colorToHex(embed.color)} onChange={(e) => onChange({ color: hexToColor(e.target.value) })} className="w-10 h-9 rounded-sm cursor-pointer bg-transparent border border-border/40" />
                <Input value={colorToHex(embed.color)} onChange={(e) => onChange({ color: hexToColor(e.target.value) })} className="font-mono" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {colorPresets.map((c) => (
                  <button key={c} type="button" onClick={() => onChange({ color: c })} className="w-7 h-7 rounded-md border border-border/40 hover:scale-110 transition" style={{ background: colorToHex(c) }} />
                ))}
              </div>
            </div>
          )}

          {sub.media && (
            <div className="space-y-2 p-2 rounded-md bg-background/30">
              <label className="text-[11px] text-muted-foreground">Grande image</label>
              <ImagePicker value={embed.image?.url || ""} onChange={(v) => onChange({ image: { url: v } })} placeholder="https://… ou upload" sessionToken={sessionToken} />
              <label className="text-[11px] text-muted-foreground">Miniature (coin haut-droit)</label>
              <ImagePicker value={embed.thumbnail?.url || ""} onChange={(v) => onChange({ thumbnail: { url: v } })} placeholder="https://… ou upload" sessionToken={sessionToken} />
            </div>
          )}

          {sub.fields && (
            <div className="space-y-2 p-2 rounded-md bg-background/30">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">Champs ({(embed.fields || []).length}/25)</span>
                {(embed.fields || []).length < 25 && (
                  <Button size="sm" variant="outline" onClick={() => onChange({ fields: [...(embed.fields || []), { name: "Titre", value: "Valeur" }] })}><Plus size={12} /> Champ</Button>
                )}
              </div>
              {(embed.fields || []).map((f, i) => (
                <div key={i} className="border border-border/40 rounded-sm p-2 space-y-1 bg-background/40">
                  <div className="flex gap-1">
                    <Input value={f.name} maxLength={256} onChange={(e) => setField(i, { name: e.target.value })} placeholder="Nom" />
                    <Button size="icon" variant="ghost" className="h-9 w-9 text-destructive" onClick={() => onChange({ fields: (embed.fields || []).filter((_, j) => j !== i) })}><X size={14} /></Button>
                  </div>
                  <Textarea value={f.value} maxLength={1024} rows={2} onChange={(e) => setField(i, { value: e.target.value })} placeholder="Valeur" />
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!f.inline} onChange={(e) => setField(i, { inline: e.target.checked })} /> En ligne</label>
                </div>
              ))}
            </div>
          )}

          {sub.footer && (
            <div className="space-y-2 p-2 rounded-md bg-background/30">
              <Input value={embed.footer?.text || ""} maxLength={2048} onChange={(e) => onChange({ footer: { ...(embed.footer || {}), text: e.target.value } })} placeholder="Texte du footer" />
              <ImagePicker value={embed.footer?.icon_url || ""} onChange={(v) => onChange({ footer: { ...(embed.footer || {}), icon_url: v } })} placeholder="Icône footer (URL ou upload)" sessionToken={sessionToken} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============ Preview (clickable) ============
const DiscordPreview = ({ ann, onFocus }: { ann: Announcement; onFocus: (k: string) => void }) => {
  const rows: ActionRow[] = ann.components || [];
  const clickable = "cursor-pointer hover:outline hover:outline-1 hover:outline-primary/60 rounded-sm transition";
  return (
    <div className="bg-[#313338] text-white rounded-lg p-4 font-sans text-[15px] leading-snug">
      <div className="flex gap-3">
        <div className="w-10 h-10 rounded-full bg-primary/30 shrink-0 flex items-center justify-center text-xs font-bold">BOT</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">Bot</span>
            <span className="text-[10px] bg-primary text-primary-foreground px-1.5 py-0.5 rounded-sm">APP</span>
            <span className="text-xs text-[#949ba4]">aujourd'hui</span>
          </div>
          <div onClick={() => onFocus("content")} className={`mt-0.5 min-h-[1.2em] ${clickable} ${!ann.content ? "text-[#5d6269] italic text-sm" : ""}`}>
            {ann.content || "Cliquer pour ajouter un texte hors embed…"}
          </div>
          {ann.embeds.length === 0 && (
            <div onClick={() => onFocus("embeds")} className={`mt-2 border border-dashed border-[#4e5058] rounded-sm p-3 text-sm text-[#949ba4] ${clickable}`}>
              + Ajouter un embed
            </div>
          )}
          {ann.embeds.map((em, i) => (
            <div key={i} className="mt-2 rounded-sm bg-[#2b2d31] border-l-4 max-w-[440px]" style={{ borderColor: colorToHex(em.color) }}>
              <div onClick={() => onFocus("embeds")} className={`p-3 space-y-2 ${clickable}`}>
                {(em.author?.name || em.author?.icon_url) ? (
                  <div className="flex items-center gap-2 text-sm">
                    {em.author?.icon_url && <img src={em.author.icon_url} alt="" className="w-6 h-6 rounded-full" />}
                    {em.author?.name && <span className="font-medium">{em.author.name}</span>}
                  </div>
                ) : null}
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
                    {em.image?.url && <img src={em.image.url} alt="" className="rounded-sm max-w-full" />}
                  </div>
                  {em.thumbnail?.url && <img src={em.thumbnail.url} alt="" className="w-16 h-16 rounded-sm object-cover" />}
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
          <div onClick={() => onFocus("buttons")} className={clickable}>
            {rows.length > 0 ? (
              <div className="space-y-1.5 mt-2">
                {rows.map((row, ri) => (
                  <div key={ri} className="flex flex-wrap gap-2">
                    {row.components.map((b, i) => {
                      const sm = BUTTON_STYLES.find((s) => s.value === b.style) || BUTTON_STYLES[1];
                      return (
                        <span key={i} className={`inline-flex items-center gap-1 text-sm font-medium px-3 py-1.5 rounded-sm ${sm.className}`}>
                          {b.label}
                          {b.style === 5 && <ExternalLink size={12} />}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-2 text-xs text-[#5d6269] italic">+ Ajouter un bouton</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminDiscordAnnouncements;
