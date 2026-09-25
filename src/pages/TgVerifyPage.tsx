import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { tgVerifyChallenge, tgVerifySubmit } from "@/lib/tg-verify/tg-verify.functions";
import { loadTelegramScript } from "@/lib/telegram";
import { getDeviceFingerprint } from "@/lib/deviceFingerprint";

type Challenge = { id: string; holes: number[]; piece_y: number; piece: number; width: number; height: number; seed: number };
type Pt = { x: number; t: number; y?: number };

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function piecePath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  const k = s / 4;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + s / 2 - k / 2, y);
  ctx.arc(x + s / 2, y, k / 2, Math.PI, 0);
  ctx.lineTo(x + s, y);
  ctx.lineTo(x + s, y + s / 2 - k / 2);
  ctx.arc(x + s, y + s / 2, k / 2, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + s, y + s);
  ctx.lineTo(x, y + s);
  ctx.closePath();
}

function drawBackground(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  const r = mulberry(seed);
  const hue = Math.floor(r() * 360);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue},70%,35%)`);
  g.addColorStop(1, `hsl(${(hue + 120) % 360},70%,25%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `hsla(${Math.floor(r() * 360)},80%,${40 + r() * 30}%,${0.25 + r() * 0.5})`;
    const x = r() * w, y = r() * h, s = 8 + r() * 40;
    ctx.beginPath();
    if (r() > 0.5) ctx.arc(x, y, s / 2, 0, Math.PI * 2);
    else { ctx.moveTo(x, y); ctx.lineTo(x + s, y + s * r()); ctx.lineTo(x - s * r(), y + s); }
    ctx.fill();
  }
}

