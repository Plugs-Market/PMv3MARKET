/**
 * Device fingerprinting v2 — combine hardware signals + un install_id
 * persistant pour garantir l'unicité par navigateur, même quand iOS Safari /
 * Telegram WebView normalise canvas/webgl/audio à des valeurs identiques
 * pour tous les iPhones du même iOS.
 *
 * Signaux:
 *  - canvas (texte + formes)
 *  - webgl  (vendor/renderer/extensions/paramètres)
 *  - audio  (OfflineAudioContext)
 *  - env    (screen, dpr, timezone, langs, hardware, touch, plugins, fonts,
 *            performance, codecs vidéo/audio, intl, navigator features...)
 *  - install_id : UUID v4 persisté en localStorage + (best-effort) IndexedDB
 *    + cookie js (fallback) -> survit aux purges partielles.
 *
 * combined = sha256(canvas|webgl|audio|env|install_id)
 */

const CACHE_KEY = "pm_device_fp_v3";
const INSTALL_KEY = "pm_install_id_v1";
const COOKIE_INSTALL_KEY = "pm_iid";
const IDB_NAME = "pm_install_db";
const IDB_STORE = "kv";

export interface DeviceFingerprint {
  canvas: string;
  webgl: string;
  audio: string;
  env: string;
  install_id: string;
  combined: string;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function uuid(): string {
  try { return crypto.randomUUID(); } catch {}
  // Fallback RFC4122 v4
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

function readCookie(name: string): string | null {
  try {
    const raw = document.cookie || "";
    for (const part of raw.split(/;\s*/)) {
      const eq = part.indexOf("=");
      if (eq > 0 && part.slice(0, eq) === name) {
        return decodeURIComponent(part.slice(eq + 1));
      }
    }
  } catch {}
  return null;
}

function writeCookie(name: string, value: string) {
  try {
    const twoYears = 60 * 60 * 24 * 365 * 2;
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${twoYears}; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {}
}

function idbGet(key: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore(IDB_STORE); } catch {} };
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, "readonly");
          const store = tx.objectStore(IDB_STORE);
          const g = store.get(key);
          g.onsuccess = () => resolve(typeof g.result === "string" ? g.result : null);
          g.onerror = () => resolve(null);
        } catch { resolve(null); }
      };
    } catch { resolve(null); }
  });
}

function idbSet(key: string, value: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore(IDB_STORE); } catch {} };
      req.onerror = () => resolve();
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(value, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch { resolve(); }
      };
    } catch { resolve(); }
  });
}

async function getInstallId(): Promise<string> {
  // 1) localStorage (le plus durable côté UX)
  let id: string | null = null;
  try { id = localStorage.getItem(INSTALL_KEY); } catch {}
  // 2) IndexedDB (survit à certaines purges localStorage)
  if (!id) id = await idbGet(INSTALL_KEY).catch(() => null);
  // 3) cookie JS de fallback
  if (!id) id = readCookie(COOKIE_INSTALL_KEY);

  if (!id || !/^[a-f0-9-]{16,64}$/i.test(id)) {
    id = uuid();
  }

  // Re-écrit partout pour resynchroniser les stores qui auraient été vidés.
  try { localStorage.setItem(INSTALL_KEY, id); } catch {}
  idbSet(INSTALL_KEY, id).catch(() => {});
  writeCookie(COOKIE_INSTALL_KEY, id);
  return id;
}

async function canvasSignal(): Promise<string> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 80;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "no-canvas";
    ctx.textBaseline = "top";
    ctx.font = "14px 'Arial'";
    ctx.fillStyle = "#f60";
    ctx.fillRect(125, 1, 62, 20);
    ctx.fillStyle = "#069";
    ctx.fillText("Plugs Market 🔒 fp-v2", 2, 15);
    ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
    ctx.fillText("Plugs Market 🔒 fp-v2", 4, 17);
    ctx.beginPath();
    ctx.arc(50, 30, 20, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.fillStyle = "rgb(255,0,255)";
    ctx.fill();
    // Forme additionnelle pour plus d'entropie
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(10, 50, 280, 25);
    return await sha256Hex(canvas.toDataURL());
  } catch { return "err-canvas"; }
}

