import { ArrowLeft, ScrollText, FileText, FilePlus, FileX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { changelogs } from "@/data/changelogs";

interface AdminChangelogsProps {
  onBack: () => void;}

const AdminChangelogs = ({ onBack }: AdminChangelogsProps) => {
  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ScrollText className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Changelogs</h2>
      </div>

      <p className="text-xs text-muted-foreground mb-4">
        Historique des mises à jour — utilisé pour synchroniser les remix.
      </p>

      <div className="space-y-4">
        {changelogs.map((entry, i) => {
          const scope = entry.scope ?? "safe-remix";
          const scopeStyles: Record<string, string> = {
            "safe-remix": "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
            "requires-config": "bg-amber-500/15 text-amber-400 border-amber-500/30",
            "breaking": "bg-rose-500/15 text-rose-400 border-rose-500/30",
            "source-only": "bg-slate-500/15 text-slate-400 border-slate-500/30",
          };
          const scopeLabel: Record<string, string> = {
            "safe-remix": "Safe remix",
            "requires-config": "Config requise",
            "breaking": "Breaking",
            "source-only": "Source uniquement",
          };
          return (
          <div key={i} className="glass-card p-4 rounded-xl card-neon-border">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <Badge variant="secondary" className="font-mono text-xs">
                v{entry.version}
              </Badge>
              <span className={`text-[10px] px-2 py-0.5 rounded-full border ${scopeStyles[scope]}`}>
                {scopeLabel[scope]}
              </span>
              <span className="text-[10px] text-muted-foreground/60">{entry.date}</span>
            </div>
            <h3 className="font-semibold text-sm mb-2">{entry.title}</h3>
            <ul className="space-y-1 mb-3">
              {entry.changes.map((change, j) => (
                <li key={j} className="text-xs text-muted-foreground flex gap-2">
                  <span className="text-primary shrink-0">•</span>
                  <span>{change}</span>
                </li>
              ))}
            </ul>

            {(entry.files.created?.length || entry.files.modified?.length || entry.files.deleted?.length) && (
              <div className="border-t border-border/40 pt-2 space-y-1">
                {entry.files.created?.map((f, j) => (
                  <div key={`c-${j}`} className="flex items-center gap-1.5 text-[10px] text-muted-foreground/70">
                    <FilePlus size={10} className="text-primary shrink-0" />
                    <span className="font-mono truncate">{f}</span>
                  </div>
                ))}
                {entry.files.modified?.map((f, j) => (
                  <div key={`m-${j}`} className="flex items-center gap-1.5 text-[10px] text-muted-foreground/70">
                    <FileText size={10} className="text-accent-foreground shrink-0" />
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
            )}
          </div>
          );
        })}
      </div>
    </div>
  );
};

export default AdminChangelogs;