export default function TgVerifyPage() {
  const getChallenge = useServerFn(tgVerifyChallenge);
  const submit = useServerFn(tgVerifySubmit);
  const [initData, setInitData] = useState("");
  const [ch, setCh] = useState<Challenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "checking" | "done">("loading");
  const [x, setX] = useState(0);
  const bgRef = useRef<HTMLCanvasElement>(null);
  const pieceRef = useRef<HTMLCanvasElement>(null);
  const bgImg = useRef<HTMLCanvasElement | null>(null);
  const trace = useRef<Pt[]>([]);
  const dragging = useRef<{ startX: number } | null>(null);

  const load = useCallback(async (data: string) => {
    setStatus("loading");
    setX(0);
    const res: any = await getChallenge({ data: { initData: data } }).catch(() => ({ error: "Connexion impossible." }));
    if (res?.error) { setError(res.error); setCh(null); setStatus("ready"); return; }
    setCh(res);
    setStatus("ready");
  }, [getChallenge]);

  useEffect(() => {
    (async () => {
      await loadTelegramScript();
      const tg = (window as any)?.Telegram?.WebApp;
      try { tg?.ready?.(); tg?.expand?.(); } catch {}
      const data: string = tg?.initData || "";
      setInitData(data);
      if (!data) { setError("Ouvre cette page depuis le bouton du bot Telegram."); setStatus("ready"); return; }
      // Suivi IP / appareil / empreinte, comme sur les autres pages.
      getDeviceFingerprint().catch(() => null).then((fp) => fetch("/api/public/track-ip", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_token: localStorage.getItem("plugs_market_token") || undefined,
          telegram_init_data: data, path: "/tg-verify",
          fp_canvas: fp?.canvas, fp_webgl: fp?.webgl, fp_audio: fp?.audio, fp_env: fp?.env,
          fp_install_id: fp?.install_id, fp_combined: fp?.combined,
        }),
      }).catch(() => null));
      load(data);
    })();
  }, [load]);

  // Dessin : fond + deux creux ; la pièce est découpée à la hauteur commune.
  useEffect(() => {
    if (!ch || !bgRef.current || !pieceRef.current) return;
    const { width: w, height: h, piece: s, piece_y: py } = ch;
    const off = document.createElement("canvas");
    off.width = w; off.height = h;
    const octx = off.getContext("2d")!;
    drawBackground(octx, w, h, ch.seed);
    bgImg.current = off;
    const ctx = bgRef.current.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(off, 0, 0);
    for (const hx of ch.holes) {
      piecePath(ctx, hx, py, s);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    const pctx = pieceRef.current.getContext("2d")!;
    pctx.clearRect(0, 0, s + s / 4 + 4, h);
    pctx.save();
    piecePath(pctx, 1, py, s);
    pctx.clip();
    // Texture neutre pour ne pas révéler le bon creux.
    const r = mulberry(ch.seed + 7);
    pctx.fillStyle = `hsl(${Math.floor(r() * 360)},60%,55%)`;
    pctx.fillRect(0, 0, s * 2, h);
    pctx.restore();
    piecePath(pctx, 1, py, s);
    pctx.strokeStyle = "white";
    pctx.lineWidth = 2;
    pctx.stroke();
  }, [ch]);

  const maxX = ch ? ch.width - ch.piece - ch.piece / 4 - 2 : 0;

  const onDown = (e: React.PointerEvent) => {
    if (status !== "ready" || !ch) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragging.current = { startX: e.clientX - x };
    trace.current = [{ x, y: e.clientY, t: performance.now() }];
  };
  const onMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    const nx = Math.max(0, Math.min(maxX, e.clientX - dragging.current.startX));
    setX(nx);
    trace.current.push({ x: nx, y: e.clientY, t: performance.now() });
  };
  const onUp = async () => {
    if (!dragging.current || !ch) return;
    dragging.current = null;
    setStatus("checking");
    const res: any = await submit({ data: { initData, id: ch.id, x: Math.round(x), trace: trace.current.slice(-600).map((p) => ({ x: Math.round(p.x * 10) / 10, t: Math.round(p.t), y: p.y !== undefined ? Math.round(p.y) : undefined })) } }).catch(() => ({ ok: false, retry: true, error: "Connexion impossible." }));
    if (res?.ok) {
      setStatus("done");
      setError(null);
      try { (window as any)?.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success"); } catch {}
      setTimeout(() => { try { (window as any)?.Telegram?.WebApp?.close?.(); } catch {} }, 1200);
      return;
    }
    setError(res?.error || "Réessaie.");
    try { (window as any)?.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("error"); } catch {}
    load(initData);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background text-foreground">
      <div className="w-full max-w-[340px] rounded-2xl border border-border bg-card p-5 shadow-xl">
        <h1 className="text-lg font-semibold mb-1">Vérification anti-robot</h1>
        <p className="text-sm text-muted-foreground mb-4">Fais glisser la pièce jusqu'au bon emplacement.</p>

        {status === "done" ? (
          <div className="flex flex-col items-center gap-3 py-10">
            <CheckCircle2 className="h-14 w-14 text-primary" />
            <p className="font-medium">Vérification réussie !</p>
            <p className="text-xs text-muted-foreground">Retour au bot…</p>
          </div>
        ) : ch ? (
          <>
            <div className="relative mx-auto select-none touch-none" style={{ width: ch.width, height: ch.height }}>
              <canvas ref={bgRef} width={ch.width} height={ch.height} className="rounded-lg block" />
              <canvas ref={pieceRef} width={ch.piece + ch.piece / 4 + 4} height={ch.height}
                className="absolute top-0 left-0 pointer-events-none drop-shadow-lg" style={{ transform: `translateX(${x}px)` }} />
              {status !== "ready" && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/40 rounded-lg">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              )}
            </div>
            <div className="relative mt-4 h-11 rounded-full bg-muted touch-none select-none" style={{ width: ch.width, marginInline: "auto" }}>
              <div className="absolute inset-y-0 left-0 rounded-full bg-primary/25" style={{ width: x + 44 }} />
              <div role="slider" aria-label="Glisser la pièce" aria-valuenow={Math.round(x)}
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                className="absolute top-0 h-11 w-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center cursor-grab active:cursor-grabbing shadow"
                style={{ transform: `translateX(${x}px)` }}>→</div>
            </div>
          </>
        ) : status === "loading" ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : null}

        {error && status !== "done" && <p className="mt-3 text-sm text-destructive text-center">{error}</p>}
        {status !== "done" && initData && (
          <button type="button" onClick={() => { setError(null); load(initData); }}
            className="mt-4 mx-auto flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <RefreshCw className="h-4 w-4" /> Actualiser le puzzle
          </button>
        )}
      </div>
    </div>
  );
}
