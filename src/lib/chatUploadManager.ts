/**
 * Global, persistent chat upload manager.
 *
 * Goals:
 * 1. Uploads continue when the user switches tabs, minimises the window,
 *    or navigates to another route inside the SPA (component unmounts but
 *    the XHR keeps running because it lives at module scope).
 * 2. Perceived speed: when the user picks a file, we immediately request
 *    signed upload URLs in the background (`prewarm`) so by the time
 *    they hit "send", the round-trip is already paid for.
 * 3. A Screen Wake Lock is requested while at least one upload is in
 *    flight, to keep mobile browsers from throttling network/JS.
 */

export type PreparedUpload = { path: string; token: string; posterPath?: string; posterToken?: string };

type PrepResponse = {
  success: boolean;
  uploads?: PreparedUpload[];
  error?: string;
};

type AuthBody = { session_token?: string; tg_init_data?: string };

const prepCache = new WeakMap<File, Promise<PreparedUpload>>();
const activeXhrs = new Set<XMLHttpRequest>();
let wakeLock: WakeLockSentinel | null = null;

interface WakeLockSentinel {
  release: () => Promise<void>;
  released: boolean;
}

async function acquireWakeLock() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinel> } };
    if (!nav.wakeLock || wakeLock) return;
    wakeLock = await nav.wakeLock.request("screen");
    typeof wakeLock?.release === "function" && (wakeLock as unknown as { addEventListener?: (e: string, cb: () => void) => void })
      .addEventListener?.("release", () => { wakeLock = null; });
  } catch {
    /* ignore – best effort only */
  }
}

async function releaseWakeLockIfIdle() {
  if (activeXhrs.size > 0) return;
  try {
    await wakeLock?.release();
  } catch { /* ignore */ }
  wakeLock = null;
}

// Re-acquire the wake lock when the user returns to the tab during an upload.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && activeXhrs.size > 0) {
      void acquireWakeLock();
    }
  });
}

const fnUrl = () => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/group-chat`;
const apiKey = () => import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

/**
 * Request a single signed upload URL for a file. Cached per File instance,
 * so calling it from `handleImageSelect` and again from `handleSendImage`
 * only does one network round trip.
 */
export function prewarmUpload(file: File, auth: AuthBody): Promise<PreparedUpload> {
  const existing = prepCache.get(file);
  if (existing) return existing;
  const p = (async () => {
    const res = await fetch(fnUrl(), {
      method: "POST",
      headers: { apikey: apiKey(), "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "prepare_image_uploads",
        ...auth,
        files: [{ type: file.type, size: file.size }],
      }),
    });
    const json: PrepResponse = await res.json();
    if (!json?.success || !Array.isArray(json.uploads) || json.uploads.length !== 1) {
      // Invalidate so a retry can re-fetch.
      prepCache.delete(file);
      throw new Error(json?.error || "Préparation upload échouée");
    }
    return json.uploads[0];
  })();
  prepCache.set(file, p);
  // Don't keep failed promise in cache.
  p.catch(() => { prepCache.delete(file); });
  return p;
}

/**
 * Upload a single file via direct PUT to storage with progress reporting.
 * The XHR is tracked at module scope so it survives React unmounts.
 */
export function uploadFile(
  file: File,
  prepared: PreparedUpload,
  onProgress: (ratio: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const supaBase = import.meta.env.VITE_SUPABASE_URL;
    const xhr = new XMLHttpRequest();
    const url = `${supaBase}/storage/v1/object/upload/sign/chat-images/${prepared.path}?token=${encodeURIComponent(prepared.token)}`;
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      activeXhrs.delete(xhr);
      void releaseWakeLockIfIdle();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new Error(`Upload failed: ${xhr.status}`));
      }
    };
    xhr.onerror = () => {
      activeXhrs.delete(xhr);
      void releaseWakeLockIfIdle();
      reject(new Error("Network error during upload"));
    };
    xhr.onabort = () => {
      activeXhrs.delete(xhr);
      void releaseWakeLockIfIdle();
      reject(new Error("Upload aborted"));
    };
    activeXhrs.add(xhr);
    void acquireWakeLock();
    xhr.send(file);
  });
}

export function uploadVideoPoster(
  file: File,
  prepared: PreparedUpload,
): Promise<void> {
  if (!prepared.posterPath || !prepared.posterToken) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const supaBase = import.meta.env.VITE_SUPABASE_URL;
    const xhr = new XMLHttpRequest();
    const url = `${supaBase}/storage/v1/object/upload/sign/chat-images/${prepared.posterPath}?token=${encodeURIComponent(prepared.posterToken ?? "")}`;
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "image/jpeg");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.onload = () => {
      activeXhrs.delete(xhr);
      void releaseWakeLockIfIdle();
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Poster upload failed: ${xhr.status}`));
    };
    xhr.onerror = () => {
      activeXhrs.delete(xhr);
      void releaseWakeLockIfIdle();
      reject(new Error("Network error during poster upload"));
    };
    xhr.onabort = () => {
      activeXhrs.delete(xhr);
      void releaseWakeLockIfIdle();
      reject(new Error("Poster upload aborted"));
    };
    activeXhrs.add(xhr);
    void acquireWakeLock();
    xhr.send(file);
  });
}

export function commitUploads(paths: string[], auth: AuthBody) {
  return fetch(fnUrl(), {
    method: "POST",
    headers: { apikey: apiKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ action: "commit_image_uploads", ...auth, paths }),
  }).then((r) => r.json());
}

export function hasActiveUploads() {
  return activeXhrs.size > 0;
}

// Warn the user before fully closing the tab if uploads are in flight.
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (activeXhrs.size > 0) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}
