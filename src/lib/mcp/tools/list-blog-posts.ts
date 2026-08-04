import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "list_blog_posts",
  title: "Lister les articles de blog",
  description: "Liste les articles de blog publiés (titre, slug, extrait, date), avec filtre optionnel par catégorie.",
  inputSchema: {
    category_id: z.string().optional().describe("Identifiant de catégorie de blog."),
    limit: z.number().int().optional().describe("Nombre maximum d'articles (défaut 20, max 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ category_id, limit }) => {
    const max = Math.min(Math.max(limit ?? 20, 1), 50);
    const data = await callFunction("blog-public", {
      action: "list_posts",
      limit: max,
      ...(category_id ? { category_id } : {}),
    });
    const items = (data.items || []).map((p: any) => ({
      title: p.title,
      slug: p.slug,
      excerpt: p.excerpt ?? null,
      author: p.author_name ?? null,
      published_at: p.published_at,
    }));
    return textResult({ count: items.length, items });
  },
});
