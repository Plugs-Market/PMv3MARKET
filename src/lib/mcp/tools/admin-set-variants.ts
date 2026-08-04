import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_set_variants",
  title: "Admin — définir les déclinaisons d'un produit",
  description:
    "Remplace toutes les déclinaisons (tarifs) d'un produit par la liste fournie. Une liste vide supprime toutes les déclinaisons.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur. Facultatif si connecté via OAuth 2.1."),
    product_id: z.string().describe("Identifiant du produit."),
    variants: z
      .array(
        z.object({
          label: z.string().describe("Libellé, ex. 10g."),
          price: z.number().describe("Prix en euros."),
          promo_price: z.number().nullable().optional().describe("Prix promotionnel."),
        }),
      )
      .describe("Nouvelle liste complète des déclinaisons, dans l'ordre d'affichage."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ admin_key, product_id, variants }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "set_variants",
      ...adminAuth(admin_key, ctx),
      product_id,
      variants,
    });
    return textResult({ success: true, count: data.count });
  },
});
