import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Circle, Gift, Copy, Send, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cartInvoke } from "@/lib/cart/cart-client";

type WelcomeStatus = {
  tasks: { telegram_linked: boolean; avatar_set: boolean };
  all_done: boolean;
  coupon: { code: string; amount_eur: number; redeemed: boolean } | null;
};

const getToken = () => localStorage.getItem("plugs_market_token");

interface Props {
  onOpenSettings: () => void;
}

const WelcomeTasksCard = ({ onOpenSettings }: Props) => {
  const [status, setStatus] = useState<WelcomeStatus | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const { data } = await cartInvoke({ body: { action: "welcome_bonus_status", token } });
      if (data?.success) {
        setStatus({ tasks: data.tasks, all_done: !!data.all_done, coupon: data.coupon ?? null });
      }
    } catch {
      /* silencieux */
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const claim = async () => {
    setLoading(true);
    try {
      const { data } = await cartInvoke({ body: { action: "welcome_bonus_claim", token: getToken() } });
      if (!data?.success) {
        toast.error(data?.error || "Impossible de récupérer votre code");
        return;
      }
      setStatus({ tasks: data.tasks, all_done: !!data.all_done, coupon: data.coupon ?? null });
      toast.success("Votre code de bienvenue est prêt");
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Code copié");
    } catch {
      toast.error("Copie impossible");
    }
  };

  // Bonus terminé (code déjà utilisé) ou statut non chargé : rien à afficher.
  if (!status || (status.coupon && status.coupon.redeemed)) return null;

  const rows = [
    {
      done: status.tasks.telegram_linked,
      icon: Send,
      label: "Relier votre compte Telegram",
    },
    {
      done: status.tasks.avatar_set,
      icon: ImagePlus,
      label: "Ajouter une photo de profil",
    },
  ];

  return (
    <div className="p-4 rounded-2xl bg-card card-neon-border mb-3">
      <div className="flex items-center gap-2 mb-3">
        <Gift className="text-primary" size={20} />
        <p className="text-sm font-semibold text-foreground">Débloquez votre bonus de bienvenue</p>
      </div>

      <div className="space-y-2">
        {rows.map((r) => (
          <button
            key={r.label}
            onClick={() => { if (!r.done) onOpenSettings(); }}
            disabled={r.done}
            className="w-full flex items-center gap-3 text-left rounded-xl border border-border/50 px-3 py-2 disabled:opacity-100"
          >
            {r.done
              ? <CheckCircle2 size={18} className="text-green-400 shrink-0" />
              : <Circle size={18} className="text-muted-foreground shrink-0" />}
            <r.icon size={16} className="text-primary shrink-0" />
            <span className={`text-sm flex-1 min-w-0 truncate ${r.done ? "text-muted-foreground line-through" : "text-foreground"}`}>
              {r.label}
            </span>
            {!r.done && <span className="text-[11px] text-primary shrink-0">Compléter</span>}
          </button>
        ))}
      </div>

      {status.coupon ? (
        <div className="mt-3 pt-3 border-t border-border/40">
          <p className="text-xs text-muted-foreground mb-1">
            Votre code de {Number(status.coupon.amount_eur).toFixed(2)} € — à saisir dans « Recharger mon solde »
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 truncate text-sm font-mono font-bold text-primary bg-secondary rounded-lg px-3 py-2">
              {status.coupon.code}
            </code>
            <Button size="sm" variant="outline" className="gap-1 shrink-0" onClick={() => copyCode(status.coupon!.code)}>
              <Copy size={14} />
              Copier
            </Button>
          </div>
        </div>
      ) : status.all_done ? (
        <Button className="w-full mt-3 gap-2" onClick={claim} disabled={loading}>
          <Gift size={16} />
          {loading ? "..." : "Récupérer mon code de bienvenue"}
        </Button>
      ) : (
        <p className="mt-3 text-[11px] text-muted-foreground">
          Terminez les tâches ci-dessus pour recevoir un code de rechargement offert.
        </p>
      )}
    </div>
  );
};

export default WelcomeTasksCard;
