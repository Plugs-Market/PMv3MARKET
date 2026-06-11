import { useState } from "react";
import { ArrowLeft, Copy, Check, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const WORKFLOW_YAML = `name: 🔄 Sync from Plugs Market v2 (upstream)

# ⚠️ CE FICHIER EST UN TEMPLATE
# À copier dans CHAQUE remix sous .github/workflows/sync-from-upstream.yml
# Ne sert à RIEN dans le projet source lui-même.
#
# 📦 Prérequis côté remix :
#   1. Le remix doit être connecté à GitHub (Lovable → Plus → GitHub → Connect)
#   2. Ajouter un secret UPSTREAM_TOKEN dans le repo remix : token GitHub classic avec scope "repo"
#      Le token doit avoir accès au repo SOURCE privé ET au repo REMIX.
#   3. Adapter la variable UPSTREAM_REPO ci-dessous au repo source
#
# 🚀 Utilisation :
#   GitHub repo du remix → onglet "Actions" → "Sync from Plugs Market v2" → "Run workflow"
#   → saisir le tag (ex: v2.93.0) ou la plage (ex: v2.93.0^..v2.94.0)
#   → une Pull Request est créée automatiquement, à reviewer puis merger.

on:
  workflow_dispatch:
    inputs:
      ref:
        description: "Tag ou plage à cherry-pick (ex: v2.93.0  ou  v2.93.0^..v2.94.0)"
        required: true
        default: "v2.93.0"
      strategy:
        description: "Stratégie en cas de conflit sur fichiers protégés"
        required: true
        default: "keep-ours"
        type: choice
        options:
          - keep-ours      # garde la version du remix (recommandé)
          - keep-theirs    # prend la version du source (à éviter sauf cas spécial)

env:
  # ✅ URL du repo source Plugs Market v2
  UPSTREAM_REPO: "https://github.com/Plugs-Market/plugsmarketv2.git"
  UPSTREAM_BRANCH: "main"

  # Fichiers PROTÉGÉS du remix (branding, contenu propre)
  # On les restaure automatiquement après le cherry-pick.
  PROTECTED_PATHS: |
    src/data/products.ts
    src/index.css
    tailwind.config.ts
    index.html
    public/
    src/assets/
    supabase/config.toml
    src/integrations/supabase/client.ts
    src/integrations/supabase/types.ts
    .env

jobs:
  sync:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: write

    steps:
      - name: Checkout remix (avec historique complet)
        uses: actions/checkout@v4
        with:
          fetch-depth: 0
          token: \${{ secrets.GITHUB_TOKEN }}
          persist-credentials: false

      - name: Config Git
        run: |
          git config user.name "lovable-sync-bot"
          git config user.email "lovable-sync-bot@users.noreply.github.com"

      - name: Ajouter upstream et fetcher les tags
        env:
          UPSTREAM_TOKEN: \${{ secrets.UPSTREAM_TOKEN }}
        run: |
          if [ -z "$UPSTREAM_TOKEN" ]; then
            echo "❌ Secret UPSTREAM_TOKEN introuvable ou vide."
            echo "Ajoute-le dans le repo REMIX : Settings → Secrets and variables → Actions → Repository secrets."
            exit 1
          fi

          REPO_PATH=$(echo "$UPSTREAM_REPO" | sed -E 's#https://github.com/##; s#\\.git$##')
          echo "🔎 Vérification accès token sur $REPO_PATH"
          HTTP_STATUS=$(curl -sS -o /tmp/upstream.json -w "%{http_code}" \\
            -H "Authorization: Bearer $UPSTREAM_TOKEN" \\
            -H "Accept: application/vnd.github+json" \\
            "https://api.github.com/repos/$REPO_PATH")

          if [ "$HTTP_STATUS" != "200" ]; then
            echo "❌ Le token ne peut pas accéder au repo source $REPO_PATH (HTTP $HTTP_STATUS)."
            echo "Vérifie : token classic avec scope repo, ajouté au repo REMIX, accès au repo SOURCE, SSO org autorisé si demandé."
            cat /tmp/upstream.json
            exit 1
          fi

          git remote add upstream "$UPSTREAM_REPO" || git remote set-url upstream "$UPSTREAM_REPO"
          BASIC_AUTH=$(printf "x-access-token:%s" "$UPSTREAM_TOKEN" | base64 -w 0)
          git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $BASIC_AUTH" \\
            fetch upstream "$UPSTREAM_BRANCH" --tags --force

      - name: Créer branche de sync
        id: branch
        run: |
          BRANCH="sync/upstream-\${{ github.event.inputs.ref }}-$(date +%Y%m%d-%H%M%S)"
          BRANCH=$(echo "$BRANCH" | tr '^.' '--')
          git checkout -b "$BRANCH"
          echo "branch=$BRANCH" >> $GITHUB_OUTPUT

      - name: Cherry-pick \${{ github.event.inputs.ref }}
        id: pick
        continue-on-error: true
        run: |
          set -e
          REF="\${{ github.event.inputs.ref }}"
          echo "Cherry-pick de : $REF"
          git cherry-pick -x --strategy=recursive -X theirs "$REF" || {
            echo "⚠️ Conflit détecté — restauration des fichiers protégés."
            echo "had_conflict=true" >> $GITHUB_OUTPUT
          }

      - name: Restaurer fichiers PROTÉGÉS (version du remix)
        if: always()
        run: |
          # Restaure systématiquement les fichiers branding/contenu du remix,
          # même si le cherry-pick s'est passé sans conflit.
          while IFS= read -r path; do
            [ -z "$path" ] && continue
            if [ -e "$path" ] || git cat-file -e HEAD:"$path" 2>/dev/null; then
              echo "↩️  Restauration : $path"
              git checkout HEAD -- "$path" 2>/dev/null || true
            fi
          done <<< "$PROTECTED_PATHS"

          # Si un cherry-pick était en cours, on le finalise
          if [ -d ".git/sequencer" ] || [ -f ".git/CHERRY_PICK_HEAD" ]; then
            git add -A
            # S'il reste des conflits non protégés, on échoue proprement
            if git diff --check 2>&1 | grep -q "conflict"; then
              echo "❌ Conflits restants sur fichiers non-protégés — résolution manuelle requise."
              git cherry-pick --abort || true
              exit 1
            fi
            git -c core.editor=true cherry-pick --continue || git commit --allow-empty -m "sync: \${{ github.event.inputs.ref }} (protected files preserved)"
          fi

      - name: Push branche
        env:
          UPSTREAM_TOKEN: \${{ secrets.UPSTREAM_TOKEN }}
        run: |
          if [ -z "$UPSTREAM_TOKEN" ]; then
            echo "❌ Secret UPSTREAM_TOKEN introuvable ou vide."
            exit 1
          fi
          git remote set-url origin "https://x-access-token:\${UPSTREAM_TOKEN}@github.com/\${GITHUB_REPOSITORY}.git"
          git push origin "\${{ steps.branch.outputs.branch }}"

      - name: Créer Pull Request
        env:
          GH_TOKEN: \${{ secrets.UPSTREAM_TOKEN }}
        run: |
          if [ -z "$GH_TOKEN" ]; then
            echo "❌ Secret UPSTREAM_TOKEN introuvable ou vide."
            exit 1
          fi

          cat > /tmp/pr-body.md <<'EOF'
          Sync automatique depuis Plugs Market v2 — \${{ github.event.inputs.ref }}.

          ### ✅ Checklist post-merge
          - [ ] Vérifier que le build passe (Lovable Cloud auto-build)
          - [ ] Appliquer les secrets listés dans le bloc DÉPLOIEMENT REQUIS de src/data/changelogs.ts
          - [ ] Créer les buckets storage manquants si nécessaire
          - [ ] Vérifier que les migrations SQL ont bien été rejouées
          - [ ] Tester les nouvelles features dans le preview

          ### 🚫 Fichiers protégés restaurés automatiquement
          \${{ env.PROTECTED_PATHS }}

          Si conflits restants, résoudre manuellement puis merger.
          EOF

          gh pr create \\
            --repo "$GITHUB_REPOSITORY" \\
            --title "🔄 Sync upstream \${{ github.event.inputs.ref }}" \\
            --body-file /tmp/pr-body.md \\
            --base "$UPSTREAM_BRANCH" \\
            --head "\${{ steps.branch.outputs.branch }}"`;

interface AdminSyncTemplateProps {
  onBack: () => void;
}

const AdminSyncTemplate = ({ onBack }: AdminSyncTemplateProps) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(WORKFLOW_YAML);
      setCopied(true);
      toast.success("Code copié ! Colle-le dans ton remix GitHub.", {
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
          Ce code permet à chaque remix de se synchroniser automatiquement avec Plugs Market v2.
        </p>
        <ol className="text-sm text-muted-foreground list-decimal list-inside space-y-1">
          <li>Active les permissions Actions dans ton remix (Settings → Actions → General)</li>
          <li>Copie le code ci-dessous</li>
          <li>Dans ton remix GitHub : <b>Add file → Create new file</b></li>
          <li>Nom : <code className="bg-primary/10 px-1 rounded">.github/workflows/sync-from-upstream.yml</code></li>
          <li>Colle le code → Commit</li>
          <li>Teste via Actions → Run workflow</li>
        </ol>
      </div>

      <Button
        onClick={handleCopy}
        className="w-full mb-3 gap-2 font-semibold"
        size="lg"
        variant={copied ? "secondary" : "default"}
      >
        {copied ? <Check size={20} /> : <Copy size={20} />}
        {copied ? "Copié !" : "📋 Copier le code complet"}
      </Button>

      <div className="relative">
        <pre className="glass-card rounded-xl p-4 overflow-x-auto text-xs leading-relaxed max-h-[60vh] overflow-y-auto custom-scrollbar whitespace-pre">
          <code className="text-foreground/90">{WORKFLOW_YAML}</code>
        </pre>
      </div>
    </div>
  );
};

export default AdminSyncTemplate;