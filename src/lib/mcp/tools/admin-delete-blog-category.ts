import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_delete_blog_category",
  title: "Admin — supprimer une catégorie de blog",
  description:
    "Supprime une catégorie de blog. Action irréversible : demandez confirmation, et vérifiez d'abord les articles et sous-catégories rattachés.",
  inputSchema: {
    id: z.string().describe("Identifiant (UUID) de la catégorie à supprimer."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "delete_category", id },
    });
    if (!data?.result?.success) throw new ToolError(data?.result?.error || "Suppression impossible.");
    return textResult({ deleted: true, id });
  },
});
