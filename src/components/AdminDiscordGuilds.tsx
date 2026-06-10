import { useEffect, useState } from "react";
import { ArrowLeft, Server, RefreshCw, Users, Calendar, Crown, Copy, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminDiscordGuildDetail from "@/components/AdminDiscordGuildDetail";
import { scrollToPageTop } from "@/lib/scroll";

interface AdminDiscordGuildsProps { onBack: () => void; }

interface Guild {
  id: string;
  name: string;
  icon: string | null;
  approximate_member_count: number | null;
  joined_at: string | null;
  owner_id: string | null;
  owner_username: string | null;
}

const AdminDiscordGuilds = ({ onBack }: AdminDiscordGuildsProps) => {
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Guild | null>(null);
  const sessionToken = localStorage.getItem("plugs_market_token");

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "list_guilds", session_token: sessionToken },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur de chargement"); return; }
      setGuilds(data.guilds || []);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const formatDate = (iso: string | null) => {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }); }
    catch { return "—"; }
  };

  if (selected) {
    return (
      <AdminDiscordGuildDetail
        guildId={selected.id}
        guildName={selected.name}
        guildIcon={selected.icon}
        onBack={() => { setSelected(null); scrollToPageTop(); }}
      />
    );
  }

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Server className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Serveurs Discord</h2>
        <Button variant="ghost" size="icon" onClick={load} disabled={loading}>
          <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
        </Button>
      </div>

      <p className="text-sm text-muted-foreground mb-4">
        {loading ? "Chargement..." : `${guilds.length} serveur${guilds.length > 1 ? "s" : ""} où le bot est présent`}
      </p>

      {!loading && guilds.length === 0 && (
        <Card className="bg-card card-neon-border">
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Aucun serveur Discord trouvé. Ajoutez le bot à un serveur depuis l'onglet Configuration.
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {guilds.map((g) => (
          <Card key={g.id} className="bg-card card-neon-border">
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                {g.icon ? (
                  <img src={g.icon} alt={g.name} className="w-12 h-12 rounded-full shrink-0" />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                    <Server size={20} className="text-primary" />
                  </div>
      <div className="space-y-3">
        {guilds.map((g) => (
          <Card
            key={g.id}
            className="bg-card card-neon-border cursor-pointer hover:border-primary transition"
            onClick={() => { setSelected(g); scrollToPageTop(); }}
          >
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                {g.icon ? (
                  <img src={g.icon} alt={g.name} className="w-12 h-12 rounded-full shrink-0" />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                    <Server size={20} className="text-primary" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold truncate">{g.name}</h3>
                  <button
                    onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(g.id); toast.success("ID copié"); }}
                    className="text-xs text-muted-foreground font-mono inline-flex items-center gap-1 hover:text-primary"
                  >
                    {g.id} <Copy size={10} />
                  </button>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 text-xs">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Users size={12} className="text-primary" />
                      <span>{g.approximate_member_count != null ? `${g.approximate_member_count.toLocaleString("fr-FR")} membres` : "Membres : —"}</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Calendar size={12} className="text-primary" />
                      <span>Ajouté le {formatDate(g.joined_at)}</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Crown size={12} className="text-primary" />
                      <span className="truncate">Owner : {g.owner_username || g.owner_id || "—"}</span>
                    </div>
                  </div>
                </div>
                <ChevronRight size={18} className="text-muted-foreground shrink-0 mt-1" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default AdminDiscordGuilds;
