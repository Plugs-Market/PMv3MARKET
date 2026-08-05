import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_set_user_grades",
  title: "Admin — modifier les grades d'un utilisateur",
  description:
    "Remplace la liste des grades d'un utilisateur (par exemple membre, clients, Admin). Le dernier administrateur ne peut pas être rétrogradé. Accès administrateur complet requis.",
  inputSchema: {
    user_id: z.string().describe("UUID de l'utilisateur."),
    grades: z.array(z.string()).describe("Liste complète des grades à appliquer (ex. ['membre','clients'])."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ user_id, grades }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "set_user_grades",
      ...oauthAuth(ctx),
      user_id,
      grades,
    });
    return textResult(data);
  },
});
