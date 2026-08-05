import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_get_product",
  title: "Admin — détail d'un produit",
  description:
    "Renvoie le détail complet d'un produit (prix, description, état, déclinaisons). Réservé aux comptes autorisés via OAuth 2.1.",
  inputSchema: {
    product_id: z.string().describe("Identifiant du produit."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ product_id }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "get_product",
      ...oauthAuth(ctx),
      product_id,
    });
    return textResult(data.product);
  },
});
