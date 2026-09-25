/**
 * v2.258.0 — Vérification anti-robot (puzzle à glisser) dans la Mini App Telegram.
 * La bonne position est tirée et conservée côté serveur ; le navigateur reçoit
 * deux creux sans savoir lequel est le bon.
 */
import { createClient } from "@supabase/supabase-js";
import { verifyInitData } from "@/lib/server/telegram-verify.server";

const WIDTH = 300;
const PIECE = 44;
const TOLERANCE = 6;
const MAX_FAILS_PER_MIN = 5;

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

async function identify(initData: string) {
  if (!initData) return null;
  const user = await verifyInitData(initData);
  return user?.id ? user : null;
}

async function isBanned(supabase: any, chatId: number): Promise<boolean> {
  const { data } = await supabase.from("telegram_interactions").select("is_banned, ban_until").eq("chat_id", chatId).maybeSingle();
  if (!data?.is_banned) return false;
  return !data.ban_until || new Date(data.ban_until).getTime() > Date.now();
}

async function recentFails(supabase: any, chatId: number): Promise<number> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const { data } = await supabase.from("telegram_captcha_challenges")
    .select("attempts").eq("chat_id", chatId).gte("created_at", since);
  return (data ?? []).reduce((s: number, r: any) => s + Number(r.attempts || 0), 0);
}

export async function createChallenge(initData: string) {
  const user = await identify(initData);
  if (!user) return { error: "Ouvre cette page depuis le bouton du bot Telegram." };
  const chatId = Number(user.id);
  const supabase = db();
  if (await isBanned(supabase, chatId)) return { error: "Accès refusé." };
  if ((await recentFails(supabase, chatId)) >= MAX_FAILS_PER_MIN) {
    return { error: "Trop d'essais. Patiente une minute puis réessaie.", wait: 60 };
  }
  // Deux creux bien séparés, placés au hasard à droite de la pièce de départ.
  const minX = PIECE + 30;
  const maxX = WIDTH - PIECE - 6;
  let a = rnd(minX, maxX);
  let b = rnd(minX, maxX);
  let guard = 0;
  while (Math.abs(a - b) < PIECE + 16 && guard++ < 50) b = rnd(minX, maxX);
  const correctFirst = rnd(0, 1) === 0;
  const correct_x = correctFirst ? a : b;
  const decoy_x = correctFirst ? b : a;
  const piece_y = rnd(16, 150 - PIECE - 16);
  const { data, error } = await supabase.from("telegram_captcha_challenges")
    .insert({ chat_id: chatId, correct_x, decoy_x, piece_y }).select("id").single();
  if (error || !data) return { error: "Impossible de préparer la vérification." };
  const holes = [correct_x, decoy_x].sort((x, y) => x - y);
  return { id: data.id as string, holes, piece_y, piece: PIECE, width: WIDTH, height: 150, seed: rnd(1, 1_000_000) };
}

type Point = { x: number; t: number; y?: number };

function humanLike(trace: Point[]): boolean {
  if (!Array.isArray(trace) || trace.length < 8) return false;
  const pts = trace.slice(0, 500).filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.t));
  if (pts.length < 8) return false;
  const duration = pts[pts.length - 1].t - pts[0].t;
  if (duration < 250 || duration > 60_000) return false;
  // Variabilité de vitesse : un robot glisse à vitesse parfaitement constante.
  const speeds: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i].t - pts[i - 1].t;
    if (dt > 0) speeds.push((pts[i].x - pts[i - 1].x) / dt);
  }
  if (speeds.length < 5) return false;
  const mean = speeds.reduce((s, v) => s + v, 0) / speeds.length;
  const variance = speeds.reduce((s, v) => s + (v - mean) ** 2, 0) / speeds.length;
  if (variance < 1e-5) return false;
  // Légère oscillation verticale attendue sur un vrai geste (si fournie).
  const ys = pts.map((p) => p.y).filter((y): y is number => Number.isFinite(y));
  if (ys.length >= 8 && Math.max(...ys) === Math.min(...ys) && variance < 1e-3) return false;
  return true;
}

export async function verifyChallenge(input: { initData: string; id: string; x: number; trace: Point[] }) {
  const user = await identify(input.initData);
  if (!user) return { ok: false, error: "Session Telegram invalide." };
  const chatId = Number(user.id);
  const supabase = db();
  const { data: ch } = await supabase.from("telegram_captcha_challenges")
    .select("*").eq("id", String(input.id || "")).eq("chat_id", chatId).maybeSingle();
  if (!ch || ch.used_at) return { ok: false, retry: true, error: "Puzzle expiré, en voici un nouveau." };
  await supabase.from("telegram_captcha_challenges")
    .update({ used_at: new Date().toISOString(), attempts: Number(ch.attempts || 0) + 1 }).eq("id", ch.id);
  if (new Date(ch.expires_at).getTime() < Date.now()) return { ok: false, retry: true, error: "Puzzle expiré, en voici un nouveau." };

  const x = Number(input.x);
  const onCorrect = Number.isFinite(x) && Math.abs(x - ch.correct_x) <= TOLERANCE;
  if (!onCorrect || !humanLike(input.trace)) {
    return { ok: false, retry: true, error: "Mauvais emplacement, réessaie." };
  }
  // Succès : réinitialise les compteurs d'échec de la minute.
  await supabase.from("telegram_captcha_challenges").update({ attempts: 0 }).eq("chat_id", chatId);
  await supabase.from("telegram_interactions")
    .update({ captcha_verified_at: new Date().toISOString() }).eq("chat_id", chatId);
  try {
    const { sendWelcomeAfterMiniappCaptcha } = await import("@/lib/webhooks/telegram-webhook.server");
    await sendWelcomeAfterMiniappCaptcha(chatId, {
      id: chatId, username: user.username, first_name: user.first_name, last_name: (user as any).last_name,
    });
  } catch (e) {
    console.error("[tg-verify] welcome failed", e);
  }
  return { ok: true };
}
