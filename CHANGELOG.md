# Changelog

Toutes les modifications notables de ce projet seront documentées ici.

Le format est basé sur [Keep a Changelog](https://keepachangelog.com/fr/1.0.0/).

---

## [2.83.4] - 2026-06-02

### Améliorations sécurité & tracking utilisateur (Panel Admin)

- **Tracking IP en temps réel** — Nouveau composant `IpTracker` qui capture l'adresse IP (IPv4/IPv6) de l'utilisateur à chaque changement de page, avec un throttle de 15 secondes pour éviter le spam.
- **Chiffrement AES-256-GCM** — Les adresses IP et les données personnelles (username, prénom, nom, langue) sont chiffrées côté serveur avant stockage en base. Seul l'admin du panel voit la valeur en clair.
- **Affichage IP dans le panel admin** — Colonnes `last_ip` et `last_ip_at` affichées sur la fiche de chaque utilisateur, à la fois dans l'onglet **Site** et l'onglet **Telegram**.

### Améliorations Telegram (Mini App & Bots)

- **Vérification HMAC-SHA256** — La fonction `track-ip` vérifie désormais l'authenticité des `initData` Telegram via HMAC-SHA256 avec les tokens des bots configurés.
- **Upsert automatique** — L'ouverture de la Mini App crée ou met à jour automatiquement l'utilisateur dans `telegram_interactions`, même s'il n'a jamais envoyé de message au bot.
- **Chiffrement des données PII Telegram** — `username`, `first_name`, `last_name` et `language_code` sont chiffrés en AES-GCM avant stockage.
- **Fallback initData** — Si `telegram_chat_id` n'est pas fourni par le client, le serveur parse `initData` pour extraire l'`user.id` via `URLSearchParams`.
- **Sources de détection IP** — Le serveur lit les headers `X-Forwarded-For`, `CF-Connecting-IP` et `X-Real-IP` pour capturer la vraie IP derrière Cloudflare/Proxy.
- **Synchronisation croisée** — L'IP d'un utilisateur Telegram est aussi mise à jour sur son compte `app_users` si `telegram_id` est lié.

### Correctifs système IP

- **Correction décryptage AES-256-GCM** — Correction d'une erreur de syntaxe (accolade manquante) dans la fonction `decryptAes` de l'edge function `admin-users` qui empêchait le décryptage des adresses IP côté serveur. Les IPs chiffrées s'affichaient désormais correctement en clair dans le panel admin.

### Tables impactées

- `app_users` — colonnes ajoutées : `last_ip` (texte chiffré), `last_ip_at` (timestamp)
- `telegram_interactions` — colonnes ajoutées : `last_ip` (texte chiffré), `last_ip_at` (timestamp)

---

## Historique antérieur

Les versions précédentes ne sont pas documentées dans ce fichier.
