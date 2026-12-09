# Serveur PMv3 MARKET — consignes pour Claude Code

Ce fichier est installé dans /opt/pmv2-server par le script d'installation (source :
scripts/vps-tools/CLAUDE.md du dépôt de la boutique). Il est remplacé à chaque mise à jour :
les notes propres à ce serveur vont dans /opt/pmv2-server/CLAUDE.local.md.

Réponds dans la langue de l'utilisateur (français par défaut). L'utilisateur administre
souvent depuis un téléphone : réponses courtes, une commande à la fois, résultat vérifié.

## Architecture

- `/opt/pmv2-server` : déploiement Docker Compose (projet `pmv2-server`).
  - `db` : PostgreSQL de Supabase ; `auth`, `rest` (PostgREST), `storage`, `imgproxy`.
  - `kong` : passerelle de l'API (clés `anon` / `service_role`, `kong/kong.yml`).
  - `pmv2-app` : la boutique (TanStack Start, construite depuis `app-source`).
  - `caddy` : HTTPS ; `caddy/Caddyfile` (boutique et API), `caddy/sites/*.caddy` (sites en plus).
- `/opt/pmv2-server/app-source` : clone Git du code de la boutique. Ne pas y modifier de
  fichier à la main : la prochaine mise à jour (`git pull --ff-only`) échouerait ou l'écraserait.
  Les évolutions du code passent par le dépôt d'origine.
- `/root/pmv2-install.sh` : script d'installation (idempotent, peut contenir des secrets).
- `/opt/pmv2-server/backups` : sauvegardes (`pmv3-*.dump` quotidiennes, dossiers datés des mises à jour).
- Licence et pilotage à distance : panel PMV3 KEY (https://licence.pmv2.app), via le pont signé.

## Commandes

Toujours préférer la commande `pmv3` (installée dans /usr/local/bin) :

| Besoin | Commande |
| --- | --- |
| État rapide | `pmv3 status` |
| Diagnostic complet | `pmv3 doctor` |
| Journaux | `pmv3 logs pmv2-app` (ou db, kong, auth, rest, storage, caddy) |
| Sauvegarde de la base | `pmv3 backup` (dans /opt/pmv2-server/backups) |
| Nettoyer les anciennes sauvegardes | `pmv3 prune` (automatique chaque nuit ; garde 7 quotidiennes et 3 copies de mise à jour) |
| Mise à jour vers une version du kit | `pmv3 update 4.150.0` (version donnée par le panel ; sauvegarde complète, retour automatique en arrière si échec) |
| Réparation (relance de l'installation) | `pmv3 reinstall` (sauvegarde d'abord, puis diagnostic) |
| Vérification sans modification | `pmv3 verify` |
| Vérification / sauvegarde / mise à jour lancées depuis le panel | boutons du panel → systemd `pmv3-doctor.path` / `pmv3-backup.path` / `pmv3-update.path` / `pmv3-restart.path` → `pmv3 doctor-report` / `backup-report` / `update-report` / `restart-report` → `run/pmv3/<tâche>.json` (la mise à jour relit seulement une version x.y.z dans `run/pmv3/update.version`) |
| Redémarrer un service | `pmv3 restart <service>` |

Docker : `cd /opt/pmv2-server && docker compose ps | logs --tail 100 <service> | restart <service>`.
Base de données (sans afficher le mot de passe, lu dans le conteneur) :
`docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U supabase_admin -d postgres -c "select 1"'`

## Règles de sécurité (impératives)

1. **Ne jamais afficher un secret.** Ne pas lire ni afficher `.env`, `credentials.txt`,
   `secrets/`, `/root/pmv2-install.env`, `/root/pmv2-install.sh` (ce dernier peut contenir
   les secrets de l'installation). Pour utiliser une valeur, la lire dans un sous-processus
   qui ne l'imprime pas (ex. `grep '^ANON_KEY=' .env | cut -d= -f2-` passé directement à
   `curl`), ou n'en afficher que le nom, la longueur ou une empreinte courte.
2. **Ne jamais changer un secret** (mots de passe, JWT_SECRET, clés AES, jetons) sans demande
   explicite : toute la boutique et les données chiffrées en dépendent.
3. **Jamais de jeton dans Git** : pas dans la configuration, une adresse distante ni un commit.
   Le jeton GitHub éventuel reste dans `secrets/github_token`, lu par `secrets/git-credential-pmv2`.
4. **Avant toute suppression** (fichier, volume, table, ligne) : regarder ce qui sera supprimé,
   faire `pmv3 backup` pour la base, et demander confirmation. Jamais `docker compose down -v`,
   jamais de suppression de `pgdata/`, `storage/` ou `backups/`.
5. SSH : ne pas affaiblir la configuration (connexion par clé, pas de mot de passe root).
6. Après chaque intervention : vérifier (`pmv3 doctor`) et rapporter le résultat réel.

## Pièges connus

- **Page blanche ou 401 intermittents sur l'API** : un upstream Caddy au nom générique
  (`reverse_proxy kong:8000`) peut viser le conteneur d'un autre projet sur un réseau Docker
  partagé ; Docker alterne alors entre les deux. Utiliser le nom unique du conteneur
  (`pmv2-server-kong-1:8000`). `pmv3 doctor` le détecte.
- Page blanche avec HTTP 200 : erreur JavaScript côté navigateur. Vérifier que les fichiers
  `/assets/*.js` répondent 200, puis les appels à l'API avec la clé publique (`pmv3 doctor`).
- Après une réinstallation, `kong` et `pmv2-app` redémarrent : attendre « healthy » avant de conclure.
- Le schéma de la base est géré par le kit (migrations dans `app-source/drizzle`) : ne pas
  créer ou supprimer de tables à la main, utiliser la carte « Schéma » du panel PMV3 KEY.

## Diagnostic type

1. `pmv3 doctor` — repère le service ou l'adresse en échec.
2. `pmv3 logs <service>` — lit l'erreur exacte.
3. Corrige la cause (configuration, redémarrage, mise à jour), jamais en contournant une sécurité.
4. `pmv3 doctor` à nouveau, puis explique simplement ce qui a été fait.
