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

// Émetteur OAuth 2.1 : toujours l'hôte Supabase direct, construit depuis la
// référence projet (inlinée par Vite au build → import-safe, aucune lecture d'env).
const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "plugs-market-v2",
  title: "plugs market v2",
  version: "0.9.0",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  instructions:
    "API MCP privée d'administration de plugs market v2 (français, prix en euros). Ce serveur n'expose aucune fonction publique ni aucun accès utilisateur. Tous les outils sont réservés aux comptes OAuth 2.1 explicitement autorisés dans la liste des administrateurs MCP.\n\nDémarrage : utilisez les outils `admin_*` et ne devinez jamais un nom d'outil ou un identifiant. Méthode recommandée : lister → récupérer l'UUID → agir. Pour les produits : `admin_list_products`, `admin_get_product`, puis `admin_update_product`, `admin_set_product_images`, `admin_set_variants` ou `admin_set_product_categories`. Pour changer une image : `admin_upload_image` puis `admin_set_product_images`. Pour toute action absente des outils spécialisés (commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, statistiques, thèmes, sauvegardes) : `admin_list_functions`, puis `admin_call` avec `{ function, payload: { action, ... } }`.\n\nErreurs : 401 = session OAuth absente ou expirée ; 403 = compte connecté non autorisé comme administrateur MCP ; 429 = limite de 120 actions par minute. Demandez toujours confirmation avant une suppression ou une modification sensible d'un grade ou d'un solde.",
  tools: gateTools([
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
  ]),
});
