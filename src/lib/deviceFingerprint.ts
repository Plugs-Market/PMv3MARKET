/**
 * Device fingerprinting combining 3 independent signals:
 *  - Canvas: text + shape rendering hash (GPU/driver/fonts)
 *  - WebGL:  vendor/renderer/extensions/parameters
 *  - Audio:  OfflineAudioContext oscillator output hash
 *
 * Each signal is hashed independently (SHA-256, hex). The combined hash is
 * SHA-256(canvas|webgl|audio). Results are cached per browser session.
 */

const CACHE_KEY = "pm_device_fp_v1";

export interface DeviceFingerprint {
  canvas: string;
  webgl: string;
  audio: string;
  combined: string;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function canvasSignal(): Promise<string> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 280;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "no-canvas";
    ctx.textBaseline = "top";
    ctx.font = "14px 'Arial'";
    ctx.fillStyle = "#f60";
    ctx.fillRect(125, 1, 62, 20);
    ctx.fillStyle = "#069";
    ctx.fillText("Plugs Market 🔒 fp-v1", 2, 15);
    ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
    ctx.fillText("Plugs Market 🔒 fp-v1", 4, 17);
    ctx.beginPath();
    ctx.arc(50, 30, 20, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.fillStyle = "rgb(255,0,255)";
    ctx.fill();
    return await sha256Hex(canvas.toDataURL());
  } catch {
    return "err-canvas";
  }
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
      gl.MAX_TEXTURE_SIZE,
      gl.MAX_RENDERBUFFER_SIZE,
      gl.MAX_VIEWPORT_DIMS,
      gl.MAX_VERTEX_ATTRIBS,
      gl.MAX_VERTEX_UNIFORM_VECTORS,
      gl.MAX_FRAGMENT_UNIFORM_VECTORS,
    ].map((p) => {
      try { return String(gl.getParameter(p)); } catch { return "?"; }
    });
    const exts = (gl.getSupportedExtensions() || []).sort().join(",");
    const payload = [vendor, renderer, version, shading, ...params, exts].join("|");
    return await sha256Hex(payload);
  } catch {
    return "err-webgl";
  }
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
    const setOrDefault = (p: AudioParam | undefined, v: number) => {
      try { p?.setValueAtTime?.(v, ctx.currentTime); } catch {}
    };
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
      const startResult: any = ctx.startRendering();
      if (startResult && typeof startResult.then === "function") {
        startResult.then(resolve, reject);
      }
      setTimeout(() => reject(new Error("audio-timeout")), 1500);
    });

    const data = buffer.getChannelData(0);
    // Sum a stable slice
    let sum = 0;
    for (let i = 4500; i < 5000; i++) sum += Math.abs(data[i] || 0);
    return await sha256Hex(sum.toString());
  } catch {
    return "err-audio";
  }
}

let _inFlight: Promise<DeviceFingerprint> | null = null;

export async function getDeviceFingerprint(): Promise<DeviceFingerprint> {
  try {
    const cached = sessionStorage.getItem(CACHE_KEY);
    if (cached) return JSON.parse(cached) as DeviceFingerprint;
  } catch {}
  if (_inFlight) return _inFlight;

  _inFlight = (async () => {
    const [canvas, webgl, audio] = await Promise.all([
      canvasSignal(),
      webglSignal(),
      audioSignal(),
    ]);
    const combined = await sha256Hex(`${canvas}|${webgl}|${audio}`);
    const fp: DeviceFingerprint = { canvas, webgl, audio, combined };
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(fp)); } catch {}
    return fp;
  })();

  try {
    return await _inFlight;
  } finally {
    _inFlight = null;
  }
}
