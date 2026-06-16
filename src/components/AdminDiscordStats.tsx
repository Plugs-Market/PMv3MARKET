import { useEffect, useState } from "react";
import { ArrowLeft, BarChart3, Loader2, Plus, RefreshCw, Trash2, Hash, Volume2, Folder, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { guildId: string; guildName: string; onBack: () => void; }

interface StatItem {
  id: string; guild_id: string; channel_id: string; channel_type: string; stat_type: string;
  name_template: string; parent_id: string | null; enabled: boolean;
  last_rendered_name: string | null; last_value: number | null; last_updated_at: string | null; last_error: string | null;
}

const STAT_TYPES = [
  { value: "members_total", label: "Membres (total)" },
  { value: "online", label: "Membres en ligne" },
  { value: "boosts", label: "Boosts du serveur" },
  { value: "role_count", label: "Nombre de rôles" },
  { value: "channel_count", label: "Nombre de salons" },
];
const CHANNEL_TYPES = [
  { value: "voice", label: "Vocal", icon: Volume2 },
  { value: "text", label: "Textuel", icon: Hash },
  { value: "category", label: "Catégorie", icon: Folder },
  { value: "stage", label: "Conférence", icon: Radio },
];
const DEFAULT_TEMPLATES: Record<string, string> = {
  members_total: "👥 {count} membres",
  online: "🟢 {count} en ligne",
  boosts: "🚀 {count} boosts",
  role_count: "🏷️ {count} rôles",
  channel_count: "💬 {count} salons",
};

const AdminDiscordStats = ({ guildId, guildName, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [items, setItems] = useState<StatItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openCreate, setOpenCreate] = useState(false);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);

  // create form
  const [statType, setStatType] = useState("members_total");
  const [channelType, setChannelType] = useState("voice");
  const [nameTemplate, setNameTemplate] = useState(DEFAULT_TEMPLATES.members_total);
  const [parentMode, setParentMode] = useState<"none" | "create" | "existing">("none");
  const [parentName, setParentName] = useState("📊 Statistiques");
  const [parentId, setParentId] = useState<string>("");
  const [creating, setCreating] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        supabase.functions.invoke("admin-discord", { body: { action: "stats_list", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "stats_list_categories", session_token: sessionToken, guild_id: guildId } }),
      ]);
      if (a.data?.items) setItems(a.data.items);
      if (b.data?.categories) setCategories(b.data.categories);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  useEffect(() => { setNameTemplate(DEFAULT_TEMPLATES[statType] || "{count}"); }, [statType]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "stats_refresh_now", session_token: sessionToken, guild_id: guildId },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      toast.success(`${data?.updated || 0} salon(s) mis à jour`);
      await load();
    } finally { setRefreshing(false); }
  };

  const create = async () => {
    setCreating(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: {
          action: "stats_create", session_token: sessionToken,
          guild_id: guildId, guild_name: guildName,
          channel_type: channelType, stat_type: statType,
          name_template: nameTemplate,
          parent_mode: channelType === "category" ? "none" : parentMode,
          parent_name: parentName, parent_id: parentId || null,
        },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Salon créé");
      setOpenCreate(false);
      await load();
    } finally { setCreating(false); }
  };

  const toggle = async (it: StatItem, v: boolean) => {
    await supabase.functions.invoke("admin-discord", { body: { action: "stats_update", session_token: sessionToken, id: it.id, enabled: v } });
    setItems((prev) => prev.map((x) => x.id === it.id ? { ...x, enabled: v } : x));
  };

  const del = async (it: StatItem) => {
    if (!confirm("Supprimer ce salon de statistique (et le salon Discord) ?")) return;
    await supabase.functions.invoke("admin-discord", { body: { action: "stats_delete", session_token: sessionToken, id: it.id, delete_on_discord: true } });
    setItems((prev) => prev.filter((x) => x.id !== it.id));
    toast.success("Supprimé");
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <BarChart3 className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Statistiques</h2>
        <Button variant="ghost" size="icon" onClick={refresh} disabled={refreshing}>
          {refreshing ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
        </Button>
      </div>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4">
          <p className="font-semibold">{guildName}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Crée des salons / catégories Discord qui affichent en direct des statistiques du serveur (membres, en ligne, boosts…). Discord limite les renommages à ~2 toutes les 10 minutes.
          </p>
        </CardContent>
      </Card>

      <Button className="w-full mb-4" onClick={() => setOpenCreate(true)}>
        <Plus size={16} className="mr-2" /> Créer un salon de statistique
      </Button>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : items.length === 0 ? (
        <p className="text-xs text-center text-muted-foreground py-8">Aucun salon de statistique configuré.</p>
      ) : (
        <div className="space-y-2">
          {items.map((it) => {
            const cType = CHANNEL_TYPES.find((c) => c.value === it.channel_type);
            const Icon = cType?.icon || Hash;
            const statLabel = STAT_TYPES.find((s) => s.value === it.stat_type)?.label || it.stat_type;
            return (
              <Card key={it.id} className="bg-card card-neon-border">
                <CardContent className="p-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-primary/15 flex items-center justify-center shrink-0">
                      <Icon size={18} className="text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm truncate">{it.last_rendered_name || it.name_template}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {statLabel} • {cType?.label}
                        {it.last_updated_at && <> • maj {new Date(it.last_updated_at).toLocaleTimeString("fr-FR")}</>}
                      </p>
                      {it.last_error && <p className="text-[11px] text-destructive truncate">⚠ {it.last_error}</p>}
                    </div>
                    <Switch checked={it.enabled} onCheckedChange={(v) => toggle(it, v)} />
                    <Button size="icon" variant="ghost" onClick={() => del(it)}>
                      <Trash2 size={14} className="text-destructive" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={openCreate} onOpenChange={setOpenCreate}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Créer un salon de statistique</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Statistique ciblée</Label>
              <select
                value={statType}
                onChange={(e) => setStatType(e.target.value)}
                className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
              >
                {STAT_TYPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Type de salon</Label>
              <select
                value={channelType}
                onChange={(e) => setChannelType(e.target.value)}
                className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
              >
                {CHANNEL_TYPES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            {channelType !== "category" && (
              <div className="space-y-1.5">
                <Label>Catégorie parente</Label>
                <select
                  value={parentMode}
                  onChange={(e) => setParentMode(e.target.value as any)}
                  className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="none">Aucune</option>
                  <option value="create">Créer une nouvelle</option>
                  <option value="existing">Choisir une existante</option>
                </select>
                {parentMode === "create" && (
                  <Input value={parentName} onChange={(e) => setParentName(e.target.value)} placeholder="Nom de la catégorie" maxLength={90} />
                )}
                {parentMode === "existing" && (
                  <select
                    value={parentId}
                    onChange={(e) => setParentId(e.target.value)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">— Choisir —</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>📁 {c.name}</option>)}
                  </select>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Nom du salon (placeholder <code>{"{count}"}</code>)</Label>
              <Input value={nameTemplate} onChange={(e) => setNameTemplate(e.target.value)} maxLength={90} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpenCreate(false)}>Annuler</Button>
            <Button onClick={create} disabled={creating}>
              {creating ? <Loader2 size={16} className="animate-spin" /> : "Créer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminDiscordStats;
