import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult } from "../api";

export default defineTool({
  name: "list_reviews",
  title: "Lister les avis publiés",
  description: "Renvoie les derniers avis clients approuvés et publiés sur la boutique.",
  inputSchema: {
    limit: z.number().int().optional().describe("Nombre maximum d'avis renvoyés (défaut 20, max 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ limit }) => {
    const data = await callFunction("product-reviews", { action: "get_all_reviews" });
    const max = Math.min(Math.max(limit ?? 20, 1), 50);
    const reviews = (data.reviews || []).slice(0, max).map((r: any) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      author: r.username ?? "Anonyme",
      product_name: r.product_name,
      created_at: r.created_at,
    }));
    return textResult({ count: reviews.length, reviews });
  },
});
