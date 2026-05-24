// Validation vidéo côté client AVANT upload — évite d'envoyer des fichiers énormes
// (4K iPhone = 400 Mo / minute) qui coûtent cher en storage + bandwidth Cloud.
// Pas de transcodage navigateur (ffmpeg.wasm trop lourd / instable sur mobile) :
// on bloque simplement les fichiers hors-cible et on demande à l'admin de réexporter.

export interface VideoLimits {
  /** Taille max en octets. Défaut 80 Mo. */
  maxSizeBytes?: number;
  /** Durée max en secondes. Défaut 90. */
  maxDurationSec?: number;
  /** Côté max (largeur ou hauteur) en pixels. Défaut 1920. */
  maxDimension?: number;
}

export interface VideoCheckResult {
  ok: boolean;
  error?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  sizeBytes?: number;
}

function readVideoMetadata(file: File): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      video.load?.();
    };
    video.onloadedmetadata = () => {
      const out = {
        durationSec: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      };
      cleanup();
      resolve(out);
    };
    video.onerror = () => {
      cleanup();
      reject(new Error("Format vidéo illisible par le navigateur"));
    };
    video.src = url;
  });
}

export async function validateVideoFile(file: File, limits: VideoLimits = {}): Promise<VideoCheckResult> {
  const maxSize = limits.maxSizeBytes ?? 80 * 1024 * 1024;
  const maxDuration = limits.maxDurationSec ?? 90;
  const maxDim = limits.maxDimension ?? 1920;

  if (file.size > maxSize) {
    const mb = Math.round(file.size / (1024 * 1024));
    const limitMb = Math.round(maxSize / (1024 * 1024));
    return {
      ok: false,
      sizeBytes: file.size,
      error: `Vidéo trop lourde (${mb} Mo, max ${limitMb} Mo). Réexporte en H.264 720p ou 1080p (CapCut, iMovie, HandBrake).`,
    };
  }

  try {
    const meta = await readVideoMetadata(file);
    if (meta.durationSec > maxDuration + 0.5) {
      return {
        ok: false,
        ...meta,
        sizeBytes: file.size,
        error: `Vidéo trop longue (${Math.round(meta.durationSec)} s, max ${maxDuration} s). Raccourcis-la avant d'envoyer.`,
      };
    }
    const longest = Math.max(meta.width, meta.height);
    if (longest > maxDim) {
      return {
        ok: false,
        ...meta,
        sizeBytes: file.size,
        error: `Résolution trop élevée (${meta.width}×${meta.height}, max ${maxDim} px). Réexporte en 1080p H.264.`,
      };
    }
    return { ok: true, ...meta, sizeBytes: file.size };
  } catch (e) {
    // Si on n'arrive pas à lire les metadata (codec exotique), on laisse passer
    // mais la taille a déjà été contrôlée.
    return { ok: true, sizeBytes: file.size };
  }
}
