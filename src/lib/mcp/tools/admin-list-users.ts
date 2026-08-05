import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_list_users",
  title: "Admin — liste des utilisateurs",
  description:
    "Liste les comptes utilisateurs (identifiant, pseudo, grades, solde, Telegram lié). Recherche possible par pseudo ou UUID. Accès administrateur requis.",
  inputSchema: {
    query: z.string().optional().describe("Filtre sur le pseudo ou l'UUID."),
    limit: z.number().int().min(1).max(200).optional().describe("Nombre maximum de comptes renvoyés (défaut 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, limit }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "list_app_users",
      ...oauthAuth(ctx),
      query,
      limit,
    });
    return textResult({ count: data.count, users: data.users });
  },
});
