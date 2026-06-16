import { useState } from "react";
import { ArrowLeft, ScrollText, Sparkles, ChevronDown, Code2, FileText, FilePlus, FileX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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

const AdminChangelogs = ({ onBack }: AdminChangelogsProps) => {
  const [showTech, setShowTech] = useState<Record<number, boolean>>({});
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-2">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ScrollText className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Nouveautés</h2>
      </div>
      <p className="text-xs text-muted-foreground mb-6 pl-12">
        L'essentiel des dernières mises à jour de ton app.
      </p>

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
                  const hasTitle = !!sec.title;
                  if (!hasTitle) {
                    return (
                      <ul key={key} className="space-y-1.5 px-2 pt-1">
                        {sec.items.map((it, j) => (
                          <li key={j} className="text-sm text-foreground/85 flex gap-2 leading-snug">
                            <span className="text-primary shrink-0 mt-1">›</span>
                            <span>{it}</span>
                          </li>
                        ))}
                      </ul>
                    );
                  }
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
                            {sec.title}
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
