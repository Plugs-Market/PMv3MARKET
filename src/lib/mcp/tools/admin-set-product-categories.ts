import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_set_product_categories",
  title: "Admin — rattacher un produit à des menus",
  description:
    "Définit les menus (catégories) et sous-menus auxquels appartient un produit. Les listes fournies remplacent les rattachements existants.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur. Facultatif si connecté via OAuth 2.1."),
    product_id: z.string().describe("Identifiant du produit."),
    category_ids: z.array(z.string()).optional().describe("Identifiants des menus."),
    subcategory_ids: z.array(z.string()).optional().describe("Identifiants des sous-menus."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ admin_key, ...fields }, ctx) => {
    await callFunction("mcp-admin", {
      action: "set_product_categories",
      ...adminAuth(admin_key, ctx),
      ...fields,
    });
    return textResult({ success: true });
  },
});
