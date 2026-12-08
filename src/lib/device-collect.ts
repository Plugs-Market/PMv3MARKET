export type MiniAppDeviceSignals = Record<string, string>;

type TelegramWindow = Window & {
  Telegram?: { WebApp?: { version?: string; platform?: string } };
};

type DeviceNavigator = Navigator & {
  deviceMemory?: number;
  userAgentData?: { platform?: string };
};

const safeText = (value: unknown, max = 120): string =>
  typeof value === "string" ? value.trim().slice(0, max) : String(value ?? "").slice(0, max);

async function sha(text: string): Promise<string> {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  } catch {
    return "";
  }
}

function canvasSignal(): string {
  try {
    const c = document.createElement("canvas");
    c.width = 240; c.height = 60;
    const ctx = c.getContext("2d");
    if (!ctx) return "";
    ctx.textBaseline = "top";
    ctx.font = "16px 'Arial'";
    ctx.fillStyle = "#f60"; ctx.fillRect(100, 1, 62, 20);
    ctx.fillStyle = "#069"; ctx.fillText("PMv3 Device ✓ 🧩 ÆØ", 2, 15);
    ctx.fillStyle = "rgba(102,204,0,0.7)"; ctx.fillText("PMv3 Device ✓ 🧩 ÆØ", 4, 17);
    ctx.globalCompositeOperation = "multiply";
    ctx.beginPath(); ctx.arc(50, 30, 25, 0, Math.PI * 2); ctx.fillStyle = "rgb(255,0,255)"; ctx.fill();
    return c.toDataURL();
  } catch {
    return "";
  }
}

function webglSignal(): { vendor: string; renderer: string; raw: string } {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl") || c.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return { vendor: "", renderer: "", raw: "" };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const vendor = String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
    const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const params = [gl.MAX_TEXTURE_SIZE, gl.MAX_RENDERBUFFER_SIZE, gl.MAX_VERTEX_ATTRIBS, gl.MAX_VARYING_VECTORS, gl.ALIASED_LINE_WIDTH_RANGE]
      .map((p) => String(gl.getParameter(p))).join("|");
    return { vendor, renderer, raw: `${vendor}|${renderer}|${params}|${(gl.getSupportedExtensions() ?? []).join(",")}` };
  } catch {
    return { vendor: "", renderer: "", raw: "" };
  }
}

async function audioSignal(): Promise<string> {
  try {
    const Ctx = (window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext
      ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!Ctx) return "";
    const ctx = new Ctx(1, 5000, 44100);
    const osc = ctx.createOscillator();
    osc.type = "triangle"; osc.frequency.value = 10000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -50; comp.knee.value = 40; comp.ratio.value = 12; comp.attack.value = 0; comp.release.value = 0.25;
    osc.connect(comp); comp.connect(ctx.destination); osc.start(0);
    const buf = await ctx.startRendering();
    const data = buf.getChannelData(0);
    let sum = 0;
    for (let i = 4500; i < 5000; i++) sum += Math.abs(data[i] ?? 0);
    return sum.toString();
  } catch {
    return "";
  }
}

/** Détecte l'UA figé d'Apple (iOS 26+ annonce toujours « 18_x »). */
export function detectIosVersion(ua: string, modernFeatures: boolean): string {
  const m = /OS (\d+)[_.](\d+)/.exec(ua);
  if (!/iPhone|iPad|iPod/.test(ua) || !m) return "";
  const major = Number(m[1]);
  if (major === 18 && modernFeatures) return "iOS 26 ou plus récent (version masquée par Apple)";
  return `iOS ${m[1]}.${m[2]}`;
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

const DEVICE_ID_KEY = "pmv2_device_id";

/**
 * 4.103.2 — Identifiant aléatoire propre à l'appareil (Telegram DeviceStorage, sinon localStorage).
 * Sur iOS, tous les iPhone d'un même modèle ont les mêmes signaux : seul cet identifiant les distingue.
 */
async function getDeviceId(): Promise<string> {
  const ds = (window as any).Telegram?.WebApp?.DeviceStorage;
  const dsGet = (): Promise<string> => new Promise((res) => {
    try { ds.getItem(DEVICE_ID_KEY, (err: unknown, v?: string | null) => res(!err && typeof v === "string" ? v : "")); }
    catch { res(""); }
  });
  const dsSet = (v: string) => { try { ds?.setItem?.(DEVICE_ID_KEY, v, () => {}); } catch { /* ignore */ } };
  let id = "";
  if (ds?.getItem) id = await withTimeout(dsGet(), 800, "");
  if (!id) { try { id = localStorage.getItem(DEVICE_ID_KEY) || ""; } catch { /* ignore */ } }
  const valid = /^[0-9a-f-]{32,36}$/i.test(id);
  if (!valid) {
    try { id = crypto.randomUUID(); } catch { id = ""; }
  }
  if (id) {
    try { localStorage.setItem(DEVICE_ID_KEY, id); } catch { /* ignore */ }
    if (ds?.setItem) dsSet(id);
  }
  return id;
}

export async function collectMiniAppDevice(): Promise<MiniAppDeviceSignals> {
  const nav = navigator as DeviceNavigator;
  const telegram = (window as TelegramWindow).Telegram?.WebApp;
  const screen = `${window.screen.width}×${window.screen.height}@${window.devicePixelRatio || 1}`;
  const gl = webglSignal();
  const modern = typeof CSS !== "undefined" && CSS.supports?.("anchor-name: --a") === true;
  const [canvasHash, webglHash, audioHash, deviceId] = await Promise.all([
    sha(canvasSignal()),
    sha(gl.raw),
    withTimeout(audioSignal().then(sha), 1500, ""),
    getDeviceId().catch(() => ""),
  ]);
  const osVersion = detectIosVersion(nav.userAgent, modern);
  const language = safeText(nav.language || "Inconnue", 32);
  const timezone = safeText(Intl.DateTimeFormat().resolvedOptions().timeZone || "Inconnu", 80);
  const baseSignals = [canvasHash, webglHash, audioHash, screen, nav.hardwareConcurrency, nav.maxTouchPoints].join("|");
  // Empreinte « modèle » : identique pour tous les appareils d'un même modèle → indice seulement.
  const modelHash = await sha([baseSignals, osVersion, timezone, language].join("|"));
  // Empreinte « certaine » : inclut l'identifiant propre à l'appareil.
  const hardwareHash = deviceId ? await sha(`${deviceId}|${baseSignals}`) : modelHash;
  return {
    platform: safeText(nav.userAgentData?.platform || nav.platform || "Inconnu"),
    language,
    timezone,
    screen,
    color_depth: String(window.screen.colorDepth || ""),
    memory: nav.deviceMemory ? `${nav.deviceMemory} Go` : "",
    cpu_cores: String(nav.hardwareConcurrency || ""),
    touch_points: String(nav.maxTouchPoints || 0),
    telegram_version: safeText(telegram?.version || "", 32),
    telegram_platform: safeText(telegram?.platform || "", 32),
    os_version: osVersion,
    gpu: safeText(gl.renderer, 120),
    gpu_vendor: safeText(gl.vendor, 80),
    canvas_hash: canvasHash,
    webgl_hash: webglHash,
    audio_hash: audioHash,
    hardware_hash: hardwareHash,
    model_hash: modelHash,
    hw_confidence: deviceId ? "strong" : "model",
    fp_version: "2",
  };
}

