import { useEffect, useState } from "react";
import { ArrowLeft, Users2, Mic, BarChart3, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminDiscordVoiceHubs from "@/components/AdminDiscordVoiceHubs";
import AdminDiscordStats from "@/components/AdminDiscordStats";

interface Props { guildId: string; guildName: string; onBack: () => void; }

type ModuleKey = "voicehub" | "stats";

interface ModuleDef {
  key: ModuleKey;
  label: string;
  description: string;
  icon: typeof Mic;
  color: string;
  available: boolean;
  togglable: boolean;
}

const MODULES: ModuleDef[] = [
  { key: "voicehub", label: "Hub Vocal", description: "Salons vocaux temporaires créés à la volée par les membres.", icon: Mic, color: "text-purple-400 bg-purple-500/15", available: false, togglable: true },
  { key: "stats", label: "Statistiques", description: "Salons et catégories Discord qui affichent en direct les stats du serveur.", icon: BarChart3, color: "text-cyan-400 bg-cyan-500/15", available: true, togglable: false },
];

const AdminDiscordCommunity = ({ guildId, guildName, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<ModuleKey | null>(null);
  const [voiceHubEnabled, setVoiceHubEnabled] = useState(false);
  const [statsCount, setStatsCount] = useState(0);
  const [statsEnabledCount, setStatsEnabledCount] = useState(0);
  const [toggling, setToggling] = useState<ModuleKey | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [vh, st] = await Promise.all([
        supabase.functions.invoke("admin-discord", { body: { action: "voice_hub_get", session_token: sessionToken, guild_id: guildId, guild_name: guildName } }),
        supabase.functions.invoke("admin-discord", { body: { action: "stats_list", session_token: sessionToken, guild_id: guildId } }),
      ]);
      if (vh.data?.config) setVoiceHubEnabled(!!vh.data.config.enabled);
      const items = st.data?.items || [];
      setStatsCount(items.length);
      setStatsEnabledCount(items.filter((i: any) => i.enabled).length);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  const toggleVoiceHub = async (value: boolean) => {
    setToggling("voicehub");
    try {
      const { data: cur } = await supabase.functions.invoke("admin-discord", {
        body: { action: "voice_hub_get", session_token: sessionToken, guild_id: guildId, guild_name: guildName },
      });
      const config = { ...(cur?.config || {}), enabled: value, guild_name: guildName };
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "voice_hub_save", session_token: sessionToken, config },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      setVoiceHubEnabled(value);
      toast.success(value ? "Module activé" : "Module désactivé");
    } finally { setToggling(null); }
  };

  // Hub Vocal désactivé temporairement (bientôt disponible)

  if (open === "stats") {
    return <AdminDiscordStats guildId={guildId} guildName={guildName} onBack={() => { setOpen(null); load(); }} />;
  }

  const isEnabled = (k: ModuleKey) => k === "voicehub" ? voiceHubEnabled : statsEnabledCount > 0;
  const enabledCount = MODULES.filter((m) => isEnabled(m.key)).length;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Users2 className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Communautaire</h2>
      </div>

      <Card className="bg-card card-neon-border mb-4">
        <CardContent className="p-4">
          <p className="font-semibold">{guildName}</p>
          <p className="text-xs font-mono text-muted-foreground/70">ID : {guildId}</p>
          <p className="text-xs text-muted-foreground mt-2">
            {enabledCount} / {MODULES.length} module{MODULES.length > 1 ? "s" : ""} actif{enabledCount > 1 ? "s" : ""}
          </p>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : (
        <div className="space-y-2">
          {MODULES.map((m) => {
            const Icon = m.icon;
            const enabled = isEnabled(m.key);
            const isToggling = toggling === m.key;
            return (
              <Card key={m.key} className={`bg-card card-neon-border transition-opacity ${!m.available ? "opacity-70" : ""}`}>
                <CardContent className="p-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${m.color}`}>
                      <Icon size={18} />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!m.available) { toast.info("Bientôt disponible"); return; }
                        setOpen(m.key);
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-sm truncate">{m.label}</p>
                        {!m.available && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-primary/15 text-primary border border-primary/30 shrink-0">
                            Bientôt
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2">{m.description}</p>
                      {m.key === "stats" && statsCount > 0 && (
                        <p className="text-[11px] text-primary mt-0.5">{statsEnabledCount} / {statsCount} salon(s) actif(s)</p>
                      )}
                      {!m.available && (
                        <p className="text-[11px] text-muted-foreground italic mt-0.5">Bientôt disponible</p>
                      )}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {m.togglable && m.available ? (
                        isToggling ? (
                          <Loader2 size={16} className="animate-spin text-muted-foreground" />
                        ) : (
                          <Switch checked={enabled} onCheckedChange={(v) => toggleVoiceHub(v)} />
                        )
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          if (!m.available) { toast.info("Bientôt disponible"); return; }
                          setOpen(m.key);
                        }}
                        className="p-1 text-muted-foreground hover:text-foreground"
                        aria-label="Configurer"
                      >
                        <ChevronRight size={18} />
                      </button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-muted-foreground text-center mt-6">
        Activez un module via l'interrupteur, ou ouvrez-le pour le configurer en détail.
      </p>
    </div>
  );
};

export default AdminDiscordCommunity;
