import { useMemo, useState } from "react";
import { ArrowLeft, Check, Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import rawWorkflowYaml from "../../sync-from-upstream.yml?raw";
import rawNotifyYaml from "../../notify-remixes.yml?raw";
import { changelogs } from "@/data/changelogs";

interface AdminSyncTemplateProps {
  onBack: () => void;
}

const AdminSyncTemplate = ({ onBack }: AdminSyncTemplateProps) => {
  const [copied, setCopied] = useState<"remix" | "source" | null>(null);

  // Toujours pointer vers la dernière version publiée dans le changelog admin.
  const latestVersion = useMemo(() => `v${changelogs[0]?.version ?? "latest"}`, []);

  // Injecte dynamiquement le dernier tag disponible dans l'exemple du workflow
  // pour que la valeur affichée et copiée reste toujours à jour automatiquement.
  const workflowYaml = useMemo(
    () =>
      rawWorkflowYaml.replace(
        /(description:\s*"Vide = dernière version publiée\. Sinon main ou tag ex )v\d+\.\d+\.\d+(")/,
        `$1${latestVersion}$2`,
      ),
    [latestVersion],
  );

  const handleCopy = async (which: "remix" | "source") => {
    try {
      await navigator.clipboard.writeText(which === "remix" ? workflowYaml : rawNotifyYaml);
      setCopied(which);
      toast.success(
        which === "remix"
          ? "Workflow remix copié ! Colle-le dans le repo du remix."
          : "Workflow source copié ! Colle-le dans le repo PMv2.",
        { duration: 4000 },
      );
      setTimeout(() => setCopied(null), 3000);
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
        <p className="text-xs text-primary/80 font-mono">
          Template à jour — dernière version source : <b>{latestVersion}</b>
        </p>

        <div className="rounded-xl border border-primary/40 bg-primary/10 p-3 space-y-1">
          <p className="text-sm font-semibold text-primary">📍 Situation actuelle de tes remix</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Tous tes remix sont en <b>v2.147.0</b> (socle TanStack déjà migré). Il leur manque donc
            <b> v2.148.0 → {latestVersion}</b>. Bonne nouvelle : le workflow copie <b>l'état complet</b> de la
            dernière version source, donc <b>une seule exécution suffit</b> pour rattraper tout le retard —
            pas besoin de passer version par version.
          </p>
        </div>

        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-2">
          <p className="text-sm font-semibold">🛠️ Mise en place (une seule fois par remix)</p>
          <ol className="text-xs text-muted-foreground list-decimal list-inside space-y-1.5">
            <li>
              Repo GitHub du <b>remix</b> → crée le fichier <code>.github/workflows/sync-from-upstream.yml</code>,
              colle le 1<sup>er</sup> workflow ci-dessous, commit sur <b>main</b>.
            </li>
            <li>
              Repo GitHub du remix → <b>Settings → Secrets and variables → Actions</b> :
              <ul className="list-disc list-inside ml-4 mt-1 space-y-0.5">
                <li><code>UPSTREAM_TOKEN</code> — <b>obligatoire</b>. PAT GitHub (scope <code>repo</code>) qui peut lire le repo source PMv2.</li>
              </ul>
              <p className="text-[11px] text-muted-foreground mt-1">
                Plus besoin de <code>SUPABASE_DB_URL</code> : les projets Lovable n'y ont pas accès. Les migrations
                sont désormais appliquées <b>par l'app elle-même</b> (voir le bloc « Migrations automatiques » ci-dessous).
              </p>
            </li>
            <li>
              Dans le remix : <b>Admin → Database → Migrations</b>. Si le moteur n'est pas initialisé, copie le bloc
              SQL d'amorçage proposé et colle-le une seule fois dans Lovable Cloud (Database → Migrations), puis clique
              sur <b>Marquer l'existant comme appliqué</b> — <b>avant</b> de lancer la première synchro.
            </li>
            <li>
              Repo GitHub de la <b>source (PMv2)</b> → crée <code>.github/workflows/notify-remixes.yml</code> avec le
              2<sup>e</sup> workflow, puis ajoute les secrets <code>REMIX_DISPATCH_TOKEN</code> (PAT scope <code>repo</code>)
              et <code>REMIX_TARGETS</code> (liste <code>owner/repo</code>, un par ligne, un remix par ligne).
            </li>
            <li>
              Vérifie que chaque remix est bien <b>connecté à GitHub dans Lovable</b> (Plus (+) → GitHub), sinon le code
              fusionné sur <code>main</code> ne redescendra pas dans le projet Lovable.
            </li>
          </ol>
        </div>

        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-2">
          <p className="text-sm font-semibold">🔁 Le rattrapage v2.147.0 → {latestVersion} (à faire maintenant)</p>
          <ol className="text-xs text-muted-foreground list-decimal list-inside space-y-1.5">
            <li>Repo du remix → onglet <b>Actions</b> → workflow <b>Sync from upstream</b> → <b>Run workflow</b>.</li>
            <li>Laisse le champ version <b>vide</b> (= dernière version publiée) puis lance.</li>
            <li>
              Le workflow copie le code, nettoie les fichiers supprimés, fusionne <code>supabase/config.toml</code>,
              lance <code>bun install</code> + <code>bun run build</code>.
            </li>
            <li>
              Si le build passe et que la version n'est pas marquée <b>sensible</b> → <b>fusion automatique sur main</b>.
              Sinon → une <b>PR en brouillon</b> t'attend avec le détail du blocage.
            </li>
            <li>
              Ouvre le remix dans Lovable, attends la synchro GitHub, puis clique <b>Publier</b>. C'est ta seule action manuelle :
              au démarrage, l'app applique elle-même les migrations SQL manquantes.
            </li>
          </ol>
          <p className="text-xs text-muted-foreground leading-relaxed">
            À partir de là, chaque nouvelle version taguée côté source déclenche automatiquement le sync du remix
            (plus un filet de sécurité toutes les 6 h). Le fichier <code>.sync-version</code> évite toute
            re-synchronisation inutile.
          </p>
        </div>

        <div className="rounded-xl border border-primary/40 bg-primary/10 p-3 space-y-1">
          <p className="text-sm font-semibold text-primary">🗄️ Migrations automatiques (sans accès base externe)</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Les projets Lovable ne fournissent <b>aucune URL de connexion base</b> exploitable par GitHub : les migrations
            ne peuvent donc pas être jouées depuis le workflow. C'est désormais <b>l'app publiée</b> qui s'en charge.
            Les fichiers <code>supabase/migrations/*.sql</code> sont embarqués dans le build ; au premier démarrage après
            <b> Publier</b>, l'app compare la liste au suivi en base et exécute uniquement les migrations jamais jouées,
            dans l'ordre, en s'arrêtant à la première erreur.
          </p>
          <ul className="text-xs text-muted-foreground list-disc list-inside space-y-1">
            <li><b>Une seule fois par remix</b> : Admin → Database → Migrations → copier le bloc d'amorçage et le coller dans Lovable Cloud (Database → Migrations).</li>
            <li>Puis <b>Marquer l'existant comme appliqué</b> sur le build actuel, avant la première synchro : le schéma déjà en place n'est jamais rejoué.</li>
            <li>Ensuite, chaque publication applique automatiquement le delta. Le panel affiche appliquées / en attente / échecs, avec <b>Réessayer</b> et <b>Marquer appliquée</b>.</li>
            <li>Sécurité : la fonction d'exécution est réservée au serveur (interdite aux visiteurs et comptes connectés), n'exécute <b>que</b> les fichiers du build, jamais un SQL reçu par le réseau, et chaque exécution est journalisée.</li>
          </ul>
        </div>


        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-1">
          <p className="text-sm font-semibold">✅ Ce que le workflow fait à ta place</p>
          <ul className="text-xs text-muted-foreground list-disc list-inside space-y-1">
            <li>Copie <code>src/</code>, routes <code>/api/public/*</code>, fonctions Cloud restantes (forçage du redéploiement via <code>.lovable-redeploy</code>) et migrations SQL.</li>
            <li>Supprime du remix les fichiers <code>src/</code> retirés côté source (sinon le build casse).</li>
            <li>Fusion intelligente de <code>supabase/config.toml</code> : <code>project_id</code> préservé, sections orphelines nettoyées.</li>
            <li>Garde-fou : la PR est bloquée si un fichier critique manque (routeur, webhooks bots/PayPal/crypto, modules serveur auth/panier/boutique).</li>
            <li>Rapport complet écrit dans l'onglet <b>Actions</b> (GitHub Step Summary) — aucune notification externe.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 space-y-1">
          <p className="text-sm font-semibold text-destructive">🚫 Ce qui n'est jamais copié (branding &amp; données du remix)</p>
          <ul className="text-xs text-muted-foreground list-disc list-inside space-y-1">
            <li><code>src/config/site-seo.ts</code>, réglages SEO en base, hero banner (image + vidéo), logos et médias du remix.</li>
            <li>Thème : <code>src/styles.css</code> du remix est protégé (repris automatiquement depuis l'ancien <code>src/index.css</code> lors d'une première migration).</li>
            <li>Catalogue, comptes admin, FAQ, coupons, méthodes de livraison — propres à chaque boutique.</li>
            <li>Secrets Cloud (<code>AES_ENCRYPTION_KEY</code>, tokens Telegram/Discord, wallets BTC/ETH/LTC…) et buckets storage : à créer une fois côté remix.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-1">
          <p className="text-sm font-semibold">🧯 Si ça bloque</p>
          <ul className="text-xs text-muted-foreground list-disc list-inside space-y-1">
            <li><b>PR en brouillon</b> = build cassé ou version sensible : lis le résumé Actions, corrige, puis merge à la main.</li>
            <li><b>Conflit</b> sur un fichier protégé : garde la version du remix (<code>--ours</code>) pour le branding, prends la source pour le code applicatif.</li>
            <li><b>Migrations non appliquées</b> : ouvre Admin → Database → Migrations. Si le moteur n'est pas initialisé, colle le bloc d'amorçage ; sinon clique <b>Appliquer les migrations en attente</b> et lis l'erreur affichée.</li>
            <li><b>Rien ne se déclenche</b> : vérifie <code>REMIX_DISPATCH_TOKEN</code> / <code>REMIX_TARGETS</code> côté source, et <code>UPSTREAM_TOKEN</code> côté remix.</li>
            <li><b>Fonction backend qui échoue</b> (Telegram/Discord/API) après sync : republie l'app, le redéploiement des fonctions se fait au build.</li>
          </ul>
        </div>
      </div>


      <Button
        onClick={() => handleCopy("remix")}
        className="w-full mb-3 gap-2 font-semibold"
        size="lg"
        variant={copied === "remix" ? "secondary" : "default"}
      >
        {copied === "remix" ? <Check size={20} /> : <Copy size={20} />}
        {copied === "remix" ? "Copié !" : "📋 Copier le workflow REMIX"}
      </Button>

      <div className="relative mb-6">
        <pre className="glass-card rounded-xl p-4 overflow-x-auto text-xs leading-relaxed max-h-[60vh] overflow-y-auto custom-scrollbar whitespace-pre">
          <code className="text-foreground/90">{workflowYaml}</code>
        </pre>
      </div>

      <Button
        onClick={() => handleCopy("source")}
        className="w-full mb-3 gap-2 font-semibold"
        size="lg"
        variant={copied === "source" ? "secondary" : "default"}
      >
        {copied === "source" ? <Check size={20} /> : <Copy size={20} />}
        {copied === "source" ? "Copié !" : "📣 Copier le workflow SOURCE (notify-remixes)"}
      </Button>

      <div className="relative">
        <pre className="glass-card rounded-xl p-4 overflow-x-auto text-xs leading-relaxed max-h-[50vh] overflow-y-auto custom-scrollbar whitespace-pre">
          <code className="text-foreground/90">{rawNotifyYaml}</code>
        </pre>
      </div>

    </div>
  );
};

export default AdminSyncTemplate;