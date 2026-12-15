import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { tgVerifyChallenge, tgVerifySubmit } from "@/lib/tg-verify/tg-verify.functions";
import { loadTelegramScript } from "@/lib/telegram";
import { getDeviceFingerprint } from "@/lib/deviceFingerprint";

type Challenge = { id: string; bg: string; piece: string; piece_w: number; width: number; height: number };
type Pt = { x: number; t: number; y?: number };

export default function TgVerifyPage() {
  const getChallenge = useServerFn(tgVerifyChallenge);
  const submit = useServerFn(tgVerifySubmit);
  const [initData, setInitData] = useState("");
  const [ch, setCh] = useState<Challenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "checking" | "done">("loading");
  const [x, setX] = useState(0);
  const trace = useRef<Pt[]>([]);
  const dragging = useRef<{ startX: number } | null>(null);

  const load = useCallback(async (data: string) => {
    setStatus("loading");
    setX(0);
    const res: any = await getChallenge({ data: { initData: data } }).catch(() => ({ error: "Connexion impossible." }));
    if (res?.error) { setError(res.error); setCh(null); setStatus("ready"); return; }
    // Déjà vérifié (ex. dans l'autre bot) : rien à refaire, retour au bot.
    if (res?.done) {
      setStatus("done");
      setError(null);
      setTimeout(() => { try { (window as any)?.Telegram?.WebApp?.close?.(); } catch {} }, 1200);
      return;
    }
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

  const maxX = ch ? ch.width - ch.piece_w : 0;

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
              <img src={ch.bg} width={ch.width} height={ch.height} alt="" draggable={false} className="rounded-lg block" />
              <img src={ch.piece} width={ch.piece_w} height={ch.height} alt="" draggable={false}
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
