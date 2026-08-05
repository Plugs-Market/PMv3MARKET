import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "search_products",
  title: "Rechercher des produits",
  description:
    "Recherche dans le catalogue public avec les mêmes filtres que la boutique : mot-clé, menu (catégorie), sous-menu, type de produit, Best-Seller, fourchette de prix et date de création. Tri par ordre d'affichage de la boutique (défaut), date de création, nom ou prix. Chaque produit renvoie sa date de création (`created_at`).",
  inputSchema: {
    query: z.string().optional().describe("Mot-clé recherché dans le nom ou la description."),
    category_id: z.string().optional().describe("Identifiant de catégorie (voir list_categories)."),
    subcategory_id: z.string().optional().describe("Identifiant de sous-catégorie."),
    product_type: z.string().optional().describe("Type de produit (ex. MEET-UP, ENVOI POSTAL)."),
    is_pinned: z.boolean().optional().describe("true = uniquement les produits Best-Seller."),
    price_min: z.number().optional().describe("Prix minimum en euros."),
    price_max: z.number().optional().describe("Prix maximum en euros."),
    created_after: z.string().optional().describe("Date ISO : produits créés à partir de cette date."),
    created_before: z.string().optional().describe("Date ISO : produits créés jusqu'à cette date."),
    sort_by: z
      .enum(["shop", "created_at", "name", "price"])
      .optional()
      .describe("Tri : shop (ordre boutique, défaut), created_at, name ou price."),
    sort_order: z.enum(["asc", "desc"]).optional().describe("Sens du tri (défaut desc pour created_at, asc sinon)."),
    limit: z.number().int().optional().describe("Nombre maximum de produits renvoyés (défaut 20, max 50)."),
    offset: z.number().int().optional().describe("Décalage pour la pagination (défaut 0)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (args) => {
    const {
      query,
      category_id,
      subcategory_id,
      product_type,
      is_pinned,
      price_min,
      price_max,
      created_after,
      created_before,
      sort_by,
      sort_order,
      limit,
      offset,
    } = args as Record<string, any>;

    const data = await callFunction("admin-shop", { action: "get_public_shop_data" });
    const max = Math.min(Math.max(limit ?? 20, 1), 50);
    const start = Math.max(offset ?? 0, 0);
    const q = (query || "").trim().toLowerCase();
    const after = created_after && !Number.isNaN(Date.parse(created_after)) ? Date.parse(created_after) : null;
    const before = created_before && !Number.isNaN(Date.parse(created_before)) ? Date.parse(created_before) : null;

    let list = (data.products || [])
      .filter((p: any) => p.is_active !== false)
      .filter((p: any) => (category_id ? (p.category_ids || []).includes(category_id) : true))
      .filter((p: any) => (subcategory_id ? (p.subcategory_ids || []).includes(subcategory_id) : true))
      .filter((p: any) => (product_type ? p.product_type === product_type : true))
      .filter((p: any) => (typeof is_pinned === "boolean" ? !!p.is_pinned === is_pinned : true))
      .filter((p: any) => (price_min !== undefined ? Number(p.price) >= Number(price_min) : true))
      .filter((p: any) => (price_max !== undefined ? Number(p.price) <= Number(price_max) : true))
      .filter((p: any) => (after ? Date.parse(p.created_at || "") >= after : true))
      .filter((p: any) => (before ? Date.parse(p.created_at || "") <= before : true))
      .filter((p: any) =>
        q ? `${p.name ?? ""} ${p.description ?? ""}`.toLowerCase().includes(q) : true,
      );

    const field = sort_by || "shop";
    if (field !== "shop") {
      const desc = sort_order ? sort_order === "desc" : field === "created_at";
      list = [...list].sort((a: any, b: any) => {
        let cmp = 0;
        if (field === "created_at") cmp = Date.parse(a.created_at || "") - Date.parse(b.created_at || "");
        else if (field === "price") cmp = Number(a.price) - Number(b.price);
        else cmp = String(a.name ?? "").localeCompare(String(b.name ?? ""), "fr");
        return desc ? -cmp : cmp;
      });
    }

    const total = list.length;
    const products = list.slice(start, start + max).map((p: any) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      product_type: p.product_type ?? null,
      is_pinned: !!p.is_pinned,
      created_at: p.created_at ?? null,
      image_url: p.image_url ?? null,
      category_ids: p.category_ids || [],
      subcategory_ids: p.subcategory_ids || [],
      variants: (p.variants || []).map((v: any) => ({
        label: v.label,
        price: v.price,
        promo_price: v.promo_price ?? null,
      })),
    }));

    return textResult({ count: products.length, total, offset: start, limit: max, products });
  },
});
