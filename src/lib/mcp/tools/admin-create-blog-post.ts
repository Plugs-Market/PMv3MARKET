import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_create_blog_post",
  title: "Admin — créer un article de blog",
  description:
    "Crée un nouvel article de blog. Le slug est généré automatiquement depuis le titre. Le contenu accepte du markdown (**gras**, *italique*, [lien](url), ```code```). Laissez is_published à false pour créer un brouillon.",
  inputSchema: {
    title: z.string().min(1).describe("Titre de l'article."),
    content: z.string().optional().describe("Contenu markdown de l'article."),
    excerpt: z.string().optional().describe("Résumé court affiché dans les listes."),
    category_id: z
      .string()
      .optional()
      .describe("Identifiant de la catégorie (voir admin_list_blog_categories)."),
    cover_image_url: z.string().optional().describe("URL publique de l'image de couverture."),
    author_name: z.string().optional().describe("Nom de l'auteur affiché (défaut : Admin)."),
    is_published: z.boolean().optional().describe("Publier immédiatement l'article (défaut false)."),
  },
  annotations: { readOnlyHint: false, openWorldHint: false },
  handler: async (args, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "create_post", ...args },
    });
    const item = data?.result?.item;
    if (!item) throw new ToolError(data?.result?.error || "Création impossible.");
    return textResult({ created: true, post: item });
  },
});
