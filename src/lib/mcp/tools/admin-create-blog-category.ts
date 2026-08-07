import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_create_blog_category",
  title: "Admin — créer une catégorie de blog",
  description:
    "Crée une catégorie de blog. Fournissez parent_id pour créer une sous-catégorie rattachée à une catégorie existante (voir admin_list_blog_categories). Le slug est généré automatiquement.",
  inputSchema: {
    name: z.string().min(1).describe("Nom de la catégorie."),
    parent_id: z
      .string()
      .optional()
      .describe("Identifiant de la catégorie parente pour créer une sous-catégorie."),
    description: z.string().optional().describe("Description courte de la catégorie."),
  },
  annotations: { readOnlyHint: false, openWorldHint: false },
  handler: async (args, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "create_category", ...args },
    });
    const item = data?.result?.item;
    if (!item) throw new ToolError(data?.result?.error || "Création impossible.");
    return textResult({ created: true, category: item });
  },
});
