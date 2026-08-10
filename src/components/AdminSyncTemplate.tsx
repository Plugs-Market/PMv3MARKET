import { useMemo, useState } from "react";
import { ArrowLeft, Check, ChevronDown, Copy, FileCode2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import rawWorkflowYaml from "../../sync-from-upstream.yml?raw";
import rawNotifyYaml from "../../notify-remixes.yml?raw";
import { changelogs } from "@/data/changelogs";

interface AdminSyncTemplateProps {
  onBack: () => void;
}

interface CodeFileProps {
  name: string;
  path: string;
  content: string;
}

const CodeFile = ({ name, path, content }: CodeFileProps) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const lines = useMemo(() => content.split("\n").length, [content]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      toast.success(`${name} copié`, { duration: 2500 });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Copie impossible, sélectionne le texte manuellement.");
    }
  };

  return (
    <div className="glass-card rounded-xl overflow-hidden">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          <FileCode2 size={16} className="shrink-0 text-primary" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{name}</span>
            <span className="block truncate font-mono text-[10px] text-muted-foreground">
              {path} · {lines} lignes
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant={copied ? "secondary" : "default"} onClick={copy} className="gap-1.5 h-8 px-3">
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span className="text-xs">{copied ? "Copié" : "Copier"}</span>
          </Button>
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setOpen((v) => !v)}>
            <ChevronDown
              size={16}
              className={`transition-transform ${open ? "rotate-180" : ""}`}
            />
          </Button>
        </div>
      </div>

      {open && (
        <pre className="max-h-[55vh] overflow-auto custom-scrollbar border-t border-border/60 bg-background/60 p-3 text-[11px] leading-relaxed whitespace-pre">
          <code className="text-foreground/90">{content}</code>
        </pre>
      )}
    </div>
  );
};

const AdminSyncTemplate = ({ onBack }: AdminSyncTemplateProps) => {
  const latestVersion = useMemo(() => `v${changelogs[0]?.version ?? "latest"}`, []);

  const workflowYaml = useMemo(
    () =>
      rawWorkflowYaml.replace(
        /(description:\s*"Vide = dernière version publiée\. Sinon main ou tag ex )v\d+\.\d+\.\d+(")/,
        `$1${latestVersion}$2`,
      ),
    [latestVersion],
  );

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 pb-12">
      <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <div className="flex min-w-0 items-center gap-2">
          <RefreshCw className="shrink-0 text-primary" size={20} />
          <h2 className="truncate font-display text-xl font-bold neon-text">Sync Remix</h2>
        </div>
      </div>

      <div className="glass-card mb-4 rounded-xl p-4">
        <p className="text-xs font-mono text-primary/80">Version source : <b>{latestVersion}</b></p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Une seule exécution suffit : le workflow copie l'état complet de la dernière version.
        </p>
      </div>

      <div className="glass-card mb-4 rounded-xl p-4">
        <p className="mb-2 text-sm font-semibold">Mise en place (1 fois par remix)</p>
        <ol className="list-inside list-decimal space-y-1.5 text-xs text-muted-foreground">
          <li>Remix → <code>.github/workflows/sync-from-upstream.yml</code> (fichier 1).</li>
          <li>Remix → secret <code>UPSTREAM_TOKEN</code> (PAT scope <code>repo</code>).</li>
          <li>Source PMv2 → <code>.github/workflows/notify-remixes.yml</code> (fichier 2) + secrets <code>REMIX_DISPATCH_TOKEN</code> et <code>REMIX_TARGETS</code>.</li>
          <li>Remix connecté à GitHub dans Lovable.</li>
        </ol>
        <p className="mt-3 mb-2 text-sm font-semibold">Ensuite</p>
        <ol className="list-inside list-decimal space-y-1.5 text-xs text-muted-foreground">
          <li>Actions → <b>Sync from upstream</b> → Run workflow (champ version vide).</li>
          <li>Build OK <b>+ test de fumée OK</b> (l'app compilée est réellement démarrée : accueil, panier, page de blocage, robots.txt) → merge auto sur <code>main</code> + migrations SQL appliquées par l'app.</li>
          <li>Une page en erreur, ou une version marquée <b>sensible</b> → pas de merge auto, une PR en brouillon est laissée à relire.</li>
          <li>Ouvre le remix et clique <b>Publier</b> : seule action manuelle.</li>
        </ol>
      </div>

      <div className="glass-card mb-4 rounded-xl border border-primary/30 p-4">
        <p className="mb-2 text-sm font-semibold text-primary">Version sensible en cours</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          La livraison <b>{latestVersion}</b> répare le socle serveur (erreurs 500 en production). Elle est marquée
          <b> sensible</b> : la fusion automatique est volontairement désactivée. Ouvre la Pull Request du remix,
          vérifie le résultat du test de fumée dans l'onglet Actions, fusionne, puis republie.
        </p>
      </div>


      <div className="glass-card mb-4 rounded-xl p-4">
        <p className="mb-2 text-sm font-semibold">Où trouver les 3 secrets</p>
        <ul className="list-inside list-disc space-y-2 text-xs text-muted-foreground">
          <li>
            <b>UPSTREAM_TOKEN</b> et <b>REMIX_DISPATCH_TOKEN</b> : c'est le <b>même type de jeton</b>, créé par toi sur
            GitHub → photo de profil → <b>Settings → Developer settings → Personal access tokens → Tokens (classic) →
            Generate new token</b>, coche la case <code>repo</code> (+ <code>workflow</code>). Copie la valeur
            <code>ghp_...</code> affichée une seule fois.
          </li>
          <li>
            Colle-la dans <b>Settings → Secrets and variables → Actions → New repository secret</b> :
            nom <code>UPSTREAM_TOKEN</code> dans <b>chaque repo remix</b>, nom <code>REMIX_DISPATCH_TOKEN</code> dans le
            <b> repo source PMv2</b>. Un seul jeton peut servir aux deux.
          </li>
          <li>
             <b>REMIX_TARGETS</b> : dans le repo source, ouvre <b>Settings → Secrets and variables → Actions</b>, crée
             le secret <code>REMIX_TARGETS</code>, puis colle exactement cette liste (un dépôt par ligne) :
             <pre className="mt-1 overflow-x-auto rounded-lg bg-background/60 p-2 font-mono text-[11px]">{`Plugs-Market/lvk13
Plugs-Market/deliplug
Plugs-Market/farmzapp
Plugs-Market/ffsunlight
Plugs-Market/cookiesruntzxdryhcentre51
Plugs-Market/dannaca
Plugs-Market/socialclub76
Plugs-Market/iceterps
Plugs-Market/murakamiworldz
Plugs-Market/luffyshop
Plugs-Market/hazz33
Plugs-Market/wwdispensary
Plugs-Market/thewizardicehash
Plugs-Market/thebabylone`}</pre>
          </li>
        </ul>
      </div>

      <div className="glass-card mb-4 rounded-xl border border-destructive/40 p-4">
        <p className="mb-2 text-sm font-semibold text-destructive">Jamais copié</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          SEO, thème, logos et médias, catalogue, comptes, secrets Cloud et storage restent propres à chaque remix.
        </p>
      </div>

      <div className="space-y-3">
        <CodeFile
          name="Workflow REMIX"
          path=".github/workflows/sync-from-upstream.yml"
          content={workflowYaml}
        />
        <CodeFile
          name="Workflow SOURCE"
          path=".github/workflows/notify-remixes.yml"
          content={rawNotifyYaml}
        />
      </div>
    </div>
  );
};

export default AdminSyncTemplate;
