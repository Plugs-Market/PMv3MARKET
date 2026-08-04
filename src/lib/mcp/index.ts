import { defineMcp } from "@lovable.dev/mcp-js";
import listCategories from "./tools/list-categories";
import searchProducts from "./tools/search-products";
import getProduct from "./tools/get-product";
import listReviews from "./tools/list-reviews";
import listFaq from "./tools/list-faq";
import listBlogPosts from "./tools/list-blog-posts";
import getBlogPost from "./tools/get-blog-post";

export default defineMcp({
  name: "plugs-market-v2",
  title: "plugs market v2",
  version: "0.1.0",
  instructions:
    "Outils en lecture seule sur les données publiques de la boutique plugs market v2 : catalogue (catégories, produits, déclinaisons), avis clients publiés, FAQ et articles de blog. Aucune donnée de compte, commande, ticket ou wallet n'est accessible.",
  tools: [listCategories, searchProducts, getProduct, listReviews, listFaq, listBlogPosts, getBlogPost],
});
