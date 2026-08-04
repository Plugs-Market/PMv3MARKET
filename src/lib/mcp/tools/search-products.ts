import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "search_products",
  title: "Rechercher des produits",
  description:
    "Recherche dans le catalogue public : filtre par mot-clé et/ou identifiant de catégorie, renvoie nom, prix et déclinaisons.",
  inputSchema: {
    query: z.string().optional().describe("Mot-clé recherché dans le nom ou la description."),
    category_id: z.string().optional().describe("Identifiant de catégorie (voir list_categories)."),
    limit: z.number().int().optional().describe("Nombre maximum de produits renvoyés (défaut 20, max 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, category_id, limit }) => {
    const data = await callFunction("admin-shop", { action: "get_public_shop_data" });
    const max = Math.min(Math.max(limit ?? 20, 1), 50);
    const q = (query || "").trim().toLowerCase();

    const products = (data.products || [])
      .filter((p: any) => p.is_active !== false)
      .filter((p: any) => (category_id ? (p.category_ids || []).includes(category_id) : true))
      .filter((p: any) =>
        q
          ? `${p.name ?? ""} ${p.description ?? ""}`.toLowerCase().includes(q)
          : true,
      )
      .slice(0, max)
      .map((p: any) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        product_type: p.product_type ?? null,
        image_url: p.image_url ?? null,
        category_ids: p.category_ids || [],
        variants: (p.variants || []).map((v: any) => ({
          label: v.label,
          price: v.price,
          promo_price: v.promo_price ?? null,
        })),
      }));

    return textResult({ count: products.length, products });
  },
});
