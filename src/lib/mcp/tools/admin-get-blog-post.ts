import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_get_blog_post",
  title: "Admin — lire un article de blog",
  description:
    "Renvoie le contenu complet d'un article de blog (même non publié) à partir de son identifiant : titre, slug, extrait, contenu markdown, catégorie, image de couverture, auteur et état de publication.",
  inputSchema: {
    id: z.string().describe("Identifiant (UUID) de l'article, voir admin_list_blog_posts."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "get_post", id },
    });
    const post = data?.result?.item;
    if (!post) throw new ToolError("Article introuvable.");
    return textResult({ post });
  },
});
