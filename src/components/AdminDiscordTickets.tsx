import { useEffect, useState } from "react";
import { ArrowLeft, TicketCheck, Plus, Loader2, FileText, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminDiscordTicketPanelEditor from "./AdminDiscordTicketPanelEditor";
import AdminDiscordTicketTranscript from "./AdminDiscordTicketTranscript";
import { discordInvoke } from "@/lib/discord/discord-admin-client";

interface Props { onBack: () => void; }

interface Panel {
  id: string; name: string; guild_id: string; channel_id: string | null;
  category_id: string | null; log_channel_id: string | null;
  title: string; description: string; color: number;
  message_id: string | null; enabled: boolean;
  last_published_at: string | null; last_error: string | null;
  buttons: any[];
}
interface Ticket {
  id: string; panel_name: string | null; button_label: string | null;
  guild_id: string; channel_id: string; channel_name: string | null;
  creator_discord_id: string; creator_username: string | null;
  status: string; opened_at: string; closed_at: string | null;
}

const AdminDiscordTickets = ({ onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [search, setSearch] = useState("");
  const [editingPanelId, setEditingPanelId] = useState<string | null>(null);
  const [editingNew, setEditingNew] = useState(false);
  const [viewingTicketId, setViewingTicketId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [p, t] = await Promise.all([
        discordInvoke({ body: { action: "ticket_list_panels", session_token: sessionToken } }),
        discordInvoke({ body: { action: "ticket_list_tickets", session_token: sessionToken } }),
      ]);
      if (p.data?.panels) setPanels(p.data.panels);
      if (t.data?.tickets) setTickets(t.data.tickets);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  if (editingPanelId || editingNew) {
    return (
      <AdminDiscordTicketPanelEditor
        panelId={editingPanelId}
        onBack={() => { setEditingPanelId(null); setEditingNew(false); load(); }}
      />
    );
  }
  if (viewingTicketId) {
    return <AdminDiscordTicketTranscript ticketId={viewingTicketId} onBack={() => { setViewingTicketId(null); load(); }} />;
  }

  const filtered = tickets.filter((t) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (t.creator_username || "").toLowerCase().includes(q)
      || (t.panel_name || "").toLowerCase().includes(q)
      || (t.channel_name || "").toLowerCase().includes(q)
      || t.creator_discord_id.includes(q);
  });

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <TicketCheck className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Tickets</h2>
        <Button variant="ghost" size="icon" onClick={load} disabled={loading}><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></Button>
      </div>

      <Tabs defaultValue="panels" className="w-full">
        <TabsList className="grid grid-cols-2 mb-4">
          <TabsTrigger value="panels">Panneaux</TabsTrigger>
          <TabsTrigger value="archive">Tickets ({tickets.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="panels" className="space-y-3">
          <Button onClick={() => setEditingNew(true)} className="w-full" size="lg">
            <Plus size={16} className="mr-2" /> Nouveau panneau de tickets
          </Button>
          {loading && <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>}
          {!loading && panels.length === 0 && (
            <Card className="bg-card card-neon-border"><CardContent className="p-6 text-center text-sm text-muted-foreground">
              Aucun panneau pour l'instant. Créez votre premier panneau.
            </CardContent></Card>
          )}
          {panels.map((p) => (
            <Card key={p.id} className="bg-card card-neon-border cursor-pointer hover:border-primary/60 transition" onClick={() => setEditingPanelId(p.id)}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start gap-3">
                  <TicketCheck className="text-primary mt-0.5" size={18} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{p.name}</p>
                    <p className="text-xs text-muted-foreground truncate">{p.title}</p>
                  </div>
                  <Badge variant={p.enabled ? "default" : "secondary"}>{p.enabled ? "Actif" : "Désactivé"}</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <Badge variant="outline">{p.buttons.length} bouton{p.buttons.length > 1 ? "s" : ""}</Badge>
                  {p.message_id ? <Badge variant="outline" className="text-emerald-400">Publié</Badge> : <Badge variant="outline" className="text-amber-400">Non publié</Badge>}
                  {p.last_error && <Badge variant="destructive">Erreur</Badge>}
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="archive" className="space-y-3">
          <Input placeholder="Rechercher utilisateur, panneau, salon…" value={search} onChange={(e) => setSearch(e.target.value)} />
          {loading && <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>}
          {!loading && filtered.length === 0 && (
            <p className="text-center text-sm text-muted-foreground py-8">Aucun ticket.</p>
          )}
          {filtered.map((t) => (
            <Card key={t.id} className="bg-card card-neon-border cursor-pointer hover:border-primary/60 transition" onClick={() => setViewingTicketId(t.id)}>
              <CardContent className="p-3">
                <div className="flex items-center gap-2 mb-1">
                  <FileText size={14} className="text-primary" />
                  <p className="text-sm font-semibold flex-1 truncate">#{t.channel_name || t.id.slice(0, 8)}</p>
                  <Badge variant={t.status === "open" ? "default" : "secondary"}>{t.status === "open" ? "Ouvert" : "Fermé"}</Badge>
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {t.creator_username || t.creator_discord_id} • {t.panel_name || "?"}{t.button_label ? ` — ${t.button_label}` : ""}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Ouvert {new Date(t.opened_at).toLocaleString("fr-FR")}
                  {t.closed_at && ` • Fermé ${new Date(t.closed_at).toLocaleString("fr-FR")}`}
                </p>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default AdminDiscordTickets;
