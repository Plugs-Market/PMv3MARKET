/**
 * Cagnotte et statistiques du mini-jeu Rocket (panel admin).
 *
 * Toutes les valeurs viennent du journal de la cagnotte et des mises
 * enregistrées — jamais des soldes utilisateurs, qui contiennent aussi des
 * recharges et des achats et produiraient de faux « gains distribués ».
 */
import { useCallback, useEffect, useState } from "react";
import { Loader2, PiggyBank, TrendingUp, ArrowDownCircle, ArrowUpCircle, RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { rocketAdminStats, rocketAdminBankroll } from "@/lib/game/rocket.functions";

type Period = "24h" | "7d" | "30d" | "all";

type Stats = Awaited<ReturnType<typeof rocketAdminStats>>;

const eur = (n: number) => `${Math.round(Number(n ?? 0)).toLocaleString("fr-FR")} pts`;
const signed = (n: number) => `${n > 0 ? "+" : ""}${eur(n)}`;

const LEDGER_LABEL: Record<string, string> = {
  bet: "Mise",
  payout: "Gain versé",
  refund: "Remboursement",
  admin_deposit: "Dépôt admin",
  admin_withdraw: "Retrait admin",
};

const PERIODS: { id: Period; label: string }[] = [
  { id: "24h", label: "24 h" },
  { id: "7d", label: "7 jours" },
  { id: "30d", label: "30 jours" },
  { id: "all", label: "Tout" },
];

const AdminRocketStats = ({ maxPayout }: { maxPayout: number }) => {
  const [period, setPeriod] = useState<Period>("7d");
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<null | "admin_deposit" | "admin_withdraw">(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const data = await rocketAdminStats({ data: { session_token: token, period } });
      setStats(data as Stats);
    } catch {
      toast.error("Statistiques Rocket indisponibles");
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    load();
  }, [load]);

  const adjust = async () => {
    if (!pending) return;
    const value = Number(amount.replace(",", "."));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Montant invalide");
      return;
    }
    setSaving(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const res = await rocketAdminBankroll({
        data: { session_token: token, type: pending, amount: value, note: note.trim() || null },
      });
      if (res?.ok) {
        toast.success(pending === "admin_deposit" ? "Cagnotte alimentée" : "Retrait effectué");
        setAmount("");
        setNote("");
        await load();
      } else {
        toast.error(res?.error === "insufficient_bankroll" ? "Solde de la cagnotte insuffisant" : "Opération refusée");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSaving(false);
      setPending(null);
    }
  };

  const bank = stats?.bankroll;
  const totals = stats?.totals;
  const low = bank != null && maxPayout > 0 && bank.balance_eur < maxPayout;

  return (
    <>
      {/* Cagnotte */}
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <PiggyBank size={16} className="text-primary" />
            Cagnotte du jeu
          </h3>
          <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={load} disabled={loading}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Actualiser
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Caisse séparée du jeu : les mises y entrent, les gains en sortent. Un gain est automatiquement limité au
          montant disponible ici, ce qui rend impossible toute distribution supérieure à la cagnotte.
        </p>

        <div className="rounded-xl bg-muted/30 p-4 text-center">
          <p className="text-3xl font-bold text-foreground tabular-nums">{eur(bank?.balance_eur ?? 0)}</p>
          <p className="text-[11px] text-muted-foreground mt-1">disponible pour payer les gains</p>
        </div>

        {low && (
          <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-[11px] text-warning">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              La cagnotte est inférieure au gain maximum autorisé ({eur(maxPayout)}). Les gros gains seront plafonnés.
            </span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-muted/20 p-2">
            <p className="text-[10px] text-muted-foreground">Encaissé</p>
            <p className="text-sm font-semibold text-foreground tabular-nums">{eur(bank?.total_in_eur ?? 0)}</p>
          </div>
          <div className="rounded-xl bg-muted/20 p-2">
            <p className="text-[10px] text-muted-foreground">Reversé</p>
            <p className="text-sm font-semibold text-foreground tabular-nums">{eur(bank?.total_out_eur ?? 0)}</p>
          </div>
          <div className="rounded-xl bg-muted/20 p-2">
            <p className="text-[10px] text-muted-foreground">Bénéfice net</p>
            <p
              className={`text-sm font-semibold tabular-nums ${
                (bank?.net_eur ?? 0) >= 0 ? "text-success" : "text-destructive"
              }`}
            >
              {signed(bank?.net_eur ?? 0)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="rocket-bank-amount">Montant (points)</Label>
            <Input
              id="rocket-bank-amount"
              inputMode="decimal"
              value={amount}
              placeholder="0.00"
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rocket-bank-note">Note (facultatif)</Label>
            <Input
              id="rocket-bank-note"
              value={note}
              maxLength={180}
              placeholder="ex. mise de départ"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button className="gap-2" onClick={() => setPending("admin_deposit")} disabled={saving}>
            <ArrowDownCircle size={16} /> Déposer
          </Button>
          <Button variant="secondary" className="gap-2" onClick={() => setPending("admin_withdraw")} disabled={saving}>
            <ArrowUpCircle size={16} /> Retirer
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground text-center">
          Dépôts admin cumulés {eur(bank?.total_admin_in_eur ?? 0)} • retraits {eur(bank?.total_admin_out_eur ?? 0)}
        </p>
      </div>

      {/* Statistiques */}
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <TrendingUp size={16} className="text-primary" />
          Statistiques des parties
        </h3>

        <div className="grid grid-cols-4 gap-1.5">
          {PERIODS.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant={period === p.id ? "default" : "outline"}
              className="h-8 px-0 text-xs"
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </Button>
          ))}
        </div>

        {loading && !stats ? (
          <div className="flex justify-center py-6">
            <Loader2 className="animate-spin text-primary" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Manches", value: String(totals?.rounds ?? 0) },
                { label: "Joueurs", value: String(totals?.players ?? 0) },
                { label: "Total misé", value: eur(totals?.wagered_eur ?? 0) },
                { label: "Total payé", value: eur(totals?.paid_eur ?? 0) },
                { label: "Multiplicateur moyen", value: `${(totals?.avg_crash ?? 0).toFixed(2)}x` },
                { label: "Plus gros gain", value: eur(totals?.biggest_win_eur ?? 0) },
              ].map((k) => (
                <div key={k.label} className="rounded-xl bg-muted/20 p-2.5">
                  <p className="text-[10px] text-muted-foreground">{k.label}</p>
                  <p className="text-sm font-semibold text-foreground tabular-nums">{k.value}</p>
                </div>
              ))}
              <div className="rounded-xl bg-muted/20 p-2.5">
                <p className="text-[10px] text-muted-foreground">Résultat net</p>
                <p
                  className={`text-sm font-semibold tabular-nums ${
                    (totals?.net_eur ?? 0) >= 0 ? "text-success" : "text-destructive"
                  }`}
                >
                  {signed(totals?.net_eur ?? 0)}
                </p>
              </div>
              <div className="rounded-xl bg-muted/20 p-2.5">
                <p className="text-[10px] text-muted-foreground">Marge réelle</p>
                <p className="text-sm font-semibold text-foreground tabular-nums">
                  {(totals?.real_margin_percent ?? 0).toFixed(2)} %
                </p>
              </div>
            </div>
            {(totals?.capped_count ?? 0) > 0 && (
              <p className="text-[11px] text-warning">
                {totals?.capped_count} gain(s) plafonné(s) faute de cagnotte suffisante sur la période.
              </p>
            )}
          </>
        )}
      </div>

      {/* Historique des manches */}
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
        <h3 className="text-sm font-semibold text-foreground">Dernières manches</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="text-muted-foreground">
              <tr className="text-left">
                <th className="py-1 pr-2 font-medium">#</th>
                <th className="py-1 pr-2 font-medium">Crash</th>
                <th className="py-1 pr-2 font-medium">Joueurs</th>
                <th className="py-1 pr-2 font-medium">Misé</th>
                <th className="py-1 pr-2 font-medium">Payé</th>
                <th className="py-1 font-medium text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {(stats?.rounds ?? []).map((r) => (
                <tr key={r.id} className="border-t border-border/40">
                  <td className="py-1.5 pr-2 tabular-nums text-muted-foreground">{r.nonce}</td>
                  <td className="py-1.5 pr-2 tabular-nums">
                    {r.crash_multiplier == null ? "—" : `${Number(r.crash_multiplier).toFixed(2)}x`}
                    {r.capped && <span className="ml-1 text-warning">•</span>}
                  </td>
                  <td className="py-1.5 pr-2 tabular-nums">{r.players}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{eur(r.wagered_eur)}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{eur(r.paid_eur)}</td>
                  <td className={`py-1.5 text-right tabular-nums ${r.net_eur >= 0 ? "text-success" : "text-destructive"}`}>
                    {signed(r.net_eur)}
                  </td>
                </tr>
              ))}
              {(stats?.rounds ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-3 text-center text-muted-foreground">
                    Aucune manche sur cette période.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Classement joueurs */}
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
        <h3 className="text-sm font-semibold text-foreground">Classement des joueurs</h3>
        <div className="space-y-1.5">
          {(stats?.players ?? []).map((p) => (
            <div key={p.user_id} className="flex items-center gap-2 rounded-xl bg-muted/20 px-2.5 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-foreground">{p.username || "Joueur"}</span>
                <span className="block text-[10px] text-muted-foreground tabular-nums">
                  {p.bets} mise(s) • {eur(p.wagered_eur)} misés
                </span>
              </span>
              <span className={`text-xs font-semibold tabular-nums ${p.net_eur >= 0 ? "text-success" : "text-destructive"}`}>
                {signed(p.net_eur)}
              </span>
            </div>
          ))}
          {(stats?.players ?? []).length === 0 && (
            <p className="text-[11px] text-muted-foreground">Aucun joueur sur cette période.</p>
          )}
        </div>
      </div>

      {/* Journal de la cagnotte */}
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
        <h3 className="text-sm font-semibold text-foreground">Mouvements de la cagnotte</h3>
        <div className="space-y-1.5 max-h-96 overflow-y-auto">
          {(stats?.ledger ?? []).map((l) => (
            <div key={l.id} className="flex items-center gap-2 rounded-xl bg-muted/20 px-2.5 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-foreground">
                  {LEDGER_LABEL[l.type] ?? l.type}
                  {l.username ? ` — ${l.username}` : ""}
                  {l.round_nonce != null ? ` (manche ${l.round_nonce})` : ""}
                </span>
                <span className="block text-[10px] text-muted-foreground">
                  {new Date(l.created_at).toLocaleString("fr-FR")} • solde après {eur(l.balance_after_eur)}
                  {l.note ? ` • ${l.note}` : ""}
                </span>
              </span>
              <span className={`text-xs font-semibold tabular-nums ${l.amount_eur >= 0 ? "text-success" : "text-destructive"}`}>
                {signed(l.amount_eur)}
              </span>
            </div>
          ))}
          {(stats?.ledger ?? []).length === 0 && (
            <p className="text-[11px] text-muted-foreground">Aucun mouvement sur cette période.</p>
          )}
        </div>
      </div>

      <AlertDialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending === "admin_withdraw" ? "Retirer de la cagnotte ?" : "Alimenter la cagnotte ?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending === "admin_withdraw"
                ? `Retirer ${amount || "0"} points de la cagnotte du jeu. Le solde restant servira à payer les gains.`
                : `Ajouter ${amount || "0"} points à la cagnotte du jeu, disponibles pour payer les gains des joueurs.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={adjust} disabled={saving}>
              Confirmer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default AdminRocketStats;
