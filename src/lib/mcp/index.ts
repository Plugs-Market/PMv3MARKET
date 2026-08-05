import { auth, defineMcp } from "@lovable.dev/mcp-js";
import { gateTools } from "./gate";

import adminListProducts from "./tools/admin-list-products";
import adminGetProduct from "./tools/admin-get-product";
import adminUpdateProduct from "./tools/admin-update-product";
import adminSetVariantPrice from "./tools/admin-set-variant-price";
import adminListFunctions from "./tools/admin-list-functions";
import adminCall from "./tools/admin-call";
import adminUploadImage from "./tools/admin-upload-image";
import adminSetProductImages from "./tools/admin-set-product-images";
import adminCreateProduct from "./tools/admin-create-product";
import adminDeleteProduct from "./tools/admin-delete-product";
import adminSetVariants from "./tools/admin-set-variants";
import adminListCategories from "./tools/admin-list-categories";
import adminSetProductCategories from "./tools/admin-set-product-categories";
import adminListUsers from "./tools/admin-list-users";
import adminGetUser from "./tools/admin-get-user";
import adminSetUserBalance from "./tools/admin-set-user-balance";
import adminSetUserGrades from "./tools/admin-set-user-grades";
import adminListBlogPosts from "./tools/admin-list-blog-posts";
import adminGetBlogPost from "./tools/admin-get-blog-post";
import adminCreateBlogPost from "./tools/admin-create-blog-post";
import adminUpdateBlogPost from "./tools/admin-update-blog-post";
import adminDeleteBlogPost from "./tools/admin-delete-blog-post";
import adminListBlogCategories from "./tools/admin-list-blog-categories";
import adminCreateBlogCategory from "./tools/admin-create-blog-category";
import adminUpdateBlogCategory from "./tools/admin-update-blog-category";
import adminDeleteBlogCategory from "./tools/admin-delete-blog-category";

import apiGuide from "./tools/api-guide";
import searchProducts from "./tools/search-products";
import getProduct from "./tools/get-product";
import listCategories from "./tools/list-categories";
import listReviews from "./tools/list-reviews";
import listBlogPosts from "./tools/list-blog-posts";
import getBlogPost from "./tools/get-blog-post";
import listFaq from "./tools/list-faq";

// Émetteur OAuth 2.1 : toujours l'hôte Supabase direct, construit depuis la
// référence projet (inlinée par Vite au build → import-safe, aucune lecture d'env).
const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "plugs-market-v2",
  title: "plugs market v2",
  version: "0.11.0",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  instructions:
    "API MCP privée de plugs market v2 (français, prix en euros). Le serveur entier est réservé aux comptes OAuth 2.1 autorisés dans la liste des administrateurs MCP : aucun outil n'est accessible sans cette autorisation.\n\nDémarrage : appelez d'abord `api_guide` pour obtenir le schéma complet de l'API, les recettes et les règles. Outils de lecture rapide du contenu de la boutique : `search_products`, `get_product`, `list_categories`, `list_reviews`, `list_blog_posts`, `get_blog_post`, `list_faq`. Outils d'administration (lecture + écriture) : `admin_*`.\n\nMéthode recommandée : lister → récupérer l'UUID → agir. Pour les produits : `admin_list_products`, `admin_get_product`, puis `admin_update_product`, `admin_set_product_images`, `admin_set_variants` ou `admin_set_product_categories`. Pour changer une image : `admin_upload_image` puis `admin_set_product_images`. Pour le blog : `admin_list_blog_categories` puis `admin_list_blog_posts` / `admin_get_blog_post`, et `admin_create_blog_post`, `admin_update_blog_post`, `admin_delete_blog_post` ; les catégories et sous-catégories (champ `parent_id`) se gèrent avec `admin_create_blog_category`, `admin_update_blog_category`, `admin_delete_blog_category`. Pour toute action absente des outils spécialisés (commandes, tickets, pages, médias, reseller, Telegram, Discord, wallets, statistiques, thèmes, sauvegardes) : `admin_list_functions`, puis `admin_call` avec `{ function, payload: { action, ... } }`.\n\nErreurs : 401 = session OAuth absente ou expirée ; 403 = compte connecté non autorisé comme administrateur MCP ; 429 = limite de 120 actions par minute. Demandez toujours confirmation avant une suppression ou une modification sensible d'un grade ou d'un solde.",
  tools: gateTools([
    apiGuide,
    searchProducts,
    getProduct,
    listCategories,
    listReviews,
    listBlogPosts,
    getBlogPost,
    listFaq,
    adminListProducts,
    adminGetProduct,
    adminUpdateProduct,
    adminSetVariantPrice,
    adminListFunctions,
    adminCall,
    adminUploadImage,
    adminSetProductImages,
    adminCreateProduct,
    adminDeleteProduct,
    adminSetVariants,
    adminListCategories,
    adminSetProductCategories,
    adminListUsers,
    adminGetUser,
    adminSetUserBalance,
    adminSetUserGrades,
    adminListBlogPosts,
    adminGetBlogPost,
    adminCreateBlogPost,
    adminUpdateBlogPost,
    adminDeleteBlogPost,
    adminListBlogCategories,
    adminCreateBlogCategory,
    adminUpdateBlogCategory,
    adminDeleteBlogCategory,
  ]),
});
