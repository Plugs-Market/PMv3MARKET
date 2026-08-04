import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_create_product",
  title: "Admin — créer un produit",
  description:
    "Crée un nouveau produit dans la boutique avec son nom, sa description, son prix, ses images, ses menus (catégories/sous-catégories) et ses déclinaisons de prix. Utilisez admin_list_categories pour obtenir les identifiants de menus et admin_upload_image pour les URLs d'images.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur. Facultatif si connecté via OAuth 2.1."),
    name: z.string().describe("Nom du produit."),
    description: z.string().optional().describe("Description du produit."),
    price: z.number().optional().describe("Prix de base en euros."),
    image_urls: z.array(z.string()).optional().describe("URLs publiques des images (max 10)."),
    product_type: z.string().optional().describe("Type de produit, ex. MEET-UP, ENVOI POSTAL."),
    category_ids: z.array(z.string()).optional().describe("Identifiants des menus/catégories."),
    subcategory_ids: z.array(z.string()).optional().describe("Identifiants des sous-catégories."),
    variants: z
      .array(
        z.object({
          label: z.string().describe("Libellé, ex. 10g."),
          price: z.number().describe("Prix en euros."),
          promo_price: z.number().nullable().optional().describe("Prix promotionnel."),
        }),
      )
      .optional()
      .describe("Déclinaisons de prix du produit."),
    is_active: z.boolean().optional().describe("Produit visible sur la boutique (défaut vrai)."),
    is_pinned: z.boolean().optional().describe("Marquer comme Best-Seller."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ admin_key, ...fields }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "create_product",
      ...adminAuth(admin_key, ctx),
      ...fields,
    });
    return textResult({ success: true, product_id: data.product_id });
  },
});
