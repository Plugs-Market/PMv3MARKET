import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_call",
  title: "Admin — exécuter une action du panel",
  description:
    "Exécute n'importe quelle action du panel administrateur (boutique, produits, menus, utilisateurs, commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, sauvegardes…) avec les mêmes pouvoirs de lecture, création et modification qu'un administrateur connecté. Indiquez le nom de la fonction admin (voir admin_list_functions) et le corps de la requête, qui doit contenir au minimum `action`. Nécessite une clé d'API MCP avec la permission admin:full.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif si vous êtes connecté via OAuth 2.1."),
    function: z
      .string()
      .describe("Nom de la fonction admin à appeler, ex. admin-shop, admin-users, support-tickets."),
    payload: z
      .record(z.any())
      .describe("Corps de la requête envoyé à la fonction, incluant obligatoirement `action`."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ admin_key, function: fn, payload }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "call",
      ...adminAuth(admin_key, ctx),
      function: fn,
      payload,
    });
    return textResult({ status: data.status, function: data.function, result: data.result });
  },
});
