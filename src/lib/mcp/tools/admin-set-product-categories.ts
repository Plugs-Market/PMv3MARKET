import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_set_product_categories",
  title: "Admin — rattacher un produit à des menus",
  description:
    "Définit les menus (catégories) et sous-menus auxquels appartient un produit. Les listes fournies remplacent les rattachements existants.",
  inputSchema: {
    product_id: z.string().describe("Identifiant du produit."),
    category_ids: z.array(z.string()).optional().describe("Identifiants des menus."),
    subcategory_ids: z.array(z.string()).optional().describe("Identifiants des sous-menus."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ ...fields }, ctx) => {
    await callFunction("mcp-admin", {
      action: "set_product_categories",
      ...oauthAuth(ctx),
      ...fields,
    });
    return textResult({ success: true });
  },
});
