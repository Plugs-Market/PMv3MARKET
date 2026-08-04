import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_set_variant_price",
  title: "Admin — modifier le prix d'une déclinaison",
  description:
    "Modifie le prix (et éventuellement le prix promo) d'une déclinaison de produit identifiée par son libellé. Nécessite une clé d'API MCP administrateur avec la permission products:write.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif si vous êtes connecté via OAuth 2.1."),
    product_id: z.string().describe("Identifiant du produit."),
    label: z.string().describe("Libellé exact de la déclinaison (voir admin_get_product)."),
    price: z.number().describe("Nouveau prix en euros."),
    promo_price: z.number().nullable().optional().describe("Prix promo, ou null pour le retirer."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ admin_key, product_id, label, price, promo_price }, ctx) => {
    await callFunction("mcp-admin", {
      action: "set_variant_price",
      ...adminAuth(admin_key, ctx),
      product_id,
      label,
      price,
      ...(promo_price !== undefined ? { promo_price } : {}),
    });
    return textResult({ success: true, product_id, label, price });
  },
});
