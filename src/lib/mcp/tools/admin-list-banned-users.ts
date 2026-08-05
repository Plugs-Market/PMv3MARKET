import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_list_banned_users",
  title: "Admin — lister les utilisateurs bannis",
  description:
    "Liste les comptes actuellement bannis avec la raison, la date de bannissement et la date de fin (null = permanent).",
  inputSchema: {
    limit: z.number().int().min(1).max(200).optional().describe("Nombre maximum de résultats (défaut 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "list_banned_users",
      ...oauthAuth(ctx),
      ...input,
    });
    return textResult(data);
  },
});
