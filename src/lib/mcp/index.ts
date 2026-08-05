import { auth, defineMcp } from "@lovable.dev/mcp-js";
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
  version: "0.6.0",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  instructions:
    "Outils sur la boutique plugs market v2. L'accès se fait par OAuth 2.1 : le client se connecte avec un compte autorisé, aucune clé à coller dans la conversation. Outils de lecture : catalogue public (catégories, produits, déclinaisons), avis clients publiés, FAQ et articles de blog. Gestion complète des produits en admin : `admin_create_product`, `admin_update_product`, `admin_delete_product`, `admin_upload_image` (téléversement d'une image par base64 ou URL https), `admin_set_product_images` (galerie + image principale), `admin_set_variants` (tarifs), `admin_list_categories` et `admin_set_product_categories` (rattachement aux menus). Gestion des profils utilisateurs : `admin_list_users`, `admin_get_user` (pseudo, UUID, grades, solde, Telegram et Discord liés, sessions IP / fingerprint / matériel), `admin_set_user_balance` et `admin_set_user_grades`. Les outils préfixés `admin_` exigent en plus que le compte connecté soit autorisé comme administrateur MCP (ou, à défaut, une clé d'API MCP `admin_key` au format pmv2_mcp_...). Avec un accès admin:full, `admin_call` donne exactement les mêmes pouvoirs de lecture, création et modification que le panel administrateur sur toutes ses pages (boutique, produits, menus, utilisateurs, commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, sauvegardes) ; utilisez `admin_list_functions` pour découvrir les modules disponibles.",
  tools: [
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
  ],
});
