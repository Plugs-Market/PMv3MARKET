import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_update_blog_post",
  title: "Admin — modifier un article de blog",
  description:
    "Modifie un article de blog existant : titre, contenu markdown, extrait, catégorie parente, image de couverture, auteur ou état de publication. Seuls les champs fournis sont modifiés.",
  inputSchema: {
    id: z.string().describe("Identifiant (UUID) de l'article à modifier."),
    title: z.string().optional().describe("Nouveau titre."),
    content: z.string().optional().describe("Nouveau contenu markdown complet."),
    excerpt: z.string().optional().describe("Nouveau résumé court."),
    category_id: z
      .string()
      .nullable()
      .optional()
      .describe("Nouvelle catégorie, ou null pour détacher l'article."),
    cover_image_url: z.string().nullable().optional().describe("Nouvelle image de couverture, ou null."),
    author_name: z.string().optional().describe("Nom de l'auteur affiché."),
    is_published: z.boolean().optional().describe("Publier (true) ou repasser en brouillon (false)."),
  },
  annotations: { readOnlyHint: false, openWorldHint: false },
  handler: async (args, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "update_post", ...args },
    });
    if (!data?.result?.success) throw new ToolError(data?.result?.error || "Modification impossible.");
    return textResult({ updated: true, id: args.id });
  },
});
