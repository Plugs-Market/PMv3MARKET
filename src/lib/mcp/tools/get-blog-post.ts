import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "get_blog_post",
  title: "Lire un article de blog",
  description: "Renvoie le contenu complet d'un article de blog publié à partir de son slug.",
  inputSchema: {
    slug: z.string().describe("Slug de l'article (voir list_blog_posts)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ slug }) => {
    const data = await callFunction("blog-public", { action: "get_post_by_slug", slug });
    const post = data.item ?? data.post;
    if (!post || post.is_published === false) throw new ToolError("Article introuvable.");
    return textResult({
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt ?? null,
      content: post.content ?? null,
      author: post.author_name ?? null,
      published_at: post.published_at ?? null,
    });
  },
});
