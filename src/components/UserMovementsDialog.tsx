import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { History, Loader2, ArrowUpRight, ArrowDownRight, Wallet, Sparkles } from "lucide-react";
import { adminUsersInvoke } from "@/lib/users/users-admin-client";
import { toast } from "sonner";

type Movement = {
  id: string;
  date: string;
  label: string;
  amount: number;
  status?: string | null;
  source: string;
};

interface Props {
  userId: string | null;
  username?: string | null;
  onClose: () => void;
}

const MovementList = ({ items, unit }: { items: Movement[]; unit: "eur" | "points" }) => {
  const [limit, setLimit] = useState(60);
  useEffect(() => setLimit(60), [items]);
  if (items.length === 0) {
    return <p className="text-center text-muted-foreground py-8 text-sm">Aucun mouvement pour l'instant.</p>;
  }
  return (
    <div className="space-y-2">
      {items.slice(0, limit).map((m) => {
        const positive = m.amount > 0;
        const neutral = m.amount === 0;
        const value =
          unit === "eur"
            ? `${m.amount.toFixed(2)} €`
            : `${Math.round(m.amount).toLocaleString("fr-FR")} pts`;
        return (
          <div key={m.id} className="flex items-start gap-2 p-2.5 rounded-xl bg-card/60 border border-border/60 min-w-0">
            <div
              className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                neutral
                  ? "bg-muted text-muted-foreground"
                  : positive
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-rose-500/15 text-rose-400"
              }`}
            >
              {positive ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold text-foreground break-words leading-snug">{m.label}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {new Date(m.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                {m.status ? ` · ${m.status}` : ""}
              </p>
            </div>
            <p
              className={`shrink-0 text-[13px] font-bold whitespace-nowrap ${
                neutral ? "text-muted-foreground" : positive ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {positive ? "+" : ""}
              {value}
            </p>
          </div>
        );
      })}
      {limit < items.length && (
        <button
          onClick={() => setLimit((n) => n + 60)}
          className="w-full py-2 text-xs text-primary hover:underline"
        >
          Afficher plus ({items.length - limit})
        </button>
      )}
    </div>
  );
};

const UserMovementsDialog = ({ userId, username, onClose }: Props) => {
  const [loading, setLoading] = useState(false);
  const [wallet, setWallet] = useState<Movement[]>([]);
  const [points, setPoints] = useState<Movement[]>([]);
  const [balanceEur, setBalanceEur] = useState(0);
  const [pointsBalance, setPointsBalance] = useState(0);

  useEffect(() => {
    if (!userId) {
      setWallet([]);
      setPoints([]);
      return;
    }
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    setLoading(true);
    adminUsersInvoke({ body: { action: "user_movements", session_token: token, target_user_id: userId } })
      .then(({ data, error }) => {
        if (error || !data?.success) {
          toast.error(data?.error || "Erreur de chargement");
          return;
        }
        setWallet((data.wallet || []) as Movement[]);
        setPoints((data.points || []) as Movement[]);
        setBalanceEur(Number(data.balance_eur || 0));
        setPointsBalance(Number(data.points_balance || 0));
      })
      .finally(() => setLoading(false));
  }, [userId]);

  return (
    <Dialog open={!!userId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[85vh] p-0 overflow-hidden flex flex-col gap-0">
        <DialogHeader className="p-4 pb-3 border-b border-border/60 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <History size={18} className="text-primary" />
            Mouvements {username ? `— ${username}` : ""}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Portefeuille et points de l'utilisateur.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
        ) : (
          <Tabs defaultValue="wallet" className="flex-1 min-h-0 flex flex-col">
            <TabsList className="grid grid-cols-2 mx-3 mt-3 shrink-0">
              <TabsTrigger value="wallet" className="text-xs gap-1.5">
                <Wallet size={13} /> {balanceEur.toFixed(2)} €
              </TabsTrigger>
              <TabsTrigger value="points" className="text-xs gap-1.5">
                <Sparkles size={13} /> {pointsBalance.toLocaleString("fr-FR")} pts
              </TabsTrigger>
            </TabsList>
            <TabsContent value="wallet" className="flex-1 overflow-y-auto overscroll-contain p-3 mt-0">
              <MovementList items={wallet} unit="eur" />
            </TabsContent>
            <TabsContent value="points" className="flex-1 overflow-y-auto overscroll-contain p-3 mt-0">
              <MovementList items={points} unit="points" />
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default UserMovementsDialog;
