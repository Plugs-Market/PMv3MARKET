import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_set_variant_price",
  title: "Admin — modifier le prix d'une déclinaison",
  description:
    "Modifie le prix (et éventuellement le prix promo) d'une déclinaison de produit identifiée par son libellé. Nécessite une clé d'API MCP administrateur avec la permission products:write.",
  inputSchema: {
    product_id: z.string().describe("Identifiant du produit."),
    label: z.string().describe("Libellé exact de la déclinaison (voir admin_get_product)."),
    price: z.number().describe("Nouveau prix en euros."),
    promo_price: z.number().nullable().optional().describe("Prix promo, ou null pour le retirer."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ product_id, label, price, promo_price }, ctx) => {
    await callFunction("mcp-admin", {
      action: "set_variant_price",
      ...oauthAuth(ctx),
      product_id,
      label,
      price,
      ...(promo_price !== undefined ? { promo_price } : {}),
    });
    return textResult({ success: true, product_id, label, price });
  },
});
