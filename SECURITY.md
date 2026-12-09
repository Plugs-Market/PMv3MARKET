# Politique de sécurité

## Signaler une faille

Merci de **ne pas ouvrir d'issue publique** pour une faille de sécurité.

Utilisez le signalement privé de GitHub : onglet **Security** du dépôt, puis **Report a vulnerability**.

Indiquez :
- la version ou le commit concerné ;
- les étapes pour reproduire le problème ;
- l'impact estimé.

Nous accusons réception dès que possible et vous tenons informé de la correction. Merci de laisser le temps de publier un correctif avant toute divulgation.

## Périmètre

- Le code de ce dépôt (application, migrations SQL, scripts).
- Hors périmètre : les instances hébergées par des tiers et leur configuration, les attaques par déni de service, l'ingénierie sociale.

## Bonnes pratiques pour les administrateurs

- Ne versionnez jamais le fichier `.env`.
- Gardez la clé `SERVICE_ROLE_KEY` et `AES_ENCRYPTION_KEY` strictement côté serveur.
- Mettez à jour régulièrement votre installation.
