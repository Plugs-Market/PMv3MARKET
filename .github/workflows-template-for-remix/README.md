# 🤖 Workflow GitHub Actions — Sync automatique cross-remix

Ce dossier contient un **template** de workflow à copier dans chaque remix de Plugs Market v2 pour automatiser la synchronisation depuis ce repo source.

> ⚠️ Ce dossier `.github/workflows-template-for-remix/` ne s'exécute **PAS** dans le projet source.
> Seul `.github/workflows/` est lu par GitHub Actions.

---

## 📦 Installation dans un remix (100 % via web GitHub)

### Étape 1 — Vérifier que le remix est connecté à GitHub
Sur Lovable, ouvrir le remix → **Plus (+) → GitHub → Connect project** (s'il ne l'est pas déjà).

### Étape 2 — Activer les permissions Actions
Sur `github.com/<toi>/<remix>` → **Settings → Actions → General** :
- ✅ **Workflow permissions** : cocher *"Read and write permissions"*
- ✅ Cocher *"Allow GitHub Actions to create and approve pull requests"*
- Cliquer **Save**

### Étape 3 — Créer le fichier workflow dans le remix
Sur `github.com/<toi>/<remix>` :
1. Cliquer **Add file → Create new file**
2. Nom du fichier : `.github/workflows/sync-from-upstream.yml`
3. Coller le contenu de [`sync-from-upstream.yml`](./sync-from-upstream.yml)
4. ✅ L'URL source est **déjà configurée** dans le template :
   ```yaml
   UPSTREAM_REPO: "https://github.com/Plugs-Market/plugsmarketv2.git"
   ```
   Si ce remix pointe vers un autre source, modifier cette ligne.
5. Si tu as des fichiers protégés supplémentaires propres à ce remix, les ajouter dans `PROTECTED_PATHS`.
6. **Commit directly to the main branch**.

### Étape 4 — Tester
Sur `github.com/<toi>/<remix>` :
1. Onglet **Actions** → choisir *"🔄 Sync from Plugs Market v2 (upstream)"*
2. Cliquer **Run workflow**
3. Saisir un tag existant côté source (ex. `v2.92.1`)
4. Cliquer **Run workflow**

Au bout de ~30 s, une **Pull Request** apparaît dans l'onglet *Pull requests* du remix.

### Étape 5 — Reviewer et merger
- Ouvrir la PR → onglet *Files changed* → vérifier que les fichiers protégés (branding, `products.ts`, etc.) **ne sont pas** modifiés.
- Si OK → **Merge pull request**.
- Lovable Cloud du remix détecte le push et rebuild automatiquement.
- Appliquer ensuite la checklist post-merge (secrets, buckets) listée dans la PR.

---

## 🔁 Workflow récurrent (à chaque nouvelle version du source)

1. Côté **source** (ce projet) : créer le tag de la nouvelle version juste après le commit Lovable correspondant (via GitHub Releases ou `git tag` local + `git push --tags`).
2. Côté **chaque remix** : *Actions → Run workflow → saisir le tag*.
3. Reviewer et merger la PR.

C'est tout — pas besoin de machine locale, pas besoin de cloner quoi que ce soit.

---

## 🛡️ Sécurité

- Le workflow utilise `GITHUB_TOKEN` (auto-fourni, scope limité au repo remix).
- Aucun secret n'est exposé.
- Les fichiers protégés sont restaurés **systématiquement** après cherry-pick, même sans conflit.
- En cas de conflit non-résoluble, la PR n'est pas créée (échec propre du workflow).

---

## 🚀 Edge functions — réalité Lovable Cloud vs backend externe

Ce dossier contient un workflow `deploy-edge-functions.yml` copié automatiquement dans chaque remix. Son comportement dépend du type de backend :

### 🔴 Lovable Cloud (cas par défaut)

Les projets créés sur Lovable Cloud **ne peuvent pas obtenir les tokens Supabase** (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`). Ce workflow est donc **skipped** gracieusement sur Lovable Cloud : il ne casse rien, ne consomme pas de minute de build, et n'affiche pas d'erreur.

Pour déployer les edge functions sur Lovable Cloud, il faut **déclencher un déploiement via Lovable** (par exemple en demandant à l'IA de déployer, ou en faisant un commit via l'éditeur Lovable) — ce n'est pas faisable automatiquement depuis GitHub Actions.

### 🟢 Backend Supabase connecté manuellement (optionnel)

Si un remix a été migré vers un projet Supabase connecté manuellement, le workflow devient actif. Il faut ajouter deux secrets dans le repo remix :

- `SUPABASE_ACCESS_TOKEN` → généré depuis https://supabase.com/dashboard/account/tokens
- `SUPABASE_PROJECT_ID` → ref du projet Supabase

### Comportement quand il est actif

- Push qui touche `supabase/functions/<fn>/**` → déploie uniquement `<fn>`.
- Push qui touche `supabase/functions/_shared/**` ou `supabase/config.toml` → redéploie **toutes** les fonctions (impact transversal).
- Déclenchement manuel possible (*Actions → Déploiement auto Edge Functions → Run workflow*) avec option `force_all` pour tout redéployer.

---

## ❓ FAQ

**Le workflow échoue avec "couldn't find remote ref"** → le tag n'existe pas côté source. Vérifier sur `github.com/<source>/tags`.

**La PR contient des changements de branding** → ajouter le fichier dans `PROTECTED_PATHS` du workflow et relancer.

**"Resource not accessible by integration"** → permissions Actions pas activées (étape 2).

**Les migrations SQL ne se rejouent pas après merge** → Lovable Cloud rejoue automatiquement les fichiers `supabase/migrations/*.sql`. Si problème, vérifier les logs Cloud du remix.

**Une nouvelle edge function ne répond pas après merge** → sur Lovable Cloud, la sync GitHub ne déploie pas les edge functions. Demander à l'IA de les déployer via l'outil interne, ou — si le remix utilise un backend Supabase externe — vérifier que les secrets `SUPABASE_ACCESS_TOKEN` et `SUPABASE_PROJECT_ID` sont bien configurés et relancer le workflow.

