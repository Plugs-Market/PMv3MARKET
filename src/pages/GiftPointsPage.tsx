import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "@/lib/router-compat";
import { ArrowLeft, Gift, Loader2, PartyPopper, Lock, Clock, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { fetchPointGift, claimPointGiftFn } from "@/lib/gifts/point-gifts.functions";

type State = {
  found: boolean;
  points: number;
  status: "open" | "claimed" | "expired" | "unknown";
  claimed_by_me?: boolean;
  claimed_by_username?: string | null;
};

const GiftPointsPage = () => {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { user, refreshUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [won, setWon] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const data = await fetchPointGift({ data: { code: code ?? "", session_token: token } });
      setState(data as State);
    } catch {
      setState({ found: false, points: 0, status: "unknown" });
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async () => {
    setClaiming(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const res: any = await claimPointGiftFn({ data: { code: code ?? "", session_token: token } });
      if (res?.success && res.result === "claimed") {
        setWon(Number(res.points || 0));
        toast.success(`+${res.points} points crédités sur ton solde !`);
        await refreshUser?.();
        await load();
        return;
      }
      if (res?.result === "already_claimed") {
        toast.info("Ce cadeau a déjà été récupéré.");
      } else if (res?.result === "expired") {
        toast.error("Ce cadeau a expiré.");
      } else if (res?.result === "telegram_not_linked") {
        toast.error("Lie ton compte Telegram pour récupérer les cadeaux.");
      } else if (res?.result === "not_logged_in") {
        toast.error("Connecte-toi pour récupérer ce cadeau.");
      } else {
        toast.error("Cadeau introuvable.");
      }
      await load();
    } catch {
      toast.error("Échec de la récupération.");
    } finally {
      setClaiming(false);
    }
  };

  const points = state?.points ?? 0;
  const telegramLinked = Boolean(user?.telegram_id);

  return (
    <div className="min-h-screen bg-background pb-28">
      <TelegramPageHeader title="Cadeau de points" icon={<Gift className="h-4 w-4 text-primary" />} />

      {!isTelegram && (
        <div className="flex items-center gap-2 border-b border-border/50 px-4 py-3">
          <Button variant="ghost" size="icon" onClick={() => navigate("/")} aria-label="Retour">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-lg font-semibold">Cadeau de points</h1>
        </div>
      )}

      <div className="mx-auto w-full max-w-md px-4 py-6">
        {loading ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !state?.found ? (
          <Card
            icon={<Gift className="h-8 w-8 text-muted-foreground" />}
            title="Cadeau introuvable"
            text="Ce lien n'est plus valide. Guette le prochain cadeau dans le chat Telegram."
          />
        ) : won !== null ? (
          <Card
            icon={<PartyPopper className="h-8 w-8 text-primary" />}
            title={`+${won.toLocaleString("fr-FR")} points !`}
            text="Les points ont été crédités sur ton solde. Tu peux les dépenser dans les cadeaux, les loteries ou Rocket."
            action={<Button className="w-full" onClick={() => navigate("/gifts")}>Voir mes récompenses</Button>}
          />
        ) : state.status === "claimed" ? (
          <Card
            icon={<Clock className="h-8 w-8 text-muted-foreground" />}
            title={state.claimed_by_me ? "Tu as déjà récupéré ce cadeau" : "Cadeau déjà récupéré"}
            text={
              state.claimed_by_me
                ? "Ces points sont déjà sur ton solde. Un prochain cadeau sera bientôt lancé dans le chat."
                : "Un autre membre a été plus rapide. Pas d'inquiétude : un prochain cadeau sera bientôt à récupérer dans le chat."
            }
            action={<Button variant="outline" className="w-full" onClick={() => navigate("/gifts")}>Voir les cadeaux</Button>}
          />
        ) : state.status === "expired" ? (
          <Card
            icon={<Clock className="h-8 w-8 text-muted-foreground" />}
            title="Cadeau expiré"
            text="Ce cadeau n'est plus disponible. Un prochain sera bientôt lancé dans le chat."
          />
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-primary/30 bg-gradient-to-b from-primary/10 to-transparent p-6 text-center">
              <Gift className="mx-auto h-10 w-10 text-primary" />
              <p className="mt-3 text-sm text-muted-foreground">Cadeau en jeu</p>
              <p className="text-4xl font-bold text-primary">{points.toLocaleString("fr-FR")}</p>
              <p className="text-sm text-muted-foreground">points</p>
              <p className="mt-3 text-xs text-muted-foreground">
                Premier arrivé, premier servi : une seule personne peut l'emporter.
              </p>
            </div>

            {!user ? (
              <Card
                icon={<Lock className="h-8 w-8 text-muted-foreground" />}
                title="Connexion requise"
                text="Connecte-toi à ton compte boutique (ou crée-le) pour récupérer ce cadeau."
                action={<Button className="w-full" onClick={() => navigate("/")}>Se connecter</Button>}
              />
            ) : !telegramLinked ? (
              <Card
                icon={<Link2 className="h-8 w-8 text-muted-foreground" />}
                title="Compte Telegram non lié"
                text="Seuls les comptes reliés à Telegram peuvent récupérer les cadeaux du chat. Lie ton compte depuis ton profil."
                action={<Button className="w-full" onClick={() => navigate("/")}>Aller au profil</Button>}
              />
            ) : (
              <Button className="w-full h-12 text-base" onClick={claim} disabled={claiming}>
                {claiming ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Gift className="mr-2 h-4 w-4" />}
                Récupérer {points.toLocaleString("fr-FR")} points
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const Card = ({
  icon,
  title,
  text,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action?: React.ReactNode;
}) => (
  <div className="rounded-2xl border border-border/60 bg-card/60 p-6 text-center">
    <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-muted/40">{icon}</div>
    <h2 className="text-lg font-semibold">{title}</h2>
    <p className="mt-2 text-sm text-muted-foreground">{text}</p>
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
);

export default GiftPointsPage;
