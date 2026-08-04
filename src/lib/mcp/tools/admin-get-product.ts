import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "admin_get_product",
  title: "Admin — détail d'un produit",
  description:
    "Renvoie le détail complet d'un produit (prix, description, état, déclinaisons). Nécessite une clé d'API MCP administrateur.",
  inputSchema: {
    admin_key: z.string().describe("Clé d'API MCP administrateur (pmv2_mcp_...)."),
    product_id: z.string().describe("Identifiant du produit."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ admin_key, product_id }) => {
    const data = await callFunction("mcp-admin", {
      action: "get_product",
      api_key: admin_key,
      product_id,
    });
    return textResult(data.product);
  },
});
