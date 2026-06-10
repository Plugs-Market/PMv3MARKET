import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Users, RefreshCw, Copy, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { guildId: string; guildName: string; onBack: () => void; }

interface Member {
  id: string;
  username: string | null;
  global_name: string | null;
  nick: string | null;
  avatar: string | null;
  is_bot: boolean;
  joined_at: string | null;
}

const AdminDiscordGuildMembers = ({ guildId, guildName, onBack }: Props) => {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const sessionToken = localStorage.getItem("plugs_market_token");

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "list_members", session_token: sessionToken, guild_id: guildId },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur de chargement"); return; }
      setMembers(data.members || []);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return members;
    return members.filter((m) =>
      (m.global_name || "").toLowerCase().includes(s) ||
      (m.username || "").toLowerCase().includes(s) ||
      (m.nick || "").toLowerCase().includes(s) ||
      m.id.includes(s)
    );
  }, [members, q]);

  const formatDate = (iso: string | null) => {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }); }
    catch { return "—"; }
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Users className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Membres</h2>
        <Button variant="ghost" size="icon" onClick={load} disabled={loading}>
          <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
        </Button>
      </div>

      <p className="text-xs text-muted-foreground mb-3 truncate">{guildName}</p>

      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Rechercher un membre..."
          className="pl-9"
        />
      </div>

      <p className="text-sm text-muted-foreground mb-3">
        {loading ? "Chargement..." : `${filtered.length} membre${filtered.length > 1 ? "s" : ""}`}
      </p>

      {!loading && members.length === 0 && (
        <Card className="bg-card card-neon-border">
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Aucun membre récupéré. Vérifiez que l'intent privilégié "SERVER MEMBERS INTENT" est activé pour votre bot.
          </CardContent>
        </Card>
      )}

      <div className="space-y-2">
        {filtered.map((m) => {
          const name = m.nick || m.global_name || m.username || "—";
          return (
            <Card key={m.id} className="bg-card card-neon-border">
              <CardContent className="p-3 flex items-center gap-3">
                {m.avatar ? (
                  <img src={m.avatar} alt="" className="w-10 h-10 rounded-full shrink-0" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-primary/20 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold truncate">{name}</p>
                    {m.is_bot && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/20 text-primary">BOT</span>
                    )}
                  </div>
                  {m.username && m.username !== name && (
                    <p className="text-xs text-muted-foreground truncate">@{m.username}</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">Rejoint le {formatDate(m.joined_at)}</p>
                </div>
                <button
                  onClick={() => { navigator.clipboard.writeText(m.id); toast.success("ID copié"); }}
                  className="text-muted-foreground hover:text-primary"
                  aria-label="Copier l'ID"
                >
                  <Copy size={14} />
                </button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default AdminDiscordGuildMembers;
