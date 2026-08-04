import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, adminAuth } from "../api";

export default defineTool({
  name: "admin_upload_image",
  title: "Admin — téléverser une image",
  description:
    "Téléverse une image dans le stockage de la boutique et renvoie son URL publique, à utiliser ensuite avec admin_set_product_images ou admin_create_product. Fournissez soit `image_base64` (contenu du fichier encodé en base64, data-URL acceptée), soit `source_url` (URL https publique de l'image à récupérer). Max 15 Mo.",
  inputSchema: {
    admin_key: z.string().optional().describe("Clé d'API MCP administrateur (pmv2_mcp_...). Facultatif si connecté via OAuth 2.1."),
    image_base64: z.string().optional().describe("Contenu de l'image encodé en base64."),
    source_url: z.string().optional().describe("URL https publique de l'image à télécharger."),
    file_name: z.string().optional().describe("Nom de fichier souhaité, ex. discord-product.png."),
    content_type: z.string().optional().describe("Type MIME, ex. image/png."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  handler: async ({ admin_key, ...fields }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "upload_image",
      ...adminAuth(admin_key, ctx),
      ...fields,
    });
    return textResult({ url: data.url, path: data.path, size: data.size });
  },
});
