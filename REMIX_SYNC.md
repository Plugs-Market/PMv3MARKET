# 🔄 Guide de synchronisation cross-remix

Ce projet (**Plugs Market v2**) sert de **source** pour plusieurs remix dans le workspace.
Ce fichier décrit **comment** un remix doit absorber les mises à jour, et **quoi** copier ou ignorer.

---

## 📋 Méthode rapide (à coller dans le chat du remix cible)

```
@Plugs Market v2

Synchronise mon projet avec les dernières mises à jour de Plugs Market v2.
1. Lis src/data/changelogs.ts des deux côtés.
2. Identifie les entrées plus récentes que ma version actuelle.
3. Pour CHAQUE entrée, applique selon son `scope` :
   - "safe-remix"       → copie tous les files.created/modified, supprime files.deleted, rejoue les migrations SQL
   - "requires-config"  → idem, PUIS liste-moi les secrets/config à mettre à jour manuellement
   - "breaking"         → STOP, demande-moi confirmation avant d'appliquer
   - "source-only"      → IGNORE, ne copie rien
4. Respecte la liste des fichiers PROTÉGÉS ci-dessous (jamais à écraser).
5. Rejoue les migrations SQL listées dans files.created (supabase/migrations/*).
6. Mets à jour src/data/changelogs.ts du remix pour refléter la nouvelle version.
```

---

## 🚫 Fichiers PROTÉGÉS (ne jamais écraser depuis le source)

Ces fichiers contiennent le branding ou les données propres au remix :

- `src/data/products.ts` — catalogue de démo / produits spécifiques
- `src/index.css` *(uniquement la palette `--primary`, `--accent`, gradients du remix)*
- `tailwind.config.ts` *(si la palette diffère)*
- `index.html` *(title, meta description, favicon)*
- `public/` (logos, favicons, OG images, robots.txt, placeholders)
- `src/assets/` (images de branding)
- `supabase/config.toml` *(project_id différent — auto-géré par Lovable Cloud)*

## 🔒 Fichiers auto-générés (ne JAMAIS copier)

- `src/integrations/supabase/client.ts`
- `src/integrations/supabase/types.ts`
- `.env`

Ces fichiers sont régénérés automatiquement par Lovable Cloud sur le remix.

## ✅ Toujours safe à copier

- `src/components/**` (sauf composants liés au branding listés au-dessus)
- `src/hooks/**`
- `src/pages/**`
- `src/lib/**`
- `supabase/functions/**` (edge functions — redéploiement automatique)
- `supabase/migrations/**` (rejouer dans l'ordre via `supabase--migration`)

---

## 🏷️ Sémantique du champ `scope`

| Scope             | Signification                                                                 | Action remix                                  |
|-------------------|-------------------------------------------------------------------------------|-----------------------------------------------|
| `safe-remix`      | Sécurité, refacto, UI générique, fix de bug — sans impact config              | Application automatique                       |
| `requires-config` | Nouvelle feature qui demande un secret, un token, ou une config admin         | Application + checklist post-déploiement      |
| `breaking`        | Schéma DB non rétro-compatible, suppression d'API publique, gros refacto      | Confirmation explicite avant application      |
| `source-only`     | Spécifique à Plugs Market v2 (branding, produits, contenu métier)             | **Ignorer** — ne pas migrer                   |

Si le champ `scope` est absent → considérer comme `safe-remix` par défaut.

---

## 🔢 Versionnage (semver)

- **patch** (`2.71.2 → 2.71.3`) : fix de bug ou sécurité — toujours `safe-remix`
- **minor** (`2.71.2 → 2.72.0`) : nouvelle feature — souvent `requires-config`
- **major** (`2.x → 3.0.0`) : breaking change — toujours `breaking`

---

## ⚙️ Secrets et config par remix (checklist manuelle)

Après une sync `requires-config`, vérifier que ces secrets existent côté remix :

- `TELEGRAM_BOT_TOKEN` — token du bot Telegram du remix
- `TENOR_API_KEY` — clé Tenor pour les GIFs (partageable)
- `LOVABLE_API_KEY` — auto-fourni si Lovable AI utilisé
- Clés BTCPay / ETH / LTC wallets — propres à chaque remix
- Webhooks plugins — URLs propres à chaque remix

Et ces configs admin (panel) :
- Compte admin principal du remix
- Message de bienvenue Telegram
- Méthodes de livraison, coupons, FAQ
- Thème (couleurs, logo)

---

## 📦 Ordre d'application d'un batch de versions

Lors d'une sync multi-versions (ex: remix à v2.65 → source à v2.71.2), appliquer **dans l'ordre chronologique** (du plus ancien au plus récent), une version à la fois :

1. Exécuter les migrations SQL de la version N
2. Copier les fichiers frontend de la version N
3. Vérifier que le build passe
4. Passer à la version N+1

Cela évite les conflits SQL (table créée puis modifiée en deux versions séparées).
