import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ArrowLeft, Coins, Gift, Sparkles, Trophy, Plus, Wallet } from "lucide-react";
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
  const [credits, setCredits] = useState(0);
  const [playsToday, setPlaysToday] = useState(0);
  const [maxPlays, setMaxPlays] = useState(10);
  const [bet, setBet] = useState(10);
  const [canClaim, setCanClaim] = useState(false);
  const [dailyAmount, setDailyAmount] = useState(100);
  const [totalWon, setTotalWon] = useState(0);
  const [lastWin, setLastWin] = useState<number | null>(null);
  const [balance, setBalance] = useState(0);
  const [buyOpen, setBuyOpen] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);

  const PACKS = [
    { id: "pack_10", plays: 10, price: 5 },
    { id: "pack_50", plays: 50, price: 10 },
    { id: "pack_250", plays: 250, price: 20 },
  ];

  const token = () => localStorage.getItem("plugs_market_token") || "";

  const loadState = async () => {
    setLoading(true);
    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "get_state", session_token: token() },
    });
    if (!error && data?.success) {
      setCredits(data.credits);
      setPlaysToday(data.plays_today);
      setMaxPlays(data.max_plays);
      setBet(data.bet);
      setCanClaim(data.can_claim_daily);
      setDailyAmount(data.daily_amount);
      setTotalWon(data.total_won);
      setBalance(Number(data.balance_eur ?? 0));
    }
    setLoading(false);
  };

  useEffect(() => { loadState(); }, []);

  const claimDaily = async () => {
    const { data, error } = await supabase.functions.invoke("casino-game", {
      body: { action: "claim_daily", session_token: token() },
    });
    if (!error && data?.success) {
      setCredits(data.credits);
      setCanClaim(false);
      toast.success(`+${data.claimed} jetons gratuits !`);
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
      if (typeof data.credits === "number") setCredits(data.credits);
      if (typeof data.plays_today === "number") setPlaysToday(data.plays_today);
      toast.success(`+${data.plays_added} parties (+${data.credits_added} jetons) — ${data.price_eur}€`);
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

  const spin = async () => {
    if (spinning) return;
    if (playsToday >= maxPlays) { toast.error("Limite quotidienne atteinte"); return; }
    if (credits < bet) { toast.error("Crédits insuffisants"); return; }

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
        setCredits(data.credits);
        setPlaysToday(data.plays_today);
        const net = data.win - data.bet;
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
          <p className="text-xs text-muted-foreground">Jetons</p>
          <p className="text-lg font-bold text-foreground">{credits}</p>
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

      {/* Buy more plays */}
      <button
        onClick={() => setBuyOpen(true)}
        className="w-full mb-4 p-3 rounded-xl bg-card card-neon-border hover:neon-glow transition flex items-center gap-3"
      >
        <Plus className="text-primary" size={20} />
        <div className="flex-1 text-left">
          <p className="font-semibold text-foreground text-sm">Acheter des parties supplémentaires</p>
          <p className="text-xs text-muted-foreground">Solde : {balance.toFixed(2)} €</p>
        </div>
      </button>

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
          <p className={`text-center font-display text-xl font-bold mb-3 ${lastWin > 0 ? "text-green-400" : lastWin < 0 ? "text-muted-foreground" : "text-foreground"}`}>
            {lastWin > 0 ? `+${lastWin} jetons 🎉` : lastWin === 0 ? "Mise récupérée" : `${lastWin} jetons`}
          </p>
        )}

        <Button
          className="w-full h-14 text-lg font-bold"
          onClick={spin}
          disabled={spinning || playsLeft <= 0 || credits < bet}
        >
          {spinning ? "🎰 ..." : `SPIN (-${bet} jetons)`}
        </Button>
      </div>

      {/* Payout table */}
      <div className="p-4 rounded-xl bg-card card-neon-border">
        <h3 className="font-display font-bold text-foreground mb-3">Tableau des gains</h3>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="flex justify-between"><span>7️⃣ 7️⃣ 7️⃣</span><span className="text-yellow-400 font-bold">1000</span></div>
          <div className="flex justify-between"><span>💎 💎 💎</span><span className="text-yellow-400 font-bold">500</span></div>
          <div className="flex justify-between"><span>⭐ ⭐ ⭐</span><span className="text-primary font-bold">200</span></div>
          <div className="flex justify-between"><span>🔔 🔔 🔔</span><span className="text-primary font-bold">100</span></div>
          <div className="flex justify-between"><span>🍇 🍇 🍇</span><span>50</span></div>
          <div className="flex justify-between"><span>🍋 🍋 🍋</span><span>30</span></div>
          <div className="flex justify-between"><span>🍒 🍒 🍒</span><span>20</span></div>
          <div className="flex justify-between col-span-2 pt-2 border-t border-border text-xs text-muted-foreground">
            2 symboles identiques = gain réduit
          </div>
        </div>
      </div>

      {/* Buy plays dialog */}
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
    </div>
  );
};

export default CasinoSlotMachine;
