import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_update_product",
  title: "Admin — modifier un produit",
  description:
    "Modifie un produit de la boutique (nom, description, prix, activation, Best-Seller). Nécessite une clé d'API MCP administrateur avec la permission products:write.",
  inputSchema: {
    product_id: z.string().describe("Identifiant du produit à modifier."),
    name: z.string().optional().describe("Nouveau nom du produit."),
    description: z.string().optional().describe("Nouvelle description."),
    price: z.number().optional().describe("Nouveau prix de base en euros."),
    is_active: z.boolean().optional().describe("Rendre le produit actif ou inactif."),
    is_pinned: z.boolean().optional().describe("Marquer le produit comme Best-Seller."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ product_id, ...fields }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "update_product",
      ...oauthAuth(ctx),
      product_id,
      ...fields,
    });
    return textResult({ success: true, updated: data.updated });
  },
});
