import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_unban_user",
  title: "Admin — lever le bannissement d'un utilisateur",
  description: "Retire le bannissement d'un compte (raison et durée effacées). Fournir user_id ou username.",
  inputSchema: {
    user_id: z.string().optional().describe("UUID de l'utilisateur (prioritaire sur username)."),
    username: z.string().optional().describe("Pseudo exact de l'utilisateur si l'UUID est inconnu."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async (input, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "unban_user",
      ...oauthAuth(ctx),
      ...input,
    });
    return textResult(data);
  },
});
