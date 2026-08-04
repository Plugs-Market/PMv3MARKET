import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_get_product",
  title: "Admin — détail d'un produit",
  description:
    "Renvoie le détail complet d'un produit (prix, description, état, déclinaisons). Nécessite une clé d'API MCP administrateur.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif si vous êtes connecté via OAuth 2.1."),
    product_id: z.string().describe("Identifiant du produit."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ admin_key, product_id }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "get_product",
      ...adminAuth(admin_key, ctx),
      product_id,
    });
    return textResult(data.product);
  },
});
