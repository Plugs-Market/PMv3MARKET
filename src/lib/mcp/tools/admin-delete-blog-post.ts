import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_delete_blog_post",
  title: "Admin — supprimer un article de blog",
  description:
    "Supprime définitivement un article de blog. Action irréversible : demandez toujours confirmation à l'utilisateur avant l'appel.",
  inputSchema: {
    id: z.string().describe("Identifiant (UUID) de l'article à supprimer."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...oauthAuth(ctx),
      function: "admin-blog",
      payload: { action: "delete_post", id },
    });
    if (!data?.result?.success) throw new ToolError(data?.result?.error || "Suppression impossible.");
    return textResult({ deleted: true, id });
  },
});
