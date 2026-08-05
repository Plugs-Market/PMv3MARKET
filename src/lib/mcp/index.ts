import { auth, defineMcp } from "@lovable.dev/mcp-js";
import { gateTools } from "./gate";

import apiGuide from "./tools/api-guide";
import listCategories from "./tools/list-categories";
import searchProducts from "./tools/search-products";
import getProduct from "./tools/get-product";
import listReviews from "./tools/list-reviews";
import listFaq from "./tools/list-faq";
import listBlogPosts from "./tools/list-blog-posts";
import getBlogPost from "./tools/get-blog-post";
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

// Émetteur OAuth 2.1 : toujours l'hôte Supabase direct, construit depuis la
// référence projet (inlinée par Vite au build → import-safe, aucune lecture d'env).
const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "plugs-market-v2",
  title: "plugs market v2",
  version: "0.8.0",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  instructions:
    "API MCP de la boutique plugs market v2 (français, prix en euros). DÉMARRAGE OBLIGATOIRE : appelez d'abord `api_guide` — il renvoie le schéma complet de l'API, les niveaux d'accès et des recettes pas-à-pas ; ne devinez jamais un nom d'outil ou un identifiant.\n\nNiveaux d'accès : (1) PUBLIC — `api_guide`, `list_categories`, `search_products`, `get_product`, `list_reviews`, `list_faq`, `list_blog_posts`, `get_blog_post` ; (2) OAUTH UTILISATEUR — connexion OAuth 2.1 au connecteur, aucune clé à coller ; (3) OAUTH ADMIN — outils préfixés `admin_`, réservés aux comptes autorisés comme administrateurs MCP (sinon 403).\n\nMéthode en 3 étapes : lister (search_products / admin_list_products / admin_list_users / admin_list_categories) → récupérer l'UUID → agir (admin_update_product, admin_set_product_images, admin_set_variants, admin_set_user_balance…). Pour changer une photo : `admin_upload_image` puis `admin_set_product_images`. Pour toute action absente du catalogue (commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, sauvegardes) : `admin_list_functions` puis `admin_call { function, payload:{ action, … } }`.\n\nErreurs : 401 = session OAuth absente/expirée (reconnecter le connecteur), 403 = compte non autorisé en admin, 429 = plus de 120 actions/minute. Confirmez toujours avec l'utilisateur avant une action destructive (suppression, grades, solde).",
  tools: gateTools([
    apiGuide,
    listCategories,
    searchProducts,
    getProduct,
    listReviews,
    listFaq,
    listBlogPosts,
    getBlogPost,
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
  ] as any),

});
