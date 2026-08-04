import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "admin_list_functions",
  title: "Admin — lister les modules du panel",
  description:
    "Liste les fonctions du panel administrateur utilisables avec admin_call (boutique, utilisateurs, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes, tickets…).",
  inputSchema: {
    admin_key: z.string().describe("Clé d'API MCP administrateur (pmv2_mcp_...)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ admin_key }) => {
    const data = await callFunction("mcp-admin", { action: "list_functions", api_key: admin_key });
    return textResult({ functions: data.functions, note: data.note });
  },
});