async function webglSignal(): Promise<string> {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return "no-webgl";
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const version = gl.getParameter(gl.VERSION);
    const shading = gl.getParameter(gl.SHADING_LANGUAGE_VERSION);
    const params = [
      gl.MAX_TEXTURE_SIZE, gl.MAX_RENDERBUFFER_SIZE, gl.MAX_VIEWPORT_DIMS,
      gl.MAX_VERTEX_ATTRIBS, gl.MAX_VERTEX_UNIFORM_VECTORS, gl.MAX_FRAGMENT_UNIFORM_VECTORS,
      gl.MAX_TEXTURE_IMAGE_UNITS, gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS, gl.ALIASED_LINE_WIDTH_RANGE,
      gl.ALIASED_POINT_SIZE_RANGE,
    ].map((p) => { try { return String(gl.getParameter(p)); } catch { return "?"; } });
    const exts = (gl.getSupportedExtensions() || []).sort().join(",");
    return await sha256Hex([vendor, renderer, version, shading, ...params, exts].join("|"));
  } catch { return "err-webgl"; }
}

async function audioSignal(): Promise<string> {
  try {
    const AC: typeof OfflineAudioContext =
      (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
    if (!AC) return "no-audio";
    const ctx = new AC(1, 44100, 44100);
    const oscillator = ctx.createOscillator();
    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(10000, ctx.currentTime);
    const compressor = ctx.createDynamicsCompressor();
    const setOrDefault = (p: AudioParam | undefined, v: number) => { try { p?.setValueAtTime?.(v, ctx.currentTime); } catch {} };
    setOrDefault((compressor as any).threshold, -50);
    setOrDefault((compressor as any).knee, 40);
    setOrDefault((compressor as any).ratio, 12);
    setOrDefault((compressor as any).attack, 0);
    setOrDefault((compressor as any).release, 0.25);
    oscillator.connect(compressor);
    compressor.connect(ctx.destination);
    oscillator.start(0);
    const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
      ctx.oncomplete = (e) => resolve(e.renderedBuffer);
      const r: any = ctx.startRendering();
      if (r && typeof r.then === "function") r.then(resolve, reject);
      setTimeout(() => reject(new Error("audio-timeout")), 1500);
    });
    const data = buffer.getChannelData(0);
    let sum = 0;
    for (let i = 4500; i < 5000; i++) sum += Math.abs(data[i] || 0);
    return await sha256Hex(sum.toString());
  } catch { return "err-audio"; }
}

/**
 * envHardwareSignal — env limité aux signaux **strictement hardware**.
 * Volontairement SANS user-agent / plateforme / langue / timezone / plugins :
 * ces champs varient entre Safari, Telegram WebView, Chrome, etc. sur le même
 * appareil. On veut que `fp_combined` (qui inclut ce signal) reste identique
 * pour les différents navigateurs/comptes d'un même utilisateur.
 */
