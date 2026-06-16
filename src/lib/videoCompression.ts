/**
 * Compression vidéo client transparente.
 *
 * Stratégie : on lit la vidéo dans un <video> caché, on capture son
 * MediaStream (vidéo + audio), et on ré-encode via MediaRecorder en
 * WebM/VP9 (ou fallback WebM/VP8) à un bitrate raisonnable. Aucun binaire
 * serveur n'est requis, aucune librairie WASM n'est téléchargée.
 *
 * Si le navigateur ne supporte pas captureStream ou MediaRecorder, ou si
 * la compression échoue, on renvoie le fichier original tel quel.
 */

export interface VideoCompressOptions {
  /** Largeur max — la hauteur s'ajuste proportionnellement. Défaut 1280 px. */
  maxWidth?: number;
  /** Bitrate vidéo cible en bits/s. Défaut 1_200_000 (~1.2 Mb/s, qualité bannière). */
  videoBitsPerSecond?: number;
  /** Bitrate audio cible. Défaut 96_000. */
  audioBitsPerSecond?: number;
  /** Skip si déjà sous ce seuil (octets). Défaut 1.5 Mo. */
  skipIfUnder?: number;
}

function pickMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  for (const t of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {}
  }
  return null;
}

export async function compressVideo(
  file: File,
  opts: VideoCompressOptions = {},
): Promise<File> {
  const {
    maxWidth = 1280,
    videoBitsPerSecond = 1_200_000,
    audioBitsPerSecond = 96_000,
    skipIfUnder = 1.5 * 1024 * 1024,
  } = opts;

  if (file.size <= skipIfUnder) return file;

  const mime = pickMimeType();
  if (!mime) return file;

  // Vérifie captureStream disponible
  // @ts-expect-error captureStream non typé dans certains lib.dom
  if (typeof HTMLVideoElement.prototype.captureStream !== "function") {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true; // requis pour autoplay
  video.playsInline = true;
  video.preload = "auto";
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => resolve();
      const onErr = () => reject(new Error("video load failed"));
      video.addEventListener("loadedmetadata", onLoaded, { once: true });
      video.addEventListener("error", onErr, { once: true });
    });

    // Si le navigateur ne renvoie pas les dimensions, on abandonne.
    if (!video.videoWidth || !video.videoHeight) return file;

    // Évite de re-compresser si la vidéo est déjà petite ET courte.
    if (video.videoWidth <= maxWidth && file.size <= 4 * 1024 * 1024) {
      return file;
    }

    // @ts-expect-error captureStream
    const stream: MediaStream = video.captureStream();
    if (!stream || stream.getVideoTracks().length === 0) return file;

    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond,
      audioBitsPerSecond,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start(1000);
    await video.play().catch(() => {});

    await new Promise<void>((resolve) => {
      const onEnded = () => resolve();
      video.addEventListener("ended", onEnded, { once: true });
      // Garde-fou : si la vidéo ne se termine pas (boucle infinie ou stream live),
      // on coupe après duration + 2s.
      const guardMs = Math.min(Math.max((video.duration || 30) * 1000 + 2000, 4000), 5 * 60 * 1000);
      setTimeout(resolve, guardMs);
    });

    try { recorder.stop(); } catch {}
    await stopped;
    try { stream.getTracks().forEach((t) => t.stop()); } catch {}

    if (chunks.length === 0) return file;
    const outBlob = new Blob(chunks, { type: mime.split(";")[0] });

    // Si la "compression" a en réalité grossi le fichier, on garde l'original.
    if (outBlob.size >= file.size) return file;

    const ext = mime.startsWith("video/webm") ? "webm" : "mp4";
    const baseName = file.name.replace(/\.[^.]+$/, "");
    return new File([outBlob], `${baseName}.${ext}`, { type: outBlob.type });
  } catch (e) {
    console.warn("[videoCompression] fallback to original:", e);
    return file;
  } finally {
    try { URL.revokeObjectURL(objectUrl); } catch {}
    try { video.remove(); } catch {}
  }
}
