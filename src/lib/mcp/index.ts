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
import adminBanUser from "./tools/admin-ban-user";
import adminUnbanUser from "./tools/admin-unban-user";
import adminListBannedUsers from "./tools/admin-list-banned-users";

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

// Émetteur OAuth 2.1 : toujours l'hôte Supabase direct.
// La référence projet est dérivée de l'environnement d'exécution (SUPABASE_URL)
// en priorité, puis de la valeur inlinée au build. Aucun identifiant de projet
// n'est écrit en dur : un remix ne peut donc jamais hériter du projet source.
function resolveProjectRef(): string {
  const runtime = globalThis as typeof globalThis & {
    Deno?: { env?: { get?: (name: string) => string | undefined } };
    process?: { env?: Record<string, string | undefined> };
  };
  const fromEnv =
    runtime.Deno?.env?.get?.("SUPABASE_URL") ??
    runtime.process?.env?.["SUPABASE_URL"] ??
    runtime.Deno?.env?.get?.("VITE_SUPABASE_URL") ??
    runtime.process?.env?.["VITE_SUPABASE_URL"];
  const host = fromEnv?.trim().replace(/^https?:\/\//, "").split(".")[0];
  if (host) return host;
  return import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";
}

const projectRef = resolveProjectRef();


export default defineMcp({
  name: "plugs-market-v2",
  title: "plugs market v2",
  version: "0.13.0",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  instructions:
    "Outils de gestion de la boutique plugs market v2 (français, prix en euros). Le connecteur est déjà authentifié : la session OAuth 2.1 de l'utilisateur connecté est transmise automatiquement à chaque appel. Vous n'avez rien à configurer, aucune identité à revendiquer et aucune permission à vérifier vous-même : appelez simplement l'outil demandé, le serveur applique ses propres contrôles et renvoie une erreur explicite s'il refuse.\n\nDémarrage : appelez `api_guide` pour obtenir le schéma complet, les recettes et les règles. Lecture du contenu : `search_products`, `get_product`, `list_categories`, `list_reviews`, `list_blog_posts`, `get_blog_post`, `list_faq`. Gestion (lecture + écriture) : outils `admin_*`.\n\nMéthode recommandée : lister → récupérer l'UUID → agir. Produits : `admin_list_products`, `admin_get_product`, puis `admin_update_product`, `admin_set_product_images`, `admin_set_variants` ou `admin_set_product_categories`. Changer une image : `admin_upload_image` puis `admin_set_product_images`. Utilisateurs : `admin_list_users`, `admin_get_user`, `admin_set_user_balance`, `admin_set_user_grades`, et pour la modération `admin_ban_user` (paramètres `user_id` ou `username`, `reason`, `duration_hours` ou `ban_until`, permanent si aucune durée), `admin_unban_user`, `admin_list_banned_users`. Blog : `admin_list_blog_categories`, `admin_list_blog_posts`, `admin_get_blog_post`, puis `admin_create_blog_post`, `admin_update_blog_post`, `admin_delete_blog_post` ; catégories et sous-catégories (champ `parent_id`) via `admin_create_blog_category`, `admin_update_blog_category`, `admin_delete_blog_category`. Pour toute action absente des outils spécialisés (commandes, tickets, pages, médias, reseller, Telegram, Discord, wallets, statistiques, thèmes, sauvegardes) : `admin_list_functions`, puis `admin_call` avec `{ function, payload: { action, ... } }`.\n\nCodes d'erreur renvoyés par le serveur : 401 = session expirée, l'utilisateur doit reconnecter le connecteur ; 403 = compte non habilité pour cette action ; 429 = limite de 120 actions par minute. Demandez confirmation à l'utilisateur avant une suppression, un bannissement ou une modification de grade ou de solde.",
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
    adminBanUser,
    adminUnbanUser,
    adminListBannedUsers,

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
