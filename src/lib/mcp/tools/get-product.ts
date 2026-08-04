import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, } from "../api";
import { ToolError } from "@lovable.dev/mcp-js";

export default defineTool({
  name: "get_product",
  title: "Détail d'un produit",
  description: "Renvoie le détail public d'un produit : description, prix, déclinaisons, médias et catégories.",
  inputSchema: {
    product_id: z.string().describe("Identifiant du produit (voir search_products)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ product_id }) => {
    const data = await callFunction("admin-shop", { action: "get_public_shop_data" });
    const p = (data.products || []).find((x: any) => x.id === product_id && x.is_active !== false);
    if (!p) throw new ToolError("Produit introuvable ou indisponible.");

    const catNames = (data.categories || [])
      .filter((c: any) => (p.category_ids || []).includes(c.id))
      .map((c: any) => c.name);

    return textResult({
      id: p.id,
      name: p.name,
      description: p.description ?? null,
      price: p.price,
      product_type: p.product_type ?? null,
      image_url: p.image_url ?? null,
      image_urls: p.image_urls || [],
      video_urls: p.video_urls || [],
      categories: catNames,
      variants: (p.variants || []).map((v: any) => ({
        label: v.label,
        price: v.price,
        promo_price: v.promo_price ?? null,
      })),
    });
  },
});
