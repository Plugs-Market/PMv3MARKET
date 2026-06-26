/**
 * Transcodage automatique des vidéos vers MP4 (H.264 + AAC) côté navigateur,
 * via ffmpeg.wasm chargé à la demande.
 *
 * Approche fiable :
 *  - On laisse Vite bundler le worker natif de @ffmpeg/ffmpeg (via
 *    `new URL('./worker.js', import.meta.url)`). C'est la SEULE façon que les
 *    imports relatifs internes du worker (`./const.js`, `./errors.js`…)
 *    résolvent correctement. Surcharger `classWorkerURL` avec un Blob fait
 *    "charger dans le vide" car ces imports relatifs cassent.
 *  - `@ffmpeg/ffmpeg` et `@ffmpeg/util` sont exclus du pre-bundle Vite
 *    (voir vite.config.ts) sinon `import.meta.url` dans le code pré-bundlé
 *    pointe vers un cache `.vite/deps/` où `worker.js` n'existe pas.
 *  - Core (ffmpeg-core.js + .wasm) est récupéré en ESM depuis le CDN puis
 *    transformé en Blob URL pour pouvoir être dynamiquement `import()`-é
 *    depuis le worker (qui est de type module).
 */

const CORE_VERSION = "0.12.10";

const CORE_BASES_ESM = [
  `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
  `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
];

let ffmpegPromise: Promise<unknown> | null = null;

async function fetchAsBlobUrl(urls: string[], mime: string): Promise<string> {
  let lastErr: unknown;
  for (const u of urls) {
    try {
      const res = await fetch(u, { cache: "force-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status} on ${u}`);
      const blob = await res.blob();
      return URL.createObjectURL(new Blob([blob], { type: mime }));
    } catch (err) {
      lastErr = err;
      console.warn("[videoTranscode] CDN fallback", u, err);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("CDN unreachable");
}

async function loadFFmpeg() {
  if (ffmpegPromise) return ffmpegPromise;
  ffmpegPromise = (async () => {
    const { FFmpeg } = await import("@ffmpeg/ffmpeg");
    const ffmpeg = new FFmpeg();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ffmpeg.on("log", (e: any) => {
      if (e?.message) console.debug("[ffmpeg]", e.message);
    });

    const coreJs = await fetchAsBlobUrl(
      CORE_BASES_ESM.map((b) => `${b}/ffmpeg-core.js`),
      "text/javascript",
    );
    const coreWasm = await fetchAsBlobUrl(
      CORE_BASES_ESM.map((b) => `${b}/ffmpeg-core.wasm`),
      "application/wasm",
    );

    const loadPromise = ffmpeg.load({
      coreURL: coreJs,
      wasmURL: coreWasm,
      // PAS de classWorkerURL : on laisse Vite bundler le worker natif.
    });
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Timeout chargement ffmpeg (90s)")), 90_000),
    );
    await Promise.race([loadPromise, timeout]);
    return ffmpeg;
  })().catch((err) => {
    ffmpegPromise = null;
    throw err;
  });
  return ffmpegPromise;
}

/**
 * Renvoie true si le navigateur sait décoder ce fichier vidéo.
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

  let lastTick = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const onProg = (ev: any) => {
    lastTick = Date.now();
    if (!onProgress) return;
    const r = typeof ev?.progress === "number" ? ev.progress : 0;
    onProgress({ phase: "transcode", ratio: Math.min(1, Math.max(0, r)) });
  };
  let durationSec = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const onLog = (e: any) => {
    const msg: string = e?.message || "";
    if (!durationSec) {
      const m = msg.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) durationSec = (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
    }
    const t = msg.match(/time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (t && durationSec && onProgress) {
      const cur = (+t[1]) * 3600 + (+t[2]) * 60 + parseFloat(t[3]);
      onProgress({ phase: "transcode", ratio: Math.min(0.99, cur / durationSec) });
      lastTick = Date.now();
    }
  };
  ffmpeg.on("progress", onProg);
  ffmpeg.on("log", onLog);

  const watchdog = setInterval(() => {
    if (Date.now() - lastTick > 90_000) {
      console.warn("[videoTranscode] watchdog: aucun signe de vie ffmpeg");
    }
  }, 15_000);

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
    onProgress?.({ phase: "transcode", ratio: 1 });
    return new File([blob], `${baseName}.mp4`, { type: "video/mp4" });
  } finally {
    clearInterval(watchdog);
    ffmpeg.off("progress", onProg);
    ffmpeg.off("log", onLog);
    try { await ffmpeg.deleteFile(inputName); } catch { /* noop */ }
    try { await ffmpeg.deleteFile(outputName); } catch { /* noop */ }
  }
}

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

  return await transcodeToMp4H264(file, onProgress);
}
