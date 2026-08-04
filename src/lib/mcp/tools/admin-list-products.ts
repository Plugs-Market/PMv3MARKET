import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_list_products",
  title: "Admin — lister les produits",
  description:
    "Liste les produits de la boutique (y compris inactifs). Nécessite une clé d'API MCP administrateur (admin_key).",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif si vous êtes connecté via OAuth 2.1."),
    query: z.string().optional().describe("Filtre par nom de produit."),
    limit: z.number().int().optional().describe("Nombre maximum de produits (défaut 50, max 200)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ admin_key, query, limit }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "list_products",
      ...adminAuth(admin_key, ctx),
      query,
      limit,
    });
    return textResult({ count: data.count, products: data.products });
  },
});
