/**
 * Extracts the first visible frame of a video as a data URL, so we can use it
 * as a `poster` instead of the black box mobile browsers show before play.
 *
 * Results are cached in-memory per URL so we never decode the same video twice
 * during a session.
 */

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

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
      const finish = (result: string | null) => {
        if (done) return;
        done = true;
        cleanup();
        if (result) cache.set(url, result);
        resolve(result);
      };
      const cleanup = () => {
        video.removeAttribute("src");
        try { video.load(); } catch { /* ignore */ }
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
          finish(canvas.toDataURL("image/jpeg", 0.7));
        } catch {
          // CORS taint or other error → no poster, fall back silently.
          finish(null);
        }
      };

      video.addEventListener("loadeddata", () => {
        // Seek a touch past 0 to avoid pure-black intro frames.
        try { video.currentTime = Math.min(0.1, (video.duration || 1) / 2); }
        catch { capture(); }
      });
      video.addEventListener("seeked", capture);
      video.addEventListener("error", () => finish(null));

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
