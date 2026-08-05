# Proxy de marque pour l'API revendeur

But : exposer l'API revendeur sur **votre propre domaine** au lieu de l'URL technique du backend.

```
https://<votre-domaine>/api/reseller                     → Edge Function reseller-api
https://<votre-domaine>/api/reseller/tracking-callback   → Edge Function reseller-tracking-callback
```

> À savoir : masquer l'URL est un gain de **branding et de filtrage centralisé**, pas une protection
> en soi. La vraie sécurité reste côté API : clés `rsk_live_` hashées (SHA-256), rate-limiting,
> allowlist d'IP, validation anti-SSRF des URLs de rappel.

## Mise en place (Cloudflare, ~5 min)

1. Le domaine doit être géré par Cloudflare (DNS proxifié, nuage orange).
2. Cloudflare Dashboard → **Workers & Pages** → *Create* → *Worker*.
3. Collez le contenu de `cloudflare/reseller-api-proxy.js`.
4. Onglet **Settings → Variables** du Worker, ajoutez :
   - `SUPABASE_FUNCTIONS_URL` = `https://<ref-projet>.supabase.co/functions/v1`
   - `SUPABASE_ANON_KEY` = la clé publiable (anon) du projet (visible dans `.env`)
5. Onglet **Settings → Domains & Routes** → *Add route* :
   - `votre-domaine.fr/api/reseller*`
6. Déployez, puis testez :

```bash
curl -X POST https://votre-domaine.fr/api/reseller \
  -H "x-reseller-key: rsk_live_xxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"action":"ping"}'
```

Une réponse `{"success":true,...}` confirme que le proxy fonctionne.

## Côté application

- Le panneau **Admin → Boutique → API Reseller** affiche automatiquement l'URL de marque
  dès que le site est consulté depuis un domaine personnalisé.
- Les boutiques partenaires renseignent cette URL de marque comme `base_url` de leur source
  revendeur : le reste du flux (catalogue, ventes, suivi, paiement) est inchangé.
- Le serveur MCP d'administration n'utilise pas ce Worker : son endpoint direct OAuth 2.1
  est affiché séparément dans **Admin → Outils → Serveur MCP**.

## Rollback

Supprimez la route du Worker : les partenaires doivent alors repasser sur l'URL directe.
Gardez donc toujours l'URL directe communiquée en secours.
