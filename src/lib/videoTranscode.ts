/**
 * Transcodage automatique des vidéos vers MP4 (H.264 + AAC) côté navigateur,
 * via ffmpeg.wasm chargé à la demande.
 *
 * Pourquoi : les vidéos iPhone .mov (HEVC) et certains formats (AVI, MKV, FLV,
 * WMV, 3GP, MP4 HEVC, etc.) ne se lisent pas dans Chrome / Firefox / Edge ni
 * dans l'aperçu Lovable. Sans transcodage, le lecteur reste figé à 0 sec.
 *
 * Stratégie :
 *  1. Probe — on charge le fichier dans un <video> caché. S'il fournit
 *     `loadedmetadata` ET passe l'event `canplay`, on considère qu'il est
 *     lisible nativement et on n'y touche pas.
 *  2. Sinon, on charge ffmpeg.wasm (~31 Mo, mis en cache navigateur) et on
 *     ré-encode en MP4 H.264 baseline + AAC, scalé à max 1280 px, faststart.
 *
 * ffmpeg.wasm n'est jamais chargé tant qu'un upload ne le nécessite pas.
 */

const FFMPEG_CORE_VERSION = "0.12.10";
const FFMPEG_CORE_BASE = `https://unpkg.com/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/umd`;

let ffmpegPromise: Promise<unknown> | null = null;

async function loadFFmpeg() {
  if (ffmpegPromise) return ffmpegPromise;
  ffmpegPromise = (async () => {
    const { FFmpeg } = await import("@ffmpeg/ffmpeg");
    const { toBlobURL } = await import("@ffmpeg/util");
    const ffmpeg = new FFmpeg();
    await ffmpeg.load({
      coreURL: await toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`, "application/wasm"),
    });
    return ffmpeg;
  })().catch((err) => {
    ffmpegPromise = null;
    throw err;
  });
  return ffmpegPromise;
}

/**
 * Renvoie true si le navigateur sait décoder ce fichier vidéo.
 * On exige `canplay` (pas juste `loadedmetadata`) car certains conteneurs
 * exposent leurs metadata sans pouvoir décoder le flux (ex: HEVC dans .mov).
 */
export function isBrowserPlayable(file: File): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "auto";
    v.muted = true;
    v.playsInline = true;
    let done = false;
    const cleanup = () => {
      try { URL.revokeObjectURL(url); } catch { /* noop */ }
      try { v.removeAttribute("src"); v.load(); } catch { /* noop */ }
    };
    const settle = (result: boolean) => {
      if (done) return;
      done = true;
      cleanup();
      resolve(result);
    };
    v.addEventListener("canplay", () => settle(true), { once: true });
    v.addEventListener("error", () => settle(false), { once: true });
    setTimeout(() => settle(false), 8000);
    v.src = url;
  });
}

export interface TranscodeProgress {
  phase: "probe" | "loading-ffmpeg" | "transcode";
  ratio: number;
}

/**
 * Transcode le fichier en MP4 (H.264 high + AAC) jouable partout.
 */
export async function transcodeToMp4H264(
  file: File,
  onProgress?: (p: TranscodeProgress) => void,
): Promise<File> {
  onProgress?.({ phase: "loading-ffmpeg", ratio: 0 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ffmpeg = (await loadFFmpeg()) as any;
  const { fetchFile } = await import("@ffmpeg/util");

  const ext = file.name.match(/\.[^.]+$/)?.[0]?.toLowerCase() || ".bin";
  const inputName = `input${ext}`;
  const outputName = "output.mp4";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const onProg = (ev: any) => {
    if (!onProgress) return;
    const r = typeof ev?.progress === "number" ? ev.progress : 0;
    onProgress({ phase: "transcode", ratio: Math.min(1, Math.max(0, r)) });
  };
  ffmpeg.on("progress", onProg);

  try {
    await ffmpeg.writeFile(inputName, await fetchFile(file));
    await ffmpeg.exec([
      "-i", inputName,
      "-c:v", "libx264",
      "-profile:v", "high",
      "-level", "4.0",
      "-preset", "veryfast",
      "-crf", "23",
      "-vf", "scale='min(1280,iw)':'-2'",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-c:a", "aac",
      "-b:a", "128k",
      "-ac", "2",
      "-map", "0:v:0?",
      "-map", "0:a:0?",
      outputName,
    ]);
    const data = await ffmpeg.readFile(outputName);
    const blob = new Blob([data], { type: "video/mp4" });
    const baseName = file.name.replace(/\.[^.]+$/, "") || "video";
    return new File([blob], `${baseName}.mp4`, { type: "video/mp4" });
  } finally {
    ffmpeg.off("progress", onProg);
    try { await ffmpeg.deleteFile(inputName); } catch { /* noop */ }
    try { await ffmpeg.deleteFile(outputName); } catch { /* noop */ }
  }
}

/**
 * Si la vidéo n'est pas lisible nativement par le navigateur, la transcode
 * automatiquement en MP4 H.264. Sinon, renvoie le fichier d'origine.
 */
export async function ensureBrowserPlayableVideo(
  file: File,
  onProgress?: (p: TranscodeProgress) => void,
): Promise<File> {
  const looksLikeVideo =
    file.type.startsWith("video/") ||
    /\.(mp4|m4v|mov|qt|webm|mkv|avi|wmv|flv|3gp|3g2|ts|mts|m2ts|hevc|h265|ogv)$/i.test(file.name);
  if (!looksLikeVideo) return file;

  onProgress?.({ phase: "probe", ratio: 0 });
  let playable = true;
  try {
    playable = await isBrowserPlayable(file);
  } catch {
    playable = true;
  }
  if (playable) return file;

  try {
    return await transcodeToMp4H264(file, onProgress);
  } catch (err) {
    console.warn("[videoTranscode] fallback: upload sans conversion", err);
    return file;
  }
}
