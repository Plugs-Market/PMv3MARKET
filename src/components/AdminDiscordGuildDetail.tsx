import { useEffect, useState } from "react";
import { ArrowLeft, Server, Users, Crown, Hash, Shield, Copy, RefreshCw, UserCheck, UserMinus, UserPlus, LogIn, ShieldAlert, Mic } from "lucide-react";


import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminDiscordGuildMembers from "@/components/AdminDiscordGuildMembers";
import AdminDiscordPullIn from "@/components/AdminDiscordPullIn";
import AdminDiscordMemberEvents from "@/components/AdminDiscordMemberEvents";
import AdminDiscordAutoMod from "@/components/AdminDiscordAutoMod";
import AdminDiscordCommunity from "@/components/AdminDiscordCommunity";
import { scrollToPageTop } from "@/lib/scroll";

interface Props {
  guildId: string;
  guildName: string;
  guildIcon: string | null;
  onBack: () => void;
}

interface GuildDetail {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  banner: string | null;
  approximate_member_count: number | null;
  approximate_presence_count: number | null;
  owner_id: string | null;
  owner_username: string | null;
  preferred_locale: string | null;
  premium_tier: number | null;
  premium_subscription_count: number | null;
  channels_count: number | null;
  roles_count: number | null;
}

const AdminDiscordGuildDetail = ({ guildId, guildName, guildIcon, onBack }: Props) => {
  const [view, setView] = useState<"home" | "members" | "pullin" | "events" | "automod" | "community">("home");
  const [guild, setGuild] = useState<GuildDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<{ total: number; present: number; left: number } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const sessionToken = localStorage.getItem("plugs_market_token");

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "get_guild", session_token: sessionToken, guild_id: guildId },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur de chargement"); return; }
      setGuild(data.guild || null);
    } finally { setLoading(false); }
  };

  const loadStats = async () => {
    setStatsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "get_guild_verified_stats", session_token: sessionToken, guild_id: guildId },
      });
      if (error || data?.error) return;
      setStats({ total: data.total ?? 0, present: data.present ?? 0, left: data.left ?? 0 });
    } finally { setStatsLoading(false); }
  };

  useEffect(() => { load(); loadStats(); /* eslint-disable-next-line */ }, [guildId]);


  if (view === "members") {
    return (
      <AdminDiscordGuildMembers
        guildId={guildId}
        guildName={guild?.name || guildName}
        totalMembers={guild?.approximate_member_count ?? null}
        onBack={() => { setView("home"); scrollToPageTop(); }}
      />
    );
  }

  if (view === "pullin") {
    return (
      <AdminDiscordPullIn
        guildId={guildId}
        guildName={guild?.name || guildName}
        onBack={() => { setView("home"); scrollToPageTop(); }}
      />
    );
  }

  if (view === "events") {
    return (
      <AdminDiscordMemberEvents
        guildId={guildId}
        guildName={guild?.name || guildName}
        onBack={() => { setView("home"); scrollToPageTop(); }}
      />
    );
  }

  if (view === "automod") {
    return (
      <AdminDiscordAutoMod
        guildId={guildId}
        guildName={guild?.name || guildName}
        onBack={() => { setView("home"); scrollToPageTop(); }}
      />
    );
  }

  if (view === "community") {
    return (
      <AdminDiscordCommunity
        guildId={guildId}
        guildName={guild?.name || guildName}
        onBack={() => { setView("home"); scrollToPageTop(); }}
      />
    );
  }



  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        {(guild?.icon || guildIcon) ? (
          <img src={guild?.icon || guildIcon!} alt="" className="w-8 h-8 rounded-full" />
        ) : (
          <Server className="text-primary" size={24} />
        )}
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">
          {guild?.name || guildName}
        </h2>
        <Button variant="ghost" size="icon" onClick={() => { load(); loadStats(); }} disabled={loading}>
          <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
        </Button>

      </div>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4 space-y-2 text-sm">
          <button
            onClick={() => { navigator.clipboard.writeText(guildId); toast.success("ID copié"); }}
            className="text-xs text-muted-foreground font-mono inline-flex items-center gap-1 hover:text-primary"
          >
            ID : {guildId} <Copy size={10} />
          </button>
          {guild?.description && <p className="text-muted-foreground">{guild.description}</p>}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Info icon={<Users size={14} />} label="Membres" value={guild?.approximate_member_count?.toLocaleString("fr-FR") ?? "—"} />
            <Info icon={<Users size={14} />} label="En ligne" value={guild?.approximate_presence_count?.toLocaleString("fr-FR") ?? "—"} />
            <Info icon={<Crown size={14} />} label="Owner" value={guild?.owner_username || guild?.owner_id || "—"} />
            <Info icon={<Hash size={14} />} label="Salons" value={guild?.channels_count?.toString() ?? "—"} />
            <Info icon={<Shield size={14} />} label="Rôles" value={guild?.roles_count?.toString() ?? "—"} />
            <Info icon={<Shield size={14} />} label="Boost" value={`Tier ${guild?.premium_tier ?? 0} (${guild?.premium_subscription_count ?? 0})`} />
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold">Utilisateurs vérifiés</p>
            <span className="text-xs text-muted-foreground">
              {statsLoading ? "Vérification..." : stats ? `${stats.total} au total` : "—"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-3">
              <div className="flex items-center gap-2 text-emerald-400 text-xs">
                <UserCheck size={14} /> Encore présents
              </div>
              <p className="text-2xl font-bold text-emerald-400 mt-1">
                {statsLoading && !stats ? "…" : stats?.present ?? 0}
              </p>
            </div>
            <div className="rounded-lg bg-red-500/10 border border-red-500/30 p-3">
              <div className="flex items-center gap-2 text-red-400 text-xs">
                <UserMinus size={14} /> Partis
              </div>
              <p className="text-2xl font-bold text-red-400 mt-1">
                {statsLoading && !stats ? "…" : stats?.left ?? 0}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>



      <div className="space-y-3">
        <button
          onClick={() => { setView("members"); scrollToPageTop(); }}
          className="w-full text-left"
        >
          <Card className="bg-card card-neon-border hover:border-primary transition">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center">
                <Users className="text-primary" size={20} />
              </div>
              <div className="flex-1">
                <p className="font-semibold">Liste des utilisateurs</p>
                <p className="text-xs text-muted-foreground">
                  Voir tous les membres présents sur ce serveur
                </p>
              </div>
            </CardContent>
          </Card>
        </button>

        <button
          onClick={() => { setView("pullin"); scrollToPageTop(); }}
          className="w-full text-left"
        >
          <Card className="bg-card card-neon-border hover:border-primary transition">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-accent/20 flex items-center justify-center">
                <UserPlus className="text-accent" size={20} />
              </div>
              <div className="flex-1">
                <p className="font-semibold">Pull In utilisateurs</p>
                <p className="text-xs text-muted-foreground">
                  Réinjecter en masse les utilisateurs vérifiés sur ce serveur
                </p>
              </div>
            </CardContent>
          </Card>
        </button>

        <button
          onClick={() => { setView("events"); scrollToPageTop(); }}
          className="w-full text-left"
        >
          <Card className="bg-card card-neon-border hover:border-primary transition">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center">
                <LogIn className="text-primary" size={20} />
              </div>
              <div className="flex-1">
                <p className="font-semibold">Départs & Arrivées</p>
                <p className="text-xs text-muted-foreground">
                  Messages auto quand un membre rejoint ou quitte (vérif. toutes les 2 min)
                </p>
              </div>
            </CardContent>
          </Card>
        </button>

        <button
          onClick={() => { setView("automod"); scrollToPageTop(); }}
          className="w-full text-left"
        >
          <Card className="bg-card card-neon-border hover:border-primary transition">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center">
                <ShieldAlert className="text-primary" size={20} />
              </div>
              <div className="flex-1">
                <p className="font-semibold">Auto-Modération</p>
                <p className="text-xs text-muted-foreground">
                  Filtres anti-spam, mots interdits et sanctions automatiques
                </p>
              </div>
            </CardContent>
          </Card>
        </button>

        <button
          onClick={() => { setView("voicehub"); scrollToPageTop(); }}
          className="w-full text-left"
        >
          <Card className="bg-card card-neon-border hover:border-primary transition">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center">
                <Mic className="text-primary" size={20} />
              </div>
              <div className="flex-1">
                <p className="font-semibold">Communautaire — Hub Vocal</p>
                <p className="text-xs text-muted-foreground">
                  Salons vocaux temporaires créés à la volée par les membres
                </p>
              </div>
            </CardContent>
          </Card>
        </button>
      </div>
    </div>
  );
};

const Info = ({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) => (
  <div className="flex items-center gap-2 text-muted-foreground">
    <span className="text-primary">{icon}</span>
    <span className="truncate"><span className="opacity-70">{label} :</span> <span className="text-foreground">{value}</span></span>
  </div>
);

export default AdminDiscordGuildDetail;
