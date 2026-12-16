/**
 * v2.258.1 — Vérification anti-robot (puzzle à glisser) dans la Mini App Telegram.
 * Le serveur dessine lui-même le fond (2 creux de formes différentes) et la pièce
 * en PNG : le navigateur ne reçoit ni positions, ni formes, ni indication du bon creux.
 */
import { createClient } from "@supabase/supabase-js";
import { deflateSync } from "zlib";
import { verifyInitData } from "@/lib/server/telegram-verify.server";

const W = 300;
const H = 160;
const TOLERANCE = 12;
const MAX_FAILS_PER_MIN = 5;
const MAX_CREATE_PER_MIN = 10;
const MAX_CREATE_PER_HOUR = 30;

type RGB = [number, number, number];
const PALETTES: RGB[][] = [
  [[14, 165, 233], [139, 92, 246], [236, 72, 153], [15, 23, 42]],
  [[250, 204, 21], [249, 115, 22], [220, 38, 38], [69, 26, 3]],
  [[34, 197, 94], [20, 184, 166], [6, 95, 70], [236, 253, 245]],
  [[244, 114, 182], [196, 181, 253], [165, 243, 252], [254, 249, 195]],
  [[30, 41, 59], [71, 85, 105], [148, 163, 184], [226, 232, 240]],
  [[124, 58, 237], [219, 39, 119], [251, 146, 60], [30, 27, 75]],
  [[2, 132, 199], [56, 189, 248], [186, 230, 253], [12, 74, 110]],
  [[132, 204, 22], [234, 179, 8], [120, 53, 15], [254, 243, 199]],
  [[239, 68, 68], [59, 130, 246], [250, 250, 250], [17, 24, 39]],
  [[16, 185, 129], [168, 85, 247], [253, 224, 71], [24, 24, 27]],
  [[251, 113, 133], [253, 186, 116], [134, 239, 172], [49, 46, 129]],
  [[99, 102, 241], [45, 212, 191], [244, 63, 94], [241, 245, 249]],
];

function db() {
  return createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
    auth: { persistSession: false },
  });
}

function rnd(min: number, max: number): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return min + (a[0] % (max - min + 1));
}
const pick = <T,>(arr: T[]): T => arr[rnd(0, arr.length - 1)];

// ---------- Formes : 4 côtés (haut, droite, bas, gauche) = -1 creux, 0 plat, 1 bosse ----------
type Sides = [number, number, number, number];
function randomSides(): Sides {
  const s: Sides = [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)];
  const idx = rnd(0, 3);
  const flip: number = rnd(0, 1) === 0 ? -1 : 1;
  if (s[0] === 0 && s[1] === 0 && s[2] === 0 && s[3] === 0) s.splice(idx, 1, flip);
  return s;
}
function differentSides(a: Sides): Sides {
  for (let i = 0; i < 50; i++) {
    const b = randomSides();
    // au moins 2 côtés différents pour que la différence soit bien visible
    if (b.filter((v, k) => v !== a[k]).length >= 2) return b;
  }
  return a.map((v) => (v === 0 ? 1 : -v)) as Sides;
}

/** Masque : point (px,py) relatif au coin du carré de taille s. */
function inShape(px: number, py: number, s: number, sides: Sides): boolean {
  const r = s / 5;
  const off = r * 0.55;
  const mids: [number, number, number, number][] = [
    [s / 2, 0, 0, -1], [s, s / 2, 1, 0], [s / 2, s, 0, 1], [0, s / 2, -1, 0],
  ];
  let inside = px >= 0 && px <= s && py >= 0 && py <= s;
  for (let k = 0; k < 4; k++) {
    const [mx, my, dx, dy] = mids[k];
    const v = sides[k];
    if (v === 0) continue;
    const cx = mx + dx * off * v;
    const cy = my + dy * off * v;
    const inCircle = (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
    if (v === 1 && inCircle) inside = true;
    if (v === -1 && inCircle) inside = false;
  }
  return inside;
}

// ---------- PNG ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function png(w: number, h: number, rgba: Uint8Array): string {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", new Uint8Array(deflateSync(raw))), chunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return "data:image/png;base64," + Buffer.from(out).toString("base64");
}

