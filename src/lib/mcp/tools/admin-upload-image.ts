import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callFunction, textResult, oauthAuth } from "../api";

export default defineTool({
  name: "admin_upload_image",
  title: "Admin — téléverser une image",
  description:
    "Téléverse une image dans le stockage de la boutique et renvoie son URL publique, à utiliser ensuite avec admin_set_product_images ou admin_create_product. Deux façons de fournir l'image : `image_base64` = contenu binaire du fichier encodé en base64 (data-URL acceptée) — à privilégier pour un fichier joint à la conversation ; `source_url` = URL https PUBLIQUE de l'image (les liens temporaires/authentifiés de fichiers de chat ne fonctionnent pas). Le format réel est détecté automatiquement (png, jpeg, gif, webp, avif, svg), le type MIME et l'extension sont corrigés au besoin ; `content_type` est donc facultatif. Max 15 Mo.",
  inputSchema: {
    image_base64: z.string().optional().describe("Contenu binaire du fichier image encodé en base64 (data-URL acceptée). À utiliser pour un fichier joint à la conversation."),
    source_url: z.string().optional().describe("URL https publiquement accessible de l'image à télécharger (pas un lien de fichier de chat)."),
    file_name: z.string().optional().describe("Nom de fichier souhaité, ex. discord-product.png."),
    content_type: z.string().optional().describe("Type MIME, ex. image/png."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  handler: async ({ ...fields }, ctx) => {
    const data = await callFunction("mcp-admin", {
      action: "upload_image",
      ...oauthAuth(ctx),
      ...fields,
    });
    return textResult({ url: data.url, path: data.path, size: data.size });
  },
});
