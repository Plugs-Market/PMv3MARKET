import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_delete_product",
  title: "Admin — supprimer un produit",
  description: "Supprime définitivement un produit de la boutique ainsi que ses déclinaisons.",
  inputSchema: {
    product_id: z.string().describe("Identifiant du produit à supprimer."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ product_id }, ctx) => {
    await callFunction("mcp-admin", {
      action: "delete_product",
      ...oauthAuth(ctx),
      product_id,
    });
    return textResult({ success: true });
  },
});
