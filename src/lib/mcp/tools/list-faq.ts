import { defineTool } from "@lovable.dev/mcp-js";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "list_faq",
  title: "Lister la FAQ",
  description: "Renvoie les questions/réponses publiques de la FAQ de la boutique.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async () => {
    const data = await callFunction("admin-faq", { action: "get_faq" });
    const items = (data.items || []).map((i: any) => ({ question: i.question, answer: i.answer }));
    return textResult({ count: items.length, items });
  },
});