// ---------- Rendu ----------
function renderBackground(pal: RGB[]): Uint8Array {
  const img = new Uint8Array(W * H * 4);
  const [a, b] = [pick(pal), pick(pal)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = (x / W + y / H) / 2;
    const i = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) img[i + c] = a[c] * (1 - t) + b[c] * t;
    img[i + 3] = 255;
  }
  // Audit F22 : grain aléatoire sur tout le fond.
  for (let i = 0; i < img.length; i += 4) {
    for (let c = 0; c < 3; c++) img[i + c] = Math.max(0, Math.min(255, img[i + c] + rnd(-9, 9)));
  }
  const n = rnd(30, 55);
  for (let k = 0; k < n; k++) {
    const col = pick(pal);
    const alpha = rnd(30, 85) / 100;
    const cx = rnd(-10, W + 10), cy = rnd(-10, H + 10), sz = rnd(6, 38);
    const kind = rnd(0, 2);
    for (let y = Math.max(0, cy - sz); y < Math.min(H, cy + sz); y++) for (let x = Math.max(0, cx - sz); x < Math.min(W, cx + sz); x++) {
      const dx = x - cx, dy = y - cy;
      const hit = kind === 0 ? dx * dx + dy * dy <= sz * sz : kind === 1 ? Math.abs(dx) + Math.abs(dy) <= sz : Math.abs(dx) <= sz && Math.abs(dy) <= sz / 3;
      if (!hit) continue;
      const i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) img[i + c] = img[i + c] * (1 - alpha) + col[c] * alpha;
    }
  }
  return img;
}

function edge(px: number, py: number, s: number, sides: Sides): boolean {
  if (!inShape(px, py, s, sides)) return false;
  return !inShape(px - 1.5, py, s, sides) || !inShape(px + 1.5, py, s, sides) || !inShape(px, py - 1.5, s, sides) || !inShape(px, py + 1.5, s, sides);
}

/** hx,hy = coin haut-gauche de la boîte (marge r incluse). */
function carveHole(img: Uint8Array, hx: number, hy: number, s: number, sides: Sides) {
  const m = Math.ceil(s / 5);
  const box = s + 2 * m;
  // Audit F22 : assombrissement et contour légèrement différents à chaque puzzle et chaque creux.
  const dark = rnd(30, 46) / 100;
  const edgeCol = rnd(220, 245);
  for (let y = 0; y < box; y++) for (let x = 0; x < box; x++) {
    const X = hx + x, Y = hy + y;
    if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const px = x - m, py = y - m;
    if (!inShape(px, py, s, sides)) continue;
    const i = (Y * W + X) * 4;
    if (edge(px, py, s, sides)) { img[i] = img[i + 1] = img[i + 2] = edgeCol + rnd(-6, 6); }
    else for (let c = 0; c < 3; c++) img[i + c] = Math.max(0, Math.min(255, img[i + c] * dark + rnd(-10, 10)));
  }
}

function renderPiece(src: Uint8Array, hx: number, hy: number, s: number, sides: Sides): { data: string; w: number } {
  const m = Math.ceil(s / 5);
  const box = s + 2 * m;
  const pw = box;
  const out = new Uint8Array(pw * H * 4);
  // Audit F22 : la pièce n'est plus une copie exacte des pixels du bon creux (luminosité, décalage
  // et bruit tirés au hasard), ce qui empêche de la retrouver par comparaison exacte des pixels.
  const gain = rnd(100, 118) / 100;
  const shift = rnd(0, 16);
  const edgeCol = rnd(235, 255);
  for (let y = 0; y < box; y++) for (let x = 0; x < box; x++) {
    const Y = hy + y, X = hx + x;
    if (Y < 0 || Y >= H || X < 0 || X >= W) continue;
    const px = x - m, py = y - m;
    if (!inShape(px, py, s, sides)) continue;
    const o = (Y * pw + x) * 4;
    const i = (Y * W + X) * 4;
    if (edge(px, py, s, sides)) { out[o] = out[o + 1] = out[o + 2] = edgeCol; }
    else for (let c = 0; c < 3; c++) out[o + c] = Math.max(0, Math.min(255, src[i + c] * gain + shift + rnd(-14, 14)));
    out[o + 3] = 255;
  }
  return { data: png(pw, H, out), w: pw };
}

