import { defineTool } from "@lovable.dev/mcp-js";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "list_categories",
  title: "Lister les catégories",
  description: "Liste les menus (catégories) et sous-catégories publics de la boutique.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async () => {
    const data = await callFunction("admin-shop", { action: "get_public_shop_data" });
    const categories = (data.categories || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? null,
      subcategories: (data.subcategories || [])
        .filter((s: any) => s.category_id === c.id)
        .map((s: any) => ({ id: s.id, name: s.name })),
    }));
    return textResult({ count: categories.length, categories });
  },
});
