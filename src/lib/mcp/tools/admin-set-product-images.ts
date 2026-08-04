import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_set_product_images",
  title: "Admin — gérer les images d'un produit",
  description:
    "Définit, ajoute ou retire les images d'un produit (max 10). Les URLs doivent être publiques : utilisez d'abord admin_upload_image pour obtenir l'URL d'un fichier. La première image (ou `primary_image_url`) devient l'image principale affichée sur la boutique.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur. Facultatif si connecté via OAuth 2.1."),
    product_id: z.string().describe("Identifiant du produit."),
    image_urls: z.array(z.string()).describe("Liste d'URLs d'images."),
    mode: z
      .enum(["replace", "append", "remove"])
      .optional()
      .describe("replace (défaut) remplace la galerie, append ajoute, remove retire les URLs fournies."),
    primary_image_url: z.string().optional().describe("URL à placer en image principale."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ admin_key, ...fields }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "set_product_images",
      ...adminAuth(admin_key, ctx),
      ...fields,
    });
    return textResult({ success: true, image_url: data.image_url, image_urls: data.image_urls });
  },
});
