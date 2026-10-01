import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { ArrowLeft, Rocket, Loader2, ShieldCheck, Users, History, Coins, BarChart3, Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import RocketMyStatsDialog from "@/components/RocketMyStatsDialog";
import { useTelegram } from "@/hooks/useTelegram";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { rocketState, rocketPlaceBet, rocketCashout, rocketCancelBet } from "@/lib/game/rocket.functions";

const GROWTH = 0.075;

type Bet = {
  user_id: string;
  username: string | null;
  amount_eur: number;
  auto_cashout: number | null;
  cashout_multiplier: number | null;
  payout_eur: number | null;
  bot?: boolean;
};

type Round = {
  id: string;
  nonce: number;
  seed_hash: string;
  phase: "betting" | "flying" | "crashed";
  betting_ends_at: string;
  started_at: string | null;
  crashed_at: string | null;
  crash_multiplier: number | null;
  server_seed_revealed: string | null;
  server_time: string;
};

type Pending = { user_id: string; username: string | null; amount_eur: number; auto_cashout: number | null };

type State = {
  settings: {
    enabled: boolean;
    min_bet_points: number;
    max_bet_points: number;
    default_bet_points: number;
    max_payout_points: number;
    house_edge_percent: number;
    betting_seconds: number;
  };
  crash_pause_seconds?: number;
  round: Round;
  bets: Bet[];
  pending?: Pending[];
  history: {
    id: string;
    nonce: number;
    crash_multiplier: number | null;
    seed_hash: string;
    server_seed_revealed: string | null;
    my_bet: { amount_eur: number; payout_eur: number | null; cashout_multiplier: number | null } | null;
  }[];
  me: { id: string; username: string | null; balance_points: number; bet: Bet | null; pending_bet?: Pending | null } | null;
};

const pts = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} pts`;
const mult = (n: number) => `${n.toFixed(2)}x`;

/** Palier de couleur du multiplicateur, comme dans les jeux crash classiques. */
const tone = (m: number) => (m >= 10 ? "text-accent" : m >= 2 ? "text-warning" : "text-primary");
const strokeTone = (m: number) =>
  m >= 10 ? "hsl(var(--accent))" : m >= 2 ? "hsl(var(--warning))" : "hsl(var(--primary))";

/** Étoiles de fond, générées une seule fois. */
const STARS = Array.from({ length: 26 }, (_, i) => ({
  left: (i * 37) % 100,
  top: (i * 61) % 100,
  size: (i % 3) + 1,
  delay: (i % 7) * 0.4,
}));

/** Gros compte à rebours circulaire affiché entre les manches. */
const CountdownRing = ({ seconds, total, label }: { seconds: number; total: number; label: string }) => {
  const r = 52;
  const c = 2 * Math.PI * r;
  const ratio = Math.max(0, Math.min(1, total > 0 ? seconds / total : 0));
  const urgent = seconds <= 1;
  const color = urgent ? "hsl(var(--warning))" : "hsl(var(--primary))";
  return (
    <div className="relative h-[132px] w-[132px]">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="hsl(var(--card))" stroke="hsl(var(--border))" strokeWidth="8" opacity={0.7} />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - ratio)}
          style={{ transition: "stroke-dashoffset 90ms linear" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`text-5xl font-extrabold tabular-nums ${urgent ? "text-warning" : "text-foreground"}`}>
          {Math.ceil(seconds)}
        </span>
        <span className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      </div>
    </div>
  );
};


const RocketPage = () => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { user, refreshUser } = useAuth();

  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(true);
  const [statsOpen, setStatsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("10");
  const [auto, setAuto] = useState("");
  const [display, setDisplay] = useState(1);
  const [localPhase, setLocalPhase] = useState<"betting" | "flying" | "crashed">("betting");
  const offsetRef = useRef(0);
  const inflight = useRef(false);
  const defaultApplied = useRef(false);

  const token = () => (typeof window === "undefined" ? null : localStorage.getItem("plugs_market_token"));

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const data = (await rocketState({ data: { session_token: token() } })) as unknown as State & { round: Round };
      offsetRef.current = Date.parse(data.round.server_time) - Date.now();
      setState(data);
      // Mise par défaut définie par l'admin, appliquée une seule fois.
      if (!defaultApplied.current) {
        defaultApplied.current = true;
        const def = Number(data.settings?.default_bet_points ?? 10);
        if (Number.isFinite(def) && def > 0) setAmount(String(Math.round(def)));
      }
    } catch {
      /* réseau : on réessaiera au prochain tick */
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // On ne sollicite le serveur que si l'écran est visible : un onglet en
    // arrière-plan n'a pas besoin de rafraîchir la manche.
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 600);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);


  // Direct : les mises et changements de manche des autres joueurs.
  useEffect(() => {
    const channel = supabase
      .channel("rocket-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "rocket_bets" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "rocket_rounds" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "rocket_pending_bets" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Animation locale + anticipation du passage betting → flying (horloge serveur).
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const round = state?.round;
      const now = Date.now() + offsetRef.current;
      if (round?.phase === "crashed") {
        setLocalPhase("crashed");
        setDisplay(Number(round.crash_multiplier ?? 1));
      } else if (round?.phase === "flying" || (round?.phase === "betting" && now >= Date.parse(round.betting_ends_at))) {
        const start = Date.parse(round.started_at ?? round.betting_ends_at);
        const elapsed = Math.max(0, (now - start) / 1000);
        setLocalPhase("flying");
        setDisplay(Math.floor(Math.exp(GROWTH * elapsed) * 100) / 100);
      } else {
        setLocalPhase("betting");
        setDisplay(1);
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [state]);

  const round = state?.round;
  const myBet = state?.me?.bet ?? null;
  const myPending = state?.me?.pending_bet ?? null;

  const [countdown, setCountdown] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now() + offsetRef.current;
      if (round?.phase === "betting") {
        setCountdown(Math.max(0, (Date.parse(round.betting_ends_at) - now) / 1000));
      } else if (round?.phase === "crashed" && round.crashed_at) {
        const pause = Number(state?.crash_pause_seconds ?? 3) * 1000;
        setCountdown(Math.max(0, (Date.parse(round.crashed_at) + pause - now) / 1000));
      } else setCountdown(0);
    }, 80);
    return () => window.clearInterval(id);
  }, [round, state?.crash_pause_seconds]);

  const place = async () => {
    if (!user) {
      toast.error("Connecte-toi pour jouer");
      return;
    }
    const value = Math.floor(Number(amount.replace(",", ".")));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Montant invalide");
      return;
    }
    setBusy(true);
    try {
      const autoValue = auto.trim() ? Number(auto.replace(",", ".")) : null;
      const res = (await rocketPlaceBet({
        data: { session_token: token(), amount: value, auto_cashout: autoValue },
      })) as Record<string, unknown>;
      if (!res?.["ok"]) {
        const map: Record<string, string> = {
          betting_closed: "Les mises sont fermées pour cette manche",
          insufficient_balance: "Solde insuffisant",
          already_bet: "Tu as déjà misé sur cette manche",
          already_pending: "Tu as déjà une mise en attente",
          invalid_amount: `Mise entre ${pts(state?.settings.min_bet_points ?? 1)} et ${pts(state?.settings.max_bet_points ?? 10000)}`,
          game_disabled: "Le jeu est désactivé",
          not_authenticated: "Session expirée, reconnecte-toi",
          account_banned: "Ton compte est suspendu",
          rate_limited: "Trop de tentatives, patiente un instant",

        };
        toast.error(map[String(res?.["error"])] ?? "Mise refusée");
      } else {
        await Promise.all([load(), refreshUser()]);
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      const res = (await rocketCancelBet({ data: { session_token: token() } })) as Record<string, unknown>;
      if (res?.["ok"]) {
        toast.success("Mise annulée");
        await Promise.all([load(), refreshUser()]);
      } else {
        toast.error(res?.["error"] === "betting_closed" ? "Trop tard, la fusée décolle" : "Annulation impossible");
        await load();
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setBusy(false);
    }
  };

  const cashout = async () => {
    setBusy(true);
    try {
      const res = (await rocketCashout({ data: { session_token: token() } })) as Record<string, unknown>;
      if (res?.["ok"]) {
        const paid = Number(res["payout_points"] ?? res["payout"] ?? 0);
        if (res["capped"]) {
          toast.warning(`Gain limité par la cagnotte disponible : ${pts(paid)} versés`);
        } else {
          toast.success(`Encaissé à ${mult(Number(res["multiplier"] ?? 0))} — ${pts(paid)}`);
        }
        await Promise.all([load(), refreshUser()]);
      } else {
        const cashoutErrors: Record<string, string> = {
          too_late: "Trop tard, la fusée a explosé",
          account_banned: "Ton compte est suspendu",
          rate_limited: "Trop de tentatives, patiente un instant",
        };
        toast.error(cashoutErrors[String(res?.["error"])] ?? "Encaissement impossible");

        await load();
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setBusy(false);
    }
  };

  const balance = Number(state?.me?.balance_points ?? user?.points_balance ?? 0);

  type Row = Bet & { pending?: boolean };

  /** Joueurs de la manche + mises en attente pour la manche suivante. */
  const rows = useMemo<Row[]>(() => {
    const meId = state?.me?.id;
    const bets: Row[] = (state?.bets ?? []).map((b) => ({ ...b }));
    const seen = new Set(bets.map((b) => b.user_id));
    for (const p of state?.pending ?? []) {
      if (seen.has(p.user_id)) continue;
      bets.push({
        user_id: p.user_id,
        username: p.username,
        amount_eur: Number(p.amount_eur),
        auto_cashout: p.auto_cashout,
        cashout_multiplier: null,
        payout_eur: null,
        pending: true,
      });
    }
    return bets.sort((a, b) => {
      if (a.user_id === meId) return -1;
      if (b.user_id === meId) return 1;
      const ac = a.cashout_multiplier != null ? 0 : 1;
      const bc = b.cashout_multiplier != null ? 0 : 1;
      if (ac !== bc) return ac - bc;
      return Number(b.amount_eur) - Number(a.amount_eur);
    });
  }, [state]);

  const totalBet = useMemo(() => rows.reduce((s, b) => s + Number(b.amount_eur), 0), [rows]);

  const statsButton = (
    <button
      onClick={() => setStatsOpen(true)}
      aria-label="Mes statistiques"
      title="Mes statistiques"
      className="shrink-0 h-9 w-9 rounded-full flex items-center justify-center bg-primary/10 border border-primary/30 text-primary hover:neon-glow transition-shadow"
    >
      <BarChart3 size={18} />
    </button>
  );

  const webHeader = (
    <div className="flex items-center gap-2">
      <button
        onClick={() => {
          // Revient dans l'historique quand on vient de /games (évite la boucle
          // rocket -> games -> rocket) ; sinon repli sur la liste des jeux.
          if (window.history.length > 1) navigate(-1);
          else navigate(window.location.pathname === "/rocket-v2" ? "/profil-v2?panel=games" : "/games");
        }}
        aria-label="Retour"
        className="text-muted-foreground shrink-0"
      >
        <ArrowLeft size={18} />
      </button>
      <Rocket size={18} className="text-primary shrink-0" />
      <h1 className="font-display text-lg font-bold neon-text truncate flex-1 min-w-0">Rocket</h1>
      {statsButton}
    </div>
  );



  if (loading && !state) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  }

  if (state && !state.settings.enabled) {
    return (
      <div className="p-4 space-y-4">
        <TelegramPageHeader title="Rocket" icon={<Rocket size={18} />} right={statsButton} />
        {!isTelegram && webHeader}
        <p className="text-muted-foreground">Le mini-jeu Rocket est actuellement désactivé.</p>
        <RocketMyStatsDialog open={statsOpen} onOpenChange={setStatsOpen} />
      </div>
    );
  }

  const crashed = localPhase === "crashed";
  const flying = localPhase === "flying";
  const betting = localPhase === "betting";
  const betSettled = !!myBet && (myBet.cashout_multiplier != null || crashed);
  const betLocked = !!myPending || (!!myBet && !betSettled);

  // Courbe : progression logarithmique jusqu'à 20x pour garder du mouvement longtemps.
  const p = Math.min(1, Math.log(Math.max(1, display)) / Math.log(20));
  const x = 6 + p * 82;
  const y = 88 - p * 74;
  const curve = `M 6 88 Q ${6 + (x - 6) * 0.65} 88 ${x} ${y}`;
  const stroke = crashed ? "hsl(var(--destructive))" : strokeTone(display);

  return (
    <div className="pb-28">
      <TelegramPageHeader title="Rocket" icon={<Rocket size={18} />} right={statsButton} />
      <RocketMyStatsDialog open={statsOpen} onOpenChange={setStatsOpen} />
      <div className="p-4 space-y-3">
        {!isTelegram && webHeader}


        {/* Écran de vol */}
        <div
          className={`relative overflow-hidden rounded-2xl bg-card card-neon-border h-72 ${crashed ? "animate-[pulse_0.4s_ease-out_1]" : ""}`}
        >
          <div className="absolute inset-0 bg-[linear-gradient(180deg,hsl(225_65%_12%),hsl(228_60%_7%))]" />
          <div
            className="absolute inset-0 transition-opacity duration-300"
            style={{
              background: crashed
                ? "radial-gradient(circle at 50% 120%, hsl(var(--destructive)/0.35), transparent 65%)"
                : "radial-gradient(circle at 50% 130%, hsl(205 100% 55% / 0.35), transparent 65%)",
              opacity: flying ? Math.min(1, 0.45 + display / 8) : 0.5,
            }}
          />
          {crashed && <div className="absolute inset-0 bg-destructive/15" />}

          {STARS.map((s, i) => (
            <span
              key={i}
              className="absolute rounded-full bg-foreground/25"
              style={{
                left: `${s.left}%`,
                top: `${s.top}%`,
                width: s.size,
                height: s.size,
                opacity: flying ? 0.8 : 0.35,
                transition: "opacity .3s",
                animation: `fade-in 1.6s ease-in-out ${s.delay}s infinite alternate`,
              }}
            />
          ))}

          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
            <path d={curve} fill="none" stroke={stroke} strokeWidth={crashed ? 2.4 : 1.8} strokeLinecap="round" opacity={0.95} />
          </svg>

          <div
            className="absolute transition-transform duration-100 ease-linear"
            style={{ left: `calc(${x}% - 18px)`, top: `calc(${y}% - 18px)` }}
          >
            <Rocket
              size={34}
              className={crashed ? "text-destructive rotate-90" : "text-foreground drop-shadow-[0_0_14px_hsl(var(--primary))] -rotate-45"}
            />
          </div>

          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex flex-col items-center text-center pointer-events-none">
            {flying ? (
              <>
                <p className={`text-6xl font-extrabold tabular-nums tracking-tight ${tone(display)}`}>{mult(display)}</p>
                <p className="text-xs text-muted-foreground mt-2">En vol — encaisse avant l'explosion !</p>
              </>
            ) : (
              <>
                <CountdownRing
                  seconds={countdown}
                  total={crashed ? Number(state?.crash_pause_seconds ?? 3) : Number(state?.settings.betting_seconds ?? 5)}
                  label={crashed ? "Nouvelle manche" : "Décollage"}
                />
                <p className={`mt-2 text-sm font-semibold ${crashed ? "text-destructive" : "text-primary"}`}>
                  {crashed ? `Explosé à ${mult(Number(round?.crash_multiplier ?? 1))}` : "Mises ouvertes"}
                </p>
              </>
            )}
          </div>


          <p className="absolute bottom-2 right-3 text-[10px] text-muted-foreground/70">Manche #{round?.nonce ?? "—"}</p>
        </div>

        {/* Bandeau d'historique */}
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(state?.history ?? []).map((h) => {
            const m = Number(h.crash_multiplier ?? 1);
            const won = h.my_bet?.payout_eur != null;
            const lost = h.my_bet != null && !won;
            return (
              <div
                key={h.id}
                className={`shrink-0 rounded-xl border px-2.5 py-1 text-center ${
                  m >= 10
                    ? "border-accent/40 bg-accent/10 text-accent"
                    : m >= 2
                      ? "border-warning/40 bg-warning/10 text-warning"
                      : "border-destructive/40 bg-destructive/10 text-destructive"
                }`}
              >
                <span className="block text-xs font-semibold tabular-nums">{mult(m)}</span>
                {h.my_bet && (
                  <span className={`block text-[10px] font-medium ${won ? "text-success" : lost ? "text-destructive" : ""}`}>
                    {won ? `+${pts(Number(h.my_bet.payout_eur))}` : `-${pts(Number(h.my_bet.amount_eur))}`}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Panneau de mise */}
        <div className="rounded-2xl bg-card card-neon-border p-4 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-1 text-muted-foreground">
              <Coins size={14} /> Points
            </span>
            <span className="font-semibold text-foreground tabular-nums">{pts(balance)}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-muted-foreground">Mise (points)</label>
              <Input
                value={amount}
                inputMode="numeric"
                onChange={(e) => setAmount(e.target.value)}
                disabled={betLocked}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Auto-encaissement (x)</label>
              <Input
                value={auto}
                inputMode="decimal"
                placeholder="ex. 2.00"
                onChange={(e) => setAuto(e.target.value)}
                disabled={betLocked}
              />
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {[
              { label: "+1", fn: (v: number) => v + 1 },
              { label: "+10", fn: (v: number) => v + 10 },
              { label: "+100", fn: (v: number) => v + 100 },
              { label: "×2", fn: (v: number) => v * 2 },
              { label: "Max", fn: () => Math.min(balance, state?.settings.max_bet_points ?? 10000) },
            ].map((q) => (
              <Button
                key={q.label}
                size="sm"
                variant="outline"
                className="h-8 px-0 text-xs"
                disabled={betLocked}
                onClick={() => {
                  const current = Number(amount.replace(",", ".")) || 0;
                  const next = Math.max(0, Math.min(state?.settings.max_bet_points ?? 10000, q.fn(current)));
                  setAmount(String(Math.max(1, Math.round(next))));
                }}
              >
                {q.label}
              </Button>
            ))}
          </div>

          {myBet && flying && myBet.cashout_multiplier == null ? (
            <Button
              className="w-full h-14 text-base font-bold bg-success text-success-foreground hover:bg-success/90"
              disabled={busy}
              onClick={cashout}
            >
              {busy ? <Loader2 className="animate-spin" /> : `Cash Out ${pts(Number(myBet.amount_eur) * display)}`}
            </Button>
          ) : myPending ? (
            <div className="space-y-2">
              <Button className="w-full h-14 text-base font-bold" variant="secondary" disabled={busy} onClick={cancel}>
                {busy ? <Loader2 className="animate-spin" /> : `Annuler la mise (${pts(Number(myPending.amount_eur))})`}
              </Button>
              <p className="text-center text-xs text-warning">
                Mise en attente — elle entrera dans la prochaine manche.
              </p>
            </div>
          ) : myBet && betting ? (
            <Button className="w-full h-14 text-base font-bold" variant="secondary" disabled={busy} onClick={cancel}>
              {busy ? <Loader2 className="animate-spin" /> : `Annuler la mise (${pts(Number(myBet.amount_eur))})`}
            </Button>
          ) : myBet && !betSettled ? (
            <div className="rounded-xl bg-muted/40 p-3 text-sm text-center">
              <span className="text-muted-foreground">Mise de {pts(Number(myBet.amount_eur))} enregistrée…</span>
            </div>
          ) : (
            <div className="space-y-2">
              {betSettled && myBet && (
                <p className="text-center text-xs">
                  {myBet.cashout_multiplier != null ? (
                    <span className="text-success font-medium">
                      Encaissé à {mult(Number(myBet.cashout_multiplier))} → {pts(Number(myBet.payout_eur ?? 0))}
                    </span>
                  ) : (
                    <span className="text-destructive font-medium">Perdu : {pts(Number(myBet.amount_eur))}</span>
                  )}
                </p>
              )}
              <Button className="w-full h-14 text-base font-bold" disabled={busy || !user} onClick={place}>
                {busy ? <Loader2 className="animate-spin" /> : betting ? "Miser" : "Miser (prochaine manche)"}
              </Button>
            </div>
          )}
          <p className="text-[10px] text-muted-foreground/70 text-center">
            Mise de {pts(state?.settings.min_bet_points ?? 1)} à {pts(state?.settings.max_bet_points ?? 10000)} • gain maximum{" "}
            {pts(state?.settings.max_payout_points ?? 50000)}
          </p>
        </div>

        {/* Joueurs de la manche */}
        <div className="rounded-2xl bg-card card-neon-border p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="flex items-center gap-2 text-sm font-medium">
              <Users size={16} className="text-primary" /> {rows.length} joueur{rows.length > 1 ? "s" : ""}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">{pts(totalBet)} misés</span>
          </div>
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {rows.map((b) => {
              const cashed = b.cashout_multiplier != null;
              const lost = !cashed && !b.pending && crashed;
              const isMe = b.user_id === state?.me?.id;
              const name = b.username || "Joueur";
              return (
                <div
                  key={b.user_id}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 ${
                    cashed
                      ? "border-success/40 bg-success/10"
                      : lost
                        ? "border-destructive/40 bg-destructive/10"
                        : b.pending
                          ? "border-warning/40 bg-warning/10"
                          : "border-border/50 bg-muted/20"
                  } ${isMe ? "ring-1 ring-primary/60" : ""}`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary uppercase">
                    {name.slice(0, 2)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="block truncate text-sm font-semibold text-foreground">{isMe ? "Toi" : name}</span>
                      {b.bot && (
                        <span title="Joueur fictif" className="shrink-0 inline-flex items-center justify-center rounded-full bg-primary/20 p-0.5 text-primary">
                          <Bot size={12} />
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {pts(Number(b.amount_eur))}
                      {cashed ? ` · ×${Number(b.cashout_multiplier).toFixed(2)}` : ""}
                      {!cashed && b.auto_cashout ? ` · auto ×${Number(b.auto_cashout).toFixed(2)}` : ""}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 rounded-lg px-2 py-1 text-xs font-semibold tabular-nums ${
                      cashed
                        ? "bg-success/20 text-success"
                        : lost
                          ? "bg-destructive/20 text-destructive"
                          : b.pending
                            ? "bg-warning/20 text-warning"
                            : "text-muted-foreground"
                    }`}
                  >
                    {cashed
                      ? `+${pts(Number(b.payout_eur ?? 0))}`
                      : lost
                        ? `-${pts(Number(b.amount_eur))}`
                        : b.pending
                          ? "En attente…"
                          : flying
                            ? "en vol"
                            : "prêt"}
                  </span>
                </div>
              );
            })}
            {rows.length === 0 && <p className="text-xs text-muted-foreground">Personne n'a encore misé sur cette manche.</p>}

          </div>
        </div>

        {/* Équité */}
        <div className="rounded-2xl bg-card card-neon-border p-4 text-xs text-muted-foreground space-y-1">
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ShieldCheck size={16} className="text-primary" /> Équité vérifiable
          </span>
          <p>
            Le point d'explosion est tiré avant le décollage et scellé par cette empreinte :{" "}
            <span className="break-all font-mono">{round?.seed_hash?.slice(0, 32)}…</span>
          </p>
          <p>La graine est révélée après l'explosion, tu peux recalculer le résultat toi-même.</p>
          {round?.server_seed_revealed && (
            <p className="break-all font-mono">Graine : {round.server_seed_revealed.slice(0, 32)}…</p>
          )}
        </div>

        <p className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground/60">
          <History size={11} /> Manche toutes les ~15 s
        </p>
      </div>
    </div>
  );
};

export default RocketPage;
