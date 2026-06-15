import { useState } from "react";
import { ArrowLeft, Check, Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import workflowYaml from "../../sync-from-upstream.yml?raw";

interface AdminSyncTemplateProps {
  onBack: () => void;
}

const AdminSyncTemplate = ({ onBack }: AdminSyncTemplateProps) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(workflowYaml);
      setCopied(true);
      toast.success("Workflow copié ! Colle-le dans le repo remix.", {
        duration: 4000,
      });
      setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error("Impossible de copier. Sélectionne le texte manuellement.");
    }
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <RefreshCw className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Sync Remix</h2>
      </div>

      <div className="glass-card rounded-xl p-4 mb-4 space-y-3">
        <p className="text-sm text-muted-foreground leading-relaxed">
          Mode débutant : le workflow copie la dernière version source vers le remix, crée une Pull Request, puis applique automatiquement les migrations SQL après merge si le secret GitHub SUPABASE_DB_URL est configuré.
        </p>
        <ol className="text-sm text-muted-foreground list-decimal list-inside space-y-1">
          <li>Copie le code ci-dessous</li>
          <li>Dans le repo GitHub du remix : <b>.github/workflows/sync-from-upstream.yml</b></li>
          <li>Remplace tout l'ancien contenu par ce nouveau code</li>
          <li>Commit sur <b>main</b></li>
          <li>Va dans Actions → Update remix depuis Plugs Market v2 → Run workflow</li>
          <li>Laisse <b>main</b> ou mets un tag comme <b>v2.94.2</b></li>
        </ol>
      </div>

      <Button
        onClick={handleCopy}
        className="w-full mb-3 gap-2 font-semibold"
        size="lg"
        variant={copied ? "secondary" : "default"}
      >
        {copied ? <Check size={20} /> : <Copy size={20} />}
        {copied ? "Copié !" : "📋 Copier le workflow simple"}
      </Button>

      <div className="relative">
        <pre className="glass-card rounded-xl p-4 overflow-x-auto text-xs leading-relaxed max-h-[60vh] overflow-y-auto custom-scrollbar whitespace-pre">
          <code className="text-foreground/90">{workflowYaml}</code>
        </pre>
      </div>
    </div>
  );
};

export default AdminSyncTemplate;