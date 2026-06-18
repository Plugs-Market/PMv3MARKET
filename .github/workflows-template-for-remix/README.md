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

## 🚀 Déploiement automatique des edge functions

Un **second workflow** ([`deploy-edge-functions.yml`](./deploy-edge-functions.yml)) est copié automatiquement dans chaque remix à la première sync. Il déploie (ou crée) les edge functions Supabase à chaque push sur `main`, ce qui couvre le trou de la sync Lovable Cloud — celle-ci **ne crée pas** les NOUVELLES fonctions ajoutées par un merge GitHub, donc une nouvelle fonction comme `auth-providers-status` resterait introuvable côté remix tant qu'elle n'est pas déployée explicitement.

### Configuration unique (par remix)

Sur `github.com/<toi>/<remix>` → **Settings → Secrets and variables → Actions → Repository secrets**, ajouter :

- `SUPABASE_ACCESS_TOKEN` → généré depuis https://supabase.com/dashboard/account/tokens
- `SUPABASE_PROJECT_ID` → ref du projet Lovable Cloud (visible dans l'URL du dashboard, ou dans `.env` du projet côté Lovable sous `VITE_SUPABASE_PROJECT_ID`)

Sans ces deux secrets, le workflow échoue avec un message explicite — **aucune fonction n'est jamais "oubliée" silencieusement**.

### Comportement

- Push qui touche `supabase/functions/<fn>/**` → déploie uniquement `<fn>`.
- Push qui touche `supabase/functions/_shared/**` ou `supabase/config.toml` → redéploie **toutes** les fonctions (impact transversal).
- Déclenchement manuel possible (*Actions → Déploiement auto Edge Functions → Run workflow*) avec option `force_all` pour tout redéployer.

---

## ❓ FAQ

**Le workflow échoue avec "couldn't find remote ref"** → le tag n'existe pas côté source. Vérifier sur `github.com/<source>/tags`.

**La PR contient des changements de branding** → ajouter le fichier dans `PROTECTED_PATHS` du workflow et relancer.

**"Resource not accessible by integration"** → permissions Actions pas activées (étape 2).

**Les migrations SQL ne se rejouent pas après merge** → Lovable Cloud rejoue automatiquement les fichiers `supabase/migrations/*.sql`. Si problème, vérifier les logs Cloud du remix.

**Une nouvelle edge function ne répond pas après merge** → vérifier dans l'onglet Actions du remix que `deploy-edge-functions.yml` s'est bien exécuté. Sinon : secrets manquants (voir section ci-dessus).

