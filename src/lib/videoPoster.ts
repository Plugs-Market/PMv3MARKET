/**
 * Extracts an early visible frame of a video as a data URL, so we can use it
 * as a `poster` instead of the black box mobile browsers show before play.
 *
 * Results are cached in-memory per URL so we never decode the same video twice
 * during a session.
 */

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

const TENTH_FRAME_FALLBACK_TIME = 10 / 30; // Browser APIs rarely expose FPS; 30fps is the safest mobile fallback.

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export function getDerivedVideoPosterUrl(url: string): string | undefined {
  if (!/^https?:\/\//i.test(url)) return undefined;
  try {
    const u = new URL(url);
    const nextPath = u.pathname.replace(/\.(mp4|webm|mov)$/i, ".poster.jpg");
    if (nextPath === u.pathname) return undefined;
    u.pathname = nextPath;
    u.search = "";
    return u.toString();
  } catch {
    return undefined;
  }
}

export function getCachedPoster(url: string): string | undefined {
  return cache.get(url);
}

export function extractVideoPoster(url: string): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  const cached = cache.get(url);
  if (cached) return Promise.resolve(cached);
  const existing = inflight.get(url);
  if (existing) return existing;

  const p = new Promise<string | null>((resolve) => {
    try {
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.src = url;

      let done = false;
      let attempt = 0;
      let frameHandle: number | null = null;
      const seekPoints = [TENTH_FRAME_FALLBACK_TIME, 0.5, 0.15, 1, 2];
      const finish = (result: string | null) => {
        if (done) return;
        done = true;
        cleanup();
        if (result) cache.set(url, result);
        resolve(result);
      };
      const cleanup = () => {
        if (frameHandle !== null) {
          (video as VideoWithFrameCallback).cancelVideoFrameCallback?.(frameHandle);
          frameHandle = null;
        }
        video.removeAttribute("src");
        try { video.load(); } catch { /* ignore */ }
      };

      const isTooDark = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        try {
          const sample = ctx.getImageData(0, 0, Math.max(1, w), Math.max(1, h)).data;
          let total = 0;
          const step = Math.max(4, Math.floor(sample.length / 1200) * 4);
          let count = 0;
          for (let i = 0; i < sample.length; i += step) {
            total += sample[i] + sample[i + 1] + sample[i + 2];
            count += 3;
          }
          return count > 0 && total / count < 12;
        } catch { return false; }
      };

      const seekNext = () => {
        try {
          const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
          video.currentTime = Math.min(seekPoints[attempt] ?? TENTH_FRAME_FALLBACK_TIME, Math.max(0.05, duration - 0.05));
        } catch { capture(); }
      };

      const captureTenthDecodedFrame = () => {
        const v = video as VideoWithFrameCallback;
        if (!v.requestVideoFrameCallback) { seekNext(); return; }
        let frames = 0;
        const onFrame = () => {
          if (done) return;
          frames += 1;
          if (frames >= 10) { capture(); return; }
          frameHandle = v.requestVideoFrameCallback?.(onFrame) ?? null;
        };
        frameHandle = v.requestVideoFrameCallback(onFrame);
        const playPromise = video.play();
        if (typeof playPromise?.then === "function") playPromise.catch(() => seekNext());
      };

      const capture = () => {
        try {
          const w = video.videoWidth;
          const h = video.videoHeight;
          if (!w || !h) return finish(null);
          // Downscale to ~480px wide max — posters don't need full res.
          const scale = Math.min(1, 480 / w);
          const cw = Math.round(w * scale);
          const ch = Math.round(h * scale);
          const canvas = document.createElement("canvas");
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext("2d");
          if (!ctx) return finish(null);
          ctx.drawImage(video, 0, 0, cw, ch);
          if (isTooDark(ctx, cw, ch) && attempt < seekPoints.length - 1) {
            attempt += 1;
            seekNext();
            return;
          }
          finish(canvas.toDataURL("image/jpeg", 0.7));
        } catch {
          // CORS taint or other error → no poster, fall back silently.
          finish(null);
        }
      };

      video.addEventListener("loadedmetadata", captureTenthDecodedFrame, { once: true });
      video.addEventListener("seeked", capture);
      video.addEventListener("loadeddata", () => { if (video.currentTime >= TENTH_FRAME_FALLBACK_TIME - 0.03) capture(); });
      video.addEventListener("error", () => finish(null));
      try { video.load(); } catch { /* ignore */ }

      // Hard timeout so we never hang forever on slow networks.
      setTimeout(() => finish(null), 8000);
    } catch {
      resolve(null);
    }
  });

  inflight.set(url, p);
  p.finally(() => inflight.delete(url));
  return p;
}

export async function createVideoPosterFile(source: File | string): Promise<File | null> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  try {
    const dataUrl = await extractVideoPoster(url);
    if (!dataUrl) return null;
    const blob = await fetch(dataUrl).then((r) => r.blob());
    if (!blob.size) return null;
    return new File([blob], "poster.jpg", { type: "image/jpeg" });
  } catch {
    return null;
  } finally {
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}
