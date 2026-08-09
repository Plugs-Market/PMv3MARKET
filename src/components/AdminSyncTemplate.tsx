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
          Template à jour pour les versions <b>v2.104.0 → {latestVersion}</b>.
        </p>

        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 space-y-1">
          <p className="text-sm font-semibold text-destructive">🚨 v2.147.0 — Migration TanStack Start</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            L'intégralité du code a été réécrite : toute la logique métier tourne désormais <b>dans l'app</b> (server functions) et
            les webhooks externes sont servis sous <code>/api/public/*</code>. Un remix encore sous <b>Vite Classic</b> (ex. v2.137.x)
            migre <b>en une seule exécution</b> du workflow, puis exige de <b>republier l'app</b> et de <b>reconfigurer les URLs de
            webhook</b> chez Telegram, Discord et PayPal.
          </p>
        </div>

        <div className="rounded-xl border border-primary/40 bg-primary/10 p-3 space-y-1">
          <p className="text-sm font-semibold text-primary">🆕 v2.150.0 — Outil SEO &amp; ANTI-SEO (Admin → Website → SEO)</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            <b>1 migration SQL à appliquer</b> : <code>20260809190056_*.sql</code> → nouvelle table <code>seo_settings</code> (ligne unique,
            accès <b>refusé à tous</b>, lecture/écriture uniquement par le serveur de l'app). <b>Aucune fonction Cloud</b> ajoutée ou supprimée.
            Nouvelles routes livrées avec le code : <code>/robots.txt</code> et <code>/sitemap.xml</code> générés dynamiquement.
            Au programme : référencement entièrement pilotable depuis le panel (titre, description, og:image, canonique, JSON-LD, jetons de
            vérification, sitemap sélectif), <b>mode discret</b> pour rendre la boutique invisible des moteurs, blocage des robots d'IA,
            d'aspiration et sociaux, et aperçu en temps réel.
            ⚠️ <b>Vos réglages SEO ne sont jamais transportés</b> : la migration crée la ligne vide, chaque remix configure les siens.
            ✅ Le mode discret <b>n'impacte ni le MCP, ni l'API Reseller, ni les webhooks</b>. Republier l'app après merge.
          </p>
        </div>

        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-1">
          <p className="text-sm font-semibold">v2.149.0 — Tchat, médias Cloud, avatars Telegram, tickets &amp; scroll admin</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            <b>Aucune migration SQL</b>, <b>aucune table</b> créée ou modifiée, <b>aucune fonction Cloud</b> ajoutée ou supprimée.
            Nouvelle route applicative <code>/api/public/tg-avatar</code> (relais des photos de profil Telegram) livrée avec le code.
            Au programme : actions du tchat de groupe réparées (répondre / modifier / supprimer), <b>suppression réelle des médias</b> du
            tchat dans le stockage Cloud, avatars Telegram servis en direct (fin des copies dans le bucket), création de ticket
            <b> bloquée sur une commande annulée</b> (interface + serveur), <b>cadeaux conservés</b> lors d'une modification de prix ou de
            déclinaisons, et <b>retour à la position exacte</b> dans les listes (produits, commandes, tickets, tickets Telegram).
            Inclut les correctifs v2.148.x. Republier l'app après merge.
          </p>
        </div>




        <p className="text-sm text-muted-foreground leading-relaxed">
          Le workflow copie la dernière version source dans le remix et ouvre une Pull Request. Après merge sur <b>main</b> :
        </p>
        <ul className="text-sm text-muted-foreground list-disc list-inside space-y-1">
          <li>Le socle <b>Vite Classic</b> est nettoyé automatiquement (<code>index.html</code>, <code>tailwind.config.ts</code>, <code>postcss.config.js</code>, <code>tsconfig.app/node.json</code>, <code>vitest.config.ts</code>, <code>src/main.tsx</code>, <code>src/App.tsx</code>, <code>src/index.css</code>) ainsi que les <b>lockfiles périmés</b>.</li>
          <li>Le <b>thème du remix</b> est <b>repris automatiquement</b> depuis l'ancien <code>src/index.css</code> vers <code>src/styles.css</code> (Tailwind v4), avec une sauvegarde brute dans <code>src/legacy-theme.css.bak</code>. Sur un remix déjà migré, <code>src/styles.css</code> reste protégé.</li>
          <li>Les <b>fichiers <code>src/</code> supprimés côté source</b> sont retirés du remix (sinon le build casse), la liste est détaillée dans la PR.</li>
          <li>Un <b>garde-fou</b> bloque la PR si un fichier critique manque : routeur, routes <code>/api/public/*</code> (bots, PayPal, factures crypto), modules serveur (auth, panier, boutique) ou <code>.lovable/project.json</code> (bascule de socle).</li>
          <li>La CI lance <b><code>bun install</code> + <code>bun run build</code></b> : si le build échoue, la PR est créée en <b>brouillon</b> pour éviter de merger un remix cassé.</li>
          <li><b>config.toml</b> est fusionné intelligemment : ajout des nouvelles sections <code>[functions.xxx]</code>, mise à jour des existantes, suppression des orphelines, <code>project_id</code> préservé. <b>v2.150.0 : aucune fonction ajoutée ou retirée.</b></li>
          <li>Les <b>fonctions Cloud supprimées</b> côté source sont retirées du remix automatiquement ; celles qui restent (tâches planifiées, serveur MCP, livraison Bitrefill/Kinguin) sont forcées au redéploiement via <code>.lovable-redeploy</code>.</li>
          <li>Les pointeurs <code>src/assets/*.asset.json</code> sont synchronisés ; les binaires propres au remix (logo, médias) restent intouchés. <code>public/sw.js</code> (cache des images) est copié.</li>
          <li><b>Branding du remix protégé</b> : <code>src/config/site-seo.ts</code> n'est <b>jamais écrasé</b> (uniquement créé s'il est absent, pour que le build passe), et la <b>hero banner</b> (image + vidéo) du remix n'est <b>jamais copiée ni remplacée</b> — plus aucun fichier <code>public/defaults/</code> n'est transféré.</li>
          <li>Inclut les correctifs des <b>v2.148.0 &amp; v2.148.1</b> : plus de plantage en webview (SDK Telegram isolé, cache Service Worker durci), bannière mise à jour instantanément chez les visiteurs (purge du cache média), cadrage identique entre photo et vidéo, et API Reseller de nouveau connectable entre boutiques.</li>
          <li><b>Les migrations SQL</b> sont désormais <b>appliquées automatiquement</b> si le secret <code>SUPABASE_DB_URL</code> est renseigné dans le repo remix. Sinon, application manuelle via Lovable Cloud (Database → Migrations) dans l'ordre listé par la PR.</li>
        </ul>

        <div className="rounded-xl border border-primary/40 bg-primary/10 p-3 space-y-1">
          <p className="text-sm font-semibold text-primary">🤖 v2.151.0 — Synchronisation automatique</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Chaque nouvelle version taguée côté source prévient <b>instantanément</b> tous les remix, qui se mettent à jour seuls :
            copie du code, build, <b>fusion automatique sur main</b> si tout est vert, <b>migrations SQL appliquées</b> (si le secret base
            existe) et <b>message Telegram</b> récapitulatif. Une vérification programmée toutes les 6 h sert de filet.
            Le fichier <code>.sync-version</code> empêche toute re-synchronisation inutile.
            <b> Seul geste restant : cliquer sur Publier dans Lovable.</b>
          </p>
        </div>

        <ol className="text-sm text-muted-foreground list-decimal list-inside space-y-1 pt-2 border-t border-border/40">
          <li>Dans le repo GitHub du <b>remix</b> : colle le 1<sup>er</sup> workflow dans <b>.github/workflows/sync-from-upstream.yml</b> et commit sur <b>main</b></li>
          <li>Dans le repo GitHub de la <b>source (PMv2)</b> : colle le 2<sup>e</sup> workflow dans <b>.github/workflows/notify-remixes.yml</b></li>
          <li>Secrets du repo <b>remix</b> (une seule fois) : <b>UPSTREAM_TOKEN</b> (obligatoire), <b>SUPABASE_DB_URL</b> (migrations auto), <b>TELEGRAM_SYNC_BOT_TOKEN</b> + <b>TELEGRAM_SYNC_CHAT_ID</b> (notification)</li>
          <li>Secrets du repo <b>source</b> (une seule fois) : <b>REMIX_DISPATCH_TOKEN</b> (PAT scope <code>repo</code>) et <b>REMIX_TARGETS</b> (liste <code>owner/repo</code>, un par ligne)</li>
          <li>Ensuite, plus aucune action : à chaque version, tu reçois un message Telegram et tu cliques <b>Publier</b> dans Lovable</li>
          <li>Si le build échoue, si la version est marquée <b>sensible</b> ou en cas de conflit : rien n'est fusionné, une PR en brouillon t'attend avec le détail</li>
        </ol>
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