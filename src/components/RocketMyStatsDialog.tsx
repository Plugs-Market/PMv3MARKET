import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { rocketMyStats } from "@/lib/game/rocket.functions";
import { Loader2 } from "lucide-react";

type Stats = Awaited<ReturnType<typeof rocketMyStats>>;

const eur = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

const RocketMyStatsDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) => {
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const token = localStorage.getItem("plugs_market_token");
        const res = await rocketMyStats({ data: { session_token: token } });
        if (!cancelled) setStats(res);
      } catch {
        if (!cancelled) setStats(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  const net = stats?.net_eur ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Mes statistiques</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="animate-spin" size={20} />
          </div>
        ) : !stats || stats.ok === false ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Connectez-vous pour consulter vos statistiques de jeu.
          </p>
        ) : stats.bets === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Vous n'avez pas encore joué de manche.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Parties jouées", value: stats.bets.toLocaleString("fr-FR") },
                { label: "Total misé", value: eur(stats.wagered_eur) },
                { label: "Total encaissé", value: eur(stats.paid_eur) },
                {
                  label: "Meilleur multiplicateur",
                  value: stats.best_multiplier ? `${stats.best_multiplier.toFixed(2)}x` : "—",
                },
                { label: "Manches gagnées", value: stats.wins.toLocaleString("fr-FR") },
                { label: "Manches perdues", value: stats.losses.toLocaleString("fr-FR") },
              ].map((c) => (
                <div key={c.label} className="rounded-xl bg-card card-neon-border p-3">
                  <p className="text-[11px] text-muted-foreground">{c.label}</p>
                  <p className="text-sm font-semibold text-foreground">{c.value}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-card card-neon-border p-3">
              <p className="text-[11px] text-muted-foreground">Résultat net</p>
              <p className={`text-xl font-bold ${net >= 0 ? "text-green-400" : "text-destructive"}`}>
                {net >= 0 ? "+" : "−"}{eur(Math.abs(net))}
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Dernières parties
              </p>
              {stats.recent.map((r, i) => (
                <div key={i} className="flex items-center gap-2 rounded-lg bg-card/60 border border-border/50 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-foreground truncate">
                      {r.round_nonce != null ? `Manche #${r.round_nonce}` : "Manche"}
                      {r.cashout_multiplier ? ` • ${r.cashout_multiplier.toFixed(2)}x` : " • explosé"}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Mise {eur(r.amount_eur)}
                      {r.payout_eur ? ` • gain ${eur(r.payout_eur)}` : ""}
                    </p>
                  </div>
                  <span className={`text-sm font-semibold shrink-0 ${r.net_eur >= 0 ? "text-green-400" : "text-destructive"}`}>
                    {r.net_eur >= 0 ? "+" : "−"}{eur(Math.abs(r.net_eur))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default RocketMyStatsDialog;
