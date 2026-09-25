import { useEffect, useState, type ReactNode } from "react";
import { Ban, Clock } from "lucide-react";
import { loadTelegramScript } from "@/lib/telegram";

// 4.98.4 — Blocage immédiat de la Mini App pour un compte Telegram banni.
const KEY = "pmv2_tg_ban";
type BanInfo = { reason: string | null; until: string | null };
type State = { s: "checking" } | { s: "ok" } | { s: "banned"; ban: BanInfo };

function readStored(): BanInfo | null {
  try { const r = sessionStorage.getItem(KEY); return r ? JSON.parse(r) : null; } catch { return null; }
}

export function TelegramBanGuard({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ s: "checking" });

  useEffect(() => {
    let alive = true;
    const stored = readStored();
    if (stored) setState({ s: "banned", ban: stored });
    (async () => {
      await loadTelegramScript().catch(() => {});
      const initData: string = (window as any)?.Telegram?.WebApp?.initData || "";
      if (!initData) { if (alive && !stored) setState({ s: "ok" }); return; }
      try {
        const res = await fetch("/api/public/tg-ban-status", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData }),
        });
        const data = await res.json().catch(() => null);
        if (!alive) return;
        if (res.ok && data?.banned === true) {
          const ban = { reason: data.reason ?? null, until: data.until ?? null };
          try { sessionStorage.setItem(KEY, JSON.stringify(ban)); } catch {}
          setState({ s: "banned", ban });
        } else if (res.ok && data?.banned === false) {
          try { sessionStorage.removeItem(KEY); } catch {}
          setState({ s: "ok" });
        } else if (!stored) setState({ s: "ok" });
      } catch { if (alive && !stored) setState({ s: "ok" }); }
    })();
    return () => { alive = false; };
  }, []);

  if (state.s === "checking") return <main className="min-h-screen bg-background" />;
  if (state.s === "banned") return <LockedBan ban={state.ban} />;
  return <>{children}</>;
}

function LockedBan({ ban }: { ban: BanInfo }) {
  const until = ban.until ? new Date(ban.until).toLocaleString("fr-FR") : null;
  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12 bg-background">
      <div className="w-full max-w-md rounded-3xl border border-destructive/40 bg-card/80 p-8 text-center">
        <div className="mx-auto w-20 h-20 rounded-full bg-destructive/15 flex items-center justify-center">
          <Ban className="w-10 h-10 text-destructive" />
        </div>
        <h1 className="mt-4 text-3xl font-display font-bold text-destructive">ACCÈS REFUSÉ</h1>
        <p className="mt-2 text-sm text-muted-foreground">Votre compte Telegram a été banni de la boutique.</p>
        <div className="mt-6 rounded-xl border border-border/60 bg-background/60 p-4 text-left">
          <div className="text-xs uppercase text-muted-foreground mb-1">Raison</div>
          <div className="text-foreground break-words">{ban.reason?.trim() || "Aucune raison spécifiée"}</div>
        </div>
        <div className="mt-3 rounded-xl border border-border/60 bg-background/60 p-4 text-left">
          <div className="text-xs uppercase text-muted-foreground mb-1 flex items-center gap-2"><Clock className="w-3.5 h-3.5" /> Durée</div>
          <div className="text-foreground">{until ? `Jusqu'au ${until}` : "Bannissement définitif"}</div>
        </div>
      </div>
    </main>
  );
}
