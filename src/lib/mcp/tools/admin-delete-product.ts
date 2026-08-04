import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_delete_product",
  title: "Admin — supprimer un produit",
  description: "Supprime définitivement un produit de la boutique ainsi que ses déclinaisons.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur. Facultatif si connecté via OAuth 2.1."),
    product_id: z.string().describe("Identifiant du produit à supprimer."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ admin_key, product_id }, ctx) => {
    await callFunction("mcp-admin", {
      action: "delete_product",
      ...adminAuth(admin_key, ctx),
      product_id,
    });
    return textResult({ success: true });
  },
});
