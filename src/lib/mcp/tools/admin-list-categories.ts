import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_list_categories",
  title: "Admin — lister les menus et sous-menus",
  description:
    "Liste les menus (catégories) et sous-menus de la boutique avec leurs identifiants, à utiliser pour rattacher un produit lors de sa création ou de sa modification.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur. Facultatif si connecté via OAuth 2.1."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ admin_key }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "list_categories",
      ...adminAuth(admin_key, ctx),
    });
    return textResult({ categories: data.categories });
  },
});
