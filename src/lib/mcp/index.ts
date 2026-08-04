import { defineMcp } from "@lovable.dev/mcp-js";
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

export default defineMcp({
  name: "plugs-market-v2",
  title: "plugs market v2",
  version: "0.2.0",
  instructions:
    "Outils sur la boutique plugs market v2. En accès libre : catalogue public (catégories, produits, déclinaisons), avis clients publiés, FAQ et articles de blog. Les outils préfixés `admin_` exigent une clé d'API MCP administrateur (paramètre admin_key, format pmv2_mcp_...) générée depuis le panel admin : ils permettent de lister, consulter et modifier les produits (nom, description, prix, activation, Best-Seller, prix des déclinaisons). Aucune donnée de compte, commande, ticket ou wallet n'est accessible.",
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
  ],
});
