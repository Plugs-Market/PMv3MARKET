# PMv3 MARKET — boutique en ligne auto-hébergée

PMv3 MARKET est une boutique en ligne complète, pilotable depuis un panneau d'administration intégré et pensée pour Telegram (mini-app, bots) comme pour le web.

## Fonctionnalités principales

- Catalogue : catégories, sous-catégories, variantes, fermes, avis clients, FAQ, blog et pages personnalisées.
- Commandes et paiements : PayPal, BTCPay, crypto (BTC, LTC, ETH, TON), portefeuille interne, codes promo, parrainage et points.
- Telegram : bot principal et de secours, mini-app, captcha, annonces, support client, groupes.
- Discord : vérification des membres, tickets, salons vocaux à la demande.
- Thèmes de vitrine, éditeur de page d'accueil, PWA installable.
- Sauvegardes chiffrées (Google Drive), tâches planifiées, journal technique.
- Sécurité : sessions hachées côté serveur, limitation des tentatives de connexion, données sensibles chiffrées (AES-256-GCM), règles d'accès (RLS) sur toute la base.

## Pile technique

- TanStack Start (React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui).
- Supabase auto-hébergé (PostgreSQL, PostgREST, Storage, pg_cron) via Docker Compose.
- Migrations SQL dans `drizzle/migrations` (ordre défini par `meta/_journal.json`).

## Installation

La boutique s'installe sur un VPS Ubuntu avec Docker. Le script d'installation :

1. clone ce dépôt ;
2. génère les secrets (`.env`, jamais versionné) ;
3. démarre la base et l'API Supabase, applique les migrations ;
4. construit et lance l'application derrière un proxy HTTPS.

Variables principales (générées par l'installation) : `SHOP_DOMAIN`, `API_DOMAIN`, `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `AES_ENCRYPTION_KEY`.

Connexion optionnelle à un panneau de licence et de gestion (PMV3 KEY) : `LICENSE_PANEL_URL`, `LICENSE_API_KEY`, `LICENSE_WEBHOOK_SECRET`. Sans ces variables, la boutique fonctionne seule.

## Développement

```bash
bun install
bunx --bun vite dev
```

Vérifications : `bunx tsc --noEmit` et `bunx vitest run`.

## Sécurité

Pour signaler une faille, lisez [SECURITY.md](SECURITY.md). Ne publiez jamais de secret dans une issue.

## Licence

Distribué sous licence [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).
Si vous modifiez ce logiciel et le mettez à disposition d'utilisateurs via un réseau, vous devez publier le code source de vos modifications sous la même licence.
