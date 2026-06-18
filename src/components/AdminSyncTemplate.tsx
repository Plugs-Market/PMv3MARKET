import { useMemo, useState } from "react";
import { ArrowLeft, Check, Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import rawWorkflowYaml from "../../sync-from-upstream.yml?raw";
import { changelogs } from "@/data/changelogs";

interface AdminSyncTemplateProps {
  onBack: () => void;
}

const AdminSyncTemplate = ({ onBack }: AdminSyncTemplateProps) => {
  const [copied, setCopied] = useState(false);

  // Toujours pointer vers la dernière version publiée dans le changelog admin.
  const latestVersion = useMemo(() => `v${changelogs[0]?.version ?? "latest"}`, []);

  // Injecte dynamiquement le dernier tag disponible dans l'exemple du workflow
  // pour que la valeur affichée et copiée reste toujours à jour automatiquement.
  const workflowYaml = useMemo(
    () =>
      rawWorkflowYaml.replace(
        /(description:\s*"Version source à copier\s*:\s*main ou tag ex )v\d+\.\d+\.\d+(")/,
        `$1${latestVersion}$2`,
      ),
    [latestVersion],
  );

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
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <RefreshCw className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Sync Remix</h2>
      </div>

      <div className="glass-card rounded-xl p-4 mb-4 space-y-3">
        <p className="text-sm text-muted-foreground leading-relaxed">
          Le workflow copie la dernière version source dans le remix et crée une Pull Request. Après merge sur <b>main</b>, les <b>edge functions</b> sont redéployées automatiquement par <b>Lovable Cloud</b> via sa sync GitHub native. Les nouvelles sections <code>[functions.xxx]</code> de <code>supabase/config.toml</code> sont fusionnées sans toucher au <code>project_id</code>. <b>Les migrations SQL</b> doivent être appliquées <b>manuellement</b> via Lovable Cloud (Database → Migrations) après chaque sync.
        </p>
        <ol className="text-sm text-muted-foreground list-decimal list-inside space-y-1">
          <li>Copie le code ci-dessous</li>
          <li>Dans le repo GitHub du remix : <b>.github/workflows/sync-from-upstream.yml</b></li>
          <li>Remplace tout l'ancien contenu par ce nouveau code</li>
          <li>Commit sur <b>main</b></li>
          <li>Ajoute UNE SEULE FOIS le secret GitHub Actions du repo remix : <b>UPSTREAM_TOKEN</b></li>
          <li>Actions → Update remix depuis Plugs Market v2 → Run workflow (laisse <b>main</b> ou mets un tag <b>{latestVersion}</b>)</li>
          <li>Après merge de la PR : applique les <b>migrations SQL manuellement</b> dans Lovable Cloud (Database → Migrations)</li>
          <li>Vérifie dans la PR les nouveaux secrets/buckets à créer manuellement (Cloud → Secrets / Storage)</li>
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