async function envHardwareSignal(): Promise<string> {
  try {
    const n: any = navigator;
    const s = screen || ({} as any);
    const video = document.createElement("video");
    const audio = document.createElement("audio");
    const codecs = [
      `mp4:${video.canPlayType('video/mp4; codecs="avc1.42E01E"')}`,
      `webm:${video.canPlayType('video/webm; codecs="vp9"')}`,
      `hevc:${video.canPlayType('video/mp4; codecs="hvc1"')}`,
      `av1:${video.canPlayType('video/mp4; codecs="av01.0.05M.08"')}`,
      `aac:${audio.canPlayType('audio/mp4; codecs="mp4a.40.2"')}`,
      `opus:${audio.canPlayType('audio/ogg; codecs="opus"')}`,
    ].join(";");

    // --- Entropie additionnelle utile sur iOS (où canvas/webgl/audio sont
    //     normalisés et identiques entre iPhones du même modèle/iOS) ---
    const glExtra = (() => {
      try {
        const c = document.createElement("canvas");
        const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
        if (!gl) return "no-gl2";
        const prec = (["VERTEX_SHADER", "FRAGMENT_SHADER"] as const)
          .flatMap((sh) =>
            (["HIGH_FLOAT", "MEDIUM_FLOAT", "LOW_FLOAT", "HIGH_INT", "MEDIUM_INT", "LOW_INT"] as const).map((p) => {
              try {
                const r = gl.getShaderPrecisionFormat((gl as any)[sh], (gl as any)[p]);
                return r ? `${r.rangeMin},${r.rangeMax},${r.precision}` : "?";
              } catch { return "?"; }
            }),
          )
          .join("/");
        const aniso = (() => {
          try {
            const e: any = gl.getExtension("EXT_texture_filter_anisotropic");
            return e ? String(gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : "0";
          } catch { return "0"; }
        })();
        return `${prec}|aniso:${aniso}`;
      } catch { return "err-gl2"; }
    })();

    const audioHw = (() => {
      try {
        const AC: any = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!AC) return "no-ac";
        const ctx = new AC();
        const sig = [
          `sr:${ctx.sampleRate}`,
          `bl:${typeof ctx.baseLatency === "number" ? ctx.baseLatency.toFixed(6) : "?"}`,
          `ch:${ctx.destination?.maxChannelCount ?? "?"}`,
        ].join(",");
        try { ctx.close?.(); } catch {}
        return sig;
      } catch { return "err-ac"; }
    })();

    const media = (() => {
      try {
        const mq = (q: string) => (window.matchMedia?.(q)?.matches ? 1 : 0);
        return [
          `p3:${mq("(color-gamut: p3)")}`,
          `rec2020:${mq("(color-gamut: rec2020)")}`,
          `hdr:${mq("(dynamic-range: high)")}`,
          `hover:${mq("(hover: hover)")}`,
          `pointer:${mq("(pointer: coarse)") ? "coarse" : "fine"}`,
          `refresh:${mq("(min-resolution: 3dppx)")}`,
        ].join(",");
      } catch { return "err-media"; }
    })();

    const quota = await (async () => {
      try {
        const est: any = await (navigator as any)?.storage?.estimate?.();
        if (!est?.quota) return "0";
        // Arrondi (Go) : stable dans le temps mais varie selon la capacité réelle
        // et le remplissage du téléphone → forte entropie entre iPhones.
        return String(Math.round(est.quota / (1024 * 1024 * 1024) * 4) / 4);
      } catch { return "0"; }
    })();

    const payload = [
      `screen:${s.width}x${s.height}@${(window as any).devicePixelRatio || 1}`,
      `avail:${s.availWidth}x${s.availHeight}`,
      `color:${s.colorDepth}|${s.pixelDepth}`,
      `hc:${n.hardwareConcurrency || 0}`,
      `mem:${n.deviceMemory || 0}`,
      `touch:${n.maxTouchPoints || 0}`,
      `codecs:${codecs}`,
      `gl2:${glExtra}`,
      `ac:${audioHw}`,
      `media:${media}`,
      `quota:${quota}`,
    ].join("||");
    return await sha256Hex(payload);
  } catch { return "err-envhw"; }
}


