import { ArrowLeft, Gamepad2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@/lib/router-compat";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { rocketGameQuery } from "@/lib/publicQueries";
import RocketGameTile from "@/components/RocketGameTile";
import LotteryGameTile from "@/components/LotteryGameTile";


const GamesPage = ({ onBack }: { onBack?: () => void } = {}) => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { data: rocketGame } = useQuery(rocketGameQuery());

  return (
    <>
      <TelegramPageHeader title="Mini-jeux" icon={<Gamepad2 className="text-primary shrink-0" size={18} />} />
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        {(!isTelegram || onBack) && (
          <div className="flex items-center gap-3 mb-6">
            <Button variant="ghost" size="icon" onClick={() => (onBack ? onBack() : navigate(-1))} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Gamepad2 className="text-primary" size={24} />
            <h1 className="font-display text-2xl font-bold neon-text flex-1">Mini-jeux</h1>
          </div>
        )}

        <p className="text-sm text-muted-foreground mb-5">
          Jouez avec votre solde boutique : les gains sont recrédités directement sur votre compte.
        </p>

        <div className="space-y-4">
          <RocketGameTile
            label={rocketGame?.label || "Rocket"}
            description="Misez votre points et encaissez les avant l'explosion"
            disabled={!rocketGame?.enabled}
            onClick={() => navigate(window.location.pathname.startsWith("/profil-v2") ? "/rocket-v2" : "/rocket")}
          />
          <LotteryGameTile
            description="Achetez vos tickets avec vos points et tentez de gagner les lots"
            onClick={() => navigate(window.location.pathname.startsWith("/profil-v2") ? "/loteries-v2" : "/lotteries")}
          />
        </div>

        <p className="mt-6 text-center text-[11px] text-muted-foreground/60">
          D'autres mini-jeux arrivent bientôt.
        </p>
      </div>
      {!onBack && <ScrollToTopButton />}
    </>
  );
};

export default GamesPage;
