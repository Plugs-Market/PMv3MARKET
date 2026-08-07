// Liste de secours des outils MCP privés (le endpoint /.mcp/list-tools est protégé par OAuth 2.1).
// Généré depuis .lovable/mcp/manifest.json.
export const FALLBACK_TOOLS = [
  {
    "name": "api_guide",
    "title": "Mode d'emploi de l'API MCP",
    "description": "À APPELER EN PREMIER. Renvoie le schéma complet de l'API MCP de la boutique : liste des outils par catégorie, niveaux d'accès (public / OAuth utilisateur / OAuth admin), recettes pas-à-pas (modifier une image produit, créer un produit, changer les tarifs, créditer un utilisateur, piloter le panel admin) et règles d'erreur. Aucun paramètre requis."
  },
  {
    "name": "search_products",
    "title": "Rechercher des produits",
    "description": "Recherche dans le catalogue public avec les mêmes filtres que la boutique : mot-clé, menu (catégorie), sous-menu, type de produit, Best-Seller, fourchette de prix et date de création. Tri par ordre d'affichage de la boutique (défaut), date de création, nom ou prix. Chaque produit renvoie sa date de création (`created_at`)."
  },
  {
    "name": "get_product",
    "title": "Détail d'un produit",
    "description": "Renvoie le détail public d'un produit : description, prix, déclinaisons, médias et catégories."
  },
  {
    "name": "list_categories",
    "title": "Lister les catégories",
    "description": "Liste les menus (catégories) et sous-catégories publics de la boutique."
  },
  {
    "name": "list_reviews",
    "title": "Lister les avis publiés",
    "description": "Renvoie les derniers avis clients approuvés et publiés sur la boutique."
  },
  {
    "name": "list_blog_posts",
    "title": "Lister les articles de blog",
    "description": "Liste les articles de blog publiés (titre, slug, extrait, date), avec filtre optionnel par catégorie."
  },
  {
    "name": "get_blog_post",
    "title": "Lire un article de blog",
    "description": "Renvoie le contenu complet d'un article de blog publié à partir de son slug."
  },
  {
    "name": "list_faq",
    "title": "Lister la FAQ",
    "description": "Renvoie les questions/réponses publiques de la FAQ de la boutique."
  },
  {
    "name": "admin_list_products",
    "title": "Admin — lister et filtrer les produits",
    "description": "Liste les produits de la boutique (y compris inactifs) avec les mêmes filtres que le panel admin : mot-clé, menu (catégorie), sous-menu, type, état actif, Best-Seller, fourchette de prix et date de création. Tri possible par date de création (par défaut du plus récent au plus ancien), nom, prix ou ordre d'affichage. Chaque produit renvoie son `created_at`, utile pour identifier les derniers produits ajoutés."
  },
  {
    "name": "admin_get_product",
    "title": "Admin — détail d'un produit",
    "description": "Renvoie le détail complet d'un produit (prix, description, état, déclinaisons). Réservé aux comptes autorisés via OAuth 2.1."
  },
  {
    "name": "admin_update_product",
    "title": "Admin — modifier un produit",
    "description": "Modifie un produit de la boutique (nom, description, prix, activation, Best-Seller). Réservé aux comptes autorisés via OAuth 2.1."
  },
  {
    "name": "admin_set_variant_price",
    "title": "Admin — modifier le prix d'une déclinaison",
    "description": "Modifie le prix (et éventuellement le prix promo) d'une déclinaison de produit identifiée par son libellé. Réservé aux comptes autorisés via OAuth 2.1."
  },
  {
    "name": "admin_list_functions",
    "title": "Admin — lister les modules du panel",
    "description": "Liste les fonctions du panel administrateur utilisables avec admin_call (boutique, utilisateurs, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, tickets…)."
  },
  {
    "name": "admin_call",
    "title": "Admin — exécuter une action du panel",
    "description": "Exécute n'importe quelle action du panel administrateur (boutique, produits, menus, utilisateurs, commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, sauvegardes…) avec les mêmes pouvoirs de lecture, création et modification qu'un administrateur connecté. Indiquez le nom de la fonction admin (voir admin_list_functions) et le corps de la requête, qui doit contenir au minimum `action`. Réservé aux comptes autorisés comme administrateurs MCP via OAuth 2.1."
  },
  {
    "name": "admin_upload_image",
    "title": "Admin — téléverser une image",
    "description": "Téléverse une image dans le stockage de la boutique et renvoie son URL publique, à utiliser ensuite avec admin_set_product_images ou admin_create_product. Fournissez soit `image_base64` (contenu du fichier encodé en base64, data-URL acceptée), soit `source_url` (URL https publique de l'image à récupérer). Max 15 Mo."
  },
  {
    "name": "admin_set_product_images",
    "title": "Admin — gérer les images d'un produit",
    "description": "Définit, ajoute ou retire les images d'un produit (max 10). Les URLs doivent être publiques : utilisez d'abord admin_upload_image pour obtenir l'URL d'un fichier. La première image (ou `primary_image_url`) devient l'image principale affichée sur la boutique."
  },
  {
    "name": "admin_create_product",
    "title": "Admin — créer un produit",
    "description": "Crée un nouveau produit dans la boutique avec son nom, sa description, son prix, ses images, ses menus (catégories/sous-catégories) et ses déclinaisons de prix. Utilisez admin_list_categories pour obtenir les identifiants de menus et admin_upload_image pour les URLs d'images."
  },
  {
    "name": "admin_delete_product",
    "title": "Admin — supprimer un produit",
    "description": "Supprime définitivement un produit de la boutique ainsi que ses déclinaisons."
  },
  {
    "name": "admin_set_variants",
    "title": "Admin — définir les déclinaisons d'un produit",
    "description": "Remplace toutes les déclinaisons (tarifs) d'un produit par la liste fournie. Une liste vide supprime toutes les déclinaisons."
  },
  {
    "name": "admin_list_categories",
    "title": "Admin — lister les menus et sous-menus",
    "description": "Liste les menus (catégories) et sous-menus de la boutique avec leurs identifiants, à utiliser pour rattacher un produit lors de sa création ou de sa modification."
  },
  {
    "name": "admin_set_product_categories",
    "title": "Admin — rattacher un produit à des menus",
    "description": "Définit les menus (catégories) et sous-menus auxquels appartient un produit. Les listes fournies remplacent les rattachements existants."
  },
  {
    "name": "admin_list_users",
    "title": "Admin — liste des utilisateurs",
    "description": "Liste les comptes utilisateurs (identifiant, pseudo, grades, solde, Telegram lié). Recherche possible par pseudo ou UUID. Accès administrateur requis."
  },
  {
    "name": "admin_get_user",
    "title": "Admin — profil utilisateur complet",
    "description": "Renvoie le profil complet d'un utilisateur : pseudo, UUID, grades, solde du portefeuille en euros, identifiant Telegram lié, compte Discord lié, statut de bannissement et historique des sessions (IP, empreinte/fingerprint, matériel/user-agent). Accès administrateur requis."
  },
  {
    "name": "admin_set_user_balance",
    "title": "Admin — modifier le solde d'un utilisateur",
    "description": "Définit le solde du portefeuille (en euros) d'un utilisateur, ou l'ajuste d'un montant relatif via delta_eur. Accès administrateur complet requis."
  },
  {
    "name": "admin_set_user_grades",
    "title": "Admin — modifier les grades d'un utilisateur",
    "description": "Remplace la liste des grades d'un utilisateur (par exemple membre, clients, Admin). Le dernier administrateur ne peut pas être rétrogradé. Accès administrateur complet requis."
  },
  {
    "name": "admin_ban_user",
    "title": "Admin — bannir un utilisateur",
    "description": "Bannit un compte de la boutique avec une raison et une durée (duration_hours ou ban_until, permanent si aucune durée). Fournir user_id ou username. Les sessions actives sont révoquées."
  },
  {
    "name": "admin_unban_user",
    "title": "Admin — lever le bannissement d'un utilisateur",
    "description": "Retire le bannissement d'un compte (raison et durée effacées). Fournir user_id ou username."
  },
  {
    "name": "admin_list_banned_users",
    "title": "Admin — lister les utilisateurs bannis",
    "description": "Liste les comptes actuellement bannis avec la raison, la date de bannissement et la date de fin (null = permanent)."
  },
  {
    "name": "admin_list_blog_posts",
    "title": "Admin — lister les articles de blog",
    "description": "Liste tous les articles de blog (publiés et brouillons) avec leur identifiant, titre, slug, catégorie, auteur et état de publication. Filtre optionnel par mot-clé ou catégorie."
  },
  {
    "name": "admin_get_blog_post",
    "title": "Admin — lire un article de blog",
    "description": "Renvoie le contenu complet d'un article de blog (même non publié) à partir de son identifiant : titre, slug, extrait, contenu markdown, catégorie, image de couverture, auteur et état de publication."
  },
  {
    "name": "admin_create_blog_post",
    "title": "Admin — créer un article de blog",
    "description": "Crée un nouvel article de blog. Le slug est généré automatiquement depuis le titre. Le contenu accepte du markdown (**gras**, *italique*, [lien](url), ```code```). Laissez is_published à false pour créer un brouillon."
  },
  {
    "name": "admin_update_blog_post",
    "title": "Admin — modifier un article de blog",
    "description": "Modifie un article de blog existant : titre, contenu markdown, extrait, catégorie parente, image de couverture, auteur ou état de publication. Seuls les champs fournis sont modifiés."
  },
  {
    "name": "admin_delete_blog_post",
    "title": "Admin — supprimer un article de blog",
    "description": "Supprime définitivement un article de blog. Action irréversible : demandez toujours confirmation à l'utilisateur avant l'appel."
  },
  {
    "name": "admin_list_blog_categories",
    "title": "Admin — lister les catégories de blog",
    "description": "Liste toutes les catégories et sous-catégories de blog avec leur identifiant, nom, slug, description, ordre et catégorie parente (parent_id). Utilisez ces identifiants pour rattacher un article ou créer une sous-catégorie."
  },
  {
    "name": "admin_create_blog_category",
    "title": "Admin — créer une catégorie de blog",
    "description": "Crée une catégorie de blog. Fournissez parent_id pour créer une sous-catégorie rattachée à une catégorie existante (voir admin_list_blog_categories). Le slug est généré automatiquement."
  },
  {
    "name": "admin_update_blog_category",
    "title": "Admin — modifier une catégorie de blog",
    "description": "Modifie une catégorie de blog : nom, description, ordre d'affichage ou catégorie parente. Passez parent_id à null pour transformer une sous-catégorie en catégorie racine."
  },
  {
    "name": "admin_delete_blog_category",
    "title": "Admin — supprimer une catégorie de blog",
    "description": "Supprime une catégorie de blog. Action irréversible : demandez confirmation, et vérifiez d'abord les articles et sous-catégories rattachés."
  }
];
