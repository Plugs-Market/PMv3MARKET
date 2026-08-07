import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Download, RefreshCw, FileText, Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { ticketId: string; onBack: () => void; }
interface Ticket {
  id: string; panel_name: string | null; button_label: string | null;
  guild_id: string; channel_id: string; channel_name: string | null;
  creator_discord_id: string; creator_username: string | null; creator_avatar_url: string | null;
  status: string; opened_at: string; closed_at: string | null;
  closed_by_username: string | null;
}
interface Msg {
  id: string; discord_message_id: string;
  author_discord_id: string | null; author_username: string | null;
  author_avatar_url: string | null; author_is_bot: boolean;
  content: string; attachments: any[]; embeds: any[];
  message_created_at: string | null;
}

const AdminDiscordTicketTranscript = ({ ticketId, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "ticket_get_transcript", session_token: sessionToken, id: ticketId },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      setTicket(data.ticket);
      setMessages(data.messages || []);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [ticketId]);

  const sync = async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "ticket_sync_messages", session_token: sessionToken, id: ticketId },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      toast.success(`${data.synced || 0} nouveau(x) message(s) synchronisé(s)`);
      await load();
    } finally { setSyncing(false); }
  };

  const exportHtml = async () => {
    setExporting(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "ticket_export_html", session_token: sessionToken, id: ticketId },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      const blob = new Blob([data.html], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = data.filename || `ticket-${ticketId}.html`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Transcription HTML téléchargée");
    } finally { setExporting(false); }
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <FileText className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Transcription</h2>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : !ticket ? (
        <p className="text-center text-sm text-muted-foreground py-8">Ticket introuvable.</p>
      ) : (
        <>
          <Card className="bg-card card-neon-border mb-4">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center gap-2">
                <p className="font-semibold flex-1 truncate">#{ticket.channel_name || ticket.id.slice(0, 8)}</p>
                <Badge variant={ticket.status === "open" ? "default" : "secondary"}>{ticket.status === "open" ? "Ouvert" : "Fermé"}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                <strong>Panneau :</strong> {ticket.panel_name || "?"}{ticket.button_label ? ` — ${ticket.button_label}` : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                <strong>Créateur :</strong> {ticket.creator_username || ticket.creator_discord_id} <span className="font-mono opacity-60">({ticket.creator_discord_id})</span>
              </p>
              <p className="text-xs text-muted-foreground">
                <strong>Ouvert :</strong> {new Date(ticket.opened_at).toLocaleString("fr-FR")}
              </p>
              {ticket.closed_at && (
                <p className="text-xs text-muted-foreground">
                  <strong>Fermé :</strong> {new Date(ticket.closed_at).toLocaleString("fr-FR")}
                  {ticket.closed_by_username && ` par ${ticket.closed_by_username}`}
                </p>
              )}
              <p className="text-xs text-muted-foreground"><strong>Messages :</strong> {messages.length}</p>
            </CardContent>
          </Card>

          <div className="flex gap-2 mb-4">
            {ticket.status === "open" && (
              <Button variant="outline" size="sm" onClick={sync} disabled={syncing} className="flex-1">
                {syncing ? <Loader2 className="animate-spin mr-2" size={14} /> : <RefreshCw size={14} className="mr-2" />}
                Synchroniser
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={exportHtml} disabled={exporting} className="flex-1">
              {exporting ? <Loader2 className="animate-spin mr-2" size={14} /> : <Download size={14} className="mr-2" />}
              Export HTML
            </Button>
          </div>

          <Card className="bg-card card-neon-border">
            <CardContent className="p-3 space-y-3">
              {messages.length === 0 && <p className="text-center text-xs text-muted-foreground py-4">Aucun message enregistré pour ce ticket.</p>}
              {messages.map((m) => (
                <div key={m.id} className="flex gap-2.5 pb-3 border-b border-border last:border-0 last:pb-0">
                  <img
                    src={m.author_avatar_url || "https://cdn.discordapp.com/embed/avatars/0.png"}
                    alt=""
                    className="w-8 h-8 rounded-full shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold">{m.author_username || "Inconnu"}</p>
                      {m.author_is_bot && <Badge variant="outline" className="text-[9px] h-4 px-1"><Bot size={10} className="mr-0.5" />BOT</Badge>}
                      <p className="text-[10px] text-muted-foreground">{m.message_created_at ? new Date(m.message_created_at).toLocaleString("fr-FR") : ""}</p>
                    </div>
                    {m.content && <p className="text-sm whitespace-pre-wrap break-words mt-0.5">{m.content}</p>}
                    {m.attachments?.length > 0 && (
                      <div className="mt-1.5 space-y-1.5">
                        {m.attachments.map((a: any) => (
                          a.content_type?.startsWith("image/") ? (
                            <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="block">
                              <img src={a.url} alt={a.filename} className="max-w-[240px] max-h-[160px] rounded-sm border border-border" />
                            </a>
                          ) : (
                            <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline block">
                              📎 {a.filename}
                            </a>
                          )
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};

export default AdminDiscordTicketTranscript;
