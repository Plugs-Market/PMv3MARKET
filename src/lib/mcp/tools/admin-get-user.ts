import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_get_user",
  title: "Admin — profil utilisateur complet",
  description:
    "Renvoie le profil complet d'un utilisateur : pseudo, UUID, grades, solde du portefeuille en euros, identifiant Telegram lié, compte Discord lié, statut de bannissement et historique des sessions (IP, empreinte/fingerprint, matériel/user-agent). Accès administrateur requis.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif en OAuth 2.1."),
    user_id: z.string().optional().describe("UUID de l'utilisateur."),
    username: z.string().optional().describe("Pseudo exact de l'utilisateur (si l'UUID est inconnu)."),
    session_limit: z.number().int().min(1).max(200).optional().describe("Nombre de sessions renvoyées (défaut 20)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ admin_key, user_id, username, session_limit }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "get_app_user",
      ...adminAuth(admin_key, ctx),
      user_id,
      username,
      session_limit,
    });
    return textResult(data.user);
  },
});
