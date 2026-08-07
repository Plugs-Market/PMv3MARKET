import { defineTool } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_list_blog_posts",
  title: "Admin — lister les articles de blog",
  description:
    "Liste tous les articles de blog (publiés et brouillons) avec leur identifiant, titre, slug, catégorie, auteur et état de publication. Filtre optionnel par mot-clé ou catégorie.",
  inputSchema: {
    query: z.string().optional().describe("Mot-clé filtré sur le titre ou le slug."),
    category_id: z.string().optional().describe("Identifiant de catégorie de blog."),
    limit: z.number().int().optional().describe("Nombre maximum d'articles (défaut 50, max 200)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, category_id, limit }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "list_posts" },
    });
    const items = (data?.result?.items || []) as any[];
    const q = (query || "").trim().toLowerCase();
    const max = Math.min(Math.max(limit ?? 50, 1), 200);
    const filtered = items
      .filter((p) => (category_id ? p.category_id === category_id : true))
      .filter((p) =>
        q ? `${p.title ?? ""} ${p.slug ?? ""}`.toLowerCase().includes(q) : true,
      )
      .slice(0, max)
      .map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        category_id: p.category_id ?? null,
        author: p.author_name ?? null,
        is_published: p.is_published,
        published_at: p.published_at ?? null,
        views_count: p.views_count ?? 0,
        updated_at: p.updated_at ?? null,
      }));
    return textResult({ count: filtered.length, items: filtered });
  },
});
