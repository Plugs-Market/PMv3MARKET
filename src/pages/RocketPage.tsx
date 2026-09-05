import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { ArrowLeft, Rocket, Loader2, ShieldCheck, Users, History, Euro } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { rocketState, rocketPlaceBet, rocketCashout } from "@/lib/game/rocket.functions";

const GROWTH = 0.075;

type Bet = {
  user_id: string;
  username: string | null;
  amount_eur: number;
  auto_cashout: number | null;
  cashout_multiplier: number | null;
  payout_eur: number | null;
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

type State = {
  settings: {
    enabled: boolean;
    min_bet_eur: number;
    max_bet_eur: number;
    max_payout_eur: number;
    house_edge_percent: number;
    betting_seconds: number;
  };
  round: Round;
  bets: Bet[];
  history: {
    id: string;
    nonce: number;
    crash_multiplier: number | null;
    seed_hash: string;
    server_seed_revealed: string | null;
    my_bet: { amount_eur: number; payout_eur: number | null; cashout_multiplier: number | null } | null;
  }[];
  me: { id: string; username: string | null; balance_eur: number; bet: Bet | null } | null;
};

const eur = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
const mult = (n: number) => `${n.toFixed(2)}x`;

const RocketPage = () => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { user, refreshUser } = useAuth();

  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("1");
  const [auto, setAuto] = useState("");
  const [display, setDisplay] = useState(1);
  const offsetRef = useRef(0);
  const inflight = useRef(false);

  const token = () => (typeof window === "undefined" ? null : localStorage.getItem("plugs_market_token"));

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const data = (await rocketState({ data: { session_token: token() } })) as unknown as State & { round: Round };
      offsetRef.current = Date.parse(data.round.server_time) - Date.now();
      setState(data);
    } catch {
      /* réseau : on réessaiera au prochain tick */
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 1500);
    return () => window.clearInterval(id);
  }, [load]);

  // Direct : les mises et changements de manche des autres joueurs.
  useEffect(() => {
    const channel = supabase
      .channel("rocket-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "rocket_bets" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "rocket_rounds" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Animation locale du multiplicateur, calée sur l'horloge serveur.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const round = state?.round;
      if (round?.phase === "flying" && round.started_at) {
        const now = Date.now() + offsetRef.current;
        const elapsed = Math.max(0, (now - Date.parse(round.started_at)) / 1000);
        setDisplay(Math.floor(Math.exp(GROWTH * elapsed) * 100) / 100);
      } else if (round?.phase === "crashed") {
        setDisplay(Number(round.crash_multiplier ?? 1));
      } else {
        setDisplay(1);
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [state]);

  const round = state?.round;
  const myBet = state?.me?.bet ?? null;

  const [countdown, setCountdown] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (round?.phase === "betting") {
        const left = (Date.parse(round.betting_ends_at) - (Date.now() + offsetRef.current)) / 1000;
        setCountdown(Math.max(0, left));
      } else setCountdown(0);
    }, 100);
    return () => window.clearInterval(id);
  }, [round]);

  const place = async () => {
    if (!user) {
      toast.error("Connecte-toi pour jouer");
      return;
    }
    const value = Number(amount.replace(",", "."));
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
          invalid_amount: `Mise entre ${eur(state?.settings.min_bet_eur ?? 0.1)} et ${eur(state?.settings.max_bet_eur ?? 1000)}`,
          game_disabled: "Le jeu est désactivé",
          not_authenticated: "Session expirée, reconnecte-toi",
        };
        toast.error(map[String(res?.["error"])] ?? "Mise refusée");
      } else {
        toast.success("Mise enregistrée 🚀");
        await Promise.all([load(), refreshUser()]);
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
        toast.success(`Encaissé à ${mult(Number(res["multiplier"] ?? 0))} — ${eur(Number(res["payout"] ?? 0))}`);
        await Promise.all([load(), refreshUser()]);
      } else {
        toast.error(res?.["error"] === "too_late" ? "Trop tard, la fusée a explosé" : "Encaissement impossible");
        await load();
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setBusy(false);
    }
  };

  const totalBet = useMemo(() => (state?.bets ?? []).reduce((s, b) => s + Number(b.amount_eur), 0), [state]);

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
        <TelegramPageHeader title="Rocket" icon={<Rocket size={18} />} />
        {!isTelegram && (
          <button onClick={() => navigate("/")} className="flex items-center gap-2 text-muted-foreground">
            <ArrowLeft size={18} /> Retour
          </button>
        )}
        <p className="text-muted-foreground">Le mini-jeu Rocket est actuellement désactivé.</p>
      </div>
    );
  }

  const phase = round?.phase ?? "betting";
  const crashed = phase === "crashed";
  const flying = phase === "flying";
  const progress = Math.min(1, Math.log(Math.max(1, display)) / Math.log(10));

  return (
    <div className="pb-28">
      <TelegramPageHeader title="Rocket" icon={<Rocket size={18} />} />
      <div className="p-4 space-y-4">
        {!isTelegram && (
          <button onClick={() => navigate("/")} className="flex items-center gap-2 text-muted-foreground">
            <ArrowLeft size={18} /> Retour
          </button>
        )}

        {/* Écran de vol */}
        <div className="relative overflow-hidden rounded-2xl bg-card card-neon-border h-64">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_120%,hsl(var(--primary)/0.25),transparent_60%)]" />
          <div
            className="absolute transition-transform duration-100 ease-linear"
            style={{
              left: `${8 + progress * 70}%`,
              bottom: `${10 + progress * 62}%`,
              transform: crashed ? "rotate(90deg) scale(1.1)" : "rotate(-35deg)",
            }}
          >
            <Rocket size={40} className={crashed ? "text-destructive" : "text-primary drop-shadow-[0_0_12px_hsl(var(--primary))]"} />
          </div>
          <div className="absolute inset-x-0 top-6 text-center">
            <p
              className={`text-5xl font-bold tabular-nums ${
                crashed ? "text-destructive" : flying ? "text-primary" : "text-muted-foreground"
              }`}
            >
              {mult(display)}
            </p>
            <p className="text-xs text-muted-foreground mt-2">
              {phase === "betting"
                ? `Mises ouvertes — décollage dans ${countdown.toFixed(1)} s`
                : flying
                  ? "En vol — encaisse avant l'explosion !"
                  : `Explosé à ${mult(Number(round?.crash_multiplier ?? 1))}`}
            </p>
            <p className="text-[10px] text-muted-foreground/70 mt-1">Manche #{round?.nonce ?? "—"}</p>
          </div>
        </div>

        {/* Panneau de mise */}
        <div className="rounded-2xl bg-card card-neon-border p-4 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-1 text-muted-foreground">
              <Euro size={14} /> Solde
            </span>
            <span className="font-semibold text-foreground">{eur(Number(state?.me?.balance_eur ?? user?.balance_eur ?? 0))}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-muted-foreground">Mise (€)</label>
              <Input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} disabled={!!myBet} />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Auto-encaissement (x)</label>
              <Input
                value={auto}
                inputMode="decimal"
                placeholder="ex. 2.00"
                onChange={(e) => setAuto(e.target.value)}
                disabled={!!myBet}
              />
            </div>
          </div>

          <div className="flex gap-2">
            {[1, 5, 10, 50].map((v) => (
              <Button key={v} size="sm" variant="outline" disabled={!!myBet} onClick={() => setAmount(String(v))}>
                {v} €
              </Button>
            ))}
          </div>

          {myBet && flying && myBet.cashout_multiplier == null ? (
            <Button className="w-full h-12 text-base" disabled={busy} onClick={cashout}>
              {busy ? <Loader2 className="animate-spin" /> : `Encaisser ${eur(Number(myBet.amount_eur) * display)}`}
            </Button>
          ) : myBet ? (
            <div className="rounded-xl bg-muted/40 p-3 text-sm text-center">
              {myBet.cashout_multiplier != null ? (
                <span className="text-primary font-medium">
                  Encaissé à {mult(Number(myBet.cashout_multiplier))} → {eur(Number(myBet.payout_eur ?? 0))}
                </span>
              ) : crashed ? (
                <span className="text-destructive font-medium">Perdu : {eur(Number(myBet.amount_eur))}</span>
              ) : (
                <span className="text-muted-foreground">Mise de {eur(Number(myBet.amount_eur))} enregistrée…</span>
              )}
            </div>
          ) : (
            <Button className="w-full h-12 text-base" disabled={busy || phase !== "betting" || !user} onClick={place}>
              {busy ? <Loader2 className="animate-spin" /> : phase === "betting" ? "Miser" : "Attends la prochaine manche"}
            </Button>
          )}
          <p className="text-[10px] text-muted-foreground/70 text-center">
            Mise de {eur(state?.settings.min_bet_eur ?? 0.1)} à {eur(state?.settings.max_bet_eur ?? 1000)} • gain maximum{" "}
            {eur(state?.settings.max_payout_eur ?? 5000)}
          </p>
        </div>

        {/* Joueurs de la manche */}
        <div className="rounded-2xl bg-card card-neon-border p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="flex items-center gap-2 text-sm font-medium">
              <Users size={16} className="text-primary" /> Joueurs ({state?.bets.length ?? 0})
            </span>
            <span className="text-xs text-muted-foreground">Total {eur(totalBet)}</span>
          </div>
          <div className="space-y-1 max-h-56 overflow-y-auto">
            {(state?.bets ?? []).map((b) => (
              <div key={b.user_id} className="flex items-center justify-between text-sm py-1 border-b border-border/30 last:border-0">
                <span className="truncate text-muted-foreground">{b.username || "Joueur"}</span>
                <span className="flex items-center gap-2">
                  <span className="text-foreground">{eur(Number(b.amount_eur))}</span>
                  {b.cashout_multiplier != null ? (
                    <span className="text-primary text-xs">{mult(Number(b.cashout_multiplier))}</span>
                  ) : crashed ? (
                    <span className="text-destructive text-xs">—</span>
                  ) : (
                    <span className="text-muted-foreground/60 text-xs">en vol</span>
                  )}
                </span>
              </div>
            ))}
            {(state?.bets ?? []).length === 0 && (
              <p className="text-xs text-muted-foreground">Personne n'a encore misé sur cette manche.</p>
            )}
          </div>
        </div>

        {/* Historique */}
        <div className="rounded-2xl bg-card card-neon-border p-4">
          <span className="flex items-center gap-2 text-sm font-medium mb-3">
            <History size={16} className="text-primary" /> Dernières manches
          </span>
          <div className="flex flex-wrap gap-2">
            {(state?.history ?? []).map((h) => {
              const won = h.my_bet?.payout_eur != null;
              const lost = h.my_bet != null && !won;
              return (
                <div
                  key={h.id}
                  className={`flex flex-col items-center px-2 py-1 rounded-lg text-xs font-medium ${
                    Number(h.crash_multiplier ?? 0) >= 2
                      ? "bg-primary/15 text-primary"
                      : "bg-destructive/15 text-destructive"
                  }`}
                >
                  <span>{mult(Number(h.crash_multiplier ?? 1))}</span>
                  {h.my_bet && (
                    <span className={won ? "text-success" : "text-destructive"}>
                      {won ? `+${eur(Number(h.my_bet.payout_eur))}` : `-${eur(Number(h.my_bet.amount_eur))}`}
                    </span>
                  )}
                </div>
              );
            })}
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
      </div>
    </div>
  );
};

export default RocketPage;
