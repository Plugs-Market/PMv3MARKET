import { ArrowLeft, ScrollText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { changelogs } from "@/data/changelogs";

interface AdminChangelogsProps {
  onBack: () => void;
  isReadOnly?: boolean;
}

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
        Historique des mises à jour du projet — mis à jour automatiquement.
      </p>

      <div className="space-y-4">
        {changelogs.map((entry, i) => (
          <div key={i} className="glass-card p-4 rounded-xl card-neon-border">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <Badge variant="secondary" className="font-mono text-xs">
                v{entry.version}
              </Badge>
              <span className="text-[10px] text-muted-foreground/60">{entry.date}</span>
            </div>
            <h3 className="font-semibold text-sm mb-2">{entry.title}</h3>
            <ul className="space-y-1">
              {entry.changes.map((change, j) => (
                <li key={j} className="text-xs text-muted-foreground flex gap-2">
                  <span className="text-primary shrink-0">•</span>
                  <span>{change}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AdminChangelogs;
