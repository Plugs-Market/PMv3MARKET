update public.blog_posts set content = $BODY$Vous venez de passer sur la version **2.154.0** de PMv2. Depuis la 2.147.0, il n’y a pas eu de grande refonte visible : ces mises à jour ont surtout servi à **réparer, alléger et fiabiliser** ce que vous utilisez tous les jours. Voici ce que ça change concrètement pour vous, bloc par bloc, sans jargon.


**__1. La bannière d’accueil se comporte enfin correctement__**

- Quand la boutique change son image ou sa vidéo d’accueil, vous voyez **immédiatement la nouvelle**. Avant, l’ancienne pouvait rester affichée plusieurs heures, parfois plusieurs jours.
- L’ancien visuel est effacé automatiquement de la mémoire de votre téléphone : plus de vieille bannière « collée » au retour sur le site.
- La photo et la vidéo s’affichent désormais **avec le même cadrage** : l’image n’est plus rognée ni zoomée.
- Et surtout : chaque boutique garde **sa propre bannière**. Une boutique ne peut plus afficher par erreur le visuel d’une autre.


**__2. Fin des écrans figés et des plantages__**

Sur certains téléphones et dans certaines applications intégrées, la boutique pouvait ralentir, se figer ou afficher une page blanche.

- La partie du site réservée à Telegram ne se charge plus **que si vous venez réellement de Telegram**. Ailleurs, elle ne gêne plus rien.
- Le site ne vous sert plus une ancienne version stockée en mémoire après une mise à jour.
- Si un incident survient malgré tout, vous voyez un écran lisible avec **« Réessayer »** et **« Accueil »** au lieu d’une erreur brute.


**__3. Une boutique plus rapide et plus légère en données__**

- Le panel d’administration et les thèmes alternatifs ne sont plus téléchargés par les visiteurs : ils ne servent qu’à l’équipe.
- Les scripts d’arrière-plan ne bloquent plus l’affichage de la page.
- Les photos de profil Telegram (tchat, avis, classement de parrainage) sont maintenant affichées **en direct depuis Telegram** au lieu d’être recopiées. Résultat : moins de données consommées, et un avatar toujours à jour quand vous le changez sur Telegram.


**__4. Le tchat de groupe réparé__**

- Répondre, modifier et supprimer un message **fonctionnent de nouveau**, sur mobile comme sur ordinateur.
- Quand une photo ou une vidéo est supprimée du tchat, le fichier est **réellement effacé**, et plus seulement le message. Plus aucun média supprimé ne reste accessible par lien direct.


**__5. Commandes, tickets et cadeaux : les petits pièges corrigés__**

- Vous ne pouvez plus ouvrir un ticket sur une **commande annulée** — vous pouvez toujours consulter celui qui existait déjà.
- Quand la boutique modifie le prix d’un produit, **votre cadeau associé est conservé** : il n’est plus supprimé par erreur.
- Le panier propose un **mode d’envoi par groupe** quand vos produits viennent de menus différents.


**__6. Navigation : on ne perd plus sa place__**

Quand vous ouvrez une commande, un ticket ou une fiche produit depuis une liste, puis revenez en arrière, vous retombez **exactement à l’endroit où vous étiez**. Fini le retour brutal en haut de la liste après un long défilement.


**__7. Visibilité sur le web pilotée par la boutique__**

La boutique dispose désormais d’un outil complet pour gérer son référencement : titre, description, image d’aperçu lors d’un partage de lien, plan du site.

Elle peut aussi activer un **mode discret** qui rend la boutique invisible des moteurs de recherche et des robots d’intelligence artificielle. Important : ce mode **ne bloque aucune fonctionnalité** — commandes, paiements, bots et support continuent de fonctionner normalement.


**__8. Des mises à jour livrées automatiquement__**

En coulisses, la diffusion des nouvelles versions vers les boutiques partenaires est devenue **entièrement automatique**. Pour vous, cela signifie une seule chose, mais elle compte : les corrections arrivent **plus vite et sans oubli**, sur toutes les boutiques en même temps.


**__En résumé__**

Cette série de mises à jour ne change pas l’allure du site — c’est voulu. Ce que vous devez ressentir : **moins de bugs, moins d’attente, moins de données consommées, et une boutique qui affiche toujours le bon contenu, le bon visuel et au bon endroit.**

Merci de votre confiance — et bonne visite.
$BODY$, updated_at = now() where slug = 'pmv2-new-update-2-154-0';