// ---------- Contrôles ----------
async function identify(initData: string) {
  if (!initData) return null;
  const user = await verifyInitData(initData); // vérifie la signature et auth_date
  return user?.id ? user : null;
}

/** Bot dont le bouton a ouvert la page (signature de initData), ou null si inconnu. */
async function openedBotOf(initData: string): Promise<"main" | "backup" | null> {
  try {
    const { getBotTokensByKind, verifyTelegramInitData } = await import("@/lib/server/telegram-verify.server");
    const tokens = await getBotTokensByKind();
    if (tokens.main && (await verifyTelegramInitData(initData, [tokens.main]))) return "main";
    if (tokens.backup && (await verifyTelegramInitData(initData, [tokens.backup]))) return "backup";
  } catch {
    /* inconnu */
  }
  return null;
}

/** 4.147.0 — vérification déjà faite (dans l'un ou l'autre bot) et encore valable. */
async function verifiedRecently(supabase: any, chatId: number): Promise<boolean> {
  const [{ data: row }, { data: w }] = await Promise.all([
    supabase.from("telegram_interactions").select("captcha_verified_at").eq("chat_id", chatId).maybeSingle(),
    supabase.from("telegram_welcome").select("captcha_validity_days").eq("id", 1).maybeSingle(),
  ]);
  const days = Math.max(1, Number(w?.captcha_validity_days) || 7);
  const at = row?.captcha_verified_at ? new Date(row.captcha_verified_at).getTime() : 0;
  return at > 0 && Date.now() - at < days * 86_400_000;
}

/** Bienvenue « déjà vérifié » : au plus une fois toutes les 20 s par personne (boutons répétés). */
const lastDoneWelcome = new Map<number, number>();
async function sendWelcome(chatId: number, user: any, openedBot: "main" | "backup" | null, throttle = false) {
  if (throttle) {
    const now = Date.now();
    if (now - (lastDoneWelcome.get(chatId) ?? 0) < 20_000) return;
    if (lastDoneWelcome.size > 5000) lastDoneWelcome.clear();
    lastDoneWelcome.set(chatId, now);
  }
  try {
    const { sendWelcomeAfterMiniappCaptcha } = await import("@/lib/webhooks/telegram-webhook.server");
    await sendWelcomeAfterMiniappCaptcha(
      chatId,
      { id: chatId, username: user.username, first_name: user.first_name, last_name: user.last_name },
      openedBot,
    );
  } catch (e) {
    console.error("[tg-verify] welcome failed", e);
  }
}

async function isBanned(supabase: any, chatId: number): Promise<boolean> {
  const { data } = await supabase.from("telegram_interactions").select("is_banned, ban_until").eq("chat_id", chatId).maybeSingle();
  if (!data?.is_banned) return false;
  return !data.ban_until || new Date(data.ban_until).getTime() > Date.now();
}

async function countSince(supabase: any, chatId: number, ms: number, failedOnly = false): Promise<number> {
  const build = (withFailed: boolean) => {
    let q = supabase.from("telegram_captcha_challenges").select("id", { count: "exact", head: true })
      .eq("chat_id", chatId).gte("created_at", new Date(Date.now() - ms).toISOString());
    if (withFailed) q = q.eq("failed", true);
    return q;
  };
  let { count, error } = await build(failedOnly);
  if (error && failedOnly && isSchemaError(error)) ({ count, error } = await build(false));
  return error ? 0 : count ?? 0;
}

// ---------- 4.98.1 : filet de sécurité schéma ----------
let lastError: string | null = null;
function isSchemaError(e: any): boolean {
  const code = String(e?.code ?? "");
  const msg = String(e?.message ?? "");
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(code) || /does not exist|Could not find the/i.test(msg);
}
async function installCaptchaSchema(): Promise<void> {
  try {
    const { ensureKitSchema } = await import("@/lib/kit-schema-install.server");
    await ensureKitSchema({ missingOnly: true, maxFiles: 10 });
  } catch (e) {
    console.error("[tg-verify] schema install failed", e);
  }
}

