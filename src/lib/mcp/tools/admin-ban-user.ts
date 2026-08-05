import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_ban_user",
  title: "Admin — bannir un utilisateur",
  description:
    "Bannit un compte de la boutique avec une raison et une durée. Fournir user_id ou username. La durée est soit permanente (aucune durée fournie), soit en heures (duration_hours), soit une date de fin ISO (ban_until). Les sessions actives de l'utilisateur sont immédiatement révoquées.",
  inputSchema: {
    user_id: z.string().optional().describe("UUID de l'utilisateur (prioritaire sur username)."),
    username: z.string().optional().describe("Pseudo exact de l'utilisateur si l'UUID est inconnu."),
    reason: z.string().optional().describe("Raison du bannissement affichée à l'utilisateur."),
    duration_hours: z
      .number()
      .positive()
      .optional()
      .describe("Durée en heures (ex. 24 = 1 jour, 168 = 7 jours). Omettre pour un ban permanent."),
    ban_until: z
      .string()
      .optional()
      .describe("Date de fin ISO 8601 (alternative à duration_hours). Omettre pour un ban permanent."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "ban_user",
      ...oauthAuth(ctx),
      ...input,
    });
    return textResult(data);
  },
});
