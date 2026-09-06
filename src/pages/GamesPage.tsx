import { ArrowLeft, Gamepad2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@/lib/router-compat";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { rocketGameQuery } from "@/lib/publicQueries";
import RocketGameTile from "@/components/RocketGameTile";


const GamesPage = () => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { data: rocketGame } = useQuery(rocketGameQuery());

  return (
    <>
      <TelegramPageHeader title="Mini-jeux" icon={<Gamepad2 className="text-primary shrink-0" size={18} />} />
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        {!isTelegram && (
          <div className="flex items-center gap-3 mb-6">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Gamepad2 className="text-primary" size={24} />
            <h1 className="font-display text-2xl font-bold neon-text flex-1">Mini-jeux</h1>
          </div>
        )}

        <p className="text-sm text-muted-foreground mb-5">
          Jouez avec votre solde boutique : les gains sont recrédités directement sur votre compte.
        </p>

        {rocketGame?.enabled ? (
          <RocketGameTile
            label={rocketGame.label}
            description="Misez votre points et encaissez les avant l'explosion"
            onClick={() => navigate("/rocket")}
          />
        ) : (

          <div className="rounded-2xl bg-card card-neon-border p-6 text-center">
            <Gamepad2 className="mx-auto text-muted-foreground mb-2" size={28} />
            <p className="text-sm text-muted-foreground">Aucun mini-jeu n'est disponible pour le moment.</p>
          </div>
        )}

        <p className="mt-6 text-center text-[11px] text-muted-foreground/60">
          D'autres mini-jeux arrivent bientôt.
        </p>
      </div>
      <ScrollToTopButton />
    </>
  );
};

export default GamesPage;
