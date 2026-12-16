// Types de fichiers enregistrés dans les dossiers publics du stockage (kit 4.150.0, audit F16 / F17 / F21).
// Un fichier public servi avec un type « actif » (SVG, HTML, XHTML, XML, JavaScript…) s'exécuterait dans
// le navigateur sur le domaine de l'API : ces types ne sont jamais enregistrés tels quels.

export const SAFE_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const SAFE_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
export const SAFE_AUDIO_TYPES = [
  "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav", "audio/aac", "audio/x-m4a",
];
const SAFE_DOCUMENT_TYPES = [
  ...SAFE_IMAGE_TYPES, ...SAFE_VIDEO_TYPES, ...SAFE_AUDIO_TYPES,
  "application/pdf", "application/zip", "text/plain", "application/octet-stream",
];

/** Type sans paramètres, en minuscules (« audio/webm;codecs=opus » → « audio/webm »). */
export function baseMime(mime: unknown): string {
  return String(mime ?? "").split(";")[0]!.trim().toLowerCase();
}

/**
 * Type à enregistrer pour un média : celui reçu s'il est sûr pour ce genre de média,
 * sinon un type neutre (image/jpeg, video/mp4, audio/mpeg ou application/octet-stream).
 */
export function safeStoredMime(kind: "photo" | "image" | "video" | "audio" | "voice" | "document" | string, mime: unknown): string {
  const m = baseMime(mime);
  if (kind === "photo" || kind === "image" || kind === "sticker") return SAFE_IMAGE_TYPES.includes(m) ? m : "image/jpeg";
  if (kind === "video" || kind === "animation" || kind === "video_note") return SAFE_VIDEO_TYPES.includes(m) ? m : "video/mp4";
  if (kind === "audio" || kind === "voice") return SAFE_AUDIO_TYPES.includes(m) ? m : "audio/mpeg";
  return SAFE_DOCUMENT_TYPES.includes(m) ? m : "application/octet-stream";
}