export async function captchaMiniappDiagnose() {
  const supabase = db();
  const t = await supabase.from("telegram_captcha_challenges").select("id").limit(1);
  const c = await supabase.from("telegram_captcha_challenges").select("shape, decoy_shape, piece_size, failed").limit(1);
  let token_ok = false;
  try {
    const { diagnoseBotTokens } = await import("@/lib/server/telegram-verify.server");
    token_ok = Boolean((await diagnoseBotTokens()).main?.decryptOk);
  } catch { /* ignore */ }
  let miniapp_url: string | null = null;
  try {
    const { siteBaseUrl } = await import("@/lib/server/notify-admin.server");
    miniapp_url = `${siteBaseUrl()}/tg-verify`;
  } catch { /* ignore */ }
  // 4.98.3 : colonnes de configuration Mini App.
  const cfg = await supabase
    .from("telegram_welcome")
    .select("subscription_miniapp, subscription_miniapp_enabled, captcha_mode, captcha_button_text, captcha_validity_days")
    .limit(1);
  const table_ok = !t.error;
  const columns_ok = table_ok && !c.error;
  const config_columns_ok = !cfg.error;
  const ready = table_ok && columns_ok && config_columns_ok && token_ok && Boolean(miniapp_url);
  return {
    ready,
    table_ok,
    columns_ok,
    config_columns_ok,
    token_ok,
    miniapp_url,
    last_error: lastError ?? t.error?.message ?? c.error?.message ?? cfg.error?.message ?? null,
  };
}

export async function createChallenge(initData: string) {
  const user = await identify(initData);
  if (!user) {
    try {
      const { diagnoseBotTokens } = await import("@/lib/server/telegram-verify.server");
      const d = await diagnoseBotTokens();
      if (d.main?.hasToken && !d.main.decryptOk) return { error: "Le bot de la boutique doit être reconfiguré (token illisible)." };
    } catch { /* ignore */ }
    return { error: "Ouvre cette page depuis le bouton du bot Telegram." };
  }
  const chatId = Number(user.id);
  const supabase = db();
  if (await isBanned(supabase, chatId)) return { error: "Accès refusé." };
  // Déjà vérifié (ex. dans l'autre bot) : pas de second puzzle, la bienvenue part tout de suite.
  if (await verifiedRecently(supabase, chatId)) {
    await sendWelcome(chatId, user, await openedBotOf(initData), true);
    return { done: true };
  }
  if ((await countSince(supabase, chatId, 60_000, true)) >= MAX_FAILS_PER_MIN) {
    return { error: "Trop d'essais. Patiente une minute puis réessaie.", wait: 60 };
  }
  if ((await countSince(supabase, chatId, 60_000)) >= MAX_CREATE_PER_MIN || (await countSince(supabase, chatId, 3_600_000)) >= MAX_CREATE_PER_HOUR) {
    return { error: "Trop de puzzles demandés. Patiente un moment puis réessaie.", wait: 60 };
  }

  const s = rnd(40, 52);
  const m = Math.ceil(s / 5);
  const box = s + 2 * m;
  const minX = box + 20;
  const maxX = W - box - 4;
  const a = rnd(minX, maxX);
  let b = rnd(minX, maxX);
  let guard = 0;
  while (Math.abs(a - b) < box + 10 && guard++ < 80) b = rnd(minX, maxX);
  const correctFirst = rnd(0, 1) === 0;
  const correct_x = correctFirst ? a : b;
  const decoy_x = correctFirst ? b : a;
  const piece_y = rnd(4, H - box - 4);
  const decoy_y = Math.max(4, Math.min(H - box - 4, piece_y + rnd(-6, 6)));
  const sides = randomSides();
  const decoy = differentSides(sides);

  const pal = pick(PALETTES);
  const bg = renderBackground(pal);
  const clean = new Uint8Array(bg);
  carveHole(bg, correct_x, piece_y, s, sides);
  carveHole(bg, decoy_x, decoy_y, s, decoy);
  const piece = renderPiece(clean, correct_x, piece_y, s, sides);

  const row = { chat_id: chatId, correct_x, decoy_x, piece_y, shape: sides.join(","), decoy_shape: decoy.join(","), piece_size: s };
  const insert = () => supabase.from("telegram_captcha_challenges").insert(row).select("id").single();
  let { data, error } = await insert();
  if (error && isSchemaError(error)) {
    console.error("[tg-verify] createChallenge", error);
    await installCaptchaSchema();
    ({ data, error } = await insert());
    if (error && isSchemaError(error)) {
      lastError = error.message;
      return { error: "Vérification en cours d'installation, réessaie dans une minute." };
    }
  }
  if (error || !data) {
    console.error("[tg-verify] createChallenge", error);
    lastError = error?.message ?? "insert vide";
    return { error: "Impossible de préparer la vérification." };
  }
  return { id: data.id as string, bg: png(W, H, bg), piece: piece.data, piece_w: piece.w, width: W, height: H };
}