async function envSignal(): Promise<string> {
  try {
    const n: any = navigator;
    const s = screen || ({} as any);
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } })();
    const locale = (() => { try { return Intl.DateTimeFormat().resolvedOptions().locale || ""; } catch { return ""; } })();
    const num = (() => { try { return new Intl.NumberFormat().format(1234567.89); } catch { return ""; } })();
    const dateFmt = (() => { try { return new Intl.DateTimeFormat().format(new Date(1700000000000)); } catch { return ""; } })();
    const tzOffset = new Date().getTimezoneOffset();

    const langs = Array.isArray(n.languages) ? n.languages.join(",") : (n.language || "");
    const plugins = (() => {
      try { return Array.from(n.plugins || []).map((p: any) => `${p.name}|${p.filename}`).sort().join(";"); } catch { return ""; }
    })();
    const mime = (() => {
      try { return Array.from(n.mimeTypes || []).map((m: any) => m.type).sort().join(","); } catch { return ""; }
    })();

    // Codecs supportés -> varient sensiblement entre versions iOS / appareils
    const video = document.createElement("video");
    const audio = document.createElement("audio");
    const codecs = [
      `mp4:${video.canPlayType('video/mp4; codecs="avc1.42E01E"')}`,
      `webm:${video.canPlayType('video/webm; codecs="vp9"')}`,
      `hevc:${video.canPlayType('video/mp4; codecs="hvc1"')}`,
      `av1:${video.canPlayType('video/mp4; codecs="av01.0.05M.08"')}`,
      `aac:${audio.canPlayType('audio/mp4; codecs="mp4a.40.2"')}`,
      `opus:${audio.canPlayType('audio/ogg; codecs="opus"')}`,
    ].join(";");

    // Détection rapide de fonts (test largeur)
    const fonts = (() => {
      try {
        const test = document.createElement("span");
        test.style.cssText = "position:absolute;left:-9999px;font-size:72px;visibility:hidden;";
        test.textContent = "mmmmmmmmmmlli";
        document.body.appendChild(test);
        const measure = (f: string) => { test.style.fontFamily = `'${f}',monospace`; return test.offsetWidth + "x" + test.offsetHeight; };
        const list = ["Arial","Helvetica","Times","Courier","Verdana","Georgia","Palatino","Garamond","Comic Sans MS","Trebuchet MS","Impact","Tahoma","Andale Mono","Apple Color Emoji","Helvetica Neue","San Francisco","Segoe UI"];
        const sig = list.map((f) => `${f}:${measure(f)}`).join(",");
        document.body.removeChild(test);
        return sig;
      } catch { return ""; }
    })();

    const payload = [
      `ua:${n.userAgent || ""}`,
      `plat:${n.platform || ""}`,
      `vendor:${n.vendor || ""}`,
      `langs:${langs}`,
      `tz:${tz}|${tzOffset}`,
      `locale:${locale}`,
      `intl:${num}|${dateFmt}`,
      `screen:${s.width}x${s.height}@${(window as any).devicePixelRatio || 1}`,
      `avail:${s.availWidth}x${s.availHeight}`,
      `color:${s.colorDepth}|${s.pixelDepth}`,
      `hc:${n.hardwareConcurrency || 0}`,
      `mem:${n.deviceMemory || 0}`,
      `touch:${n.maxTouchPoints || 0}`,
      `cookie:${n.cookieEnabled ? 1 : 0}`,
      `dnt:${n.doNotTrack || ""}`,
      `pdf:${n.pdfViewerEnabled ? 1 : 0}`,
      `webdriver:${n.webdriver ? 1 : 0}`,
      `plugins:${plugins}`,
      `mime:${mime}`,
      `codecs:${codecs}`,
      `fonts:${fonts}`,
    ].join("||");
    return await sha256Hex(payload);
  } catch { return "err-env"; }
}

let _inFlight: Promise<DeviceFingerprint> | null = null;

export async function getDeviceFingerprint(): Promise<DeviceFingerprint> {
  try {
    const cached = sessionStorage.getItem(CACHE_KEY);
    if (cached) {
      const fp = JSON.parse(cached) as DeviceFingerprint;
      if (fp.install_id && fp.combined) return fp;
    }
  } catch {}
  if (_inFlight) return _inFlight;

  _inFlight = (async () => {
    const [canvas, webgl, audio, env, envHw, install_id] = await Promise.all([
      canvasSignal(), webglSignal(), audioSignal(), envSignal(), envHardwareSignal(), getInstallId(),
    ]);
    // combined = hardware (canvas+webgl+audio+envHw) → identique entre
    // navigateurs/comptes du même appareil sur desktop/Android.
    // Sur iOS (Safari/WebView), ces signaux sont normalisés par Apple : deux
    // iPhones différents produisent le même hash. On y ajoute donc l'install_id
    // persistant pour éviter de fusionner des utilisateurs distincts.
    const isApple = (() => {
      try {
        const n: any = navigator;
        const ua = n.userAgent || "";
        return /iPhone|iPad|iPod/i.test(ua) ||
          (/Mac/i.test(n.platform || "") && (n.maxTouchPoints || 0) > 1) ||
          /^Apple/i.test(n.vendor || "");
      } catch { return false; }
    })();
    const base = `${canvas}|${webgl}|${audio}|${envHw}`;
    const combined = await sha256Hex(isApple ? `${base}|iid:${install_id}` : base);

    const fp: DeviceFingerprint = { canvas, webgl, audio, env, install_id, combined };
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(fp)); } catch {}
    return fp;
  })();

  try { return await _inFlight; } finally { _inFlight = null; }
}

