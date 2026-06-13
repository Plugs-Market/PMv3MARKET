import { useEffect, useState } from "react";
import { ArrowLeft, Users2, Mic, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminDiscordVoiceHubs from "@/components/AdminDiscordVoiceHubs";

interface Props { guildId: string; guildName: string; onBack: () => void; }

type ModuleKey = "voicehub";

interface ModuleDef {
  key: ModuleKey;
  label: string;
  description: string;
  icon: typeof Mic;
  color: string;
  available: boolean;
}

const MODULES: ModuleDef[] = [
  { key: "voicehub", label: "Hub Vocal", description: "Salons vocaux temporaires créés à la volée par les membres.", icon: Mic, color: "text-purple-400 bg-purple-500/15", available: true },
];

const AdminDiscordCommunity = ({ guildId, guildName, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<ModuleKey | null>(null);
  const [voiceHubEnabled, setVoiceHubEnabled] = useState(false);
  const [toggling, setToggling] = useState<ModuleKey | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await supabase.functions.invoke("admin-discord", {
        body: { action: "voice_hub_get", session_token: sessionToken, guild_id: guildId, guild_name: guildName },
      });
      if (data?.config) setVoiceHubEnabled(!!data.config.enabled);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  const toggleModule = async (key: ModuleKey, value: boolean) => {
    setToggling(key);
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

  if (open === "voicehub") {
    return <AdminDiscordVoiceHubs guildId={guildId} guildName={guildName} onBack={() => { setOpen(null); load(); }} />;
  }

  const enabledFor = (k: ModuleKey) => k === "voicehub" ? voiceHubEnabled : false;
  const enabledCount = MODULES.filter((m) => enabledFor(m.key)).length;

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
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
            const enabled = enabledFor(m.key);
            const isToggling = toggling === m.key;
            return (
              <Card key={m.key} className={`bg-card card-neon-border transition-opacity ${!m.available ? "opacity-60" : ""}`}>
                <CardContent className="p-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${m.color}`}>
                      <Icon size={18} />
                    </div>
                    <button
                      type="button"
                      disabled={!m.available}
                      onClick={() => m.available && setOpen(m.key)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-sm truncate">{m.label}</p>
                        {!m.available && (
                          <span className="text-[10px] uppercase tracking-wider bg-muted text-muted-foreground rounded px-1.5 py-0.5">
                            Bientôt
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2">{m.description}</p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {isToggling ? (
                        <Loader2 size={16} className="animate-spin text-muted-foreground" />
                      ) : (
                        <Switch
                          checked={enabled}
                          disabled={!m.available}
                          onCheckedChange={(v) => toggleModule(m.key, v)}
                        />
                      )}
                      <button
                        type="button"
                        disabled={!m.available}
                        onClick={() => m.available && setOpen(m.key)}
                        className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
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
