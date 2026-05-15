import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ArrowLeft, Coins, Gift, Sparkles, Trophy, Plus, Wallet, History, TrendingUp, TrendingDown, Filter, ArrowRightLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

interface CasinoSlotMachineProps {
  onBack: () => void;
}

const SYMBOLS = ["🍒", "🍋", "🍇", "🔔", "⭐", "💎", "7️⃣"];

const CasinoSlotMachine = ({ onBack }: CasinoSlotMachineProps) => {
  const [loading, setLoading] = useState(true);
  const [spinning, setSpinning] = useState(false);
  const [reels, setReels] = useState<string[]>(["🎰", "🎰", "🎰"]);
  const [animatingReels, setAnimatingReels] = useState<string[]>(["🎰", "🎰", "🎰"]);
  const [winnings, setWinnings] = useState(0);
  const [playsToday, setPlaysToday] = useState(0);
  const [maxPlays, setMaxPlays] = useState(10);
  const [bet, setBet] = useState(0);
  const [canClaim, setCanClaim] = useState(false);
  const [dailyAmount, setDailyAmount] = useState(100);
  const [totalWon, setTotalWon] = useState(0);
  const [lastWin, setLastWin] = useState<number | null>(null);
  const [balance, setBalance] = useState(0);
  const [buyOpen, setBuyOpen] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertAmount, setConvertAmount] = useState<number>(100);
  const [converting, setConverting] = useState(false);
  const [tokensPerEur, setTokensPerEur] = useState(100);
  const [minConvert, setMinConvert] = useState(100);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [spins, setSpins] = useState<any[]>([]);
  const [historyStats, setHistoryStats] = useState<any>(null);
  const [hFilter, setHFilter] = useState<"all" | "wins" | "losses" | "neutral">("all");
  const [hSort, setHSort] = useState<"recent" | "highest" | "lowest" | "biggest_win">("recent");
  const [autoSpin, setAutoSpin] = useState(false);
  const [packs, setPacks] = useState<{ id: string; plays: number; price: number }[]>([
    { id: "pack_10", plays: 10, price: 5 },
    { id: "pack_50", plays: 50, price: 10 },
    { id: "pack_250", plays: 250, price: 20 },
  ]);

  const token = () => localStorage.getItem("plugs_market_token") || "";

  const loadState = async () => {
    setLoading(true);
    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "get_state", session_token: token() },
    });
    if (!error && data?.success) {
      setWinnings(data.winnings ?? 0);
      setPlaysToday(data.plays_today);
      setMaxPlays(data.max_plays);
      setBet(data.bet ?? 0);
      setCanClaim(data.can_claim_daily);
      setDailyAmount(data.daily_amount);
      setTotalWon(data.total_won);
      setBalance(Number(data.balance_eur ?? 0));
      if (data.tokens_per_eur) setTokensPerEur(data.tokens_per_eur);
      if (data.min_convert_tokens) setMinConvert(data.min_convert_tokens);
      if (data.packs && typeof data.packs === "object") {
        const arr = Object.entries(data.packs).map(([id, v]: [string, any]) => ({
          id,
          plays: Number(v.plays),
          price: Number(v.price_eur),
        })).sort((a, b) => a.price - b.price);
        if (arr.length) setPacks(arr);
      }
    }
    setLoading(false);
  };

  useEffect(() => { loadState(); }, []);

  const claimDaily = async () => {
    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "claim_daily", session_token: token() },
    });
    if (!error && data?.success) {
      setWinnings(data.winnings);
      setCanClaim(false);
      toast.success(`+${data.claimed} jetons gagnés gratuits !`);
    } else {
      toast.error(data?.error || "Erreur");
    }
  };

  const buyPack = async (packId: string) => {
    setBuying(packId);
    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "buy_plays", session_token: token(), pack_id: packId },
    });
    setBuying(null);
    if (!error && data?.success) {
      setBalance(Number(data.balance_eur));
      setMaxPlays(data.max_plays);
      if (typeof data.plays_today === "number") setPlaysToday(data.plays_today);
      toast.success(`+${data.plays_added} parties — ${data.price_eur}€`);
      setBuyOpen(false);
      try {
        const stored = localStorage.getItem("plugs_market_user");
        if (stored) {
          const u = JSON.parse(stored);
          u.balance_eur = Number(data.balance_eur);
          localStorage.setItem("plugs_market_user", JSON.stringify(u));
        }
      } catch {}
    } else {
      toast.error(data?.error || "Erreur");
    }
  };

  const convertWinnings = async () => {
    setConverting(true);
    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "convert_winnings", session_token: token(), tokens: convertAmount },
    });
    setConverting(false);
    if (!error && data?.success) {
      setWinnings(data.winnings);
      setBalance(Number(data.balance_eur));
      toast.success(`+${data.credited_eur.toFixed(2)} € crédités sur ton solde`);
      setConvertOpen(false);
      try {
        const stored = localStorage.getItem("plugs_market_user");
        if (stored) {
          const u = JSON.parse(stored);
          u.balance_eur = Number(data.balance_eur);
          localStorage.setItem("plugs_market_user", JSON.stringify(u));
        }
      } catch {}
    } else {
      toast.error(data?.error || "Erreur conversion");
    }
  };

  const loadHistory = async (filter: string, sort: string) => {
    setHistoryLoading(true);
    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "get_history", session_token: token(), filter, sort, limit: 100 },
    });
    setHistoryLoading(false);
    if (!error && data?.success) {
      setSpins(data.spins || []);
      setHistoryStats(data.stats || null);
    } else {
      toast.error(data?.error || "Erreur historique");
    }
  };

  const spin = async () => {
    if (spinning) return;
    if (playsToday >= maxPlays) { toast.error("Limite quotidienne atteinte"); return; }
    

    setSpinning(true);
    setLastWin(null);

    // Animate reels
    const animInterval = setInterval(() => {
      setAnimatingReels([
        SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)],
        SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)],
        SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)],
      ]);
    }, 80);

    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "spin", session_token: token() },
    });

    setTimeout(() => {
      clearInterval(animInterval);
      if (!error && data?.success) {
        setAnimatingReels(data.reels);
        setReels(data.reels);
        setWinnings(data.winnings);
        setPlaysToday(data.plays_today);
        const net = data.win;
        setLastWin(net);
        if (data.win > 0) {
          if (data.combo === "3-of-a-kind") toast.success(`🎉 JACKPOT ! +${data.win} jetons !`);
          else toast.success(`Gagné +${data.win} jetons`);
        }
      } else {
        toast.error(data?.error || "Erreur");
      }
      setSpinning(false);
    }, 1200);
  };

  useEffect(() => {
    if (!autoSpin || spinning || loading) return;
    if (playsToday >= maxPlays) {
      setAutoSpin(false);
      toast.info("Auto-spin arrêté : limite atteinte");
      return;
    }
    const t = setTimeout(() => { spin(); }, 600);
    return () => clearTimeout(t);
  }, [autoSpin, spinning, playsToday, maxPlays, loading]);

  if (loading) {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      </div>
    );
  }

  const playsLeft = maxPlays - playsToday;

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={onBack}
          className="p-2 rounded-xl bg-card card-neon-border hover:neon-glow transition"
          aria-label="Retour"
        >
          <ArrowLeft size={18} className="text-primary" />
        </button>
        <h2 className="font-display text-2xl font-bold neon-text">Casino — Machine à sous</h2>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="p-3 rounded-xl bg-card card-neon-border text-center">
          <Coins className="mx-auto text-yellow-400 mb-1" size={18} />
          <p className="text-xs text-muted-foreground">Jetons gagnés</p>
          <p className="text-lg font-bold text-yellow-400">{winnings}</p>
        </div>
        <div className="p-3 rounded-xl bg-card card-neon-border text-center">
          <Sparkles className="mx-auto text-primary mb-1" size={18} />
          <p className="text-xs text-muted-foreground">Parties</p>
          <p className="text-lg font-bold text-foreground">{playsLeft}/{maxPlays}</p>
        </div>
        <div className="p-3 rounded-xl bg-card card-neon-border text-center">
          <Trophy className="mx-auto text-green-400 mb-1" size={18} />
          <p className="text-xs text-muted-foreground">Total gagné</p>
          <p className="text-lg font-bold text-foreground">{totalWon}</p>
        </div>
      </div>

      {/* Daily reward */}
      {canClaim && (
        <button
          onClick={claimDaily}
          className="w-full mb-4 p-4 rounded-xl bg-gradient-to-r from-primary/30 to-accent/30 card-neon-border hover:neon-glow transition text-left flex items-center gap-3"
        >
          <Gift className="text-primary" size={22} />
          <div className="flex-1">
            <p className="font-semibold text-foreground">Bonus quotidien</p>
            <p className="text-xs text-muted-foreground">Réclame +{dailyAmount} jetons gratuits</p>
          </div>
          <span className="text-primary font-bold">+{dailyAmount}</span>
        </button>
      )}

      {/* Slot machine */}
      <div className="p-6 rounded-2xl bg-gradient-to-br from-card to-background card-neon-border mb-4">
        <div className="grid grid-cols-3 gap-3 mb-4">
          {(spinning ? animatingReels : reels).map((sym, i) => (
            <div
              key={i}
              className={`aspect-square rounded-xl bg-background/80 border-2 border-primary/40 flex items-center justify-center text-5xl ${spinning ? "animate-pulse" : ""}`}
              style={{ boxShadow: spinning ? "0 0 20px hsl(var(--primary) / 0.5)" : undefined }}
            >
              {sym}
            </div>
          ))}
        </div>

        {lastWin !== null && !spinning && (
          <p className={`text-center font-display text-xl font-bold mb-3 ${lastWin > 0 ? "text-green-400" : "text-muted-foreground"}`}>
            {lastWin > 0 ? `+${lastWin} jetons 🎉` : "Pas de gain — retente !"}
          </p>
        )}

        <div className="flex items-stretch gap-2">
          <Button
            className="flex-1 h-14 text-lg font-bold"
            onClick={spin}
            disabled={spinning || playsLeft <= 0 || autoSpin}
          >
            {spinning ? "🎰 ..." : `SPIN — 1 partie`}
          </Button>
          <button
            type="button"
            onClick={() => {
              if (playsLeft <= 0) { toast.error("Aucune partie restante"); return; }
              setAutoSpin((v) => !v);
            }}
            disabled={playsLeft <= 0}
            className={`h-14 px-3 rounded-md border-2 transition flex flex-col items-center justify-center min-w-[72px] disabled:opacity-50 ${
              autoSpin
                ? "bg-primary/20 border-primary text-primary neon-glow"
                : "bg-background/60 border-primary/40 text-foreground hover:border-primary"
            }`}
            aria-pressed={autoSpin}
            title="Auto-spin"
          >
            <span className="text-[10px] uppercase tracking-wider font-bold">Auto</span>
            <span className="text-[10px] mt-0.5">{autoSpin ? "ON" : "OFF"}</span>
          </button>
        </div>
      </div>

      {/* Buy more plays */}
      <button
        onClick={() => setBuyOpen(true)}
        className="w-full mb-3 p-3 rounded-xl bg-card card-neon-border hover:neon-glow transition flex items-center gap-3"
      >
        <Plus className="text-primary" size={20} />
        <div className="flex-1 text-left">
          <p className="font-semibold text-foreground text-sm">Acheter des parties supplémentaires</p>
          <p className="text-xs text-muted-foreground">Solde : {balance.toFixed(2)} €</p>
        </div>
      </button>

      {/* Convert winnings */}
      <button
        onClick={() => {
          const maxConvertible = Math.floor(winnings / tokensPerEur) * tokensPerEur;
          setConvertAmount(maxConvertible >= minConvert ? maxConvertible : minConvert);
          setConvertOpen(true);
        }}
        disabled={winnings < minConvert}
        className="w-full mb-3 p-3 rounded-xl bg-gradient-to-r from-yellow-500/15 to-yellow-400/10 border border-yellow-400/40 hover:neon-glow transition flex items-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <ArrowRightLeft className="text-yellow-400" size={20} />
        <div className="flex-1 text-left">
          <p className="font-semibold text-yellow-400 text-sm">Dépenser mes jetons</p>
          <p className="text-xs text-muted-foreground">
            {winnings} jetons dispo · 1 € = {tokensPerEur} jetons
          </p>
        </div>
      </button>

      {/* History button */}
      <button
        onClick={() => { setHistoryOpen(true); loadHistory("all", "recent"); }}
        className="w-full mb-4 p-3 rounded-xl bg-card card-neon-border hover:neon-glow transition flex items-center gap-3"
      >
        <History className="text-primary" size={20} />
        <div className="flex-1 text-left">
          <p className="font-semibold text-foreground text-sm">Historique des parties</p>
          <p className="text-xs text-muted-foreground">Voir tes gains et pertes</p>
        </div>
      </button>

      {/* Payout table */}
      <div className="relative p-5 rounded-2xl bg-gradient-to-br from-card via-background to-card card-neon-border overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,hsl(var(--primary)/0.15),transparent_60%)] pointer-events-none" />
        <div className="relative">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold text-foreground flex items-center gap-2">
              <Trophy size={18} className="text-yellow-400" />
              Tableau des gains
            </h3>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">100% gain pur</span>
          </div>

          {/* JACKPOT highlight */}
          <div className="mb-3 p-3 rounded-xl bg-gradient-to-r from-yellow-500/20 via-yellow-400/10 to-yellow-500/20 border border-yellow-400/40 relative overflow-hidden">
            <div className="absolute inset-0 bg-[linear-gradient(110deg,transparent_30%,hsl(48_100%_70%/0.2)_50%,transparent_70%)] animate-pulse" />
            <div className="relative flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-2xl">7️⃣7️⃣7️⃣</span>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-yellow-400 font-bold">Méga Jackpot</p>
                  <p className="text-xs text-muted-foreground">Le gain ultime</p>
                </div>
              </div>
              <div className="text-right">
                <p className="font-display text-2xl font-black text-yellow-400 drop-shadow-[0_0_8px_hsl(48_100%_60%)]">50 000</p>
                <p className="text-[10px] text-yellow-400/80">jetons</p>
              </div>
            </div>
          </div>

          {/* Brelans premium */}
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2 font-bold">3 symboles identiques</p>
          <div className="space-y-1.5 mb-4">
            {[
              { s: "💎💎💎", v: 10000, label: "Diamant", glow: "text-cyan-300", shadow: "drop-shadow-[0_0_6px_hsl(190_100%_60%)]" },
              { s: "⭐⭐⭐", v: 1000, label: "Étoile", glow: "text-primary", shadow: "" },
              { s: "🔔🔔🔔", v: 250, label: "Cloche", glow: "text-primary", shadow: "" },
              { s: "🍇🍇🍇", v: 50, label: "Raisin", glow: "text-foreground", shadow: "" },
              { s: "🍋🍋🍋", v: 30, label: "Citron", glow: "text-foreground", shadow: "" },
              { s: "🍒🍒🍒", v: 20, label: "Cerise", glow: "text-foreground", shadow: "" },
            ].map((row) => (
              <div key={row.s} className="flex items-center justify-between p-2 rounded-lg bg-background/40 hover:bg-background/70 transition border border-primary/10">
                <div className="flex items-center gap-2">
                  <span className="text-lg">{row.s}</span>
                  <span className="text-xs text-muted-foreground">{row.label}</span>
                </div>
                <span className={`font-display font-bold ${row.glow} ${row.shadow}`}>+{row.v}</span>
              </div>
            ))}
          </div>

          {/* Paires */}
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2 font-bold">2 symboles identiques</p>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            {[
              { s: "7️⃣7️⃣", v: 150 },
              { s: "💎💎", v: 80 },
              { s: "⭐⭐", v: 40 },
              { s: "🔔🔔", v: 20 },
              { s: "🍇🍇", v: 12 },
              { s: "🍋🍋", v: 8 },
              { s: "🍒🍒", v: 5 },
            ].map((row) => (
              <div key={row.s} className="flex items-center justify-between px-2 py-1.5 rounded-md bg-background/30 border border-border/50">
                <span>{row.s}</span>
                <span className="text-primary font-bold">+{row.v}</span>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-3 border-t border-border/50 flex items-center justify-center gap-2">
            <Sparkles size={12} className="text-primary" />
            <p className="text-[11px] text-muted-foreground text-center">
              Plus de <span className="text-primary font-bold">53%</span> de chances de gagner à chaque spin
            </p>
            <Sparkles size={12} className="text-primary" />
          </div>
        </div>
      </div>

      {/* History dialog */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="bg-card card-neon-border max-w-md max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="font-display neon-text flex items-center gap-2">
              <History size={18} /> Historique
            </DialogTitle>
            <DialogDescription>Tes 100 dernières parties</DialogDescription>
          </DialogHeader>

          {historyStats && (
            <div className="grid grid-cols-4 gap-1.5 mt-2">
              <div className="p-2 rounded-lg bg-background/40 text-center">
                <p className="text-[9px] uppercase text-muted-foreground">Spins</p>
                <p className="text-sm font-bold text-foreground">{historyStats.total_spins}</p>
              </div>
              <div className="p-2 rounded-lg bg-green-500/10 text-center">
                <p className="text-[9px] uppercase text-green-400">Gagné</p>
                <p className="text-sm font-bold text-green-400">+{historyStats.total_won}</p>
              </div>
              <div className="p-2 rounded-lg bg-red-500/10 text-center">
                <p className="text-[9px] uppercase text-red-400">Perdu</p>
                <p className="text-sm font-bold text-red-400">-{historyStats.total_lost}</p>
              </div>
              <div className="p-2 rounded-lg bg-yellow-500/10 text-center">
                <p className="text-[9px] uppercase text-yellow-400">Top win</p>
                <p className="text-sm font-bold text-yellow-400">{historyStats.biggest_win}</p>
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-col gap-2 mt-3">
            <div className="flex gap-1 overflow-x-auto">
              {([
                { v: "all", l: "Tous" },
                { v: "wins", l: "Gains" },
                { v: "losses", l: "Pertes" },
                { v: "neutral", l: "Neutres" },
              ] as const).map((f) => (
                <button
                  key={f.v}
                  onClick={() => { setHFilter(f.v); loadHistory(f.v, hSort); }}
                  className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap border transition ${
                    hFilter === f.v
                      ? "bg-primary/20 border-primary text-primary font-bold"
                      : "border-border text-muted-foreground hover:border-primary/50"
                  }`}
                >{f.l}</button>
              ))}
            </div>
            <div className="flex gap-1 overflow-x-auto">
              {([
                { v: "recent", l: "Récents" },
                { v: "highest", l: "Net ↓" },
                { v: "lowest", l: "Net ↑" },
                { v: "biggest_win", l: "Gros gains" },
              ] as const).map((s) => (
                <button
                  key={s.v}
                  onClick={() => { setHSort(s.v); loadHistory(hFilter, s.v); }}
                  className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap border transition ${
                    hSort === s.v
                      ? "bg-accent/20 border-accent text-accent-foreground font-bold"
                      : "border-border text-muted-foreground hover:border-accent/50"
                  }`}
                >{s.l}</button>
              ))}
            </div>
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto mt-3 space-y-1.5 pr-1">
            {historyLoading ? (
              <p className="text-center text-muted-foreground py-6 text-sm">Chargement...</p>
            ) : spins.length === 0 ? (
              <p className="text-center text-muted-foreground py-6 text-sm">Aucune partie</p>
            ) : (
              spins.map((s) => {
                const win = s.net > 0;
                const loss = s.net < 0;
                return (
                  <div key={s.id} className={`flex items-center justify-between p-2.5 rounded-lg border ${
                    win ? "bg-green-500/5 border-green-500/30" : loss ? "bg-red-500/5 border-red-500/20" : "bg-background/40 border-border"
                  }`}>
                    <div className="flex items-center gap-2">
                      <span className="text-base tracking-tight">{(s.reels || []).join("")}</span>
                      <div>
                        <p className="text-[10px] text-muted-foreground">
                          {new Date(s.created_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                        </p>
                        <p className="text-[10px] text-muted-foreground">Mise {s.bet} · Gain {s.win}</p>
                      </div>
                    </div>
                    <div className={`flex items-center gap-1 font-bold text-sm ${
                      win ? "text-green-400" : loss ? "text-red-400" : "text-muted-foreground"
                    }`}>
                      {win ? <TrendingUp size={14} /> : loss ? <TrendingDown size={14} /> : null}
                      {s.net > 0 ? `+${s.net}` : s.net}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={buyOpen} onOpenChange={setBuyOpen}>
        <DialogContent className="bg-card card-neon-border max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display neon-text">Acheter des parties</DialogTitle>
            <DialogDescription className="flex items-center gap-2">
              <Wallet size={14} /> Solde disponible : <span className="text-foreground font-semibold">{balance.toFixed(2)} €</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            {PACKS.map((p) => {
              const insufficient = balance < p.price;
              return (
                <button
                  key={p.id}
                  disabled={!!buying || insufficient}
                  onClick={() => buyPack(p.id)}
                  className="w-full p-4 rounded-xl bg-background/60 border border-primary/40 hover:neon-glow transition flex items-center justify-between disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <div className="text-left">
                    <p className="font-bold text-foreground text-lg">+{p.plays} parties</p>
                    <p className="text-xs text-muted-foreground">
                      {(p.price / p.plays).toFixed(2)} € / partie
                    </p>
                  </div>
                  <span className="text-primary font-display font-bold text-xl">
                    {buying === p.id ? "..." : `${p.price} €`}
                  </span>
                </button>
              );
            })}
          </div>
          {balance < 5 && (
            <p className="text-xs text-muted-foreground text-center mt-2">
              Recharge ton solde depuis ton profil pour acheter des parties.
            </p>
          )}
        </DialogContent>
      </Dialog>

      {/* Convert winnings dialog */}
      <Dialog open={convertOpen} onOpenChange={setConvertOpen}>
        <DialogContent className="bg-card card-neon-border max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display neon-text flex items-center gap-2">
              <ArrowRightLeft size={18} className="text-yellow-400" /> Échanger mes jetons
            </DialogTitle>
            <DialogDescription>
              Convertis tes jetons gagnés en € sur ton solde. Taux : {tokensPerEur} jetons = 1 €.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-2 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <div className="p-3 rounded-xl bg-yellow-500/10 border border-yellow-400/30 text-center">
                <p className="text-[10px] uppercase text-yellow-400">Jetons disponibles</p>
                <p className="text-lg font-bold text-yellow-400">{winnings}</p>
              </div>
              <div className="p-3 rounded-xl bg-background/40 border border-border text-center">
                <p className="text-[10px] uppercase text-muted-foreground">Solde wallet</p>
                <p className="text-lg font-bold text-foreground">{balance.toFixed(2)} €</p>
              </div>
            </div>

            <div className="flex gap-2 flex-wrap">
              {[100, 500, 1000, 5000].filter((v) => v <= winnings).map((v) => (
                <button
                  key={v}
                  onClick={() => setConvertAmount(v)}
                  className={`px-3 py-1.5 rounded-full text-xs border transition ${
                    convertAmount === v
                      ? "bg-yellow-400/20 border-yellow-400 text-yellow-400 font-bold"
                      : "border-border text-muted-foreground hover:border-yellow-400/50"
                  }`}
                >{v}</button>
              ))}
              <button
                onClick={() => setConvertAmount(Math.floor(winnings / tokensPerEur) * tokensPerEur)}
                className="px-3 py-1.5 rounded-full text-xs border border-border text-muted-foreground hover:border-yellow-400/50"
              >Max</button>
            </div>

            <div>
              <label className="text-xs text-muted-foreground">Jetons à échanger</label>
              <Input
                type="number"
                min={minConvert}
                max={winnings}
                step={tokensPerEur}
                value={convertAmount}
                onChange={(e) => setConvertAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                className="mt-1"
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                Min : {minConvert} jetons · multiples de {tokensPerEur}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/30 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Tu recevras</span>
              <span className="font-display text-2xl font-bold text-primary">
                {(convertAmount / tokensPerEur).toFixed(2)} €
              </span>
            </div>

            <Button
              className="w-full h-12 text-base font-bold"
              onClick={convertWinnings}
              disabled={
                converting ||
                convertAmount < minConvert ||
                convertAmount > winnings ||
                convertAmount % tokensPerEur !== 0
              }
            >
              {converting ? "Conversion..." : "Échanger maintenant"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CasinoSlotMachine;
