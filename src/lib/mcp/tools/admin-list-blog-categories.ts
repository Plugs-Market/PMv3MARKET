import { defineTool } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_list_blog_categories",
  title: "Admin — lister les catégories de blog",
  description:
    "Liste toutes les catégories et sous-catégories de blog avec leur identifiant, nom, slug, description, ordre et catégorie parente (parent_id). Utilisez ces identifiants pour rattacher un article ou créer une sous-catégorie.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_args, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "list_categories" },
    });
    const items = (data?.result?.items || []) as any[];
    return textResult({
      count: items.length,
      categories: items.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        parent_id: c.parent_id ?? null,
        description: c.description ?? null,
        sort_order: c.sort_order ?? 0,
      })),
    });
  },
});
