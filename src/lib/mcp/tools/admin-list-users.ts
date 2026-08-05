import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_list_users",
  title: "Admin — liste des utilisateurs",
  description:
    "Liste les comptes utilisateurs (identifiant, pseudo, grades, solde, Telegram lié). Recherche possible par pseudo ou UUID. Accès administrateur requis.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif en OAuth 2.1."),
    query: z.string().optional().describe("Filtre sur le pseudo ou l'UUID."),
    limit: z.number().int().min(1).max(200).optional().describe("Nombre maximum de comptes renvoyés (défaut 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ admin_key, query, limit }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "list_app_users",
      ...adminAuth(admin_key, ctx),
      query,
      limit,
    });
    return textResult({ count: data.count, users: data.users });
  },
});
