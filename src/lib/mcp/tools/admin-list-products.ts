import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_list_products",
  title: "Admin — lister et filtrer les produits",
  description:
    "Liste les produits de la boutique (y compris inactifs) avec les mêmes filtres que le panel admin : mot-clé, menu (catégorie), sous-menu, type, état actif, Best-Seller, fourchette de prix et date de création. Tri possible par date de création (par défaut du plus récent au plus ancien), nom, prix ou ordre d'affichage. Chaque produit renvoie son `created_at`, utile pour identifier les derniers produits ajoutés.",
  inputSchema: {
    query: z.string().optional().describe("Filtre par nom de produit."),
    category_id: z.string().optional().describe("Identifiant de menu (voir admin_list_categories)."),
    subcategory_id: z.string().optional().describe("Identifiant de sous-menu."),
    product_type: z.string().optional().describe("Type de produit (ex. MEET-UP, ENVOI POSTAL)."),
    is_active: z.boolean().optional().describe("true = produits actifs uniquement, false = inactifs."),
    is_pinned: z.boolean().optional().describe("true = uniquement les produits Best-Seller."),
    price_min: z.number().optional().describe("Prix minimum en euros."),
    price_max: z.number().optional().describe("Prix maximum en euros."),
    created_after: z.string().optional().describe("Date ISO : produits créés à partir de cette date."),
    created_before: z.string().optional().describe("Date ISO : produits créés jusqu'à cette date."),
    sort_by: z
      .enum(["created_at", "name", "price", "sort_order"])
      .optional()
      .describe("Champ de tri (défaut created_at)."),
    sort_order: z.enum(["asc", "desc"]).optional().describe("Sens du tri (défaut desc)."),
    limit: z.number().int().optional().describe("Nombre maximum de produits (défaut 50, max 200)."),
    offset: z.number().int().optional().describe("Décalage pour la pagination (défaut 0)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (args, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "list_products",
      ...oauthAuth(ctx),
      ...args,
    });
    return textResult({
      count: data.count,
      total: data.total,
      offset: data.offset,
      limit: data.limit,
      sort_by: data.sort_by,
      sort_order: data.sort_order,
      products: data.products,
    });
  },
});
