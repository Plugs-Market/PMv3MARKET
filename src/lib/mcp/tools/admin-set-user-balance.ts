import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_set_user_balance",
  title: "Admin — modifier le solde d'un utilisateur",
  description:
    "Définit le solde du portefeuille (en euros) d'un utilisateur, ou l'ajuste d'un montant relatif via delta_eur. Accès administrateur complet requis.",
  inputSchema: {
    user_id: z.string().describe("UUID de l'utilisateur."),
    balance_eur: z.number().optional().describe("Nouveau solde absolu en euros."),
    delta_eur: z.number().optional().describe("Montant à ajouter (positif) ou retirer (négatif) au solde actuel."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ user_id, balance_eur, delta_eur }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "set_user_balance",
      ...oauthAuth(ctx),
      user_id,
      balance_eur,
      delta_eur,
    });
    return textResult(data);
  },
});
