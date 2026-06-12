import { useEffect, useState } from "react";
import { ArrowLeft, ShieldAlert, Filter, ChevronRight, Loader2, Sparkles, Link2, AtSign, Image as ImageIcon, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminDiscordAutoModWords from "@/components/AdminDiscordAutoModWords";
import AdminDiscordAutoModLinks from "@/components/AdminDiscordAutoModLinks";
import AdminDiscordAutoModInvites from "@/components/AdminDiscordAutoModInvites";
import AdminDiscordAutoModSpam from "@/components/AdminDiscordAutoModSpam";
import AdminDiscordAutoModMentions from "@/components/AdminDiscordAutoModMentions";

interface Props { guildId: string; guildName: string; onBack: () => void; }

type ModuleKey = "words" | "links" | "invites" | "spam" | "mentions" | "caps";

interface ModuleDef {
  key: ModuleKey;
  label: string;
  description: string;
  icon: typeof Filter;
  color: string;
  available: boolean;
}

const MODULES: ModuleDef[] = [
  { key: "words", label: "Filtre de mots", description: "Détecte et bloque les mots de votre liste noire.", icon: Filter, color: "text-red-400 bg-red-500/15", available: true },
  { key: "links", label: "Filtre de liens", description: "N'autorise que les domaines/liens de votre liste blanche.", icon: Link2, color: "text-cyan-400 bg-cyan-500/15", available: true },
  { key: "invites", label: "Filtre d'invitations", description: "Bloque les invitations Discord sauf vers les serveurs/codes autorisés.", icon: Sparkles, color: "text-purple-400 bg-purple-500/15", available: true },
  { key: "spam", label: "Anti-spam", description: "Détecte un membre qui envoie trop de messages sur un intervalle court.", icon: Zap, color: "text-yellow-400 bg-yellow-500/15", available: true },
  { key: "mentions", label: "Anti-mentions", description: "Bloque @everyone, @here et les mentions de rôles interdits.", icon: AtSign, color: "text-orange-400 bg-orange-500/15", available: true },
  { key: "caps", label: "Anti-MAJUSCULES", description: "Détecte les messages en majuscules.", icon: ImageIcon, color: "text-emerald-400 bg-emerald-500/15", available: false },
];

const AdminDiscordAutoMod = ({ guildId, guildName, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<ModuleKey | null>(null);
  const [wordsEnabled, setWordsEnabled] = useState(false);
  const [linksEnabled, setLinksEnabled] = useState(false);
  const [invitesEnabled, setInvitesEnabled] = useState(false);
  const [spamEnabled, setSpamEnabled] = useState(false);
  const [mentionsEnabled, setMentionsEnabled] = useState(false);
  const [toggling, setToggling] = useState<ModuleKey | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [w, l, i, s, m] = await Promise.all([
        supabase.functions.invoke("admin-discord", { body: { action: "automod_words_get", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "automod_links_get", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "automod_invites_get", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "automod_spam_get", session_token: sessionToken, guild_id: guildId } }),
        supabase.functions.invoke("admin-discord", { body: { action: "automod_mentions_get", session_token: sessionToken, guild_id: guildId } }),
      ]);
      if (w.data?.config) setWordsEnabled(!!w.data.config.enabled);
      if (l.data?.config) setLinksEnabled(!!l.data.config.enabled);
      if (i.data?.config) setInvitesEnabled(!!i.data.config.enabled);
      if (s.data?.config) setSpamEnabled(!!s.data.config.enabled);
      if (m.data?.config) setMentionsEnabled(!!m.data.config.enabled);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [guildId]);

  const toggleModule = async (key: ModuleKey, value: boolean) => {
    if (!["words", "links", "invites", "spam", "mentions"].includes(key)) return;
    const getAction = key === "words" ? "automod_words_get" : key === "links" ? "automod_links_get" : key === "invites" ? "automod_invites_get" : key === "spam" ? "automod_spam_get" : "automod_mentions_get";
    const saveAction = key === "words" ? "automod_words_save" : key === "links" ? "automod_links_save" : key === "invites" ? "automod_invites_save" : key === "spam" ? "automod_spam_save" : "automod_mentions_save";
    setToggling(key);
    try {
      const { data: cur } = await supabase.functions.invoke("admin-discord", {
        body: { action: getAction, session_token: sessionToken, guild_id: guildId },
      });
      const config = { ...(cur?.config || {}), enabled: value };
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: saveAction, session_token: sessionToken, guild_id: guildId, config },
      });
      if (error || data?.error) { toast.error(data?.error || "Erreur"); return; }
      if (key === "words") setWordsEnabled(value);
      else if (key === "links") setLinksEnabled(value);
      else if (key === "invites") setInvitesEnabled(value);
      else if (key === "spam") setSpamEnabled(value);
      else setMentionsEnabled(value);
      if (data?.sync_error) toast.warning("Activé, sync Discord échouée : " + data.sync_error);
      else toast.success(value ? "Module activé" : "Module désactivé");
    } finally { setToggling(null); }
  };

  if (open === "words") {
    return <AdminDiscordAutoModWords guildId={guildId} guildName={guildName} onBack={() => { setOpen(null); load(); }} />;
  }
  if (open === "links") {
    return <AdminDiscordAutoModLinks guildId={guildId} guildName={guildName} onBack={() => { setOpen(null); load(); }} />;
  }
  if (open === "invites") {
    return <AdminDiscordAutoModInvites guildId={guildId} guildName={guildName} onBack={() => { setOpen(null); load(); }} />;
  }
  if (open === "spam") {
    return <AdminDiscordAutoModSpam guildId={guildId} guildName={guildName} onBack={() => { setOpen(null); load(); }} />;
  }
  if (open === "mentions") {
    return <AdminDiscordAutoModMentions guildId={guildId} guildName={guildName} onBack={() => { setOpen(null); load(); }} />;
  }

  const enabledFor = (k: ModuleKey) => k === "words" ? wordsEnabled : k === "links" ? linksEnabled : k === "invites" ? invitesEnabled : k === "spam" ? spamEnabled : k === "mentions" ? mentionsEnabled : false;
  const enabledCount = MODULES.filter((m) => enabledFor(m.key)).length;

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ShieldAlert className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Auto-Modération</h2>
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

export default AdminDiscordAutoMod;
