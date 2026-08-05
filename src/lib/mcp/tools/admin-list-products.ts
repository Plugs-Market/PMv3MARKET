import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_list_products",
  title: "Admin — lister les produits",
  description:
    "Liste les produits de la boutique (y compris inactifs). Réservé aux comptes autorisés via OAuth 2.1.",
  inputSchema: {
    query: z.string().optional().describe("Filtre par nom de produit."),
    limit: z.number().int().optional().describe("Nombre maximum de produits (défaut 50, max 200)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, limit }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "list_products",
      ...oauthAuth(ctx),
      query,
      limit,
    });
    return textResult({ count: data.count, products: data.products });
  },
});
