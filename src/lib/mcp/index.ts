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

export default defineMcp({
  name: "plugs-market-v2",
  title: "plugs market v2",
  version: "0.3.0",
  instructions:
    "Outils sur la boutique plugs market v2. En accès libre : catalogue public (catégories, produits, déclinaisons), avis clients publiés, FAQ et articles de blog. Les outils préfixés `admin_` exigent une clé d'API MCP administrateur (paramètre admin_key, format pmv2_mcp_...) générée depuis le panel admin. Avec une clé admin:full, `admin_call` donne exactement les mêmes pouvoirs de lecture, création et modification que le panel administrateur sur toutes ses pages (boutique, produits, menus, utilisateurs, commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, sauvegardes) ; utilisez `admin_list_functions` pour découvrir les modules disponibles. Les outils publics n'exposent que des données déjà publiques.",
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
  ],
});