type Point = { x: number; t: number; y?: number };

function humanLike(trace: Point[], finalX: number): boolean {
  if (!Array.isArray(trace) || trace.length < 8) return false;
  const pts = trace.slice(0, 600).filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.t));
  if (pts.length < 8) return false;
  if (Math.abs(pts[0].x) > 4) return false; // le geste part de la position de départ
  if (Math.abs(pts[pts.length - 1].x - finalX) > 2) return false; // cohérent avec la position envoyée
  for (let i = 1; i < pts.length; i++) if (pts[i].t < pts[i - 1].t) return false;
  const duration = pts[pts.length - 1].t - pts[0].t;
  if (duration < 300 || duration > 60_000) return false;
  const dts: number[] = [];
  const speeds: number[] = [];
  let maxJump = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i].t - pts[i - 1].t;
    const dx = pts[i].x - pts[i - 1].x;
    maxJump = Math.max(maxJump, Math.abs(dx));
    if (dt > 0) { dts.push(dt); speeds.push(dx / dt); }
  }
  if (speeds.length < 5) return false;
  if (maxJump > 120) return false; // téléportation
  const varOf = (a: number[]) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length; };
  if (varOf(speeds) < 1e-4) return false; // vitesse parfaitement constante
  if (varOf(dts) < 0.05) return false; // intervalles parfaitement réguliers
  const ys = pts.map((p) => p.y).filter((y): y is number => Number.isFinite(y));
  if (ys.length >= 8 && Math.max(...ys) === Math.min(...ys) && varOf(speeds) < 1e-3) return false;
  return true;
}

export async function verifyChallenge(input: { initData: string; id: string; x: number; trace: Point[] }) {
  const user = await identify(input.initData);
  if (!user) return { ok: false, error: "Session Telegram invalide." };
  const chatId = Number(user.id);
  const supabase = db();
  if (await isBanned(supabase, chatId)) return { ok: false, error: "Accès refusé." };
  // Consommation atomique : un puzzle ne peut être validé qu'une seule fois.
  const { data: ch } = await supabase.from("telegram_captcha_challenges")
    .update({ used_at: new Date().toISOString(), attempts: 1 })
    .eq("id", String(input.id || "")).eq("chat_id", chatId).is("used_at", null)
    .select("*").maybeSingle();
  if (!ch) return { ok: false, retry: true, error: "Puzzle expiré, en voici un nouveau." };
  if (new Date(ch.expires_at).getTime() < Date.now()) {
    return { ok: false, retry: true, error: "Puzzle expiré, en voici un nouveau." };
  }
  const x = Number(input.x);
  const onCorrect = Number.isFinite(x) && Math.abs(x - ch.correct_x) <= TOLERANCE;
  // Audit F22 : durée contrôlée côté serveur (la trace du geste vient du navigateur). Une réponse
  // arrivée moins d'1 s après l'envoi du puzzle, ou un geste plus long que le temps écoulé, est refusé.
  const elapsed = Date.now() - new Date(ch.created_at).getTime();
  const pts = Array.isArray(input.trace) ? input.trace : [];
  const gesture = pts.length >= 2 ? Number(pts[pts.length - 1]?.t) - Number(pts[0]?.t) : 0;
  const timingOk = Number.isFinite(elapsed) && elapsed >= 1000 && (!Number.isFinite(gesture) || gesture <= elapsed + 2000);
  if (!onCorrect || !timingOk || !humanLike(input.trace, x)) {
    await supabase.from("telegram_captcha_challenges").update({ failed: true }).eq("id", ch.id);
    return { ok: false, retry: true, error: "Mauvais emplacement, réessaie." };
  }
  await supabase.from("telegram_interactions")
    .update({ captcha_verified_at: new Date().toISOString() }).eq("chat_id", chatId);
  await sendWelcome(chatId, user, await openedBotOf(input.initData));
  return { ok: true };
}
