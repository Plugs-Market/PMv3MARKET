import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { ArrowLeft, ScrollText, Sparkles, ChevronDown, Code2, FileText, FilePlus, FileX, Send, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { invokeWithRetry } from "@/lib/invokeWithRetry";

import { changelogs } from "@/data/changelogs";


interface AdminChangelogsProps {
  onBack: () => void;
}

// Nettoie les lignes pour les rendre lisibles : enlève séparateurs ASCII,
// préfixes techniques type "fix:", chemins de fichiers entre backticks isolés, etc.
const SEPARATOR_RE = /^[\s━─=*\-_]{3,}$/;
const isSeparator = (line: string) => SEPARATOR_RE.test(line.replace(/[^\s━─=*\-_]/g, "").trim() === "" ? line : "")
  || /^[\s━─=]+.*[\s━─=]+$/.test(line) && line.replace(/[^a-zA-Z0-9À-ÿ]/g, "").length < 3;

const isSectionHeader = (line: string) => /[━─]{3,}/.test(line);

const cleanLine = (line: string) =>
  line
    .replace(/[━─]{2,}/g, "")
    .replace(/^[•\-\*]\s*/, "")
    .trim();

type Guild = { id: string; name: string; icon?: string | null };
type Channel = { id: string; name: string; type: number; parent_id?: string | null; category_name?: string | null };

const AdminChangelogs = ({ onBack }: AdminChangelogsProps) => {
  const [showTech, setShowTech] = useState<Record<number, boolean>>({});
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  // Discord auto-post config
  const [botConnected, setBotConnected] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [cfgLoading, setCfgLoading] = useState(false);
  const [cfgSaving, setCfgSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [guildId, setGuildId] = useState<string>("");
  const [channelId, setChannelId] = useState<string>("");
  const [channelType, setChannelType] = useState<number | null>(null);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(false);
  const [firstActivation, setFirstActivation] = useState(false);

  const invoke = async (action: string, payload: any = {}) => {
    const sessionToken = localStorage.getItem("plugs_market_token");
    const { data, error } = await invokeWithRetry("admin-discord", {
      body: { action, session_token: sessionToken, ...payload },
    });
    if (error) throw new Error(error.message || "Erreur");
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  };

  useEffect(() => {
    (async () => {
      try {
        const d = await invoke("get_config");
        setBotConnected(!!d?.config?.is_connected);
      } catch { /* not admin or error : just hide */ }
    })();
  }, []);

  const loadChannels = async (gid: string) => {
    setChannels([]);
    if (!gid) return;
    setChannelsLoading(true);
    try {
      const d = await invoke("announcement_list_channels", { guild_id: gid });
      setChannels(d.channels || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setChannelsLoading(false);
    }
  };

  const openConfigDialog = async () => {
    setShowConfig(true);
    setCfgLoading(true);
    try {
      const [c, g] = await Promise.all([invoke("changelog_config_get"), invoke("list_guilds")]);
      const cfg = c?.config || {};
      setEnabled(!!cfg.enabled);
      setGuildId(cfg.guild_id || "");
      setChannelId(cfg.channel_id || "");
      setChannelType(typeof cfg.channel_type === "number" ? cfg.channel_type : null);
      setGuilds(g?.guilds || []);
      setFirstActivation((c?.posted_count || 0) === 0);
      if (cfg.guild_id) await loadChannels(cfg.guild_id);
    } catch (e: any) {
      toast.error(e.message || "Erreur de chargement");
    } finally {
      setCfgLoading(false);
    }
  };

  const handleSave = async () => {
    if (enabled && (!guildId || !channelId)) {
      toast.error("Sélectionne un serveur et un salon");
      return;
    }
    setCfgSaving(true);
    try {
      await invoke("changelog_config_save", {
        enabled,
        guild_id: guildId || null,
        channel_id: channelId || null,
        channel_type: channelType,
        seed_versions: enabled && firstActivation ? changelogs.map((c) => c.version) : undefined,
      });
      toast.success(enabled ? "Auto-post Discord activé" : "Auto-post Discord désactivé");
      setShowConfig(false);

      if (enabled) {
        const latest = changelogs[0];
        if (latest) {
          try { sessionStorage.removeItem(`discord_changelog_autopost_v${latest.version}`); } catch { /* ignore */ }
          const { supabase } = await import("@/integrations/supabase/client");
          supabase.functions.invoke("discord-changelog-autopost", {
            body: {
              session_token: localStorage.getItem("plugs_market_token"),
              latest: { version: latest.version, date: latest.date, title: latest.title, changes: latest.changes },
            },
          }).catch(() => { /* silent */ });
        }
      }
    } catch (e: any) {
      toast.error(e.message || "Erreur de sauvegarde");
    } finally {
      setCfgSaving(false);
    }
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-2">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ScrollText className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Nouveautés</h2>
        {botConnected && (
          <Button
            variant="outline"
            size="icon"
            onClick={openConfigDialog}
            title="Auto-post Discord"
            className="shrink-0 border-primary/40 hover:border-primary/70 hover:bg-primary/10"
          >
            <Send size={16} className="text-primary" />
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground mb-6 pl-12">
        L'essentiel des dernières mises à jour de ton app.
      </p>

      <Dialog open={showConfig} onOpenChange={setShowConfig}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send size={18} className="text-primary" />
              Auto-post Discord
            </DialogTitle>
            <DialogDescription>
              Publie automatiquement chaque nouveau changelog dans un salon ou forum Discord (embed). Aucun doublon, aucune action manuelle.
            </DialogDescription>
          </DialogHeader>

          {cfgLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="animate-spin text-primary" size={24} />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-lg border border-border/40 bg-card/40">
                <div>
                  <Label className="text-sm font-semibold">Activer</Label>
                  <p className="text-xs text-muted-foreground">Publier les nouveaux changelogs.</p>
                </div>
                <Switch checked={enabled} onCheckedChange={setEnabled} />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Serveur Discord</Label>
                <Select
                  value={guildId}
                  onValueChange={(v) => { setGuildId(v); setChannelId(""); setChannelType(null); loadChannels(v); }}
                  disabled={!enabled}
                >
                  <SelectTrigger><SelectValue placeholder="Choisir un serveur" /></SelectTrigger>
                  <SelectContent>
                    {guilds.map((g) => (
                      <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Salon ou Forum</Label>
                <Select
                  value={channelId}
                  onValueChange={(v) => {
                    setChannelId(v);
                    const c = channels.find((ch) => ch.id === v);
                    setChannelType(c?.type ?? null);
                  }}
                  disabled={!enabled || !guildId || channelsLoading}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={channelsLoading ? "Chargement..." : "Choisir un salon"} />
                  </SelectTrigger>
                  <SelectContent>
                    {(() => {
                      const nodes: ReactElement[] = [];
                      let lastCat: string | null | undefined = undefined;
                      channels.forEach((c) => {
                        const cat = c.category_name ?? null;
                        if (cat !== lastCat) {
                          nodes.push(
                            <div
                              key={`cat-${c.parent_id ?? "none"}-${nodes.length}`}
                              className="px-2 pt-2 pb-1 text-[10px] uppercase tracking-wider text-muted-foreground/70 font-semibold"
                            >
                              {cat ?? "Sans catégorie"}
                            </div>
                          );
                          lastCat = cat;
                        }
                        nodes.push(
                          <SelectItem key={c.id} value={c.id}>
                            {c.type === 15 ? "🗂 " : c.type === 5 ? "📣 " : "# "}{c.name}
                            {c.type === 15 ? " (forum)" : ""}
                          </SelectItem>
                        );
                      });
                      return nodes;
                    })()}
                  </SelectContent>
                </Select>
                {channelType === 15 && (
                  <p className="text-[10px] text-muted-foreground">
                    Forum détecté : chaque changelog créera un nouveau post (titre + embed).
                  </p>
                )}
              </div>

              {firstActivation && enabled && (
                <p className="text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
                  Première activation : seul le tout dernier changelog (v{changelogs[0]?.version}) sera publié. L'historique ne sera pas re-posté.
                </p>
              )}

              <div className="flex gap-2 pt-2">
                <Button variant="outline" className="flex-1" onClick={() => setShowConfig(false)} disabled={cfgSaving}>
                  Annuler
                </Button>
                <Button className="flex-1" onClick={handleSave} disabled={cfgSaving}>
                  {cfgSaving ? <Loader2 className="animate-spin" size={16} /> : "Enregistrer"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>


      <div className="space-y-5">
        {changelogs.map((entry, i) => {
          const isLatest = i === 0;
          const totalFiles =
            (entry.files.created?.length ?? 0) +
            (entry.files.modified?.length ?? 0) +
            (entry.files.deleted?.length ?? 0);

          // Regroupe les changements par "section" (séparateurs ━━ avec titre)
          const sections: { title?: string; items: string[] }[] = [];
          let current: { title?: string; items: string[] } = { items: [] };
          entry.changes.forEach((raw) => {
            if (isSectionHeader(raw)) {
              if (current.items.length || current.title) sections.push(current);
              current = { title: cleanLine(raw), items: [] };
            } else {
              const c = cleanLine(raw);
              if (c) current.items.push(c);
            }
          });
          if (current.items.length || current.title) sections.push(current);

          return (
            <div
              key={i}
              className={`glass-card rounded-2xl overflow-hidden ${
                isLatest ? "card-neon-border ring-1 ring-primary/30" : "border border-border/40"
              }`}
            >
              {/* En-tête */}
              <div className="p-4 pb-3 bg-gradient-to-br from-primary/10 via-transparent to-accent/5">
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  {isLatest && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-primary">
                      <Sparkles size={11} /> Dernière mise à jour
                    </span>
                  )}
                  <Badge variant="secondary" className="font-mono text-[10px] ml-auto">
                    v{entry.version}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground/70">{entry.date}</span>
                </div>
                <h3 className="font-display text-base font-bold leading-tight">
                  {entry.title}
                </h3>
              </div>

              {/* Sections de nouveautés — listes déroulantes */}
              <div className="px-3 py-2 space-y-1.5">
                {sections.map((sec, sIdx) => {
                  const key = `${i}-${sIdx}`;
                  const title = sec.title || (sections.length === 1 ? "Nouveautés" : `Partie ${sIdx + 1}`);
                  const defaultOpen = isLatest && sIdx === 0;
                  const isOpen = openSections[key] ?? defaultOpen;
                  return (
                    <Collapsible
                      key={key}
                      open={isOpen}
                      onOpenChange={(o) => setOpenSections((s) => ({ ...s, [key]: o }))}
                    >
                      <CollapsibleTrigger asChild>
                        <button className="w-full flex items-center justify-between gap-2 px-2 py-2 rounded-lg hover:bg-primary/5 transition-colors text-left">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-primary/90 flex-1">
                            {title}
                          </span>
                          <span className="text-[10px] text-muted-foreground/60 font-mono shrink-0">
                            {sec.items.length}
                          </span>
                          <ChevronDown
                            size={14}
                            className={`text-primary/70 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                          />
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <ul className="space-y-1.5 px-3 py-2 border-l-2 border-primary/20 ml-2">
                          {sec.items.map((it, j) => (
                            <li key={j} className="text-sm text-foreground/85 flex gap-2 leading-snug">
                              <span className="text-primary shrink-0 mt-1">›</span>
                              <span>{it}</span>
                            </li>
                          ))}
                        </ul>
                      </CollapsibleContent>
                    </Collapsible>
                  );
                })}
              </div>

              {/* Détails techniques repliés */}
              {totalFiles > 0 && (
                <Collapsible
                  open={!!showTech[i]}
                  onOpenChange={(o) => setShowTech((s) => ({ ...s, [i]: o }))}
                >
                  <CollapsibleTrigger asChild>
                    <button className="w-full px-4 py-2 border-t border-border/30 flex items-center justify-between text-[11px] text-muted-foreground hover:text-foreground transition-colors">
                      <span className="flex items-center gap-1.5">
                        <Code2 size={12} />
                        Détails techniques ({totalFiles} fichier{totalFiles > 1 ? "s" : ""})
                      </span>
                      <ChevronDown
                        size={12}
                        className={`transition-transform ${showTech[i] ? "rotate-180" : ""}`}
                      />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="px-4 py-2 bg-background/40 space-y-1">
                      {entry.files.created?.map((f, j) => (
                        <div key={`c-${j}`} className="flex items-center gap-1.5 text-[10px] text-muted-foreground/70">
                          <FilePlus size={10} className="text-emerald-400 shrink-0" />
                          <span className="font-mono truncate">{f}</span>
                        </div>
                      ))}
                      {entry.files.modified?.map((f, j) => (
                        <div key={`m-${j}`} className="flex items-center gap-1.5 text-[10px] text-muted-foreground/70">
                          <FileText size={10} className="text-primary shrink-0" />
                          <span className="font-mono truncate">{f}</span>
                        </div>
                      ))}
                      {entry.files.deleted?.map((f, j) => (
                        <div key={`d-${j}`} className="flex items-center gap-1.5 text-[10px] text-muted-foreground/70">
                          <FileX size={10} className="text-destructive shrink-0" />
                          <span className="font-mono truncate">{f}</span>
                        </div>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AdminChangelogs;
