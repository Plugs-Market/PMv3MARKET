// Liste de secours des outils MCP (le endpoint /.mcp/list-tools est protégé par OAuth 2.1).
// Généré depuis .lovable/mcp/manifest.json.
export const FALLBACK_TOOLS = [
  {
    "name": "list_categories",
    "title": "Lister les catégories",
    "description": "Liste les menus (catégories) et sous-catégories publics de la boutique.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "search_products",
    "title": "Rechercher des produits",
    "description": "Recherche dans le catalogue public : filtre par mot-clé et/ou identifiant de catégorie, renvoie nom, prix et déclinaisons.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "get_product",
    "title": "Détail d'un produit",
    "description": "Renvoie le détail public d'un produit : description, prix, déclinaisons, médias et catégories.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "list_reviews",
    "title": "Lister les avis publiés",
    "description": "Renvoie les derniers avis clients approuvés et publiés sur la boutique.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "list_faq",
    "title": "Lister la FAQ",
    "description": "Renvoie les questions/réponses publiques de la FAQ de la boutique.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "list_blog_posts",
    "title": "Lister les articles de blog",
    "description": "Liste les articles de blog publiés (titre, slug, extrait, date), avec filtre optionnel par catégorie.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "get_blog_post",
    "title": "Lire un article de blog",
    "description": "Renvoie le contenu complet d'un article de blog publié à partir de son slug.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_list_products",
    "title": "Admin — lister les produits",
    "description": "Liste les produits de la boutique (y compris inactifs). Nécessite une clé d'API MCP administrateur (admin_key).",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_get_product",
    "title": "Admin — détail d'un produit",
    "description": "Renvoie le détail complet d'un produit (prix, description, état, déclinaisons). Nécessite une clé d'API MCP administrateur.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_update_product",
    "title": "Admin — modifier un produit",
    "description": "Modifie un produit de la boutique (nom, description, prix, activation, Best-Seller). Nécessite une clé d'API MCP administrateur avec la permission products:write.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_set_variant_price",
    "title": "Admin — modifier le prix d'une déclinaison",
    "description": "Modifie le prix (et éventuellement le prix promo) d'une déclinaison de produit identifiée par son libellé. Nécessite une clé d'API MCP administrateur avec la permission products:write.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_list_functions",
    "title": "Admin — lister les modules du panel",
    "description": "Liste les fonctions du panel administrateur utilisables avec admin_call (boutique, utilisateurs, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, tickets…).",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_call",
    "title": "Admin — exécuter une action du panel",
    "description": "Exécute n'importe quelle action du panel administrateur (boutique, produits, menus, utilisateurs, commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, sauvegardes…) avec les mêmes pouvoirs de lecture, création et modification qu'un administrateur connecté. Indiquez le nom de la fonction admin (voir admin_list_functions) et le corps de la requête, qui doit contenir au minimum `action`. Nécessite une clé d'API MCP avec la permission admin:full.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_upload_image",
    "title": "Admin — téléverser une image",
    "description": "Téléverse une image dans le stockage de la boutique et renvoie son URL publique, à utiliser ensuite avec admin_set_product_images ou admin_create_product. Fournissez soit `image_base64` (contenu du fichier encodé en base64, data-URL acceptée), soit `source_url` (URL https publique de l'image à récupérer). Max 15 Mo.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": true
    }
  },
  {
    "name": "admin_set_product_images",
    "title": "Admin — gérer les images d'un produit",
    "description": "Définit, ajoute ou retire les images d'un produit (max 10). Les URLs doivent être publiques : utilisez d'abord admin_upload_image pour obtenir l'URL d'un fichier. La première image (ou `primary_image_url`) devient l'image principale affichée sur la boutique.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_create_product",
    "title": "Admin — créer un produit",
    "description": "Crée un nouveau produit dans la boutique avec son nom, sa description, son prix, ses images, ses menus (catégories/sous-catégories) et ses déclinaisons de prix. Utilisez admin_list_categories pour obtenir les identifiants de menus et admin_upload_image pour les URLs d'images.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_delete_product",
    "title": "Admin — supprimer un produit",
    "description": "Supprime définitivement un produit de la boutique ainsi que ses déclinaisons.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_set_variants",
    "title": "Admin — définir les déclinaisons d'un produit",
    "description": "Remplace toutes les déclinaisons (tarifs) d'un produit par la liste fournie. Une liste vide supprime toutes les déclinaisons.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_list_categories",
    "title": "Admin — lister les menus et sous-menus",
    "description": "Liste les menus (catégories) et sous-menus de la boutique avec leurs identifiants, à utiliser pour rattacher un produit lors de sa création ou de sa modification.",
    "annotations": {
      "readOnlyHint": true,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "admin_set_product_categories",
    "title": "Admin — rattacher un produit à des menus",
    "description": "Définit les menus (catégories) et sous-menus auxquels appartient un produit. Les listes fournies remplacent les rattachements existants.",
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": false
    }
  }
] as const;
