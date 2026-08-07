import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_update_blog_category",
  title: "Admin — modifier une catégorie de blog",
  description:
    "Modifie une catégorie de blog : nom, description, ordre d'affichage ou catégorie parente. Passez parent_id à null pour transformer une sous-catégorie en catégorie racine.",
  inputSchema: {
    id: z.string().describe("Identifiant (UUID) de la catégorie."),
    name: z.string().optional().describe("Nouveau nom."),
    parent_id: z
      .string()
      .nullable()
      .optional()
      .describe("Nouvelle catégorie parente, ou null pour la remettre à la racine."),
    description: z.string().nullable().optional().describe("Nouvelle description."),
    sort_order: z.number().int().optional().describe("Position d'affichage."),
  },
  annotations: { readOnlyHint: false, openWorldHint: false },
  handler: async (args, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "update_category", ...args },
    });
    if (!data?.result?.success) throw new ToolError(data?.result?.error || "Modification impossible.");
    return textResult({ updated: true, id: args.id });
  },
});
