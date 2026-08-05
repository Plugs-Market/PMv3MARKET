import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_set_user_balance",
  title: "Admin — modifier le solde d'un utilisateur",
  description:
    "Définit le solde du portefeuille (en euros) d'un utilisateur, ou l'ajuste d'un montant relatif via delta_eur. Accès administrateur complet requis.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif en OAuth 2.1."),
    user_id: z.string().describe("UUID de l'utilisateur."),
    balance_eur: z.number().optional().describe("Nouveau solde absolu en euros."),
    delta_eur: z.number().optional().describe("Montant à ajouter (positif) ou retirer (négatif) au solde actuel."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ admin_key, user_id, balance_eur, delta_eur }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "set_user_balance",
      ...adminAuth(admin_key, ctx),
      user_id,
      balance_eur,
      delta_eur,
    });
    return textResult(data);
  },
});
